package syswin

import (
	"errors"
	"fmt"
	"os"
	"strings"

	"golang.org/x/sys/windows/registry"
)

const autoStartRunKey = `Software\Microsoft\Windows\CurrentVersion\Run`

// AutoStartValueName 是注册表开机启动值名；测试可临时替换后还原。
var AutoStartValueName = "AIArtifactWorkbench"

// BuildAutoStartCommand 构造开机启动命令行。
func BuildAutoStartCommand(exePath string) string {
	return `"` + strings.TrimSpace(exePath) + `" --background`
}

// SetAutoStart 写入或删除当前用户的开机启动项。
func SetAutoStart(enabled bool, exePath string) error {
	if enabled {
		if strings.TrimSpace(exePath) == "" {
			return fmt.Errorf("无法获取程序路径，开机启动设置未生效。")
		}
		key, _, err := registry.CreateKey(registry.CURRENT_USER, autoStartRunKey, registry.SET_VALUE|registry.QUERY_VALUE)
		if err != nil {
			return fmt.Errorf("写入开机启动设置失败：%w", err)
		}
		defer key.Close()
		if err := key.SetStringValue(AutoStartValueName, BuildAutoStartCommand(exePath)); err != nil {
			return fmt.Errorf("写入开机启动设置失败：%w", err)
		}
		return nil
	}
	key, err := registry.OpenKey(registry.CURRENT_USER, autoStartRunKey, registry.SET_VALUE)
	if err != nil {
		if errors.Is(err, registry.ErrNotExist) || errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return fmt.Errorf("关闭开机启动失败：%w", err)
	}
	defer key.Close()
	if err := key.DeleteValue(AutoStartValueName); err != nil {
		if errors.Is(err, registry.ErrNotExist) {
			return nil
		}
		return fmt.Errorf("关闭开机启动失败：%w", err)
	}
	return nil
}

// IsAutoStartEnabled 查询当前用户注册表中是否启用了开机启动。
func IsAutoStartEnabled() bool {
	key, err := registry.OpenKey(registry.CURRENT_USER, autoStartRunKey, registry.QUERY_VALUE)
	if err != nil {
		return false
	}
	defer key.Close()
	value, _, err := key.GetStringValue(AutoStartValueName)
	if err != nil {
		return false
	}
	return strings.TrimSpace(value) != ""
}
