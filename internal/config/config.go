package config

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
)

// Config 是 config.json 中保存的非敏感运行时配置。
type Config struct {
	MCPEnabled       bool   `json:"mcpEnabled"`
	MCPHost          string `json:"mcpHost"`
	MCPPort          int    `json:"mcpPort"`
	AutoBackup       bool   `json:"autoBackup"`
	OpenAtLogin      bool   `json:"openAtLogin"`
	ClientProjectDir string `json:"clientProjectDir"`
	PythonPath       string `json:"pythonPath"`
	Language         string `json:"language"`
}

// NormalizeLanguage 返回界面与 MCP 提示词使用的语言：仅支持 en / zh，非法值回退英文。
func NormalizeLanguage(lang string) string {
	switch strings.ToLower(strings.TrimSpace(lang)) {
	case "zh", "zh-cn", "zh_cn":
		return "zh"
	default:
		return "en"
	}
}

// DefaultConfig 返回默认运行配置：开启 MCP、端口 17865、开启自动备份、关闭开机启动、默认英文。
func DefaultConfig() Config {
	return Config{
		MCPEnabled: true,
		MCPHost:    FixedHost,
		MCPPort:    DefaultPort,
		AutoBackup: true,
		Language:   "en",
	}
}

// NormalizeConfig 修正非法配置值：主机固定 127.0.0.1，端口非法时回退默认端口。
func NormalizeConfig(cfg Config) Config {
	cfg.MCPHost = FixedHost
	if cfg.MCPPort < 1 || cfg.MCPPort > 65535 {
		cfg.MCPPort = DefaultPort
	}
	cfg.PythonPath = strings.TrimSpace(cfg.PythonPath)
	cfg.ClientProjectDir = strings.TrimSpace(cfg.ClientProjectDir)
	cfg.Language = NormalizeLanguage(cfg.Language)
	return cfg
}

// LoadConfig 读取 config.json；文件不存在时返回默认配置。
func LoadConfig(dataDir string) (Config, error) {
	data, err := os.ReadFile(ConfigPath(dataDir))
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return DefaultConfig(), nil
		}
		return Config{}, fmt.Errorf("读取工作台配置失败：%w", err)
	}
	cfg := DefaultConfig()
	if len(strings.TrimSpace(string(data))) > 0 {
		if err := json.Unmarshal(data, &cfg); err != nil {
			return Config{}, fmt.Errorf("工作台配置文件内容损坏，已回退默认配置：%w", err)
		}
	}
	return NormalizeConfig(cfg), nil
}

// SaveConfig 原子写入 config.json。
func SaveConfig(dataDir string, cfg Config) error {
	cfg = NormalizeConfig(cfg)
	payload, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return fmt.Errorf("保存工作台配置失败：%w", err)
	}
	if err := os.MkdirAll(dataDir, 0o755); err != nil {
		return fmt.Errorf("保存工作台配置失败：%w", err)
	}
	if err := writeFileAtomic(ConfigPath(dataDir), payload); err != nil {
		return fmt.Errorf("保存工作台配置失败：%w", err)
	}
	return nil
}
