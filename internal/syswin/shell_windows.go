// Package syswin 封装与 Windows 外壳交互的最小能力：打开文件、定位资源管理器、系统属性、开机启动与图标处理。
package syswin

import (
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	shell32             = windows.NewLazySystemDLL("shell32.dll")
	procShellExecuteW   = shell32.NewProc("ShellExecuteW")
	explorerLauncher    = launchExplorerCmdLine
	shellExecuteInvoker = realShellExecute
)

func launchExplorerCmdLine(cmdline string) error {
	cmd := exec.Command("explorer.exe")
	cmd.SysProcAttr = &syscall.SysProcAttr{CmdLine: cmdline}
	if err := cmd.Start(); err != nil {
		return err
	}
	_ = cmd.Process.Release()
	return nil
}

func realShellExecute(verb, file, params, workDir string) error {
	verbPtr, err := windows.UTF16PtrFromString(verb)
	if err != nil {
		return err
	}
	filePtr, err := windows.UTF16PtrFromString(file)
	if err != nil {
		return err
	}
	var paramsPtr *uint16
	if params != "" {
		paramsPtr, err = windows.UTF16PtrFromString(params)
		if err != nil {
			return err
		}
	}
	var dirPtr *uint16
	if workDir != "" {
		dirPtr, err = windows.UTF16PtrFromString(workDir)
		if err != nil {
			return err
		}
	}
	const swShowNormal = 1
	r1, _, callErr := procShellExecuteW.Call(
		0,
		uintptr(unsafe.Pointer(verbPtr)),
		uintptr(unsafe.Pointer(filePtr)),
		uintptr(unsafe.Pointer(paramsPtr)),
		uintptr(unsafe.Pointer(dirPtr)),
		uintptr(swShowNormal),
	)
	if r1 <= 32 {
		if callErr != nil && callErr != syscall.Errno(0) {
			return callErr
		}
		return fmt.Errorf("系统外壳返回错误码 %d", r1)
	}
	return nil
}

// BuildExplorerOpenCmdLine 构造打开目录的资源管理器命令行。
func BuildExplorerOpenCmdLine(dir string) string {
	return `explorer.exe "` + dir + `"`
}

// BuildExplorerSelectCmdLine 构造在资源管理器中选中文件的命令行。
func BuildExplorerSelectCmdLine(path string) string {
	return `explorer.exe /select,"` + path + `"`
}

// OpenItemWithDefaultApp 使用系统默认程序打开普通文件。
func OpenItemWithDefaultApp(path string, launchArguments string, workDir string) error {
	normalized := strings.TrimSpace(path)
	if normalized == "" {
		return fmt.Errorf("文件路径为空，无法打开。")
	}
	info, err := os.Stat(normalized)
	if err != nil || info.IsDir() {
		return fmt.Errorf("文件不存在，无法打开：%s", normalized)
	}
	if strings.TrimSpace(workDir) != "" {
		if info, statErr := os.Stat(workDir); statErr != nil || !info.IsDir() {
			return fmt.Errorf("工作目录不存在：%s，请检查后重试。", workDir)
		}
	}
	if err := shellExecuteInvoker("open", normalized, launchArguments, workDir); err != nil {
		return fmt.Errorf("无法使用默认程序打开「%s」，请确认系统已关联打开方式。", normalized)
	}
	return nil
}

// OpenDirectory 使用资源管理器打开目录。
func OpenDirectory(dir string) error {
	normalized := strings.TrimSpace(dir)
	if normalized == "" {
		return fmt.Errorf("目录路径为空，无法打开。")
	}
	info, err := os.Stat(normalized)
	if err != nil {
		return fmt.Errorf("目录不存在，无法打开：%s", normalized)
	}
	if !info.IsDir() {
		return fmt.Errorf("该路径不是目录，无法打开：%s", normalized)
	}
	if err := explorerLauncher(BuildExplorerOpenCmdLine(normalized)); err != nil {
		return fmt.Errorf("打开目录失败，请确认资源管理器可用：%w", err)
	}
	return nil
}

// RevealInExplorer 在资源管理器中打开并选中指定文件或目录。
func RevealInExplorer(path string) error {
	normalized := strings.TrimSpace(path)
	if normalized == "" {
		return fmt.Errorf("路径为空，无法定位。")
	}
	if _, err := os.Stat(normalized); err != nil {
		return fmt.Errorf("路径不存在，无法在资源管理器中显示：%s", normalized)
	}
	if err := explorerLauncher(BuildExplorerSelectCmdLine(normalized)); err != nil {
		return fmt.Errorf("在资源管理器中定位失败：%w", err)
	}
	return nil
}

// OpenProperties 打开文件的系统属性窗口；失败时回退到在资源管理器中定位。
func OpenProperties(path string) error {
	normalized := strings.TrimSpace(path)
	if normalized == "" {
		return fmt.Errorf("路径为空，无法打开属性。")
	}
	if _, err := os.Stat(normalized); err != nil {
		return fmt.Errorf("路径不存在，无法打开系统属性：%s", normalized)
	}
	if err := shellExecuteInvoker("properties", normalized, "", ""); err != nil {
		if fallbackErr := RevealInExplorer(normalized); fallbackErr == nil {
			return nil
		}
		return fmt.Errorf("未能打开系统属性窗口，已尝试打开所在目录但失败：%s", normalized)
	}
	return nil
}

// OpenWithDefaultApp 供设置页打开配置文件等场景使用，要求路径存在。
func OpenFile(path string) error {
	return OpenItemWithDefaultApp(path, "", "")
}

// OpenURL 使用系统默认浏览器打开 http 或 https 页面地址。
func OpenURL(rawURL string) error {
	normalized := strings.TrimSpace(rawURL)
	if normalized == "" {
		return fmt.Errorf("页面地址为空，无法打开。")
	}
	parsed, err := url.Parse(normalized)
	if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return fmt.Errorf("页面地址格式不正确，仅支持 http 或 https 网址：%s", normalized)
	}
	if err := shellExecuteInvoker("open", normalized, "", ""); err != nil {
		return fmt.Errorf("无法打开页面，请确认系统默认浏览器可用：%s", normalized)
	}
	return nil
}
