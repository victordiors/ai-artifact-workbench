package runner

import (
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"golang.org/x/text/encoding/simplifiedchinese"

	"ai-artifact-workbench/internal/logging"
	"ai-artifact-workbench/internal/model"
	"ai-artifact-workbench/internal/store"
)

type testHarness struct {
	mgr      *Manager
	st       *store.Store
	dataDir  string
	mu       sync.Mutex
	outputs  map[string][]string
	statuses []model.RunStatusPayload
}

func newHarness(t *testing.T, pythonPath string) *testHarness {
	t.Helper()
	dataDir := t.TempDir()
	st, err := store.Open(filepath.Join(dataDir, "workbench.db"))
	if err != nil {
		t.Fatalf("打开数据库失败：%v", err)
	}
	t.Cleanup(func() { _ = st.Close() })
	h := &testHarness{st: st, dataDir: dataDir, outputs: map[string][]string{}}
	logger, _ := logging.New(filepath.Join(dataDir, "logs"))
	t.Cleanup(func() { _ = logger.Close() })
	h.mgr = NewManager(st, dataDir, logger, Hooks{
		OnOutput: func(payload model.RunOutputPayload) {
			h.mu.Lock()
			h.outputs[payload.RunID] = append([]string{}, payload.Lines...)
			h.mu.Unlock()
		},
		OnStatus: func(payload model.RunStatusPayload) {
			h.mu.Lock()
			h.statuses = append(h.statuses, payload)
			h.mu.Unlock()
		},
	}, func() string { return pythonPath })
	if err := h.mgr.Recover(); err != nil {
		t.Fatalf("恢复失败：%v", err)
	}
	t.Cleanup(func() { h.mgr.StopAllInAppForShutdown() })
	return h
}

func (h *testHarness) launch(t *testing.T, input model.ItemInput, opts LaunchOptions) (model.ItemDetail, model.LaunchResult) {
	t.Helper()
	res, err := h.st.CreateItem(input, false)
	if err != nil {
		t.Fatalf("创建条目失败：%v", err)
	}
	detail, err := h.st.ItemDetailByID(res.Item.ID)
	if err != nil {
		t.Fatalf("读取条目失败：%v", err)
	}
	launchRes, err := h.mgr.Launch(*detail, opts)
	if err != nil {
		t.Fatalf("启动失败：%v", err)
	}
	return *detail, launchRes
}

func waitForStatus(t *testing.T, h *testHarness, runID string, want string, timeout time.Duration) model.RunSession {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if info, ok := h.mgr.SessionSnapshot(runID); ok && info.Status == want {
			return info
		}
		time.Sleep(50 * time.Millisecond)
	}
	info, ok := h.mgr.SessionSnapshot(runID)
	t.Fatalf("等待状态 %s 超时，当前：%+v ok=%v", want, info, ok)
	return info
}

func strPtr(v string) *string { return &v }

func TestCommandInAppOutputEnvAndWorkDir(t *testing.T) {
	h := newHarness(t, "")
	dir := t.TempDir()
	// 使用 cmd 内置命令验证输出、环境变量与工作目录
	_, res := h.launch(t, model.ItemInput{
		Name:            "输出测试",
		Kind:            strPtr(model.KindCommand),
		Command:         strPtr("echo hello-runner & echo env=%RUNNER_TEST_VAR% & cd"),
		Shell:           strPtr(model.ShellCMD),
		WorkDir:         strPtr(dir),
		Env:             map[string]string{"RUNNER_TEST_VAR": "value-42"},
		AllowConcurrent: boolPtr(true),
	}, LaunchOptions{})
	if res.Kind != "started" || res.RunID == "" {
		t.Fatalf("启动结果异常：%+v", res)
	}
	info := waitForStatus(t, h, res.RunID, model.StatusExited, 10*time.Second)
	if info.ExitCode == nil || *info.ExitCode != 0 {
		t.Fatalf("退出码应为 0：%+v", info.ExitCode)
	}
	h.mu.Lock()
	lines := strings.Join(h.outputs[res.RunID], "\n")
	h.mu.Unlock()
	if !strings.Contains(lines, "hello-runner") {
		t.Fatalf("输出缺少 hello-runner：%q", lines)
	}
	if !strings.Contains(lines, "env=value-42") {
		t.Fatalf("环境变量未传入：%q", lines)
	}
	if !strings.Contains(strings.ToLower(lines), strings.ToLower(dir)) {
		t.Fatalf("工作目录未生效：%q 期望包含 %q", lines, dir)
	}
	hist, err := h.st.RunRecordsForItem(info.ItemID)
	if err != nil || len(hist) != 1 || hist[0].Status != model.StatusExited || hist[0].ExitCode == nil || *hist[0].ExitCode != 0 {
		t.Fatalf("运行历史不正确：%v %+v", err, hist)
	}
	if _, err := os.Stat(filepath.Join(h.dataDir, "temp-run", res.RunID)); err == nil {
		// 临时目录在 5 秒后清理，这里不强制在退出瞬间已删除
		t.Log("临时目录将在退出 5 秒后清理")
	}
}

func boolPtr(v bool) *bool { return &v }

func TestAlreadyRunningConcurrencyAndStop(t *testing.T) {
	h := newHarness(t, "")
	detail, res := h.launch(t, model.ItemInput{
		Name:    "长任务",
		Kind:    strPtr(model.KindCommand),
		Command: strPtr("ping -n 30 127.0.0.1 > nul"),
		Shell:   strPtr(model.ShellCMD),
	}, LaunchOptions{})
	if res.Kind != "started" {
		t.Fatalf("应启动成功：%+v", res)
	}
	again, err := h.mgr.Launch(detail, LaunchOptions{})
	if err != nil {
		t.Fatalf("重复启动失败：%v", err)
	}
	if again.Kind != "already_running" || again.RunID != res.RunID {
		t.Fatalf("并发限制未生效：%+v", again)
	}
	if !h.mgr.IsItemRunning(detail.ID) {
		t.Fatal("条目应处于运行中")
	}
	if err := h.mgr.StopRun(res.RunID); err != nil {
		t.Fatalf("停止失败：%v", err)
	}
	info := waitForStatus(t, h, res.RunID, model.StatusStopped, 5*time.Second)
	if info.EndedAt == nil || info.AcceptsInput {
		t.Fatalf("停止后会话状态异常：%+v", info)
	}
	if h.mgr.IsItemRunning(detail.ID) {
		t.Fatal("停止后条目不应处于运行中")
	}
	if err := h.mgr.StopRun("not-exist"); err == nil || !strings.Contains(err.Error(), "未找到该运行会话") {
		t.Fatalf("停止不存在会话应报错：%v", err)
	}

	// 允许并存后可同时启动多个实例
	detail.AllowConcurrent = true
	first, err := h.mgr.Launch(detail, LaunchOptions{})
	if err != nil || first.Kind != "started" {
		t.Fatalf("允许并存后首次启动失败：%v %+v", err, first)
	}
	second, err := h.mgr.Launch(detail, LaunchOptions{})
	if err != nil || second.Kind != "started" || second.RunID == first.RunID {
		t.Fatalf("允许并存后应可重复启动：%v %+v", err, second)
	}
	_ = h.mgr.StopRun(first.RunID)
	_ = h.mgr.StopRun(second.RunID)
	waitForStatus(t, h, first.RunID, model.StatusStopped, 5*time.Second)
	waitForStatus(t, h, second.RunID, model.StatusStopped, 5*time.Second)
	h.mgr.ClearFinishedRuns()
	if _, ok := h.mgr.SessionSnapshot(first.RunID); ok {
		t.Fatal("清理已结束运行后不应再存在会话")
	}
	output := h.mgr.GetRunOutput(first.RunID)
	if len(output.Lines) != 0 {
		t.Fatal("清理后输出缓冲应为空")
	}
}

func TestPowerShellInputAndInteractive(t *testing.T) {
	h := newHarness(t, "")
	script := filepath.Join(t.TempDir(), "ask.ps1")
	content := "Write-Output 'ready-for-input'\r\n$line = [Console]::In.ReadLine()\r\nWrite-Output ('got:' + $line)\r\n"
	if err := os.WriteFile(script, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	_, res := h.launch(t, model.ItemInput{
		Name:     "交互脚本",
		Kind:     strPtr(model.KindFile),
		Subtype:  strPtr("script_ps"),
		FilePath: strPtr(script),
	}, LaunchOptions{})
	if res.Kind != "started" {
		t.Fatalf("启动脚本失败：%+v", res)
	}
	info, _ := h.mgr.SessionSnapshot(res.RunID)
	if !info.AcceptsInput {
		t.Fatal("工作台内运行应支持交互输入")
	}
	deadline := time.Now().Add(8 * time.Second)
	for {
		lines := strings.Join(h.mgr.GetRunOutput(res.RunID).Lines, "\n")
		if strings.Contains(lines, "ready-for-input") {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("等待脚本就绪超时，现有输出：%q", lines)
		}
		time.Sleep(50 * time.Millisecond)
	}
	if err := h.mgr.SendRunInput(res.RunID, "abc123"); err != nil {
		t.Fatalf("发送输入失败：%v", err)
	}
	finished := waitForStatus(t, h, res.RunID, model.StatusExited, 10*time.Second)
	if finished.ExitCode == nil || *finished.ExitCode != 0 {
		t.Fatalf("脚本退出码异常：%+v", finished.ExitCode)
	}
	finalLines := strings.Join(h.mgr.GetRunOutput(res.RunID).Lines, "\n")
	if !strings.Contains(finalLines, "got:abc123") {
		t.Fatalf("交互输入未生效：%q", finalLines)
	}
	if err := h.mgr.SendRunInput(res.RunID, "late"); err == nil || !strings.Contains(err.Error(), "任务已结束") {
		t.Fatalf("结束后发送输入应报错：%v", err)
	}
}

func TestBatScriptWithArguments(t *testing.T) {
	h := newHarness(t, "")
	script := filepath.Join(t.TempDir(), "hello world.cmd")
	content := "@echo off\r\necho from-bat:%1\r\n"
	if err := os.WriteFile(script, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	_, res := h.launch(t, model.ItemInput{
		Name:            "批处理",
		Kind:            strPtr(model.KindFile),
		Subtype:         strPtr("script_cmd"),
		FilePath:        strPtr(script),
		LaunchArguments: strPtr("ARG-ONE"),
	}, LaunchOptions{})
	if res.Kind != "started" {
		t.Fatalf("启动批处理失败：%+v", res)
	}
	info := waitForStatus(t, h, res.RunID, model.StatusExited, 10*time.Second)
	if info.ExitCode == nil || *info.ExitCode != 0 {
		t.Fatalf("批处理退出码异常：%+v", info.ExitCode)
	}
	lines := strings.Join(h.mgr.GetRunOutput(res.RunID).Lines, "\n")
	if !strings.Contains(lines, "from-bat:ARG-ONE") {
		t.Fatalf("批处理参数输出异常：%q", lines)
	}
}

func TestLineDecoderEncodings(t *testing.T) {
	// GB18030 中文输出按行解码
	gbk, err := simplifiedchinese.GB18030.NewEncoder().Bytes([]byte("中文输出ABC\r\n第二行\r\n"))
	if err != nil {
		t.Fatal(err)
	}
	var lines []string
	var decoder LineDecoder
	decoder.Feed(gbk[:3], func(s string) { lines = append(lines, s) })
	decoder.Feed(gbk[3:], func(s string) { lines = append(lines, s) })
	decoder.Flush(func(s string) { lines = append(lines, s) })
	if len(lines) != 2 || lines[0] != "中文输出ABC" || lines[1] != "第二行" {
		t.Fatalf("GB18030 解码异常：%+v", lines)
	}

	// UTF-8 多字节跨块且无换行
	utf8Bytes := []byte("你好世界")
	lines = nil
	decoder = LineDecoder{}
	decoder.Feed(utf8Bytes[:2], func(s string) { lines = append(lines, s) })
	decoder.Feed(utf8Bytes[2:5], func(s string) { lines = append(lines, s) })
	decoder.Feed(utf8Bytes[5:], func(s string) { lines = append(lines, s) })
	decoder.Flush(func(s string) { lines = append(lines, s) })
	if len(lines) != 1 || lines[0] != "你好世界" {
		t.Fatalf("UTF-8 跨块解码异常：%+v", lines)
	}

	// 超长无换行分块
	big := strings.Repeat("a", 5000)
	lines = nil
	decoder = LineDecoder{}
	decoder.Feed([]byte(big), func(s string) { lines = append(lines, s) })
	decoder.Flush(func(s string) { lines = append(lines, s) })
	if len(lines) < 1 || strings.Join(lines, "") != big {
		t.Fatalf("超长行分块异常：段数=%d 总长=%d", len(lines), len(strings.Join(lines, "")))
	}
}

func TestPythonResolutionErrorsAndScript(t *testing.T) {
	h := newHarness(t, `C:\definitely\missing\python.exe`)
	script := filepath.Join(t.TempDir(), "demo.py")
	if err := os.WriteFile(script, []byte("print('py-ok')\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	res, err := h.st.CreateItem(model.ItemInput{Name: "Python 脚本", Kind: strPtr(model.KindFile), Subtype: strPtr("script_other"), FilePath: strPtr(script)}, false)
	if err != nil {
		t.Fatal(err)
	}
	detail, _ := h.st.ItemDetailByID(res.Item.ID)
	if _, err := h.mgr.Launch(*detail, LaunchOptions{}); err == nil || !strings.Contains(err.Error(), "指定的 Python 解释器不可用") {
		t.Fatalf("配置错误解释器应中文报错：%v", err)
	}

	h2 := newHarness(t, "")
	// 未配置路径时：找到 Python 则运行，否则给出中文引导
	res2, err := h2.st.CreateItem(model.ItemInput{Name: "Python 脚本", Kind: strPtr(model.KindFile), Subtype: strPtr("script_other"), FilePath: strPtr(script)}, false)
	if err != nil {
		t.Fatal(err)
	}
	detail2, _ := h2.st.ItemDetailByID(res2.Item.ID)
	launchRes, err := h2.mgr.Launch(*detail2, LaunchOptions{})
	if err != nil {
		if !strings.Contains(err.Error(), "未找到可用的 Python 解释器") {
			t.Fatalf("无 Python 时应给出中文引导：%v", err)
		}
		t.Logf("当前环境未检测到 Python，已返回预期提示：%v", err)
		return
	}
	info := waitForStatus(t, h2, launchRes.RunID, model.StatusExited, 15*time.Second)
	if info.ExitCode == nil || *info.ExitCode != 0 {
		t.Fatalf("Python 脚本退出码异常：%+v", info.ExitCode)
	}
	lines := strings.Join(h2.mgr.GetRunOutput(launchRes.RunID).Lines, "\n")
	if !strings.Contains(lines, "py-ok") {
		t.Fatalf("Python 脚本输出异常：%q", lines)
	}
}

func TestBuildPlanExternalModeAndErrors(t *testing.T) {
	h := newHarness(t, "")
	detail := model.ItemDetail{
		ID: "i1", Name: "命令", Kind: model.KindCommand, Command: "echo hi", Shell: model.ShellCMD,
		RunMode: model.RunModeExternal, KeepWindowOpen: true,
	}
	workDir := t.TempDir()
	plan, err := h.mgr.buildPlan(detail, model.RunModeExternal, workDir, "", "00000000-0000-0000-0000-000000000001")
	if err != nil {
		t.Fatalf("构造外部运行计划失败：%v", err)
	}
	if !plan.spawn.NewConsole || plan.spawn.CaptureIO {
		t.Fatalf("外部模式应使用新控制台且不捕获管道：%+v", plan.spawn)
	}
	if !strings.Contains(plan.spawn.CmdLine, "/k") || !strings.Contains(plan.spawn.CmdLine, "run.cmd") {
		t.Fatalf("保留窗口的外部命令应使用 /k：%q", plan.spawn.CmdLine)
	}
	cleanupTempDir(plan.tempDir)

	if _, err := h.mgr.buildPlan(detail, model.RunModeInApp, filepath.Join(t.TempDir(), "missing-dir"), "", "00000000-0000-0000-0000-000000000002"); err == nil || !strings.Contains(err.Error(), "工作目录不存在") {
		t.Fatalf("缺失工作目录应报错：%v", err)
	}

	missing := model.ItemDetail{ID: "i2", Name: "缺失文件", Kind: model.KindFile, Subtype: "script_cmd", FilePath: `C:\nope\missing.cmd`}
	if _, err := h.mgr.Launch(missing, LaunchOptions{}); err == nil || !strings.Contains(err.Error(), "文件路径已失效") {
		t.Fatalf("缺失脚本应中文报错：%v", err)
	}
	unsupported := model.ItemDetail{ID: "i3", Name: "其他脚本", Kind: model.KindFile, Subtype: "script_other", FilePath: writeTempFile(t, ".mjs", "console.log(1)")}
	if _, err := h.mgr.Launch(unsupported, LaunchOptions{}); err == nil || !strings.Contains(err.Error(), "暂不支持直接运行") {
		t.Fatalf("不支持的脚本类型应报错：%v", err)
	}
}

func writeTempFile(t *testing.T, ext, content string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "demo"+ext)
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestAutoBackupFreeRecoverStaleTempRun(t *testing.T) {
	h := newHarness(t, "")
	stale := filepath.Join(h.dataDir, "temp-run", "11111111-1111-1111-1111-111111111111")
	if err := os.MkdirAll(stale, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(stale, "run.cmd"), []byte("echo"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := h.mgr.Recover(); err != nil {
		t.Fatalf("恢复失败：%v", err)
	}
	if _, err := os.Stat(stale); !os.IsNotExist(err) {
		t.Fatal("启动恢复应清理过期临时脚本目录")
	}
}
