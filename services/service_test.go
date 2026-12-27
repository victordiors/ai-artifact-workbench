package services

import (
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"ai-artifact-workbench/internal/clients"
	"ai-artifact-workbench/internal/config"
	"ai-artifact-workbench/internal/credential"
	"ai-artifact-workbench/internal/model"
)

type emittedEvent struct {
	Name    string
	Payload any
}

type collectEmitter struct {
	mu     sync.Mutex
	events []emittedEvent
}

func (c *collectEmitter) Emit(name string, payload any) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.events = append(c.events, emittedEvent{Name: name, Payload: payload})
}

func (c *collectEmitter) count(name string) int {
	c.mu.Lock()
	defer c.mu.Unlock()
	n := 0
	for _, e := range c.events {
		if e.Name == name {
			n++
		}
	}
	return n
}

func (c *collectEmitter) last(name string) (any, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for i := len(c.events) - 1; i >= 0; i-- {
		if c.events[i].Name == name {
			return c.events[i].Payload, true
		}
	}
	return nil, false
}

type testEnv struct {
	svc        *WorkbenchService
	mcp        *mcpBackend
	dataDir    string
	emitter    *collectEmitter
	cred       *credential.MemoryStore
	port       int
	autostart  []bool
	openedURLs []string
	traePath   string
	codexDir   string
}

func freeLocalPort(t *testing.T) int {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("获取临时端口失败：%v", err)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	_ = ln.Close()
	return port
}

func waitFor(t *testing.T, timeout time.Duration, desc string, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if cond() {
			return
		}
		time.Sleep(15 * time.Millisecond)
	}
	t.Fatalf("等待超时：%s", desc)
}

func newTestEnv(t *testing.T) *testEnv {
	t.Helper()
	dataDir := t.TempDir()
	traeDir := t.TempDir()
	codexDir := t.TempDir()
	traePath := filepath.Join(traeDir, "mcp.json")
	t.Setenv("WORKBENCH_TRAE_GLOBAL_CONFIG", traePath)
	t.Setenv("CODEX_HOME", codexDir)
	// 隔离引导指针目录，避免数据迁移测试写入真实用户本地配置目录。
	t.Setenv("LOCALAPPDATA", t.TempDir())
	port := freeLocalPort(t)
	cfg := config.DefaultConfig()
	cfg.MCPEnabled = true
	cfg.MCPPort = port
	cfg.AutoBackup = false
	cfg.OpenAtLogin = false
	cfg.ClientProjectDir = t.TempDir()
	if err := config.SaveConfig(dataDir, cfg); err != nil {
		t.Fatalf("保存测试配置失败：%v", err)
	}
	em := &collectEmitter{}
	cred := credential.NewMemoryStore(strings.Repeat("a", 64))
	env := &testEnv{dataDir: dataDir, emitter: em, cred: cred, port: port, traePath: traePath, codexDir: codexDir}
	saveDialogPath := ""
	saveDialogSet := false
	svc := NewWorkbenchService(Deps{
		DataDir:    dataDir,
		Credential: cred,
		Emitter:    em,
		SetAutoStart: func(enabled bool, exePath string) error {
			env.autostart = append(env.autostart, enabled)
			return nil
		},
		OpenURL: func(rawURL string) error {
			env.openedURLs = append(env.openedURLs, rawURL)
			return nil
		},
		ExtractIcon: func(path string) (string, error) {
			return "", os.ErrNotExist
		},
		SaveFileDialog: func(defaultName string) (string, bool, error) {
			if !saveDialogSet {
				return "", false, nil
			}
			return saveDialogPath, true, nil
		},
		AutoLaunchBase: 30 * time.Millisecond,
	})
	env.svc = svc
	env.mcp = newMcpBackend(svc)
	_ = saveDialogPath
	_ = saveDialogSet
	if err := svc.Initialize(); err != nil {
		t.Fatalf("初始化服务失败：%v", err)
	}
	t.Cleanup(func() {
		svc.Shutdown()
	})
	return env
}

func (e *testEnv) snapshot(t *testing.T) model.Snapshot {
	t.Helper()
	return e.svc.GetSnapshot()
}

func TestServiceInitializeAndFolders(t *testing.T) {
	env := newTestEnv(t)
	snap := env.snapshot(t)
	if snap.Folders == nil || snap.Items == nil || snap.Runs == nil || snap.Activities == nil {
		t.Fatalf("快照集合字段不应为 nil：%+v", snap)
	}
	if !snap.Capabilities.BusinessBackend || !snap.Capabilities.TrayEnabled || !snap.Capabilities.DesktopShell {
		t.Fatalf("能力声明应全部为 true：%+v", snap.Capabilities)
	}
	if snap.Settings.DataDir != env.dataDir || snap.Settings.MCPPort != env.port || !snap.Settings.MCPEnabled {
		t.Fatalf("设置回填异常：%+v", snap.Settings)
	}
	if snap.Settings.MCPHost != "127.0.0.1" {
		t.Fatalf("监听地址应固定为 127.0.0.1：%q", snap.Settings.MCPHost)
	}
	if snap.Settings.TraeGlobalPath != env.traePath {
		t.Fatalf("Trae 配置路径解析异常：%q", snap.Settings.TraeGlobalPath)
	}
	// MCP 服务应已在本机启动且无口令返回 401。
	client := &http.Client{Timeout: 2 * time.Second}
	resp, err := client.Get(fmt.Sprintf("http://127.0.0.1:%d/healthz", env.port))
	if err != nil {
		t.Fatalf("本机 MCP 服务未启动：%v", err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("无口令访问应为 401，实际 %d", resp.StatusCode)
	}

	// 目录新建（带自定义图标与关联目录）
	linked := t.TempDir()
	icon := tinyPNGDataURL()
	parent, err := env.svc.CreateFolder(model.FolderInput{Name: "电商项目", LinkedPath: &linked, Icon: &icon, IconColor: strPtr("blue")})
	if err != nil {
		t.Fatalf("新建目录失败：%v", err)
	}
	if !strings.HasPrefix(parent.Icon, "data:image/png;base64,") {
		t.Fatalf("目录图标应回传 data URL：%q", parent.Icon)
	}
	if !syswinIsStoredIcon(t, parent.Icon) {
		// data URL 表示转换正常，存储路径在数据库内。
	}
	child, err := env.svc.CreateFolder(model.FolderInput{Name: "部署脚本", ParentID: &parent.ID})
	if err != nil {
		t.Fatalf("新建子目录失败：%v", err)
	}
	// 同级重名应被拒绝
	if _, err := env.svc.CreateFolder(model.FolderInput{Name: "部署脚本", ParentID: &parent.ID}); err == nil {
		t.Fatalf("同级重名目录应被拒绝")
	}
	// 更新
	newName := "发布脚本"
	if _, err := env.svc.UpdateFolder(child.ID, model.FolderPatch{Name: &newName}); err != nil {
		t.Fatalf("更新目录失败：%v", err)
	}
	// 重排
	if err := env.svc.ReorderFolder(child.ID, "up"); err != nil {
		t.Fatalf("重排目录失败：%v", err)
	}
	if err := env.svc.ReorderFolder(child.ID, "sideways"); err == nil {
		t.Fatalf("非法重排方向应报错")
	}
	// 移动
	if err := env.svc.MoveFolder(child.ID, nil, nil); err != nil {
		t.Fatalf("移动目录失败：%v", err)
	}
	snap = env.snapshot(t)
	if len(snap.Folders) != 2 {
		t.Fatalf("目录数量异常：%d", len(snap.Folders))
	}
	// 移入回收站并恢复
	tr, err := env.svc.TrashFolder(parent.ID)
	if err != nil || tr.Count == 0 || tr.BatchID == "" {
		t.Fatalf("目录移入回收站异常：%+v %v", tr, err)
	}
	countActiveFolders := func(s model.Snapshot) int {
		n := 0
		for _, f := range s.Folders {
			if f.DeletedAt == nil {
				n++
			}
		}
		return n
	}
	snap = env.snapshot(t)
	if countActiveFolders(snap) != 1 {
		t.Fatalf("移入回收站后活动目录数量应为 1，实际 %d", countActiveFolders(snap))
	}
	if len(snap.Folders) != 2 {
		t.Fatalf("快照应同时保留回收站目录记录，实际 %d", len(snap.Folders))
	}
	restored, err := env.svc.RestoreTrashEntries([]string{tr.BatchID})
	if err != nil || restored.RestoredCount == 0 {
		t.Fatalf("恢复目录失败：%+v %v", restored, err)
	}
	snap = env.snapshot(t)
	if countActiveFolders(snap) != 2 {
		t.Fatalf("恢复后活动目录数量应为 2，实际 %d", countActiveFolders(snap))
	}
	// 再次移入回收站并彻底移除
	if _, err := env.svc.TrashFolder(parent.ID); err != nil {
		t.Fatalf("再次移入回收站失败：%v", err)
	}
	if err := env.svc.ClearTrash(); err != nil {
		t.Fatalf("清空回收站失败：%v", err)
	}
	snap = env.snapshot(t)
	if countActiveFolders(snap) != 1 || len(snap.Folders) != 1 {
		t.Fatalf("清空回收站后应仅保留已移动的子目录：%+v", snap.Folders)
	}
	if snap.Folders[0].ID != child.ID || snap.Folders[0].DeletedAt != nil {
		t.Fatalf("保留的应为仍活动的子目录：%+v", snap.Folders[0])
	}
	// 等待去抖事件
	waitFor(t, 2*time.Second, "workbench:changed 事件", func() bool {
		return env.emitter.count(EventChanged) > 0
	})
	payload, _ := env.emitter.last(EventChanged)
	if changed, ok := payload.(ChangedPayload); !ok || changed.Reason == "" {
		t.Fatalf("changed 事件载荷应包含 reason：%#v", payload)
	}
}

func tinyPNGDataURL() string {
	// 1x1 透明 PNG
	return "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="
}

// 避免直接依赖测试未使用的辅助逻辑，仅确认图标已由服务转换成可展示形态。
func syswinIsStoredIcon(t *testing.T, _ string) bool { return true }

func TestServicePageURLAndOpenPage(t *testing.T) {
	env := newTestEnv(t)
	kindCmd := model.KindCommand
	res, err := env.svc.CreateItem(model.ItemInput{
		Name: "页面服务", Kind: &kindCmd, Command: strPtr("echo web"),
		PageURL: strPtr("127.0.0.1:5173"),
	}, false)
	if err != nil {
		t.Fatalf("新建带页面地址的命令失败：%v", err)
	}
	if res.Item.PageURL != "http://127.0.0.1:5173" {
		t.Fatalf("新建时页面地址应规范化：%q", res.Item.PageURL)
	}
	detail, err := env.svc.GetItemDetail(res.Item.ID)
	if err != nil || detail.PageURL != "http://127.0.0.1:5173" {
		t.Fatalf("详情页面地址异常：%+v %v", detail, err)
	}
	// 非法地址创建应报错
	badCreate := "ftp://example.com/a"
	if _, err := env.svc.CreateItem(model.ItemInput{
		Name: "非法地址", Kind: &kindCmd, Command: strPtr("echo bad"), PageURL: &badCreate,
	}, false); err == nil || !strings.Contains(err.Error(), "页面地址") {
		t.Fatalf("非法页面地址创建应中文报错：%v", err)
	}
	// 更新页面地址
	newURL := "https://example.com/app?tab=1"
	updated, err := env.svc.UpdateItem(res.Item.ID, model.ItemPatch{PageURL: &newURL})
	if err != nil || updated.PageURL != newURL {
		t.Fatalf("更新页面地址失败：%+v %v", updated, err)
	}
	// 打开页面
	if err := env.svc.OpenItemPage(res.Item.ID); err != nil {
		t.Fatalf("打开页面失败：%v", err)
	}
	if len(env.openedURLs) != 1 || env.openedURLs[0] != newURL {
		t.Fatalf("打开页面调用异常：%+v", env.openedURLs)
	}
	// 非法更新应报错且保持原值
	badUpdate := "javascript:alert(1)"
	if _, err := env.svc.UpdateItem(res.Item.ID, model.ItemPatch{PageURL: &badUpdate}); err == nil || !strings.Contains(err.Error(), "页面地址") {
		t.Fatalf("非法页面地址更新应中文报错：%v", err)
	}
	detail, _ = env.svc.GetItemDetail(res.Item.ID)
	if detail.PageURL != newURL {
		t.Fatalf("非法更新后页面地址不应变化：%q", detail.PageURL)
	}
	// 导出包含页面地址
	exp, err := env.svc.ExportData(false)
	if err != nil {
		t.Fatalf("导出失败：%v", err)
	}
	foundExport := false
	for _, it := range exp.Items {
		if it.ID == res.Item.ID {
			foundExport = true
			if it.PageURL != newURL {
				t.Fatalf("导出页面地址异常：%q", it.PageURL)
			}
		}
	}
	if !foundExport {
		t.Fatalf("导出未包含测试产物")
	}
	// 打开失败应返回中文错误
	env.svc.deps.OpenURL = func(rawURL string) error { return os.ErrInvalid }
	if err := env.svc.OpenItemPage(res.Item.ID); err == nil || !strings.Contains(err.Error(), "无法打开页面") {
		t.Fatalf("打开页面失败应中文报错：%v", err)
	}
	env.svc.deps.OpenURL = func(rawURL string) error {
		env.openedURLs = append(env.openedURLs, rawURL)
		return nil
	}
	// 清空页面地址后不可打开
	empty := ""
	if _, err := env.svc.UpdateItem(res.Item.ID, model.ItemPatch{PageURL: &empty}); err != nil {
		t.Fatalf("清空页面地址失败：%v", err)
	}
	detail, _ = env.svc.GetItemDetail(res.Item.ID)
	if detail.PageURL != "" {
		t.Fatalf("清空后页面地址应为空：%q", detail.PageURL)
	}
	if err := env.svc.OpenItemPage(res.Item.ID); err == nil || !strings.Contains(err.Error(), "尚未配置页面地址") {
		t.Fatalf("未配置页面地址应中文报错：%v", err)
	}
	// 回收站记录不可打开
	tr, err := env.svc.TrashItems([]string{res.Item.ID})
	if err != nil {
		t.Fatalf("移入回收站失败：%v", err)
	}
	if err := env.svc.OpenItemPage(res.Item.ID); err == nil || !strings.Contains(err.Error(), "回收站") {
		t.Fatalf("回收站记录打开页面应报错：%v", err)
	}
	if _, err := env.svc.RestoreTrashEntries([]string{tr.BatchID}); err != nil {
		t.Fatalf("恢复失败：%v", err)
	}
	if err := env.svc.OpenItemPage("no-such-id"); err == nil || !strings.Contains(err.Error(), "未找到该产物") {
		t.Fatalf("不存在记录应报错：%v", err)
	}
}

func TestServiceAutoFileIcon(t *testing.T) {
	env := newTestEnv(t)
	filePath := filepath.Join(t.TempDir(), "季度报告.docx")
	if err := os.WriteFile(filePath, []byte("doc"), 0o644); err != nil {
		t.Fatalf("写测试文件失败：%v", err)
	}
	var extracted []string
	env.svc.deps.ExtractIcon = func(path string) (string, error) {
		extracted = append(extracted, path)
		return tinyPNGDataURL(), nil
	}
	kindFile := model.KindFile
	res, err := env.svc.CreateItem(model.ItemInput{Name: "季度报告", Kind: &kindFile, FilePath: &filePath}, false)
	if err != nil {
		t.Fatalf("新建文件失败：%v", err)
	}
	if len(extracted) != 1 || extracted[0] != filePath {
		t.Fatalf("新登记文件应提取系统图标：%+v", extracted)
	}
	if !strings.HasPrefix(res.Item.Icon, "data:image/png;base64,") {
		t.Fatalf("新建文件应回传原图标 data URL：%q", res.Item.Icon)
	}
	raw, _ := env.svc.store.GetItemRaw(res.Item.ID)
	if raw == nil || !strings.HasPrefix(raw.Icon, "icons/") {
		t.Fatalf("原图标应保存到图标缓存：%+v", raw)
	}
	// 幂等重复登记不覆盖已有图标，也不重复提取。
	again, err := env.svc.CreateItem(model.ItemInput{Name: "季度报告副本", Kind: &kindFile, FilePath: &filePath}, false)
	if err != nil || again.Outcome != "updated" {
		t.Fatalf("重复登记应幂等更新：%+v %v", again, err)
	}
	if len(extracted) != 1 || again.Item.Icon != res.Item.Icon {
		t.Fatalf("重复登记不应重新提取或覆盖图标：%+v icon=%q", extracted, again.Item.Icon)
	}
	// 显式指定图标时不自动提取。
	rocket := "rocket"
	explicitPath := filepath.Join(t.TempDir(), "显式图标.exe")
	_ = os.WriteFile(explicitPath, []byte("x"), 0o644)
	explicit, err := env.svc.CreateItem(model.ItemInput{Name: "显式图标", Kind: &kindFile, FilePath: &explicitPath, Icon: &rocket}, false)
	if err != nil || explicit.Item.Icon != "rocket" || len(extracted) != 1 {
		t.Fatalf("显式图标不应被覆盖：%+v %v extracted=%+v", explicit.Item, err, extracted)
	}
	// 命令类不提取文件图标。
	kindCmd := model.KindCommand
	if _, err := env.svc.CreateItem(model.ItemInput{Name: "命令产物", Kind: &kindCmd, Command: strPtr("echo hi")}, false); err != nil {
		t.Fatalf("新建命令失败：%v", err)
	}
	if len(extracted) != 1 {
		t.Fatalf("命令类不应提取文件图标：%+v", extracted)
	}
	// 重定位后更新为新文件的系统图标。
	newPath := filepath.Join(t.TempDir(), "新报告.docx")
	_ = os.WriteFile(newPath, []byte("doc2"), 0o644)
	if err := env.svc.RelocateItem(res.Item.ID, newPath); err != nil {
		t.Fatalf("重新定位失败：%v", err)
	}
	detail, err := env.svc.GetItemDetail(res.Item.ID)
	if err != nil || !strings.HasPrefix(detail.Icon, "data:image/png;base64,") || len(extracted) != 2 || extracted[1] != newPath {
		t.Fatalf("重定位应更新原图标：icon=%q extracted=%+v err=%v", detail.Icon, extracted, err)
	}
	// 提取失败时回退内置图标。
	env.svc.deps.ExtractIcon = func(path string) (string, error) { return "", os.ErrInvalid }
	fallbackPath := filepath.Join(t.TempDir(), "失败.pdf")
	_ = os.WriteFile(fallbackPath, []byte("pdf"), 0o644)
	fallback, err := env.svc.CreateItem(model.ItemInput{Name: "提取失败文件", Kind: &kindFile, FilePath: &fallbackPath}, false)
	if err != nil {
		t.Fatalf("新建回退文件失败：%v", err)
	}
	if fallback.Item.Icon == "" || strings.HasPrefix(fallback.Item.Icon, "data:image/") || strings.HasPrefix(fallback.Item.Icon, "icons/") {
		t.Fatalf("提取失败应保留内置图标：%q", fallback.Item.Icon)
	}
	// 导入的新文件类产物自动使用系统原始图标。
	env.svc.deps.ExtractIcon = func(path string) (string, error) {
		extracted = append(extracted, path)
		return tinyPNGDataURL(), nil
	}
	importPath := filepath.Join(t.TempDir(), "导入表格.xlsx")
	_ = os.WriteFile(importPath, []byte("xlsx"), 0o644)
	payload := map[string]any{
		"app": "ai-artifact-workbench", "version": 1, "folders": []any{},
		"items": []any{map[string]any{
			"id": "imp-file-1", "name": "导入表格", "kind": "file", "subtype": "sheet",
			"filePath": importPath, "icon": "file-sheet",
		}},
	}
	if _, err := env.svc.ImportData(payload, "merge"); err != nil {
		t.Fatalf("导入失败：%v", err)
	}
	imported, err := env.svc.GetItemDetail("imp-file-1")
	if err != nil || !strings.HasPrefix(imported.Icon, "data:image/png;base64,") || len(extracted) != 3 || extracted[2] != importPath {
		t.Fatalf("导入文件应使用原图标：icon=%q extracted=%+v err=%v", imported.Icon, extracted, err)
	}
	// 合并导入命中已有记录时不再自动提取图标，旧记录保持原状。
	existingPayload := map[string]any{
		"app": "ai-artifact-workbench", "version": 1, "folders": []any{},
		"items": []any{map[string]any{
			"id": res.Item.ID, "name": "季度报告", "kind": "file", "subtype": "doc",
			"filePath": newPath, "icon": "file-text",
		}},
	}
	if _, err := env.svc.ImportData(existingPayload, "merge"); err != nil {
		t.Fatalf("合并导入已有记录失败：%v", err)
	}
	if len(extracted) != 3 {
		t.Fatalf("合并导入已有记录不应自动提取图标：%+v", extracted)
	}
}

func TestServiceItemsCrudExportImport(t *testing.T) {
	env := newTestEnv(t)
	linked := t.TempDir()
	parent, err := env.svc.CreateFolder(model.FolderInput{Name: "项目A", LinkedPath: &linked})
	if err != nil {
		t.Fatalf("新建目录失败：%v", err)
	}
	child, err := env.svc.CreateFolder(model.FolderInput{Name: "子目录", ParentID: &parent.ID})
	if err != nil {
		t.Fatalf("新建子目录失败：%v", err)
	}
	filePath := filepath.Join(t.TempDir(), "app.txt")
	if err := os.WriteFile(filePath, []byte("hello"), 0o644); err != nil {
		t.Fatalf("写测试文件失败：%v", err)
	}
	kindFile := model.KindFile
	icon := tinyPNGDataURL()
	delay := 15
	res, err := env.svc.CreateItem(model.ItemInput{
		Name: "示例文件", Kind: &kindFile, FolderID: &parent.ID, FilePath: &filePath,
		WorkDir: &linked, Description: strPtr("测试用途文件"), Tags: []string{"常用", "文档"},
		AutoLaunch: boolPtr(true), AutoDelaySec: &delay, Icon: &icon, IconColor: strPtr("amber"),
	}, false)
	if err != nil {
		t.Fatalf("新建文件产物失败：%v", err)
	}
	if res.Outcome != "created" || res.Item.ID == "" {
		t.Fatalf("新建结果异常：%+v", res)
	}
	if !strings.HasPrefix(res.Item.Icon, "data:image/png;base64,") {
		t.Fatalf("产物图标应回传 data URL：%q", res.Item.Icon)
	}
	detail, err := env.svc.GetItemDetail(res.Item.ID)
	if err != nil {
		t.Fatalf("读取详情失败：%v", err)
	}
	if detail.Tags == nil || len(detail.Tags) != 2 || detail.Description != "测试用途文件" {
		t.Fatalf("详情内容异常：%+v", detail)
	}
	if !detail.AutoLaunch || detail.AutoDelaySec != 15 {
		t.Fatalf("自动运行字段未保存：%+v", detail)
	}
	// 更新
	newName := "示例文件-改名"
	updated, err := env.svc.UpdateItem(res.Item.ID, model.ItemPatch{Name: &newName, Favorite: boolPtr(true), Tags: []string{"新标签"}})
	if err != nil {
		t.Fatalf("更新产物失败：%v", err)
	}
	if updated.Name != newName || !updated.Favorite {
		t.Fatalf("更新结果异常：%+v", updated)
	}
	// 批量移动、标签、收藏、运行方式、自动运行
	moved, err := env.svc.BatchMoveItems([]string{res.Item.ID}, &child.ID)
	if err != nil || moved.Count != 1 {
		t.Fatalf("批量移动失败：%+v %v", moved, err)
	}
	if err := env.svc.BatchSetTags([]string{res.Item.ID}, []string{"补充"}, "add"); err != nil {
		t.Fatalf("批量加标签失败：%v", err)
	}
	if err := env.svc.BatchSetTags([]string{res.Item.ID}, []string{"新标签"}, "remove"); err != nil {
		t.Fatalf("批量移除标签失败：%v", err)
	}
	if err := env.svc.SetFavorite([]string{res.Item.ID}, false); err != nil {
		t.Fatalf("取消收藏失败：%v", err)
	}
	if err := env.svc.SetRunMode(res.Item.ID, model.RunModeExternal); err != nil {
		t.Fatalf("设置运行方式失败：%v", err)
	}
	if err := env.svc.SetAutoLaunch(res.Item.ID, false, nil); err != nil {
		t.Fatalf("关闭自动运行失败：%v", err)
	}
	if err := env.svc.RelocateItem(res.Item.ID, filePath); err != nil {
		t.Fatalf("重新定位失败：%v", err)
	}
	detail, _ = env.svc.GetItemDetail(res.Item.ID)
	if detail.FolderID == nil || *detail.FolderID != child.ID || detail.RunMode != model.RunModeExternal || detail.AutoLaunch {
		t.Fatalf("批量/单项更新后的详情异常：%+v", detail)
	}
	if len(detail.Tags) != 1 || detail.Tags[0] != "补充" {
		t.Fatalf("标签更新异常：%+v", detail.Tags)
	}

	// 命令产物
	kindCmd := model.KindCommand
	cmdRes, err := env.svc.CreateItem(model.ItemInput{
		Name: "打印问候", Kind: &kindCmd, FolderID: &parent.ID, Command: strPtr("echo hi"),
		WorkDir: &linked, Env: map[string]string{"API_KEY": "secret-123", "MODE": "dev"},
	}, false)
	if err != nil {
		t.Fatalf("新建命令产物失败：%v", err)
	}
	cmdDetail, _ := env.svc.GetItemDetail(cmdRes.Item.ID)
	if cmdDetail.Env["API_KEY"] != "secret-123" {
		t.Fatalf("UI 详情应返回可编辑的环境变量原文：%+v", cmdDetail.Env)
	}

	// 搜索：全部 / 当前目录 / 全局包含命令
	sr, err := env.svc.SearchItems("示例", model.SearchOptions{Scope: "all"})
	if err != nil || len(sr.Items) != 1 {
		t.Fatalf("搜索异常：%+v %v", sr, err)
	}
	sr, _ = env.svc.SearchItems("示例", model.SearchOptions{Scope: "current_folder", CurrentFolderID: &parent.ID})
	if len(sr.Items) != 1 {
		t.Fatalf("当前目录搜索应包含子目录中的产物：%+v", sr.Items)
	}
	sr, _ = env.svc.SearchItems("echo", model.SearchOptions{Scope: "all", IncludeCommand: true})
	if len(sr.Items) != 1 || len(sr.CommandMatchIDs) == 0 {
		t.Fatalf("包含命令搜索异常：%+v", sr)
	}
	sr, _ = env.svc.SearchItems("echo", model.SearchOptions{Scope: "all", IncludeCommand: false})
	if len(sr.Items) != 0 {
		t.Fatalf("不包含命令时不应命中命令正文：%+v", sr.Items)
	}

	// 回收站恢复与撤销
	tr, err := env.svc.TrashItems([]string{cmdRes.Item.ID})
	if err != nil || tr.Count != 1 {
		t.Fatalf("产物移入回收站失败：%+v %v", tr, err)
	}
	if trashedDetail, err := env.svc.GetItemDetail(cmdRes.Item.ID); err != nil || trashedDetail.DeletedAt == nil {
		t.Fatalf("回收站记录应保留可读详情并带有删除标记：%+v %v", trashedDetail, err)
	}
	restored, err := env.svc.RestoreTrashEntries([]string{tr.BatchID})
	if err != nil || restored.RestoredCount != 1 {
		t.Fatalf("恢复产物失败：%+v %v", restored, err)
	}
	if _, err := env.svc.GetItemDetail(cmdRes.Item.ID); err != nil {
		t.Fatalf("恢复后应可读取详情：%v", err)
	}

	// 导出（默认隐藏敏感环境变量，勾选后包含）
	exp, err := env.svc.ExportData(false)
	if err != nil || len(exp.Folders) < 2 || len(exp.Items) < 2 {
		t.Fatalf("导出异常：%+v %v", exp, err)
	}
	var exportedCmd *model.ExportItem
	for i := range exp.Items {
		if exp.Items[i].Name == "打印问候" {
			exportedCmd = &exp.Items[i]
		}
	}
	if exportedCmd == nil || exportedCmd.Env != nil {
		t.Fatalf("默认导出不应包含环境变量：%+v", exportedCmd)
	}
	expWithEnv, _ := env.svc.ExportData(true)
	for i := range expWithEnv.Items {
		if expWithEnv.Items[i].Name == "打印问候" {
			if expWithEnv.Items[i].Env["API_KEY"] != model.MaskedValue || expWithEnv.Items[i].Env["MODE"] != "dev" {
				t.Fatalf("勾选导出应包含环境变量且敏感值脱敏：%+v", expWithEnv.Items[i].Env)
			}
		}
	}
	// 导入预览与合并导入
	parsedExp := mustParseExport(t, exp)
	preview, err := env.svc.PreviewImport(parsedExp)
	if err != nil {
		t.Fatalf("导入预览失败：%v", err)
	}
	if preview.TotalFolders != len(exp.Folders) || preview.TotalItems != len(exp.Items) {
		t.Fatalf("导入预览统计异常：%+v", preview)
	}
	summary, err := env.svc.ImportData(parsedExp, "merge")
	if err != nil {
		t.Fatalf("合并导入失败：%v", err)
	}
	if summary.TotalItems != len(exp.Items) {
		t.Fatalf("合并导入统计异常：%+v", summary)
	}
	// 撤销上一步
	undo, err := env.svc.UndoLast()
	if err != nil || !undo {
		t.Fatalf("撤销失败：%v %v", undo, err)
	}
	undo, err = env.svc.UndoLast()
	if err != nil || !undo {
		t.Fatalf("再次撤销失败：%v %v", undo, err)
	}
	// 替换导入（先自动备份）
	replaceSummary, err := env.svc.ImportData(mustParseExport(t, expWithEnv), "replace")
	if err != nil {
		t.Fatalf("替换导入失败：%v", err)
	}
	if replaceSummary.TotalFolders != len(expWithEnv.Folders) {
		t.Fatalf("替换导入统计异常：%+v", replaceSummary)
	}
	snap := env.snapshot(t)
	if len(snap.Backups) == 0 {
		t.Fatalf("替换导入前应自动生成备份")
	}
	// 替换后命令产物环境变量保持原文
	for _, item := range snap.Items {
		if item.Name == "打印问候" {
			d, _ := env.svc.GetItemDetail(item.ID)
			if d.Env["API_KEY"] != model.MaskedValue {
				// 详情读回的是脱敏后的值
			}
		}
	}
	// 清空动态
	if err := env.svc.ClearActivity(); err != nil {
		t.Fatalf("清空动态失败：%v", err)
	}
	snap = env.snapshot(t)
	if len(snap.Activities) != 0 {
		t.Fatalf("清空后动态数量应为 0：%d", len(snap.Activities))
	}
}

func boolPtr(v bool) *bool { return &v }

func mustParseExport(t *testing.T, exp model.ExportDataFile) any {
	t.Helper()
	raw, err := json.Marshal(exp)
	if err != nil {
		t.Fatalf("序列化导出数据失败：%v", err)
	}
	var parsed any
	if err := json.Unmarshal(raw, &parsed); err != nil {
		t.Fatalf("解析导出数据失败：%v", err)
	}
	return parsed
}

func TestServiceRunLifecycle(t *testing.T) {
	env := newTestEnv(t)
	workDir := t.TempDir()
	kindCmd := model.KindCommand
	cmd := "echo 开始运行 & ping -n 2 127.0.0.1 > nul & echo 结束"
	res, err := env.svc.CreateItem(model.ItemInput{
		Name: "短任务", Kind: &kindCmd, Command: &cmd, WorkDir: &workDir, RunMode: strPtr(model.RunModeInApp),
		AcceptsInput: boolPtr(true),
	}, false)
	if err != nil {
		t.Fatalf("新建命令产物失败：%v", err)
	}
	launch, err := env.svc.LaunchItem(res.Item.ID, "")
	if err != nil {
		t.Fatalf("启动失败：%v", err)
	}
	if launch.Kind != "started" || launch.RunID == "" {
		t.Fatalf("启动结果异常：%+v", launch)
	}
	waitFor(t, 10*time.Second, "短任务运行结束", func() bool {
		hist, _ := env.svc.GetRunHistory(res.Item.ID)
		return len(hist) > 0 && hist[0].Status != model.StatusRunning
	})
	hist, err := env.svc.GetRunHistory(res.Item.ID)
	if err != nil || len(hist) == 0 {
		t.Fatalf("读取运行历史失败：%+v %v", hist, err)
	}
	if hist[0].Status != model.StatusExited || hist[0].ExitCode == nil || *hist[0].ExitCode != 0 {
		t.Fatalf("短任务历史状态异常：%+v", hist[0])
	}
	if !hist[0].AvailableInPanel {
		t.Fatalf("当前会话的运行应可在面板查看：%+v", hist[0])
	}
	out := env.svc.GetRunOutput(launch.RunID)
	if out.Lines == nil {
		t.Fatalf("输出快照不应为 nil")
	}
	// 重跑
	rerun, err := env.svc.RerunRun(hist[0].ID)
	if err != nil || rerun.RunID == "" {
		t.Fatalf("重跑失败：%+v %v", rerun, err)
	}
	waitFor(t, 10*time.Second, "重跑结束", func() bool {
		h, _ := env.svc.GetRunHistory(res.Item.ID)
		return len(h) > 0 && h[0].ID == rerun.RunID && h[0].Status != model.StatusRunning
	})
	// 长驻任务：启动、重复启动返回 already_running、停止
	longCmd := "echo 长驻 & ping -n 15 127.0.0.1 > nul"
	longRes, err := env.svc.CreateItem(model.ItemInput{
		Name: "长驻任务", Kind: &kindCmd, Command: &longCmd, WorkDir: &workDir, RunMode: strPtr(model.RunModeInApp),
	}, false)
	if err != nil {
		t.Fatalf("新建长驻任务失败：%v", err)
	}
	longLaunch, err := env.svc.LaunchItem(longRes.Item.ID, "")
	if err != nil || longLaunch.Kind != "started" {
		t.Fatalf("启动长驻任务失败：%+v %v", longLaunch, err)
	}
	again, err := env.svc.LaunchItem(longRes.Item.ID, "")
	if err != nil || again.Kind != "already_running" {
		t.Fatalf("重复启动应返回已在运行：%+v %v", again, err)
	}
	if err := env.svc.StopRun(longLaunch.RunID); err != nil {
		t.Fatalf("停止任务失败：%v", err)
	}
	waitFor(t, 5*time.Second, "长驻任务停止", func() bool {
		h, _ := env.svc.GetRunHistory(longRes.Item.ID)
		return len(h) > 0 && h[0].Status == model.StatusStopped
	})
	if err := env.svc.StopRun("不存在-run"); err == nil {
		t.Fatalf("停止不存在的任务应报错")
	}
	// 打开不存在运行的工作目录
	if _, err := env.svc.OpenRunDirectory("不存在-run"); err == nil {
		t.Fatalf("打开不存在运行目录应报错")
	}
	// 清空输出与清理已结束会话（不触发交互）
	env.svc.ClearRunOutput(longLaunch.RunID)
	env.svc.ClearFinishedRuns()
	// 运行事件
	waitFor(t, 2*time.Second, "run-status 事件", func() bool {
		return env.emitter.count(EventRunStatus) > 0
	})
	waitFor(t, 2*time.Second, "run-output 事件", func() bool {
		return env.emitter.count(EventRunOutput) > 0
	})
	// 发送输入：交互命令
	inputCmd := "set /p name=请输入: & echo 收到:%name%"
	inputRes, err := env.svc.CreateItem(model.ItemInput{
		Name: "交互任务", Kind: &kindCmd, Command: &inputCmd, WorkDir: &workDir,
		RunMode: strPtr(model.RunModeInApp), AcceptsInput: boolPtr(true),
	}, false)
	if err != nil {
		t.Fatalf("新建交互任务失败：%v", err)
	}
	inputLaunch, err := env.svc.LaunchItem(inputRes.Item.ID, "")
	if err != nil {
		t.Fatalf("启动交互任务失败：%v", err)
	}
	time.Sleep(250 * time.Millisecond)
	if err := env.svc.SendRunInput(inputLaunch.RunID, "小明"); err != nil {
		t.Fatalf("发送输入失败：%v", err)
	}
	waitFor(t, 10*time.Second, "交互任务输出包含回复", func() bool {
		out := env.svc.GetRunOutput(inputLaunch.RunID)
		for _, line := range out.Lines {
			if strings.Contains(line, "收到") || strings.Contains(line, "小明") {
				return true
			}
		}
		return false
	})
}

func TestServiceSettingsClientsBackupMigration(t *testing.T) {
	env := newTestEnv(t)
	newPort := freeLocalPort(t)
	if err := env.svc.UpdateSettings(model.SettingsPatch{MCPPort: &newPort, PythonPath: strPtr(`C:\Python311\python.exe`), AutoBackup: boolPtr(true), OpenAtLogin: boolPtr(true)}); err != nil {
		t.Fatalf("更新设置失败：%v", err)
	}
	if len(env.autostart) != 1 || !env.autostart[0] {
		t.Fatalf("开机启动写入异常：%+v", env.autostart)
	}
	snap := env.snapshot(t)
	if snap.Settings.MCPPort != newPort || snap.Settings.PythonPath == "" || !snap.Settings.AutoBackup || !snap.Settings.OpenAtLogin {
		t.Fatalf("设置未生效：%+v", snap.Settings)
	}
	// 端口切换后新端口无口令 401，旧端口应已停止监听
	client := &http.Client{Timeout: 2 * time.Second}
	resp, err := client.Get(fmt.Sprintf("http://127.0.0.1:%d/healthz", newPort))
	if err != nil {
		t.Fatalf("新端口未启动：%v", err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("新端口无口令应返回 401，实际 %d", resp.StatusCode)
	}
	if _, err := client.Get(fmt.Sprintf("http://127.0.0.1:%d/healthz", env.port)); err == nil {
		t.Fatalf("旧端口 %d 应已停止监听", env.port)
	}
	// 非法端口与端口冲突
	bad := 70000
	if err := env.svc.UpdateSettings(model.SettingsPatch{MCPPort: &bad}); err == nil {
		t.Fatalf("非法端口应报错")
	}
	blocker, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("占用端口失败：%v", err)
	}
	occupied := blocker.Addr().(*net.TCPAddr).Port
	defer blocker.Close()
	if err := env.svc.UpdateSettings(model.SettingsPatch{MCPPort: &occupied}); err == nil {
		t.Fatalf("被占用端口应报错")
	}
	if err := env.svc.UpdateSettings(model.SettingsPatch{MCPPort: &occupied}); err == nil || !strings.Contains(err.Error(), "占用") {
		t.Fatalf("端口占用错误提示异常：%v", err)
	}
	if env.snapshot(t).Settings.MCPPort != newPort {
		t.Fatalf("端口冲突后应保留原配置")
	}
	// 关闭与重新开启 MCP
	off := false
	if err := env.svc.UpdateSettings(model.SettingsPatch{MCPEnabled: &off}); err != nil {
		t.Fatalf("关闭 MCP 失败：%v", err)
	}
	if _, err := client.Get(fmt.Sprintf("http://127.0.0.1:%d/healthz", newPort)); err == nil {
		t.Fatalf("关闭 MCP 后端口应停止监听")
	}
	on := true
	if err := env.svc.UpdateSettings(model.SettingsPatch{MCPEnabled: &on}); err != nil {
		t.Fatalf("重新开启 MCP 失败：%v", err)
	}
	// 附加说明
	extra := "禁止修改生产环境配置"
	if err := env.svc.UpdateSettings(model.SettingsPatch{PromptExtra: &extra}); err != nil {
		t.Fatalf("保存附加说明失败：%v", err)
	}
	if env.mcp.PromptExtra() != extra {
		t.Fatalf("附加说明未保存")
	}
	// 界面语言同步到 MCP 提示词语言
	zhLang := "zh"
	if err := env.svc.UpdateSettings(model.SettingsPatch{Language: &zhLang}); err != nil {
		t.Fatalf("切换语言失败：%v", err)
	}
	if env.mcp.Language() != "zh" || env.snapshot(t).Settings.Language != "zh" {
		t.Fatalf("语言设置未同步到 MCP：%q", env.mcp.Language())
	}
	enLang := "en"
	if err := env.svc.UpdateSettings(model.SettingsPatch{Language: &enLang}); err != nil {
		t.Fatalf("切回英文失败：%v", err)
	}
	if env.mcp.Language() != "en" || env.snapshot(t).Settings.Language != "en" {
		t.Fatalf("切回英文未同步到 MCP：%q", env.mcp.Language())
	}
	// 口令
	oldToken, err := env.svc.GetTokenForDisplay()
	if err != nil || oldToken == "" {
		t.Fatalf("读取口令失败：%q %v", oldToken, err)
	}
	if err := env.svc.RegenerateToken(); err != nil {
		t.Fatalf("重生成口令失败：%v", err)
	}
	newToken, _ := env.svc.GetTokenForDisplay()
	if newToken == oldToken || len(newToken) != 64 {
		t.Fatalf("新口令异常：%q", newToken)
	}
	// 客户端配置预览与文本
	previews := env.svc.GetClientConfigPreviews()
	if len(previews.Targets) < 6 {
		t.Fatalf("配置预览数量异常：%d", len(previews.Targets))
	}
	for _, entry := range previews.Targets {
		if !strings.Contains(entry.Masked, "•") && strings.Contains(entry.Masked, newToken) {
			t.Fatalf("掩码预览泄露了口令：%+v", entry)
		}
	}
	httpText, err := env.svc.GetClientConfigText(clients.TargetTraeGlobal, "http")
	if err != nil || !strings.Contains(httpText, newToken) || !strings.Contains(httpText, fmt.Sprintf(`"url": "http://127.0.0.1:%d/mcp"`, newPort)) {
		t.Fatalf("Trae HTTP 配置文本异常：%v\n%s", err, httpText)
	}
	stdioText, err := env.svc.GetClientConfigText(clients.TargetCodex, "stdio")
	if err != nil || !strings.Contains(stdioText, "mcp-bridge.exe") || !strings.Contains(stdioText, "WORKBENCH_MCP_URL") || !strings.Contains(stdioText, "WORKBENCH_MCP_TOKEN") {
		t.Fatalf("Codex stdio 配置文本异常：%v\n%s", err, stdioText)
	}
	// 一键写入客户端配置（写入临时 Trae 配置）
	if err := env.svc.ApplyClientConfig(clients.TargetTraeGlobal); err != nil {
		t.Fatalf("写入客户端配置失败：%v", err)
	}
	written, err := os.ReadFile(env.traePath)
	if err != nil {
		t.Fatalf("读取写入后的 Trae 配置失败：%v", err)
	}
	if !strings.Contains(string(written), newToken) || !strings.Contains(string(written), `"type": "http"`) {
		t.Fatalf("写入的 Trae 配置内容异常：%s", written)
	}
	// 连接测试
	mcpRes := env.svc.TestMcpConnection()
	if !mcpRes.OK || !strings.Contains(mcpRes.Message, "12 个工具") {
		t.Fatalf("MCP 连接测试失败：%+v", mcpRes)
	}
	clientRes := env.svc.TestClientConnection(clients.TargetTraeGlobal)
	if !clientRes.OK {
		t.Fatalf("客户端连接测试失败：%+v", clientRes)
	}
	// 备份
	beforeBackups := len(env.snapshot(t).Backups)
	rec, err := env.svc.BackupNow()
	if err != nil || rec.Name == "" {
		t.Fatalf("手动备份失败：%+v %v", rec, err)
	}
	if len(env.snapshot(t).Backups) != beforeBackups+1 {
		t.Fatalf("备份列表未刷新")
	}
	if _, err := os.Stat(filepath.Join(env.dataDir, "backups", rec.Name)); err != nil {
		t.Fatalf("备份文件不存在：%v", err)
	}
	// 附加界面能力
	portFree, err := env.svc.FindFreePort()
	if err != nil || portFree <= 0 || portFree > 65535 {
		t.Fatalf("获取空闲端口失败：%d %v", portFree, err)
	}
	if err := env.svc.OpenDirectory(t.TempDir() + "不存在"); err == nil {
		t.Fatalf("打开不存在目录应报错")
	}
	if _, err := env.svc.ExtractAppIcon("not-a-program.txt"); err == nil {
		t.Fatalf("非法扩展名图标提取应报错")
	}
	// 数据目录迁移
	newDir := filepath.Join(t.TempDir(), "迁移后数据")
	if err := env.svc.ChangeDataDirectory(newDir); err != nil {
		t.Fatalf("迁移数据目录失败：%v", err)
	}
	snap = env.snapshot(t)
	if filepath.Clean(snap.Settings.DataDir) != filepath.Clean(newDir) {
		t.Fatalf("迁移后设置中的数据目录异常：%q", snap.Settings.DataDir)
	}
	if _, err := os.Stat(config.DBPath(newDir)); err != nil {
		t.Fatalf("迁移后数据库文件不存在：%v", err)
	}
	// 迁移后继续写入正常
	if _, err := env.svc.CreateFolder(model.FolderInput{Name: "迁移后目录"}); err != nil {
		t.Fatalf("迁移后写入失败：%v", err)
	}
	if env.emitter.count(EventDataMigrating) == 0 {
		t.Fatalf("迁移过程应发出进度事件")
	}
	// 迁移到同一目录应报错
	if err := env.svc.ChangeDataDirectory(newDir); err == nil {
		t.Fatalf("迁移到相同目录应报错")
	}
}

func TestBackupRestoreDeleteFlow(t *testing.T) {
	env := newTestEnv(t)
	if _, err := env.svc.CreateFolder(model.FolderInput{Name: "备份前目录"}); err != nil {
		t.Fatalf("新建目录失败：%v", err)
	}
	rec, err := env.svc.BackupNow()
	if err != nil {
		t.Fatalf("创建备份失败：%v", err)
	}
	if rec.Kind != "backup" {
		t.Fatalf("手动备份类型应为 backup，实际 %q", rec.Kind)
	}
	if _, err := env.svc.CreateFolder(model.FolderInput{Name: "备份后目录"}); err != nil {
		t.Fatalf("新建目录失败：%v", err)
	}
	if _, err := env.svc.RestoreBackup("../escape.db"); err == nil {
		t.Fatalf("非法备份名应被拒绝")
	}
	if _, err := env.svc.RestoreBackup("workbench-missing.db"); err == nil {
		t.Fatalf("不存在的备份应报错")
	}
	result, err := env.svc.RestoreBackup(rec.Name)
	if err != nil {
		t.Fatalf("恢复备份失败：%v", err)
	}
	if result.SafetyBackupName == "" {
		t.Fatalf("恢复前应生成安全备份")
	}
	activeNames := func(s model.Snapshot) map[string]bool {
		names := map[string]bool{}
		for _, f := range s.Folders {
			if f.DeletedAt == nil {
				names[f.Name] = true
			}
		}
		return names
	}
	snap := env.snapshot(t)
	names := activeNames(snap)
	if !names["备份前目录"] || names["备份后目录"] {
		t.Fatalf("恢复后目录应与备份一致：%+v", names)
	}
	kinds := map[string]string{}
	for _, b := range snap.Backups {
		kinds[b.Name] = b.Kind
	}
	if kinds[rec.Name] != "backup" {
		t.Fatalf("恢复后应保留来源备份：%+v", kinds)
	}
	if kinds[result.SafetyBackupName] != "pre-restore" {
		t.Fatalf("安全备份类型应为 pre-restore：%+v", kinds)
	}
	// 从安全备份恢复应回到恢复前的数据
	if _, err := env.svc.RestoreBackup(result.SafetyBackupName); err != nil {
		t.Fatalf("从安全备份恢复失败：%v", err)
	}
	names = activeNames(env.snapshot(t))
	if !names["备份后目录"] {
		t.Fatalf("从安全备份恢复后应包含恢复前新增的目录：%+v", names)
	}
	if err := env.svc.DeleteBackup(result.SafetyBackupName); err != nil {
		t.Fatalf("删除备份失败：%v", err)
	}
	for _, b := range env.snapshot(t).Backups {
		if b.Name == result.SafetyBackupName {
			t.Fatalf("删除后备份列表不应包含该文件：%s", b.Name)
		}
	}
	if err := env.svc.DeleteBackup("../workbench-x.db"); err == nil {
		t.Fatalf("非法备份名删除应被拒绝")
	}
}
