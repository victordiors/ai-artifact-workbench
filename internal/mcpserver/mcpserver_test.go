package mcpserver

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"ai-artifact-workbench/internal/logging"
)

type fakeBackend struct {
	mu           sync.Mutex
	promptExtra  string
	lastClient   string
	lastCreate   CreateDirectoryIn
	lastUpdate   UpdateItemIn
	lastPush     PushItemIn
	guideErr     error
	listItemsErr error
	language     string
}

func (f *fakeBackend) GuideSnapshot() (GuideSnapshot, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.guideErr != nil {
		return GuideSnapshot{}, f.guideErr
	}
	return GuideSnapshot{
		PromptExtra: f.promptExtra,
		Directories: []GuideDirectory{{ID: "f1", Path: "电商项目", Name: "电商项目", ItemCount: 1}},
		Items: []GuideItem{{
			ID: "i1", NumericID: 101, Name: "本地启动", Kind: "command", Subtype: "shell",
			FolderPath: "电商项目", Description: "启动开发服务器", Tags: []string{"常用"}, Exists: true,
		}},
	}, nil
}

func (f *fakeBackend) ListDirectoriesForMcp(in ListDirectoriesIn) (ListDirectoriesOut, error) {
	count := 1
	return ListDirectoriesOut{
		ToolMeta: ToolMeta{Summary: "共 1 个目录。"},
		Directories: []DirectoryItem{{
			ID: "f1", ParentID: nil, Path: "电商项目", Name: "电商项目", ItemCount: &count, SortOrder: 1,
		}},
	}, nil
}

func (f *fakeBackend) CreateDirectoryForMcp(in CreateDirectoryIn, clientKey string) (CreateDirectoryOut, error) {
	f.mu.Lock()
	f.lastClient = clientKey
	f.lastCreate = in
	f.mu.Unlock()
	return CreateDirectoryOut{
		ToolMeta: ToolMeta{Summary: "已创建目录。"},
		DirectoryID: "f2", Path: in.Path, CreatedIDs: []string{"f2"}, Warnings: []string{},
	}, nil
}

func (f *fakeBackend) ListItemsForMcp(in ListItemsIn) (ListItemsOut, error) {
	f.mu.Lock()
	err := f.listItemsErr
	f.mu.Unlock()
	if err != nil {
		return ListItemsOut{}, err
	}
	return ListItemsOut{ToolMeta: ToolMeta{Summary: "共 1 条。"}, Items: []ListItemOut{{ID: "i1", Name: "本地启动", Kind: "command"}}, Total: 1}, nil
}

func (f *fakeBackend) GetItemForMcp(in GetItemIn) (GetItemOut, error) {
	if in.ID == "ambiguous" || in.Name == "同名" {
		out := GetItemOut{
			ToolMeta: ToolMeta{Summary: "找到多个同名产物，请确认要操作哪一个。", IsError: true},
			ErrorFields: ErrorFields{
				ErrorCode: "ambiguous", Message: "找到多个同名产物",
				NextStep: "请把 id 传给后续工具",
				Candidates: []ItemCandidate{
					{ID: "i1", Name: "同名", FolderPath: "电商项目"},
					{ID: "i2", Name: "同名", FolderPath: "内容运营"},
				},
			},
		}
		return out, nil
	}
	id := in.ID
	if id == "" {
		id = "i1"
	}
	folder := "f1"
	return GetItemOut{
		ToolMeta: ToolMeta{Summary: "已返回产物详情（敏感环境变量已脱敏）。"},
		Item: &ItemDetailOut{
			ID: id, Name: "本地启动", Kind: "command", Subtype: "shell", Command: "npm run dev",
			FolderID: &folder, FolderPath: "电商项目", Env: map[string]string{"API_TOKEN": "••••••"},
			Tags: []string{}, SourceClient: "trae", UpdatedAt: 1,
		},
	}, nil
}

func (f *fakeBackend) PushItemForMcp(in PushItemIn, clientKey string) (PushItemOut, error) {
	f.mu.Lock()
	f.lastPush = in
	f.lastClient = clientKey
	f.mu.Unlock()
	return PushItemOut{ToolMeta: ToolMeta{Summary: "已创建产物。"}, ItemID: "i9", Name: in.Name, Action: "created", Warnings: []string{}}, nil
}

func (f *fakeBackend) UpdateItemForMcp(in UpdateItemIn, clientKey string) (UpdateItemOut, error) {
	f.mu.Lock()
	f.lastUpdate = in
	f.lastClient = clientKey
	f.mu.Unlock()
	return UpdateItemOut{ToolMeta: ToolMeta{Summary: "已更新产物资料。"}, ItemID: in.ID, UpdatedFields: []string{"name"}, Warnings: []string{}}, nil
}

func (f *fakeBackend) MoveToTrashForMcp(in MoveToTrashIn, clientKey string) (MoveToTrashOut, error) {
	return MoveToTrashOut{ToolMeta: ToolMeta{Summary: "已移入回收站。"}, DeletionBatchID: "b1", TrashedItemCount: 1}, nil
}

func (f *fakeBackend) RestoreFromTrashForMcp(in RestoreFromTrashIn, clientKey string) (RestoreFromTrashOut, error) {
	return RestoreFromTrashOut{ToolMeta: ToolMeta{Summary: "已恢复。"}, RestoredItemCount: 1, Warnings: []string{}}, nil
}

func (f *fakeBackend) LaunchItemForMcp(in LaunchItemIn, clientKey string) (LaunchItemOut, error) {
	return LaunchItemOut{ToolMeta: ToolMeta{Summary: "已启动。"}, ItemID: "i1", RunID: "r1", Mode: "in_app", Status: "running"}, nil
}

func (f *fakeBackend) GetRunStatusForMcp(in GetRunStatusIn) (GetRunStatusOut, error) {
	return GetRunStatusOut{ToolMeta: ToolMeta{Summary: "运行中。"}, RunID: "r1", Status: "running", OutputAvailable: true, TailOutput: []string{"ok"}}, nil
}

func (f *fakeBackend) StopRunForMcp(in StopRunIn, clientKey string) (StopRunOut, error) {
	return StopRunOut{ToolMeta: ToolMeta{Summary: "已停止。"}, StoppedCount: 1, Results: []StopRunResult{{RunID: "r1", Stopped: true, Message: "已停止"}}}, nil
}

func (f *fakeBackend) PromptExtra() string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.promptExtra
}

func (f *fakeBackend) Language() string {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.language == "" {
		return "zh"
	}
	return f.language
}

type tokenTransport struct {
	base  http.RoundTripper
	token string
}

func (t tokenTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	clone := req.Clone(req.Context())
	if t.token != "" {
		clone.Header.Set("Authorization", "Bearer "+t.token)
	}
	return t.base.RoundTrip(clone)
}

func testHTTPClient(token string) *http.Client {
	return &http.Client{
		Transport: tokenTransport{base: &http.Transport{Proxy: nil, DisableKeepAlives: true}, token: token},
		Timeout:   10 * time.Second,
	}
}

func startTestServer(t *testing.T, backend Backend, token string) (*HTTPServer, int) {
	t.Helper()
	hs := NewHTTPServer(backend, logging.Discard(), token)
	port, err := hs.StartOnPort(0)
	if err != nil {
		t.Fatalf("启动测试 MCP 服务失败：%v", err)
	}
	t.Cleanup(func() { _ = hs.Stop() })
	return hs, port
}

func connectTestClient(t *testing.T, port int, token, clientName string) *mcp.ClientSession {
	t.Helper()
	client := mcp.NewClient(&mcp.Implementation{Name: clientName, Version: "1.0.0"}, nil)
	transport := &mcp.StreamableClientTransport{
		Endpoint:   fmt.Sprintf("http://127.0.0.1:%d/mcp", port),
		HTTPClient: testHTTPClient(token),
		MaxRetries: -1,
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	session, err := client.Connect(ctx, transport, nil)
	if err != nil {
		t.Fatalf("连接测试 MCP 服务失败：%v", err)
	}
	t.Cleanup(func() { _ = session.Close() })
	return session
}

func textOf(t *testing.T, res *mcp.CallToolResult) string {
	t.Helper()
	if res == nil || len(res.Content) == 0 {
		t.Fatalf("工具结果缺少文本内容")
	}
	tc, ok := res.Content[0].(*mcp.TextContent)
	if !ok {
		t.Fatalf("工具结果内容类型不符：%T", res.Content[0])
	}
	return tc.Text
}

func structuredMap(t *testing.T, res *mcp.CallToolResult) map[string]any {
	t.Helper()
	m, ok := res.StructuredContent.(map[string]any)
	if !ok {
		t.Fatalf("结构化结果类型不符：%T (%v)", res.StructuredContent, res.StructuredContent)
	}
	return m
}

func TestHTTPServerAuthHostOriginAndHealthz(t *testing.T) {
	_, port := startTestServer(t, &fakeBackend{}, "secret-token")
	base := fmt.Sprintf("http://127.0.0.1:%d", port)

	do := func(method, path string, token string, mutate func(*http.Request)) (int, string) {
		req, err := http.NewRequest(method, base+path, nil)
		if err != nil {
			t.Fatal(err)
		}
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		if mutate != nil {
			mutate(req)
		}
		resp, err := testHTTPClient("").Do(req)
		if err != nil {
			t.Fatalf("%s %s 请求失败：%v", method, path, err)
		}
		defer resp.Body.Close()
		body, _ := io.ReadAll(resp.Body)
		return resp.StatusCode, string(body)
	}

	if code, _ := do("GET", "/healthz", "", nil); code != http.StatusUnauthorized {
		t.Fatalf("无口令访问 /healthz 应 401，得到 %d", code)
	}
	if code, _ := do("GET", "/healthz", "wrong", nil); code != http.StatusUnauthorized {
		t.Fatalf("错误口令应 401，得到 %d", code)
	}
	if code, body := do("GET", "/healthz", "secret-token", nil); code != http.StatusOK || !strings.Contains(body, `"ok":true`) || !strings.Contains(body, `"version":"1.0.0"`) {
		t.Fatalf("正确口令访问 /healthz 应 200 且返回健康 JSON，得到 %d %s", code, body)
	}
	if code, body := do("GET", "/healthz", "secret-token", func(r *http.Request) { r.Host = "evil.example:80" }); code != http.StatusForbidden {
		t.Fatalf("非法 Host 应 403，得到 %d %s", code, body)
	}
	if code, body := do("GET", "/healthz", "secret-token", func(r *http.Request) { r.Host = fmt.Sprintf("localhost:%d", port) }); code != http.StatusOK {
		t.Fatalf("localhost Host 应允许，得到 %d %s", code, body)
	}
	if code, _ := do("GET", "/healthz", "secret-token", func(r *http.Request) { r.Header.Set("Origin", "http://evil.example") }); code != http.StatusForbidden {
		t.Fatalf("跨站 Origin 应 403")
	}
	if code, _ := do("GET", "/healthz", "secret-token", func(r *http.Request) { r.Header.Set("Origin", fmt.Sprintf("http://127.0.0.1:%d", port)) }); code != http.StatusOK {
		t.Fatalf("同源 Origin 应允许")
	}
	if code, _ := do("GET", "/healthz", "secret-token", func(r *http.Request) { r.Header.Set("Origin", fmt.Sprintf("http://localhost:%d", port)) }); code != http.StatusOK {
		t.Fatalf("localhost 同源 Origin 应允许")
	}
	if code, _ := do("GET", "/nope", "secret-token", nil); code != http.StatusNotFound {
		t.Fatalf("未知路径应 404，得到 %d", code)
	}
	if code, _ := do("POST", "/healthz", "secret-token", nil); code != http.StatusOK {
		t.Fatalf("POST /healthz 应允许，得到 %d", code)
	}
	if code, _ := do("DELETE", "/healthz", "secret-token", nil); code != http.StatusMethodNotAllowed {
		t.Fatalf("DELETE /healthz 应 405，得到 %d", code)
	}
}

func TestMCPHTTPToolsPromptAndArguments(t *testing.T) {
	fake := &fakeBackend{promptExtra: "自定义约定：推送前先说一声。"}
	_, port := startTestServer(t, fake, "secret-token")
	session := connectTestClient(t, port, "secret-token", "Trae IDE")

	init := session.InitializeResult()
	if init == nil {
		t.Fatalf("缺少初始化结果")
	}
	if init.ServerInfo == nil || init.ServerInfo.Name != "ai-artifact-workbench" || init.ServerInfo.Version != "1.0.0" {
		t.Fatalf("服务器信息不符：%+v", init.ServerInfo)
	}
	for _, want := range []string{"AI 产物工作台", "自定义约定：推送前先说一声。", "push_item", "move_to_trash"} {
		if !strings.Contains(init.Instructions, want) {
			t.Fatalf("初始化说明缺少 %q", want)
		}
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	toolsRes, err := session.ListTools(ctx, &mcp.ListToolsParams{})
	if err != nil {
		t.Fatalf("列出工具失败：%v", err)
	}
	if len(toolsRes.Tools) != 12 {
		t.Fatalf("应暴露 12 个工具，实际 %d：%v", len(toolsRes.Tools), toolNames(toolsRes.Tools))
	}
	gotNames := map[string]bool{}
	for _, tool := range toolsRes.Tools {
		gotNames[tool.Name] = true
		if tool.Title == "" {
			t.Fatalf("工具 %s 缺少中文标题", tool.Name)
		}
		if len(tool.Description) < 10 {
			t.Fatalf("工具 %s 缺少中文说明", tool.Name)
		}
		if tool.InputSchema == nil {
			t.Fatalf("工具 %s 缺少输入结构", tool.Name)
		}
		if strings.Contains(tool.Description, "参数错误") {
			t.Fatalf("工具 %s 描述异常", tool.Name)
		}
	}
	for _, want := range ExpectedToolNamesForTest() {
		if !gotNames[want] {
			t.Fatalf("缺少工具 %s，实际：%v", want, toolNames(toolsRes.Tools))
		}
	}

	promptsRes, err := session.ListPrompts(ctx, &mcp.ListPromptsParams{})
	if err != nil {
		t.Fatalf("列出提示词失败：%v", err)
	}
	if len(promptsRes.Prompts) != 1 || promptsRes.Prompts[0].Name != "workbench_guide_prompt" {
		t.Fatalf("提示词列表不符：%+v", promptsRes.Prompts)
	}

	// workbench_guide
	guideRes, err := session.CallTool(ctx, &mcp.CallToolParams{Name: "workbench_guide", Arguments: map[string]any{"includeTree": false}})
	if err != nil {
		t.Fatalf("调用 workbench_guide 失败：%v", err)
	}
	if guideRes.IsError {
		t.Fatalf("workbench_guide 不应报错：%s", textOf(t, guideRes))
	}
	guideMap := structuredMap(t, guideRes)
	if g, _ := guideMap["guide"].(string); !strings.Contains(g, "AI 产物工作台") {
		t.Fatalf("指南内容不符：%v", guideMap["guide"])
	}
	if guideMap["mcpVersion"] != "1.0.0" {
		t.Fatalf("指南版本不符：%v", guideMap["mcpVersion"])
	}
	if s := textOf(t, guideRes); !strings.Contains(s, "使用指南") {
		t.Fatalf("指南摘要应包含中文说明：%s", s)
	}

	// GetPrompt
	promptRes, err := session.GetPrompt(ctx, &mcp.GetPromptParams{Name: "workbench_guide_prompt"})
	if err != nil {
		t.Fatalf("获取提示词失败：%v", err)
	}
	if len(promptRes.Messages) != 1 {
		t.Fatalf("提示词应含 1 条消息")
	}
	tc, ok := promptRes.Messages[0].Content.(*mcp.TextContent)
	if !ok || !strings.Contains(tc.Text, "AI 产物工作台") || !strings.Contains(tc.Text, "电商项目") {
		t.Fatalf("提示词内容不符：%+v", promptRes.Messages[0].Content)
	}

	// list_directories
	listRes, err := session.CallTool(ctx, &mcp.CallToolParams{Name: "list_directories", Arguments: map[string]any{}})
	if err != nil {
		t.Fatal(err)
	}
	if listRes.IsError {
		t.Fatalf("list_directories 不应报错：%s", textOf(t, listRes))
	}
	if s := textOf(t, listRes); s != "共 1 个目录。" {
		t.Fatalf("工具文本摘要应使用业务摘要，得到 %q", s)
	}
	dirs, ok := structuredMap(t, listRes)["directories"].([]any)
	if !ok || len(dirs) != 1 {
		t.Fatalf("目录结构不符：%v", listRes.StructuredContent)
	}

	// ambiguous error
	ambRes, err := session.CallTool(ctx, &mcp.CallToolParams{Name: "get_item", Arguments: map[string]any{"name": "同名"}})
	if err != nil {
		t.Fatal(err)
	}
	if !ambRes.IsError {
		t.Fatalf("同名歧义应返回 isError=true")
	}
	if !strings.Contains(textOf(t, ambRes), "多个同名") {
		t.Fatalf("歧义摘要不符：%s", textOf(t, ambRes))
	}
	ambMap := structuredMap(t, ambRes)
	if ambMap["errorCode"] != "ambiguous" {
		t.Fatalf("应保留结构化 errorCode：%v", ambMap)
	}
	cands, _ := ambMap["candidates"].([]any)
	if len(cands) != 2 {
		t.Fatalf("候选列表不符：%v", ambMap["candidates"])
	}

	// clientKey from InitializeParams
	if _, err := session.CallTool(ctx, &mcp.CallToolParams{Name: "create_directory", Arguments: map[string]any{"path": "电商项目/脚本"}}); err != nil {
		t.Fatal(err)
	}
	fake.mu.Lock()
	if fake.lastClient != "trae" {
		t.Fatalf("Trae IDE 客户端来源应识别为 trae，得到 %q", fake.lastClient)
	}
	if fake.lastCreate.Path != "电商项目/脚本" {
		t.Fatalf("create_directory 参数未传入：%+v", fake.lastCreate)
	}
	fake.mu.Unlock()

	codexSession := connectTestClient(t, port, "secret-token", "codex-cli")
	if _, err := codexSession.CallTool(ctx, &mcp.CallToolParams{Name: "push_item", Arguments: map[string]any{"kind": "command", "command": "echo hi"}}); err != nil {
		t.Fatal(err)
	}
	fake.mu.Lock()
	if fake.lastClient != "codex" {
		t.Fatalf("codex-cli 来源应识别为 codex，得到 %q", fake.lastClient)
	}
	fake.mu.Unlock()

	otherSession := connectTestClient(t, port, "secret-token", "Unknown Assistant")
	if _, err := otherSession.CallTool(ctx, &mcp.CallToolParams{Name: "push_item", Arguments: map[string]any{"kind": "command", "command": "echo hi"}}); err != nil {
		t.Fatal(err)
	}
	fake.mu.Lock()
	if fake.lastClient != "other_ai" {
		t.Fatalf("未知客户端应归 other_ai，得到 %q", fake.lastClient)
	}
	fake.mu.Unlock()

	// update_item 显式 null/空对象/未传区分
	if _, err := session.CallTool(ctx, &mcp.CallToolParams{Name: "update_item", Arguments: map[string]any{
		"id": "i1", "name": "新名称", "env": nil, "folderPath": nil,
	}}); err != nil {
		t.Fatal(err)
	}
	fake.mu.Lock()
	upd := fake.lastUpdate
	fake.mu.Unlock()
	if upd.Name == nil || *upd.Name != "新名称" {
		t.Fatalf("name 参数未解析：%+v", upd.Name)
	}
	if provided, val := upd.EnvIntent(); !provided || len(val) != 0 {
		t.Fatalf("env=null 应视为清空，provided=%v val=%v", provided, val)
	}
	if provided, explicitNull, val := upd.FolderPathIntent(); !provided || !explicitNull || val != "" {
		t.Fatalf("folderPath=null 应视为显式置空，provided=%v null=%v val=%q", provided, explicitNull, val)
	}
	if provided, _, _ := upd.FolderIntent(); provided {
		t.Fatalf("未传 folderId 不应视为提供")
	}

	if _, err := session.CallTool(ctx, &mcp.CallToolParams{Name: "update_item", Arguments: map[string]any{"id": "i1"}}); err != nil {
		t.Fatal(err)
	}
	fake.mu.Lock()
	upd = fake.lastUpdate
	fake.mu.Unlock()
	if provided, _ := upd.EnvIntent(); provided {
		t.Fatalf("未传 env 应保持原值")
	}
	if provided, _, _ := upd.FolderPathIntent(); provided {
		t.Fatalf("未传 folderPath 应保持原值")
	}
	if upd.Name != nil {
		t.Fatalf("未传 name 应为 nil")
	}

	if _, err := session.CallTool(ctx, &mcp.CallToolParams{Name: "update_item", Arguments: map[string]any{
		"id": "i1", "env": map[string]any{}, "folderId": "", "tags": []any{},
	}}); err != nil {
		t.Fatal(err)
	}
	fake.mu.Lock()
	upd = fake.lastUpdate
	fake.mu.Unlock()
	if provided, val := upd.EnvIntent(); !provided || len(val) != 0 {
		t.Fatalf("env={} 应视为清空")
	}
	if provided, explicitNull, val := upd.FolderIntent(); !provided || explicitNull || val != "" {
		t.Fatalf("folderId=\"\" 应视为置空而非 null，provided=%v null=%v val=%q", provided, explicitNull, val)
	}
	if upd.Tags == nil || len(*upd.Tags) != 0 {
		t.Fatalf("空标签数组应解析为空切片")
	}

	// 固定商业错误码与退出码结构解析（get_item 正常）
	getRes, err := session.CallTool(ctx, &mcp.CallToolParams{Name: "get_item", Arguments: map[string]any{"id": "i1"}})
	if err != nil {
		t.Fatal(err)
	}
	if getRes.IsError {
		t.Fatalf("get_item 正常路径不应报错")
	}
	itemMap, _ := structuredMap(t, getRes)["item"].(map[string]any)
	if itemMap["command"] != "npm run dev" {
		t.Fatalf("详情应包含 command 原文：%v", itemMap)
	}

	// 缺少必填 kind 应作为工具错误返回中文说明与 invalid_argument 结构化错误
	badRes, err := session.CallTool(ctx, &mcp.CallToolParams{Name: "push_item", Arguments: map[string]any{"name": "缺 kind"}})
	if err != nil {
		t.Fatalf("参数校验失败应作为工具结果返回而非协议错误：%v", err)
	}
	if !badRes.IsError {
		t.Fatalf("缺少必填 kind 应 isError=true")
	}
	if !strings.Contains(textOf(t, badRes), "kind") {
		t.Fatalf("校验错误应说明缺少 kind：%s", textOf(t, badRes))
	}
	badMap := structuredMap(t, badRes)
	if badMap["errorCode"] != "invalid_argument" {
		t.Fatalf("校验错误应带 invalid_argument：%v", badMap)
	}

	// 未知工具
	if _, err := session.CallTool(ctx, &mcp.CallToolParams{Name: "not_exists"}); err == nil {
		t.Fatalf("未知工具应返回错误")
	}
}

func TestMCPBackendErrorsAndEmptySummary(t *testing.T) {
	fake := &fakeBackend{listItemsErr: errors.New("数据库暂时不可用")}
	_, port := startTestServer(t, fake, "secret-token")
	session := connectTestClient(t, port, "secret-token", "Trae")
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	res, err := session.CallTool(ctx, &mcp.CallToolParams{Name: "list_items"})
	if err != nil {
		t.Fatalf("业务内部错误应转为工具错误而不是协议错误：%v", err)
	}
	if !res.IsError {
		t.Fatalf("内部错误应 isError=true")
	}
	if !strings.Contains(textOf(t, res), "数据库暂时不可用") {
		t.Fatalf("中文错误详情应透传：%s", textOf(t, res))
	}

	fake2 := &fakeBackend{listItemsErr: errors.New("pq: relation does not exist")}
	_, port2 := startTestServer(t, fake2, "secret-token")
	session2 := connectTestClient(t, port2, "secret-token", "Trae")
	res2, err := session2.CallTool(ctx, &mcp.CallToolParams{Name: "list_items"})
	if err != nil {
		t.Fatal(err)
	}
	if !res2.IsError || !strings.Contains(textOf(t, res2), "内部处理失败") {
		t.Fatalf("英文底层错误不应直接暴露，得到 %s", textOf(t, res2))
	}
	if strings.Contains(textOf(t, res2), "relation") {
		t.Fatalf("不应暴露底层英文错误：%s", textOf(t, res2))
	}
}

func TestMCPPortRebindAndStop(t *testing.T) {
	hs, p1 := startTestServer(t, &fakeBackend{}, "token-1")
	if hs.Port() != p1 || !hs.Running() || hs.Addr() != fmt.Sprintf("127.0.0.1:%d", p1) {
		t.Fatalf("服务状态不符：port=%d running=%v addr=%s", hs.Port(), hs.Running(), hs.Addr())
	}
	checkHealthz := func(port int, token string) int {
		req, _ := http.NewRequest("GET", fmt.Sprintf("http://127.0.0.1:%d/healthz", port), nil)
		req.Header.Set("Authorization", "Bearer "+token)
		client := &http.Client{Transport: &http.Transport{Proxy: nil, DisableKeepAlives: true}, Timeout: 2 * time.Second}
		resp, err := client.Do(req)
		if err != nil {
			return -1
		}
		defer resp.Body.Close()
		_, _ = io.ReadAll(resp.Body)
		return resp.StatusCode
	}
	if code := checkHealthz(p1, "token-1"); code != 200 {
		t.Fatalf("旧端口健康检查失败：%d", code)
	}

	busy, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	busyPort := busy.Addr().(*net.TCPAddr).Port
	defer busy.Close()
	if _, err := hs.StartOnPort(busyPort); err == nil {
		t.Fatalf("占用端口应启动失败")
	} else {
		var portErr *PortInUseError
		if !errors.As(err, &portErr) || portErr.Port != busyPort || !strings.Contains(err.Error(), "占用") {
			t.Fatalf("应返回中文端口占用错误：%v", err)
		}
	}
	if hs.Port() != p1 {
		t.Fatalf("绑定失败后应保留旧监听端口：%d", hs.Port())
	}
	if code := checkHealthz(p1, "token-1"); code != 200 {
		t.Fatalf("绑定失败后旧端口仍应可用：%d", code)
	}

	// 找一个空闲端口并换绑
	tmp, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	freePort := tmp.Addr().(*net.TCPAddr).Port
	_ = tmp.Close()
	newPort, err := hs.StartOnPort(freePort)
	if err != nil || newPort != freePort {
		t.Fatalf("换绑空闲端口失败：port=%d err=%v", newPort, err)
	}
	if code := checkHealthz(freePort, "token-1"); code != 200 {
		t.Fatalf("新端口应可用：%d", code)
	}
	deadline := time.Now().Add(2 * time.Second)
	for checkHealthz(p1, "token-1") != -1 && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if code := checkHealthz(p1, "token-1"); code != -1 {
		t.Fatalf("旧端口应已关闭，得到 %d", code)
	}

	if _, err := hs.StartOnPort(-1); err == nil {
		t.Fatalf("非法端口应报错")
	}
	if err := hs.Stop(); err != nil {
		t.Fatalf("停止失败：%v", err)
	}
	if hs.Running() {
		t.Fatalf("停止后 Running 应为 false")
	}
	if code := checkHealthz(freePort, "token-1"); code != -1 {
		t.Fatalf("停止后端口应关闭，得到 %d", code)
	}
	restartedPort, err := hs.StartOnPort(0)
	if err != nil || restartedPort == 0 {
		t.Fatalf("停止后可重新启动：port=%d err=%v", restartedPort, err)
	}
	if code := checkHealthz(restartedPort, "token-1"); code != 200 {
		t.Fatalf("重启后应可用：%d", code)
	}
}

func TestMCPTokenRotationAndInstructionRefresh(t *testing.T) {
	fake := &fakeBackend{promptExtra: "旧约定"}
	hs, port := startTestServer(t, fake, "token-old")
	sessionOld := connectTestClient(t, port, "token-old", "Trae")
	if !strings.Contains(sessionOld.InitializeResult().Instructions, "旧约定") {
		t.Fatalf("初始说明应包含旧约定")
	}

	hs.SetToken("token-new")
	// 旧口令应 401
	req, _ := http.NewRequest("GET", fmt.Sprintf("http://127.0.0.1:%d/healthz", port), nil)
	req.Header.Set("Authorization", "Bearer token-old")
	resp, err := testHTTPClient("").Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("轮换后旧口令应 401，得到 %d", resp.StatusCode)
	}

	fake.mu.Lock()
	fake.promptExtra = "新约定"
	fake.mu.Unlock()
	hs.RefreshInstructions()

	sessionNew := connectTestClient(t, port, "token-new", "Trae")
	if !strings.Contains(sessionNew.InitializeResult().Instructions, "新约定") {
		t.Fatalf("刷新后新会话应获得最新附加约定")
	}
	// 旧口令的会话后续请求应被 401 拒绝；持新口令的新会话可正常列出工具
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if _, err := sessionOld.ListTools(ctx, &mcp.ListToolsParams{}); err == nil {
		t.Fatalf("轮换口令后旧口令会话的请求应被拒绝")
	}
	tools, err := sessionNew.ListTools(ctx, &mcp.ListToolsParams{})
	if err != nil {
		t.Fatalf("刷新后新会话列出工具失败：%v", err)
	}
	if len(tools.Tools) != 12 {
		t.Fatalf("刷新后新会话工具数不符：%d", len(tools.Tools))
	}
}

func TestMCPRefreshWithNilBackendGuideError(t *testing.T) {
	fake := &fakeBackend{guideErr: errors.New("快照读取失败")}
	_, port := startTestServer(t, fake, "token")
	session := connectTestClient(t, port, "token", "Trae")
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	res, err := session.CallTool(ctx, &mcp.CallToolParams{Name: "workbench_guide"})
	if err != nil {
		t.Fatalf("内部错误应转为工具错误：%v", err)
	}
	if !res.IsError || !strings.Contains(textOf(t, res), "快照读取失败") {
		t.Fatalf("指南错误应透传中文说明：%s", textOf(t, res))
	}
	// 工具错误不能是协议错误：GetPrompt 返回协议错误属于预期
	if _, err := session.GetPrompt(ctx, &mcp.GetPromptParams{Name: "workbench_guide_prompt"}); err == nil {
		t.Fatalf("指南快照失败时 GetPrompt 应报错")
	}
}

func TestMCPEnglishPromptsFollowBackendLanguage(t *testing.T) {
	fake := &fakeBackend{language: "en"}
	_, port := startTestServer(t, fake, "token-en")
	session := connectTestClient(t, port, "token-en", "Trae")

	init := session.InitializeResult()
	if init == nil {
		t.Fatalf("缺少初始化结果")
	}
	if init.ServerInfo == nil || init.ServerInfo.Title != "AI Artifact Workbench" {
		t.Fatalf("英文模式服务器标题不符：%+v", init.ServerInfo)
	}
	for _, want := range []string{"AI Artifact Workbench", "When to push with push_item", "push_item", "move_to_trash", "Default conventions"} {
		if !strings.Contains(init.Instructions, want) {
			t.Fatalf("英文初始化说明缺少 %q", want)
		}
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	tools, err := session.ListTools(ctx, &mcp.ListToolsParams{})
	if err != nil {
		t.Fatalf("列出工具失败：%v", err)
	}
	var pushDesc, pushTitle string
	for _, tool := range tools.Tools {
		if tool.Name == "push_item" {
			pushDesc = tool.Description
			pushTitle = tool.Title
		}
	}
	if pushTitle != "Push or update artifact" || !strings.Contains(pushDesc, "Register or update an artifact") {
		t.Fatalf("英文工具说明不符：title=%q desc=%q", pushTitle, pushDesc)
	}

	guideRes, err := session.CallTool(ctx, &mcp.CallToolParams{Name: "workbench_guide"})
	if err != nil {
		t.Fatalf("调用英文指南失败：%v", err)
	}
	guideText, _ := structuredMap(t, guideRes)["guide"].(string)
	for _, want := range []string{"Current folder summary", "Current artifact tree", "Copy-ready example"} {
		if !strings.Contains(guideText, want) {
			t.Fatalf("英文指南缺少 %q：%s", want, guideText)
		}
	}

	promptRes, err := session.GetPrompt(ctx, &mcp.GetPromptParams{Name: "workbench_guide_prompt"})
	if err != nil {
		t.Fatalf("读取英文指南提示词失败：%v", err)
	}
	if len(promptRes.Messages) == 0 || !strings.Contains(promptRes.Messages[0].Content.(*mcp.TextContent).Text, "Current artifact tree") {
		t.Fatalf("英文指南提示词内容不符")
	}
}

func TestMCPBodyLimitAndMethodChecks(t *testing.T) {
	_, port := startTestServer(t, &fakeBackend{}, "token")
	big := `{"jsonrpc":"2.0","id":1,"method":"ping","params":{"pad":"` + strings.Repeat("a", 5*1024*1024) + `"}}`
	req, err := http.NewRequest("POST", fmt.Sprintf("http://127.0.0.1:%d/mcp", port), strings.NewReader(big))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer token")
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	resp, err := testHTTPClient("").Do(req)
	if err != nil {
		t.Fatalf("大请求发送失败：%v", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode == http.StatusOK {
		t.Fatalf("超过 4MB 的请求不应成功，得到 200：%s", string(body))
	}
	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		t.Fatalf("大请求应通过鉴权后被大小限制拦截，得到 %d", resp.StatusCode)
	}
	if resp.StatusCode != http.StatusRequestEntityTooLarge {
		t.Fatalf("超限请求应返回 413，得到 %d：%s", resp.StatusCode, string(body))
	}
	if !strings.Contains(string(body), "请求体超过") {
		t.Fatalf("超限响应应包含中文说明，得到：%s", string(body))
	}
}

func TestNormalizeURLAndFriendlyErrorsViaMcpHelpers(t *testing.T) {
	// 辅助覆盖 Host/Origin 解析边界
	hs := NewHTTPServer(&fakeBackend{}, logging.Discard(), "tok")
	hs.port = 17881
	if !hs.validHost(&http.Request{Host: "127.0.0.1:17881"}) || !hs.validHost(&http.Request{Host: "LOCALHOST:17881"}) {
		t.Fatalf("合法 Host 应通过")
	}
	for _, host := range []string{"127.0.0.1:17882", "127.0.0.1", "evil.com:17881", "127.0.0.1.evil.com:17881", ""} {
		if hs.validHost(&http.Request{Host: host}) {
			t.Fatalf("非法 Host %q 应拒绝", host)
		}
	}
	req := &http.Request{Header: http.Header{}}
	req.Header.Set("Origin", "https://127.0.0.1:17881")
	if hs.validOrigin(req) {
		t.Fatalf("https 跨协议 Origin 应拒绝")
	}
	req.Header.Set("Origin", "null")
	if hs.validOrigin(req) {
		t.Fatalf("null Origin 应拒绝")
	}
	req.Header.Set("Origin", "http://127.0.0.1:17881/path")
	if !hs.validOrigin(req) {
		t.Fatalf("同源带路径 Origin 应允许")
	}
	req2 := &http.Request{Header: http.Header{}}
	req2.Header.Set("Authorization", "Basic abc")
	if hs.authorized(req2) {
		t.Fatalf("非 Bearer 应拒绝")
	}
	req2.Header.Set("Authorization", "bearer tok")
	if !hs.authorized(req2) {
		t.Fatalf("Bearer 方案名应不区分大小写")
	}
	if hs.authorized(&http.Request{Header: http.Header{}}) {
		t.Fatalf("缺失 Authorization 应拒绝")
	}
	_ = url.URL{}
}

func ExpectedToolNamesForTest() []string {
	return []string{
		"workbench_guide", "list_directories", "create_directory", "list_items", "get_item",
		"push_item", "update_item", "move_to_trash", "restore_from_trash", "launch_item",
		"get_run_status", "stop_run",
	}
}

func toolNames(tools []*mcp.Tool) []string {
	var names []string
	for _, t := range tools {
		names = append(names, t.Name)
	}
	return names
}
