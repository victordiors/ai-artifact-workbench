package bridge

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"ai-artifact-workbench/internal/mcpserver"
)

// Options 是 stdio 桥接的运行时参数。
type Options struct {
	URL    string
	Token  string
	Stdin  io.ReadCloser
	Stdout io.WriteCloser
}

// NormalizeURL 将用户或配置给的本机地址规范为 Streamable HTTP 端点。
func NormalizeURL(raw string) string {
	u := strings.TrimSpace(raw)
	if u == "" {
		return ""
	}
	if !strings.HasPrefix(strings.ToLower(u), "http://") && !strings.HasPrefix(strings.ToLower(u), "https://") {
		u = "http://" + u
	}
	u = strings.TrimRight(u, "/")
	if !strings.HasSuffix(strings.ToLower(u), "/mcp") {
		u += "/mcp"
	}
	return u
}

// NewHTTPClient 创建直连本机且不走系统代理的 HTTP 客户端。
func NewHTTPClient() *http.Client {
	transport := &http.Transport{
		Proxy:               nil,
		MaxIdleConns:        4,
		MaxIdleConnsPerHost: 4,
		IdleConnTimeout:     90 * time.Second,
	}
	return &http.Client{Transport: transport}
}

// FriendlyConnectError 将底层连接错误转换为用户能看懂的中文提示，且绝不包含口令。
func FriendlyConnectError(rawURL string, err error) error {
	if err == nil {
		return nil
	}
	endpoint := NormalizeURL(rawURL)
	msg := err.Error()
	low := strings.ToLower(msg)
	switch {
	case strings.Contains(msg, "401") || strings.Contains(low, "unauthorized"):
		return errors.New("无法连接 AI 产物工作台：本机访问口令不正确或已失效，请回到工作台「MCP 与 AI 接入」重新同步客户端配置。")
	case strings.Contains(msg, "403") || strings.Contains(low, "forbidden"):
		return fmt.Errorf("无法连接 AI 产物工作台（%s）：请求被拒绝，请确认地址为 127.0.0.1 本机地址且未被其他程序占用。", endpoint)
	case strings.Contains(low, "connection refused") || strings.Contains(low, "connectex") ||
		strings.Contains(low, "no connection could be made") || strings.Contains(low, "actively refused"):
		return fmt.Errorf("无法连接 AI 产物工作台（%s）：工作台尚未启动或 MCP 服务未开启。请先打开工作台并在「MCP 与 AI 接入」中确认服务已开启。", endpoint)
	case strings.Contains(low, "timeout") || strings.Contains(low, "deadline exceeded"):
		return fmt.Errorf("连接 AI 产物工作台（%s）超时，请确认工作台正在运行且本机防火墙未拦截。", endpoint)
	case strings.Contains(low, "eof") || strings.Contains(low, "connection reset"):
		return fmt.Errorf("与 AI 产物工作台（%s）的连接已中断，请重试或重启工作台。", endpoint)
	default:
		return fmt.Errorf("连接 AI 产物工作台（%s）失败：%v。请确认工作台已启动、MCP 服务已开启，并重新同步客户端配置。", endpoint, err)
	}
}

// ConnectUpstream 通过 Streamable HTTP 连接工作台 MCP 服务并完成初始化握手。
func ConnectUpstream(ctx context.Context, rawURL, token, clientName string) (*mcp.ClientSession, error) {
	endpoint := NormalizeURL(rawURL)
	if endpoint == "" {
		return nil, errors.New("缺少工作台 MCP 服务地址，请检查 WORKBENCH_MCP_URL 或重新同步客户端配置。")
	}
	if strings.TrimSpace(token) == "" {
		return nil, errors.New("缺少本机访问口令，请检查 WORKBENCH_MCP_TOKEN 或重新同步客户端配置。")
	}
	if clientName == "" {
		clientName = "ai-artifact-workbench-bridge"
	}
	httpClient := &http.Client{
		Transport: roundTripWithToken{base: NewHTTPClient().Transport, token: strings.TrimSpace(token)},
	}
	client := mcp.NewClient(&mcp.Implementation{
		Name:    clientName,
		Title:   "AI 产物工作台桥接",
		Version: mcpserver.MCPVersion,
	}, nil)
	transport := &mcp.StreamableClientTransport{
		Endpoint:   endpoint,
		HTTPClient: httpClient,
		MaxRetries: -1,
	}
	session, err := client.Connect(ctx, transport, nil)
	if err != nil {
		return nil, FriendlyConnectError(rawURL, err)
	}
	return session, nil
}

// roundTripWithToken 仅在本机回环请求上附加 Authorization，避免凭证泄露到其他主机。
type roundTripWithToken struct {
	base  http.RoundTripper
	token string
}

func (rt roundTripWithToken) RoundTrip(req *http.Request) (*http.Response, error) {
	clone := req.Clone(req.Context())
	if isLoopbackHost(clone.URL.Hostname()) {
		clone.Header.Set("Authorization", "Bearer "+rt.token)
	}
	return rt.base.RoundTrip(clone)
}

func isLoopbackHost(host string) bool {
	h := strings.ToLower(strings.TrimSpace(host))
	return h == "127.0.0.1" || h == "localhost" || h == "::1"
}

func listAllTools(ctx context.Context, session *mcp.ClientSession) ([]*mcp.Tool, error) {
	var all []*mcp.Tool
	params := &mcp.ListToolsParams{}
	for {
		res, err := session.ListTools(ctx, params)
		if err != nil {
			return nil, err
		}
		all = append(all, res.Tools...)
		if res.NextCursor == "" {
			break
		}
		params = &mcp.ListToolsParams{Cursor: res.NextCursor}
	}
	return all, nil
}

func listAllPrompts(ctx context.Context, session *mcp.ClientSession) ([]*mcp.Prompt, error) {
	var all []*mcp.Prompt
	params := &mcp.ListPromptsParams{}
	for {
		res, err := session.ListPrompts(ctx, params)
		if err != nil {
			return nil, err
		}
		all = append(all, res.Prompts...)
		if res.NextCursor == "" {
			break
		}
		params = &mcp.ListPromptsParams{Cursor: res.NextCursor}
	}
	return all, nil
}

// RunStdioBridge 在 stdio 上暴露 MCP 服务，并把 tools/prompts 请求中继到本机工作台。
// 上游连接失败时返回中文错误，由调用方以非零退出码结束进程。
func RunStdioBridge(ctx context.Context, opts Options) error {
	if opts.Stdin == nil || opts.Stdout == nil {
		return errors.New("stdio 桥接缺少标准输入或标准输出。")
	}
	connectCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	session, err := ConnectUpstream(connectCtx, opts.URL, opts.Token, "ai-artifact-workbench-bridge")
	cancel()
	if err != nil {
		return err
	}
	defer session.Close()

	init := session.InitializeResult()
	instructions := ""
	if init != nil {
		instructions = init.Instructions
	}

	relay := mcp.NewServer(&mcp.Implementation{
		Name:    "ai-artifact-workbench",
		Title:   "AI 产物工作台",
		Version: mcpserver.MCPVersion,
	}, &mcp.ServerOptions{Instructions: instructions})

	tools, err := listAllTools(ctx, session)
	if err != nil {
		return fmt.Errorf("读取工作台工具列表失败：%v", err)
	}
	for _, t := range tools {
		toolCopy := *t
		toolName := t.Name
		relay.AddTool(&toolCopy, func(callCtx context.Context, req *mcp.CallToolRequest) (*mcp.CallToolResult, error) {
			params := &mcp.CallToolParams{Name: toolName}
			if req != nil && req.Params != nil && len(req.Params.Arguments) > 0 {
				params.Arguments = req.Params.Arguments
			}
			res, callErr := session.CallTool(callCtx, params)
			if callErr != nil {
				return nil, fmt.Errorf("调用工作台工具「%s」失败：%v", toolName, callErr)
			}
			if res == nil {
				return &mcp.CallToolResult{}, nil
			}
			return res, nil
		})
	}

	prompts, promptErr := listAllPrompts(ctx, session)
	if promptErr == nil {
		for _, p := range prompts {
			promptCopy := *p
			promptName := p.Name
			relay.AddPrompt(&promptCopy, func(callCtx context.Context, req *mcp.GetPromptRequest) (*mcp.GetPromptResult, error) {
				params := &mcp.GetPromptParams{Name: promptName}
				if req != nil && req.Params != nil {
					params.Arguments = req.Params.Arguments
				}
				res, callErr := session.GetPrompt(callCtx, params)
				if callErr != nil {
					return nil, fmt.Errorf("获取工作台提示词「%s」失败：%v", promptName, callErr)
				}
				return res, nil
			})
		}
	}

	relaySession, err := relay.Connect(ctx, &mcp.IOTransport{Reader: opts.Stdin, Writer: opts.Stdout}, nil)
	if err != nil {
		if ctx.Err() != nil {
			return nil
		}
		if errors.Is(err, io.EOF) {
			return nil
		}
		return fmt.Errorf("桥接会话启动失败：%v", err)
	}
	waitErr := relaySession.Wait()
	if waitErr != nil && !errors.Is(waitErr, io.EOF) {
		low := strings.ToLower(waitErr.Error())
		if !strings.Contains(low, "eof") && !strings.Contains(low, "closed") {
			return waitErr
		}
	}
	return nil
}
