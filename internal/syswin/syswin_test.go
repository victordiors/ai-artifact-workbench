package syswin

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestShellBuildersAndCalls(t *testing.T) {
	if got := BuildExplorerSelectCmdLine(`C:\a b\c.txt`); got != `explorer.exe /select,"C:\a b\c.txt"` {
		t.Fatalf("定位命令构造异常：%q", got)
	}
	if got := BuildExplorerOpenCmdLine(`C:\a b`); got != `explorer.exe "C:\a b"` {
		t.Fatalf("打开目录命令构造异常：%q", got)
	}
	if err := OpenItemWithDefaultApp(`C:\definitely-not-exist-xyz\a.txt`, "", ""); err == nil {
		t.Fatal("不存在文件应报错")
	}
	if err := OpenDirectory(`C:\definitely-not-exist-xyz`); err == nil {
		t.Fatal("不存在目录应报错")
	}

	var calls []string
	origShell, origExplorer := shellExecuteInvoker, explorerLauncher
	defer func() {
		shellExecuteInvoker, explorerLauncher = origShell, origExplorer
	}()
	shellExecuteInvoker = func(verb, file, params, workDir string) error {
		calls = append(calls, "shell:"+verb+":"+file+":"+params)
		return nil
	}
	explorerLauncher = func(cmdline string) error {
		calls = append(calls, "explorer:"+cmdline)
		return nil
	}
	dir := t.TempDir()
	file := filepath.Join(dir, "文档 1.txt")
	if err := os.WriteFile(file, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := OpenItemWithDefaultApp(file, "--flag", dir); err != nil {
		t.Fatalf("打开文件失败：%v", err)
	}
	if err := OpenDirectory(dir); err != nil {
		t.Fatalf("打开目录失败：%v", err)
	}
	if err := RevealInExplorer(file); err != nil {
		t.Fatalf("定位文件失败：%v", err)
	}
	if err := OpenProperties(file); err != nil {
		t.Fatalf("打开属性失败：%v", err)
	}
	if len(calls) != 4 || !strings.HasPrefix(calls[0], "shell:open:") || !strings.Contains(calls[1], `explorer.exe "`) || !strings.Contains(calls[2], `/select,"`+file+`"`) || !strings.HasPrefix(calls[3], "shell:properties:") {
		t.Fatalf("外壳调用记录异常：%+v", calls)
	}

	// 属性失败时回退定位
	shellExecuteInvoker = func(verb, file, params, workDir string) error {
		if verb == "properties" {
			return os.ErrInvalid
		}
		return nil
	}
	explorerLauncher = func(string) error { return nil }
	if err := OpenProperties(file); err != nil {
		t.Fatalf("属性失败应回退到定位：%v", err)
	}
}

func TestOpenURL(t *testing.T) {
	var calls []string
	origShell := shellExecuteInvoker
	defer func() { shellExecuteInvoker = origShell }()
	shellExecuteInvoker = func(verb, file, params, workDir string) error {
		calls = append(calls, verb+":"+file+":"+params+":"+workDir)
		return nil
	}
	if err := OpenURL("https://example.com/demo?x=1"); err != nil {
		t.Fatalf("打开合法网址失败：%v", err)
	}
	if len(calls) != 1 || calls[0] != "open:https://example.com/demo?x=1::" {
		t.Fatalf("网址打开调用异常：%+v", calls)
	}
	for _, invalid := range []string{"", "ftp://example.com", "javascript:alert(1)", "http://", "C:\\demo\\a.exe"} {
		if err := OpenURL(invalid); err == nil {
			t.Fatalf("非法网址应报错：%q", invalid)
		}
	}
	shellExecuteInvoker = func(verb, file, params, workDir string) error { return os.ErrInvalid }
	if err := OpenURL("http://127.0.0.1:5173"); err == nil || !strings.Contains(err.Error(), "无法打开页面") {
		t.Fatalf("外壳失败应返回中文错误：%v", err)
	}
}

func TestAutoStartRegistry(t *testing.T) {
	orig := AutoStartValueName
	AutoStartValueName = "AIArtifactWorkbench-UnitTest-" + strings.ReplaceAll(uuid.NewString(), "-", "")
	defer func() {
		_ = SetAutoStart(false, "")
		AutoStartValueName = orig
	}()
	if IsAutoStartEnabled() {
		t.Fatal("测试值初始不应存在")
	}
	exe := `C:\Program Files\AI产物工作台\AI产物工作台.exe`
	if err := SetAutoStart(true, exe); err != nil {
		t.Fatalf("写入开机启动失败：%v", err)
	}
	if !IsAutoStartEnabled() {
		t.Fatal("写入后应查询到开机启动")
	}
	if got := BuildAutoStartCommand(exe); got != `"`+exe+`" --background` {
		t.Fatalf("启动命令异常：%q", got)
	}
	if err := SetAutoStart(false, ""); err != nil {
		t.Fatalf("关闭开机启动失败：%v", err)
	}
	if IsAutoStartEnabled() {
		t.Fatal("关闭后不应再存在")
	}
}

func TestExtractIconAndUploadedIcon(t *testing.T) {
	exe := filepath.Join(os.Getenv("SystemRoot"), "System32", "notepad.exe")
	if _, err := os.Stat(exe); err == nil {
		dataURL, err := ExtractAppIconDataURL(exe)
		if err != nil {
			t.Fatalf("提取程序图标失败：%v", err)
		}
		if !strings.HasPrefix(dataURL, "data:image/png;base64,") {
			t.Fatalf("图标应为 PNG data URL：%q", dataURL[:40])
		}
		raw, _ := base64.StdEncoding.DecodeString(strings.TrimPrefix(dataURL, "data:image/png;base64,"))
		pngData := string(raw)
		_ = pngData
		img, err := png.Decode(bytes.NewReader(raw))
		if err != nil || img.Bounds().Dx() <= 0 {
			t.Fatalf("提取的图标不是有效 PNG：%v", err)
		}
	} else {
		t.Skip("系统缺少 notepad.exe，跳过真实图标提取")
	}
	if _, err := ExtractAppIconDataURL(filepath.Join(t.TempDir(), "missing.exe")); err == nil || !strings.Contains(err.Error(), "未能从该程序读取图标") {
		t.Fatalf("缺失程序应中文报错：%v", err)
	}
	// 任意已存在文件（如 Word 文档）都应能读取系统关联的原始图标。
	docPath := filepath.Join(t.TempDir(), "季度报告.docx")
	if err := os.WriteFile(docPath, []byte("doc"), 0o644); err != nil {
		t.Fatal(err)
	}
	if docIcon, err := ExtractAppIconDataURL(docPath); err != nil || !strings.HasPrefix(docIcon, "data:image/png;base64,") {
		t.Fatalf("文档文件应读取系统原始图标：err=%v icon=%q", err, docIcon)
	}

	dataDir := t.TempDir()
	src := image.NewNRGBA(image.Rect(0, 0, 64, 32))
	for y := 0; y < 32; y++ {
		for x := 0; x < 64; x++ {
			src.SetNRGBA(x, y, color.NRGBA{R: 200, G: 100, B: 50, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, src); err != nil {
		t.Fatal(err)
	}
	dataURL := "data:image/png;base64," + base64.StdEncoding.EncodeToString(buf.Bytes())
	stored, err := SaveUploadedIcon(dataDir, dataURL)
	if err != nil {
		t.Fatalf("保存上传图标失败：%v", err)
	}
	if !strings.HasPrefix(stored, "icons/") || !strings.HasSuffix(stored, ".png") {
		t.Fatalf("存储路径异常：%q", stored)
	}
	info, err := os.Stat(filepath.Join(dataDir, filepath.FromSlash(stored)))
	if err != nil {
		t.Fatalf("图标文件未落盘：%v", err)
	}
	_ = info
	fileData, _ := os.ReadFile(filepath.Join(dataDir, filepath.FromSlash(stored)))
	decoded, err := png.Decode(bytes.NewReader(fileData))
	if err != nil || decoded.Bounds().Dx() != 128 || decoded.Bounds().Dy() != 128 {
		t.Fatalf("图标应缩放为 128×128：%v %v", err, decoded.Bounds())
	}
	resolved := ResolveIconDataURL(dataDir, stored)
	if !strings.HasPrefix(resolved, "data:image/png;base64,") {
		t.Fatalf("存储图标应解析为 data URL：%q", resolved)
	}
	// 系统提取图标按原始尺寸保存，不做放大。
	extractedStored, err := SaveExtractedIcon(dataDir, dataURL)
	if err != nil {
		t.Fatalf("保存提取图标失败：%v", err)
	}
	extractedFile, err := os.ReadFile(filepath.Join(dataDir, filepath.FromSlash(extractedStored)))
	if err != nil {
		t.Fatalf("提取图标文件未落盘：%v", err)
	}
	extractedImg, err := png.Decode(bytes.NewReader(extractedFile))
	if err != nil || extractedImg.Bounds().Dx() != 64 || extractedImg.Bounds().Dy() != 32 {
		t.Fatalf("提取图标应保持原始尺寸：%v %v", err, extractedImg.Bounds())
	}
	if _, err := SaveExtractedIcon(dataDir, "data:image/png;base64,AAAA"); err == nil {
		t.Fatal("损坏的提取图标应报错")
	}
	if _, err := SaveUploadedIcon(dataDir, "data:text/plain;base64,aaa"); err == nil {
		t.Fatal("非法格式应报错")
	}
	// 孤儿清理：保留被引用文件
	orphan := filepath.Join(dataDir, "icons", uuid.NewString()+".png")
	if err := os.WriteFile(orphan, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	userFile := filepath.Join(dataDir, "用户文件.txt")
	if err := os.WriteFile(userFile, []byte("keep"), 0o644); err != nil {
		t.Fatal(err)
	}
	removed := CleanupOrphanIcons(dataDir, map[string]bool{stored: true, extractedStored: true})
	if removed != 1 {
		t.Fatalf("应清理 1 个孤儿图标，实际 %d", removed)
	}
	if _, err := os.Stat(orphan); !os.IsNotExist(err) {
		t.Fatal("孤儿图标应被删除")
	}
	if _, err := os.Stat(filepath.Join(dataDir, filepath.FromSlash(stored))); err != nil {
		t.Fatal("被引用图标应保留")
	}
	if _, err := os.Stat(userFile); err != nil {
		t.Fatal("用户文件必须保留")
	}
}

func TestCleanupStaleTempRun(t *testing.T) {
	dataDir := t.TempDir()
	tempRoot := filepath.Join(dataDir, "temp-run")
	if err := os.MkdirAll(tempRoot, 0o755); err != nil {
		t.Fatal(err)
	}
	activeID := uuid.NewString()
	staleID := uuid.NewString()
	userDir := "我的脚本备份"
	for _, name := range []string{activeID, staleID, userDir} {
		if err := os.MkdirAll(filepath.Join(tempRoot, name), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(tempRoot, name, "a.txt"), []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	userFile := filepath.Join(tempRoot, "用户文件.txt")
	if err := os.WriteFile(userFile, []byte("keep"), 0o644); err != nil {
		t.Fatal(err)
	}
	removed := CleanupStaleTempRun(dataDir, map[string]bool{activeID: true})
	if removed != 1 {
		t.Fatalf("应只清理 1 个过期目录，实际 %d", removed)
	}
	if _, err := os.Stat(filepath.Join(tempRoot, staleID)); !os.IsNotExist(err) {
		t.Fatal("过期目录应被清理")
	}
	if _, err := os.Stat(filepath.Join(tempRoot, activeID)); err != nil {
		t.Fatal("活动目录必须保留")
	}
	if _, err := os.Stat(filepath.Join(tempRoot, userDir)); err != nil {
		t.Fatal("非运行目录格式的用户目录必须保留")
	}
	if _, err := os.Stat(userFile); err != nil {
		t.Fatal("temp-run 根下用户文件必须保留")
	}
}
