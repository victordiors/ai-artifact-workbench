package mcpserver

import (
	"bufio"
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"ai-artifact-workbench/internal/logging"
)

const (
	maxRequestBodyBytes  = 4 << 20
	maxRequestDrainBytes = 8 << 20
)

// PortInUseError 表示目标端口已被占用。
type PortInUseError struct {
	Port int
}

func (e *PortInUseError) Error() string {
	return fmt.Sprintf("端口 %d 已被其他程序占用，可改用空闲端口。", e.Port)
}

// HTTPServer 是本机 127.0.0.1 Streamable HTTP MCP 服务，带 Bearer 鉴权与 Host/Origin 校验。
type HTTPServer struct {
	backend Backend
	logger  *logging.Logger

	tokenMu sync.RWMutex
	token   string

	mu         sync.Mutex
	mcpServer  *mcp.Server
	mcpHandler *mcp.StreamableHTTPHandler
	httpServer *http.Server
	listener   net.Listener
	port       int
	running    bool

	rootHandler http.Handler
}

// NewHTTPServer 创建本机 MCP HTTP 服务（尚未开始监听）。
func NewHTTPServer(backend Backend, logger *logging.Logger, token string) *HTTPServer {
	if logger == nil {
		logger = logging.Discard()
	}
	hs := &HTTPServer{backend: backend, logger: logger, token: token}
	hs.mcpServer = BuildServer(backend)
	hs.mcpHandler = hs.newStreamableHandler()
	hs.rootHandler = hs.buildRootHandler()
	return hs
}

func (hs *HTTPServer) newStreamableHandler() *mcp.StreamableHTTPHandler {
	return mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server {
		hs.mu.Lock()
		defer hs.mu.Unlock()
		return hs.mcpServer
	}, &mcp.StreamableHTTPOptions{
		SessionTimeout: 30 * time.Minute,
	})
}

// SetToken 更新访问口令；下一次请求立即生效。
func (hs *HTTPServer) SetToken(token string) {
	hs.tokenMu.Lock()
	hs.token = token
	hs.tokenMu.Unlock()
}

// Token 返回当前访问口令。
func (hs *HTTPServer) Token() string {
	hs.tokenMu.RLock()
	defer hs.tokenMu.RUnlock()
	return hs.token
}

// RefreshInstructions 在附加约定更新后重建 MCP Server，新会话将拿到最新说明。
func (hs *HTTPServer) RefreshInstructions() {
	hs.mu.Lock()
	hs.mcpServer = BuildServer(hs.backend)
	hs.mu.Unlock()
}

// Port 返回当前监听端口（未启动时为 0）。
func (hs *HTTPServer) Port() int {
	hs.mu.Lock()
	defer hs.mu.Unlock()
	return hs.port
}

// Running 返回当前是否正在监听。
func (hs *HTTPServer) Running() bool {
	hs.mu.Lock()
	defer hs.mu.Unlock()
	return hs.running
}

// StartOnPort 在 127.0.0.1 的指定端口开始监听；port 为 0 时由系统分配空闲端口。
// 若已在其他端口运行，会先绑定新端口成功后再关闭旧监听；绑定失败时保留原监听。
func (hs *HTTPServer) StartOnPort(port int) (int, error) {
	hs.mu.Lock()
	defer hs.mu.Unlock()
	if hs.running && hs.port == port && port != 0 {
		return hs.port, nil
	}
	if port < 0 || port > 65535 {
		return 0, fmt.Errorf("端口号 %d 不合法，请填写 1 到 65535 之间的整数。", port)
	}
	ln, err := net.Listen("tcp4", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		return 0, &PortInUseError{Port: port}
	}
	actualPort := port
	if port == 0 {
		if tcpAddr, ok := ln.Addr().(*net.TCPAddr); ok {
			actualPort = tcpAddr.Port
		}
	}
	oldServer := hs.httpServer
	hs.port = actualPort
	hs.running = true
	// 新会话使用新的 handler，旧会话随旧 HTTP 服务关闭而释放。
	hs.mcpServer = BuildServer(hs.backend)
	hs.mcpHandler = hs.newStreamableHandler()
	srv := &http.Server{
		Handler:           hs.rootHandler,
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
	}
	hs.httpServer = srv
	hs.listener = ln
	go func() {
		err := srv.Serve(ln)
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			hs.logger.Warn("MCP HTTP 服务异常停止：%v", err)
		}
	}()
	if oldServer != nil {
		go func() { _ = oldServer.Close() }()
	}
	hs.logger.Info("MCP HTTP 服务已监听 127.0.0.1:%d（路径 /mcp）", actualPort)
	return actualPort, nil
}

// Stop 关闭监听并释放所有会话。
func (hs *HTTPServer) Stop() error {
	hs.mu.Lock()
	srv := hs.httpServer
	wasRunning := hs.running
	hs.httpServer = nil
	hs.listener = nil
	hs.running = false
	hs.mcpHandler = hs.newStreamableHandler()
	hs.mu.Unlock()
	if srv != nil {
		if err := srv.Close(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			return err
		}
	}
	if wasRunning {
		hs.logger.Info("MCP HTTP 服务已停止")
	}
	return nil
}

func (hs *HTTPServer) currentPort() int {
	hs.mu.Lock()
	defer hs.mu.Unlock()
	return hs.port
}

func (hs *HTTPServer) validHost(r *http.Request) bool {
	host := strings.ToLower(strings.TrimSpace(r.Host))
	port := hs.currentPort()
	expected := strconv.Itoa(port)
	if host == "127.0.0.1:"+expected || host == "localhost:"+expected {
		return true
	}
	return false
}

func (hs *HTTPServer) validOrigin(r *http.Request) bool {
	origin := strings.TrimSpace(r.Header.Get("Origin"))
	if origin == "" {
		return true
	}
	parsed, err := url.Parse(origin)
	if err != nil || parsed.Scheme != "http" {
		return false
	}
	host := strings.ToLower(parsed.Host)
	port := strconv.Itoa(hs.currentPort())
	return host == "127.0.0.1:"+port || host == "localhost:"+port
}

func (hs *HTTPServer) authorized(r *http.Request) bool {
	header := r.Header.Get("Authorization")
	if len(header) < len("Bearer ") {
		return false
	}
	if !strings.EqualFold(header[:len("Bearer ")], "Bearer ") {
		return false
	}
	provided := strings.TrimSpace(header[len("Bearer "):])
	expected := hs.Token()
	if expected == "" || provided == "" {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(provided), []byte(expected)) == 1
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (s *statusRecorder) WriteHeader(code int) {
	s.status = code
	s.ResponseWriter.WriteHeader(code)
}

func (s *statusRecorder) Flush() {
	if flusher, ok := s.ResponseWriter.(http.Flusher); ok {
		flusher.Flush()
	}
}

func (s *statusRecorder) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	if hijacker, ok := s.ResponseWriter.(http.Hijacker); ok {
		return hijacker.Hijack()
	}
	return nil, nil, fmt.Errorf("底层连接不支持 Hijack")
}

func (s *statusRecorder) Unwrap() http.ResponseWriter { return s.ResponseWriter }

func (hs *HTTPServer) buildRootHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		recorder := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		defer func() {
			hs.logger.Info("MCP HTTP %s %s -> %d (%s)", r.Method, r.URL.Path, recorder.status, time.Since(start).Round(time.Millisecond))
		}()
		if !hs.validHost(r) {
			http.Error(recorder, "请求 Host 不被允许，仅接受 127.0.0.1 或 localhost 的本机访问。", http.StatusForbidden)
			return
		}
		if !hs.validOrigin(r) {
			http.Error(recorder, "请求来源不被允许，已拒绝跨站访问本机 MCP 服务。", http.StatusForbidden)
			return
		}
		if !hs.authorized(r) {
			recorder.Header().Set("WWW-Authenticate", `Bearer realm="ai-artifact-workbench"`)
			http.Error(recorder, "未授权：缺少或错误的本机访问口令。", http.StatusUnauthorized)
			return
		}
		if r.ContentLength > maxRequestBodyBytes {
			// 先有限度地读取并丢弃请求体，避免客户端仍在上传时连接被重置而收不到中文错误响应。
			if r.ContentLength <= maxRequestDrainBytes {
				_, _ = io.CopyN(io.Discard, r.Body, r.ContentLength)
			}
			http.Error(recorder, "请求体超过 4 兆字节限制，已拒绝。", http.StatusRequestEntityTooLarge)
			return
		}
		r.Body = http.MaxBytesReader(recorder, r.Body, maxRequestBodyBytes)
		switch r.URL.Path {
		case "/healthz":
			hs.handleHealthz(recorder, r)
		case "/mcp":
			hs.mu.Lock()
			handler := hs.mcpHandler
			hs.mu.Unlock()
			if handler == nil {
				http.Error(recorder, "MCP 服务尚未就绪。", http.StatusServiceUnavailable)
				return
			}
			handler.ServeHTTP(recorder, r)
		default:
			http.NotFound(recorder, r)
		}
	})
}

func (hs *HTTPServer) handleHealthz(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodPost {
		http.Error(w, "仅支持 GET 或 POST。", http.StatusMethodNotAllowed)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	payload := map[string]any{"ok": true, "version": MCPVersion, "mcpEnabled": hs.Running()}
	_ = json.NewEncoder(w).Encode(payload)
}

// Addr 返回当前监听地址。
func (hs *HTTPServer) Addr() string {
	port := hs.Port()
	if port == 0 {
		return ""
	}
	return fmt.Sprintf("127.0.0.1:%d", port)
}

// ensure context import used in future expansion
var _ = context.Background
