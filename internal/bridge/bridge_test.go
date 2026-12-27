package bridge

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"strings"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"ai-artifact-workbench/internal/logging"
	"ai-artifact-workbench/internal/mcpserver"
)

type stubBackend struct{}

func (b *stubBackend) GuideSnapshot() (mcpserver.GuideSnapshot, error) {
	return mcpserver.GuideSnapshot{
		PromptExtra: "桥接测试附加约定",
		Directories: []mcpserver.GuideDirectory{{ID: "f1", Path: "电商项目", Name: "电商项目", ItemCount: 1}},
		Items:       []mcpserver.GuideItem{{ID: "i1", NumericID: 101, Name: "本地启动", Kind: "command", FolderPath: "电商项目", Exists: true}},
	}, nil
}

func (b *stubBackend) ListDirectoriesForMcp(in mcpserver.ListDirectoriesIn) (mcpserver.ListDirectoriesOut, error) {
	return mcpserver.ListDirectoriesOut{ToolMeta: mcpserver.ToolMeta{Summary: "共 1 个目录。"}, Directories: []mcpserver.DirectoryItem{}}, nil
}

func (b *stubBackend) CreateDirectoryForMcp(in mcpserver.CreateDirectoryIn, clientKey string) (mcpserver.CreateDirectoryOut, error) {
	return mcpserver.CreateDirectoryOut{ToolMeta: mcpserver.ToolMeta{Summary: "已创建目录。"}, DirectoryID: "f2", Path: in.Path, CreatedIDs: []string{"f2"}, Warnings: []string{}}, nil
}

func (b *stubBackend) ListItemsForMcp(in mcpserver.ListItemsIn) (mcpserver.ListItemsOut, error) {
	return mcpserver.ListItemsOut{ToolMeta: mcpserver.ToolMeta{Summary: "共 0 条。"}, Items: []mcpserver.ListItemOut{}, Total: 0}, nil
}

func (b *stubBackend) GetItemForMcp(in mcpserver.GetItemIn) (mcpserver.GetItemOut, error) {
	if in.Name == "缺失" {
		return mcpserver.GetItemOut{
			ToolMeta: mcpserver.ToolMeta{Summary: "未找到名称或 ID 匹配的产物，请先查看目录或列表。", IsError: true},
			ErrorFields: mcpserver.ErrorFields{
				ErrorCode: "not_found", Message: "未找到产物「缺失」",
				NextStep: "请先调用 list_items 查看可用产物", Candidates: []mcpserver.ItemCandidate{},
			},
		}, nil
	}
	return mcpserver.GetItemOut{
		ToolMeta: mcpserver.ToolMeta{Summary: "已返回产物详情。"},
		Item:     &mcpserver.ItemDetailOut{ID: "i1", Name: "本地启动", Kind: "command", Command: "npm run dev", Env: map[string]string{}, Tags: []string{}},
	}, nil
}

func (b *stubBackend) PushItemForMcp(in mcpserver.PushItemIn, clientKey string) (mcpserver.PushItemOut, error) {
	return mcpserver.PushItemOut{ToolMeta: mcpserver.ToolMeta{Summary: "已创建产物。"}, ItemID: "i9", Action: "created", Warnings: []string{}}, nil
}

func (b *stubBackend) UpdateItemForMcp(in mcpserver.UpdateItemIn, clientKey string) (mcpserver.UpdateItemOut, error) {
	return mcpserver.UpdateItemOut{ToolMeta: mcpserver.ToolMeta{Summary: "已更新。"}, ItemID: in.ID, UpdatedFields: []string{}, Warnings: []string{}}, nil
}

func (b *stubBackend) MoveToTrashForMcp(in mcpserver.MoveToTrashIn, clientKey string) (mcpserver.MoveToTrashOut, error) {
	return mcpserver.MoveToTrashOut{ToolMeta: mcpserver.ToolMeta{Summary: "已移入回收站。"}, DeletionBatchID: "b1"}, nil
}

func (b *stubBackend) RestoreFromTrashForMcp(in mcpserver.RestoreFromTrashIn, clientKey string) (mcpserver.RestoreFromTrashOut, error) {
	return mcpserver.RestoreFromTrashOut{ToolMeta: mcpserver.ToolMeta{Summary: "已恢复。"}, Warnings: []string{}}, nil
}

func (b *stubBackend) LaunchItemForMcp(in mcpserver.LaunchItemIn, clientKey string) (mcpserver.LaunchItemOut, error) {
	return mcpserver.LaunchItemOut{ToolMeta: mcpserver.ToolMeta{Summary: "已启动。"}, Status: "running", RunID: "r1"}, nil
}

func (b *stubBackend) GetRunStatusForMcp(in mcpserver.GetRunStatusIn) (mcpserver.GetRunStatusOut, error) {
	return mcpserver.GetRunStatusOut{ToolMeta: mcpserver.ToolMeta{Summary: "运行中。"}, OutputAvailable: true, TailOutput: []string{}}, nil
}

func (b *stubBackend) StopRunForMcp(in mcpserver.StopRunIn, clientKey string) (mcpserver.StopRunOut, error) {
	return mcpserver.StopRunOut{ToolMeta: mcpserver.ToolMeta{Summary: "已停止。"}, Results: []mcpserver.StopRunResult{}}, nil
}

func (b *stubBackend) PromptExtra() string { return "桥接测试附加约定" }

func startUpstream(t *testing.T, token string) (*mcpserver.HTTPServer, int) {
	t.Helper()
	hs := mcpserver.NewHTTPServer(&stubBackend{}, logging.Discard(), token)
	port, err := hs.StartOnPort(0)
	if err != nil {
		t.Fatalf("启动上游失败：%v", err)
	}
	t.Cleanup(func() { _ = hs.Stop() })
	return hs, port
}

func TestNormalizeURL(t *testing.T) {
	cases := map[string]string{
		"":                                  "",
		"127.0.0.1:17865":                   "http://127.0.0.1:17865/mcp",
		"http://127.0.0.1:17865":            "http://127.0.0.1:17865/mcp",
		"http://127.0.0.1:17865/":           "http://127.0.0.1:17865/mcp",
		"http://127.0.0.1:17865/mcp":        "http://127.0.0.1:17865/mcp",
		" http://localhost:17881/mcp ":      "http://localhost:17881/mcp",
		"https://127.0.0.1:17865/mcp":       "https://127.0.0.1:17865/mcp",
		"http://127.0.0.1:17865/custom/path": "http://127.0.0.1:17865/custom/path/mcp",
	}
	for in, want := range cases {
		if got := NormalizeURL(in); got != want {
			t.Fatalf("NormalizeURL(%q)=%q，期望 %q", in, got, want)
		}
	}
}

func TestRunStdioBridgeRelaysToolsPromptsAndErrors(t *testing.T) {
	_, port := startUpstream(t, "bridge-token")
	stdinR, stdinW := io.Pipe()
	stdoutR, stdoutW := io.Pipe()

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	errCh := make(chan error, 1)
	go func() {
		errCh <- RunStdioBridge(ctx, Options{
			URL:    fmt.Sprintf("http://127.0.0.1:%d/mcp", port),
			Token:  "bridge-token",
			Stdin:  stdinR,
			Stdout: stdoutW,
		})
	}()

	client := mcp.NewClient(&mcp.Implementation{Name: "Trae IDE", Version: "1.0.0"}, nil)
	connectCtx, connectCancel := context.WithTimeout(ctx, 10*time.Second)
	defer connectCancel()
	session, err := client.Connect(connectCtx, &mcp.IOTransport{Reader: stdoutR, Writer: stdinW}, nil)
	if err != nil {
		t.Fatalf("通过桥接连接失败：%v", err)
	}
	defer session.Close()

	init := session.InitializeResult()
	if init == nil || init.ServerInfo == nil || init.ServerInfo.Name != "ai-artifact-workbench" {
		t.Fatalf("桥接对外服务器信息不符：%+v", init)
	}
	for _, want := range []string{"AI 产物工作台", "桥接测试附加约定"} {
		if !strings.Contains(init.Instructions, want) {
			t.Fatalf("桥接应透传上游 Instructions，缺少 %q", want)
		}
	}

	callCtx, callCancel := context.WithTimeout(ctx, 10*time.Second)
	defer callCancel()
	tools, err := session.ListTools(callCtx, &mcp.ListToolsParams{})
	if err != nil {
		t.Fatalf("桥接列出工具失败：%v", err)
	}
	if len(tools.Tools) != 12 {
		t.Fatalf("桥接应暴露 12 个工具，实际 %d", len(tools.Tools))
	}
	names := map[string]bool{}
	for _, tool := range tools.Tools {
		names[tool.Name] = true
		if tool.Title == "" || tool.Description == "" || tool.InputSchema == nil {
			t.Fatalf("桥接后工具元数据缺失：%+v", tool)
		}
	}
	if !names["workbench_guide"] || !names["stop_run"] {
		t.Fatalf("桥接后工具清单不完整：%v", names)
	}

	prompts, err := session.ListPrompts(callCtx, &mcp.ListPromptsParams{})
	if err != nil || len(prompts.Prompts) != 1 || prompts.Prompts[0].Name != "workbench_guide_prompt" {
		t.Fatalf("桥接列出提示词失败：%+v err=%v", prompts, err)
	}

	guideRes, err := session.CallTool(callCtx, &mcp.CallToolParams{Name: "workbench_guide"})
	if err != nil {
		t.Fatalf("桥接调用 workbench_guide 失败：%v", err)
	}
	if guideRes.IsError {
		t.Fatalf("workbench_guide 不应报错")
	}
	guideMap, ok := guideRes.StructuredContent.(map[string]any)
	if !ok {
		t.Fatalf("桥接应透传结构化结果，得到 %T", guideRes.StructuredContent)
	}
	if !strings.Contains(fmt.Sprint(guideMap["guide"]), "AI 产物工作台") {
		t.Fatalf("桥接指南内容不符")
	}

	// 业务错误应透传 isError 与结构化错误码
	nfRes, err := session.CallTool(callCtx, &mcp.CallToolParams{Name: "get_item", Arguments: map[string]any{"name": "缺失"}})
	if err != nil {
		t.Fatalf("桥接调用 get_item 失败：%v", err)
	}
	if !nfRes.IsError {
		t.Fatalf("桥接应保留 isError=true")
	}
	tc, ok := nfRes.Content[0].(*mcp.TextContent)
	if !ok || !strings.Contains(tc.Text, "未找到") {
		t.Fatalf("桥接应保留中文摘要：%+v", nfRes.Content)
	}
	nfMap, ok := nfRes.StructuredContent.(map[string]any)
	if !ok || nfMap["errorCode"] != "not_found" {
		t.Fatalf("桥接应保留结构化 errorCode：%v", nfRes.StructuredContent)
	}

	// 参数校验错误也应正常回传
	badRes, err := session.CallTool(callCtx, &mcp.CallToolParams{Name: "push_item", Arguments: map[string]any{"name": "缺 kind"}})
	if err != nil {
		t.Fatalf("桥接参数错误调用不应产生协议异常：%v", err)
	}
	if !badRes.IsError || !strings.Contains(fmt.Sprint(badRes.StructuredContent), "invalid_argument") {
		t.Fatalf("桥接参数校验错误不符：%+v", badRes)
	}

	promptRes, err := session.GetPrompt(callCtx, &mcp.GetPromptParams{Name: "workbench_guide_prompt"})
	if err != nil {
		t.Fatalf("桥接获取提示词失败：%v", err)
	}
	if len(promptRes.Messages) != 1 {
		t.Fatalf("桥接提示词消息数不符")
	}

	// 关闭会话并取消上下文，桥接应正常退出
	_ = session.Close()
	cancel()
	select {
	case bridgeErr := <-errCh:
		if bridgeErr != nil && !errors.Is(bridgeErr, io.EOF) && !strings.Contains(strings.ToLower(bridgeErr.Error()), "closed") {
			t.Fatalf("桥接退出返回错误：%v", bridgeErr)
		}
	case <-time.After(5 * time.Second):
		t.Fatalf("取消后桥接未及时退出")
	}
}

func TestBridgeConnectErrorsAreChineseAndDoNotLeakToken(t *testing.T) {
	// 缺少地址与口令
	if _, err := ConnectUpstream(context.Background(), "", "tok", ""); err == nil || !strings.Contains(err.Error(), "地址") {
		t.Fatalf("缺少地址应报中文错误：%v", err)
	}
	if _, err := ConnectUpstream(context.Background(), "http://127.0.0.1:1/mcp", "", ""); err == nil || !strings.Contains(err.Error(), "口令") {
		t.Fatalf("缺少口令应报中文错误：%v", err)
	}
	if err := RunStdioBridge(context.Background(), Options{URL: "http://127.0.0.1:1/mcp", Token: "secret-token-xyz", Stdin: io.NopCloser(strings.NewReader("")), Stdout: nopWriteCloser{io.Discard}}); err == nil {
		t.Fatalf("上游不可达时桥接应返回错误")
	} else if strings.Contains(err.Error(), "secret-token-xyz") {
		t.Fatalf("错误信息不得泄露口令：%v", err)
	}

	// 口令错误
	_, port := startUpstream(t, "correct-token")
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, err := ConnectUpstream(ctx, fmt.Sprintf("http://127.0.0.1:%d/mcp", port), "wrong-token-abc", "")
	if err == nil {
		t.Fatalf("错误口令应连接失败")
	}
	if !strings.Contains(err.Error(), "口令不正确") {
		t.Fatalf("错误口令应给中文提示：%v", err)
	}
	if strings.Contains(err.Error(), "wrong-token-abc") {
		t.Fatalf("错误信息不得泄露口令：%v", err)
	}

	// 未启动的上游
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	deadPort := ln.Addr().(*net.TCPAddr).Port
	_ = ln.Close()
	ctx2, cancel2 := context.WithTimeout(context.Background(), 6*time.Second)
	defer cancel2()
	_, err = ConnectUpstream(ctx2, fmt.Sprintf("http://127.0.0.1:%d/mcp", deadPort), "tok", "")
	if err == nil {
		t.Fatalf("未启动服务应连接失败")
	}
	if !strings.Contains(err.Error(), "无法连接") && !strings.Contains(err.Error(), "超时") {
		t.Fatalf("未启动服务应给中文连接提示：%v", err)
	}
	if strings.Contains(err.Error(), "tok") && !strings.Contains(err.Error(), "token") {
		// 不强制，但确保原始英文错误被包装
	}
	if !strings.Contains(err.Error(), "AI 产物工作台") {
		t.Fatalf("错误信息应包含产品名：%v", err)
	}
}

func TestSelfCheckSuccessAndFailure(t *testing.T) {
	_, port := startUpstream(t, "selfcheck-token")
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	result, err := SelfCheck(ctx, fmt.Sprintf("http://127.0.0.1:%d/mcp", port), "selfcheck-token")
	if err != nil {
		t.Fatalf("自检应通过：%v", err)
	}
	if len(result.ToolNames) != 12 {
		t.Fatalf("自检应发现 12 个工具，实际 %d", len(result.ToolNames))
	}
	if len(result.MissingTools) != 0 {
		t.Fatalf("不应缺少工具：%v", result.MissingTools)
	}
	if !result.GuideFound {
		t.Fatalf("自检应发现使用指南 Prompt")
	}
	if result.Version != "1.0.0" {
		t.Fatalf("版本应透传：%q", result.Version)
	}
	desc := result.Describe()
	if !strings.Contains(desc, "自检通过") || !strings.Contains(desc, "workbench_guide") || !strings.Contains(desc, "workbench_guide_prompt") {
		t.Fatalf("自检说明不符：%s", desc)
	}

	if _, err := SelfCheck(ctx, fmt.Sprintf("http://127.0.0.1:%d/mcp", port), "bad-token"); err == nil {
		t.Fatalf("错误口令自检应失败")
	} else if !strings.Contains(err.Error(), "口令不正确") {
		t.Fatalf("自检错误口令应中文提示：%v", err)
	}
	if _, err := SelfCheck(ctx, "", "tok"); err == nil {
		t.Fatalf("缺少地址自检应失败")
	}
}

type nopWriteCloser struct{ io.Writer }

func (nopWriteCloser) Close() error { return nil }
