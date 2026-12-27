package clients

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

const (
	TargetTraeGlobal  = "trae-global"
	TargetTraeProject = "trae-project"
	TargetCodex       = "codex"

	MethodHTTP  = "http"
	MethodStdio = "stdio"

	ServerKey = "ai-artifact-workbench"

	DefaultPort = 17865
	MaskValue   = "••••••"
)

// Runtime 保存生成与定位客户端配置所需的运行时信息。
type Runtime struct {
	AppDir           string
	AppExePath       string
	BridgePath       string
	URL              string
	Port             int
	Token            string
	ProjectDir       string
	AppData          string
	UserProfile      string
	CodexHome        string
	TraeGlobalConfig string
}

// Target 描述一个可接入的客户端配置目标。
type Target struct {
	ID     string
	Name   string
	Path   string
	Exists bool
	Reason string
}

// RuntimeFromEnv 从环境变量解析配置路径覆盖项，便于测试隔离。
func RuntimeFromEnv(appDir string) Runtime {
	if strings.TrimSpace(appDir) == "" {
		if exe, err := os.Executable(); err == nil {
			appDir = filepath.Dir(exe)
		}
	}
	appData := strings.TrimSpace(os.Getenv("APPDATA"))
	if appData == "" {
		appData, _ = os.UserConfigDir()
	}
	profile := strings.TrimSpace(os.Getenv("USERPROFILE"))
	if profile == "" {
		profile, _ = os.UserHomeDir()
	}
	bridgePath := ""
	if appDir != "" {
		bridgePath = filepath.Join(appDir, "mcp-bridge.exe")
	}
	return Runtime{
		AppDir:           appDir,
		BridgePath:       bridgePath,
		Port:             DefaultPort,
		AppData:          appData,
		UserProfile:      profile,
		CodexHome:        strings.TrimSpace(os.Getenv("CODEX_HOME")),
		TraeGlobalConfig: strings.TrimSpace(os.Getenv("WORKBENCH_TRAE_GLOBAL_CONFIG")),
	}
}

// WithRuntime 返回带当前端口、口令、项目目录与实际程序路径的副本。
func (r Runtime) WithRuntime(port int, token, projectDir, appExePath string) Runtime {
	out := r
	if port > 0 {
		out.Port = port
	}
	out.Token = token
	out.ProjectDir = strings.TrimSpace(projectDir)
	if strings.TrimSpace(appExePath) != "" {
		out.AppExePath = appExePath
		out.AppDir = filepath.Dir(appExePath)
		out.BridgePath = filepath.Join(out.AppDir, "mcp-bridge.exe")
	}
	return out
}

func (r Runtime) effectivePort() int {
	if r.Port <= 0 {
		return DefaultPort
	}
	return r.Port
}

// Endpoint 返回本机 MCP Streamable HTTP 地址。
func (r Runtime) Endpoint() string {
	if strings.TrimSpace(r.URL) != "" {
		return strings.TrimSpace(r.URL)
	}
	return fmt.Sprintf("http://127.0.0.1:%d/mcp", r.effectivePort())
}

// Bearer 返回鉴权头取值。
func (r Runtime) Bearer() string {
	return "Bearer " + r.Token
}

// TraeGlobalPath 按计划中的优先级解析 TRAE 全局配置文件路径。
func (r Runtime) TraeGlobalPath() (string, error) {
	if p := strings.TrimSpace(r.TraeGlobalConfig); p != "" {
		return filepath.Clean(p), nil
	}
	if strings.TrimSpace(r.AppData) == "" {
		return "", errors.New("无法确定 APPDATA 目录，因而无法定位 TRAE 全局配置文件。")
	}
	preferred := filepath.Join(r.AppData, "Trae", "User", "mcp.json")
	if fileExists(preferred) {
		return preferred, nil
	}
	return filepath.Join(r.AppData, "Trae CN", "User", "mcp.json"), nil
}

// TraeProjectPath 返回当前项目的 TRAE 配置文件路径；未选择项目目录时返回空字符串。
func (r Runtime) TraeProjectPath() string {
	dir := strings.TrimSpace(r.ProjectDir)
	if dir == "" {
		return ""
	}
	return filepath.Join(dir, ".trae", "mcp.json")
}

// CodexConfigPath 返回 Codex 的 TOML 配置文件路径。
func (r Runtime) CodexConfigPath() (string, error) {
	base := strings.TrimSpace(r.CodexHome)
	if base == "" {
		profile := strings.TrimSpace(r.UserProfile)
		if profile == "" {
			profile = strings.TrimSpace(os.Getenv("USERPROFILE"))
		}
		if profile == "" {
			home, err := os.UserHomeDir()
			if err != nil || home == "" {
				return "", errors.New("无法确定用户目录，因而无法定位 Codex 配置文件。")
			}
			profile = home
		}
		base = filepath.Join(profile, ".codex")
	}
	return filepath.Join(base, "config.toml"), nil
}

// ResolveTarget 解析单个客户端配置目标。
func (r Runtime) ResolveTarget(targetID string) (Target, error) {
	switch targetID {
	case TargetTraeGlobal:
		path, err := r.TraeGlobalPath()
		if err != nil {
			return Target{ID: targetID, Name: "编辑器全局接入", Reason: err.Error()}, nil
		}
		return Target{ID: targetID, Name: "编辑器全局接入", Path: path, Exists: fileExists(path)}, nil
	case TargetTraeProject:
		path := r.TraeProjectPath()
		t := Target{ID: targetID, Name: "编辑器当前项目接入", Path: path}
		if path == "" {
			t.Reason = "尚未选择项目目录，请先在客户端接入页选择项目目录。"
			return t, nil
		}
		t.Exists = fileExists(path)
		return t, nil
	case TargetCodex:
		path, err := r.CodexConfigPath()
		if err != nil {
			return Target{ID: targetID, Name: "命令行助手接入", Reason: err.Error()}, nil
		}
		return Target{ID: targetID, Name: "命令行助手接入", Path: path, Exists: fileExists(path)}, nil
	default:
		return Target{}, fmt.Errorf("未知的客户端配置目标：%s", targetID)
	}
}

// ResolveTargetPath 返回目标配置文件路径，解析失败时返回空字符串。
func (r Runtime) ResolveTargetPath(targetID string) string {
	t, err := r.ResolveTarget(targetID)
	if err != nil {
		return ""
	}
	return t.Path
}

// ResolveTargets 按固定顺序返回三个客户端配置目标。
func (r Runtime) ResolveTargets() []Target {
	ids := []string{TargetTraeGlobal, TargetTraeProject, TargetCodex}
	out := make([]Target, 0, len(ids))
	for _, id := range ids {
		t, _ := r.ResolveTarget(id)
		out = append(out, t)
	}
	return out
}

// BridgePathOrDefault 返回桥接程序路径。
func (r Runtime) BridgePathOrDefault() string {
	if strings.TrimSpace(r.BridgePath) != "" {
		return r.BridgePath
	}
	if strings.TrimSpace(r.AppDir) != "" {
		return filepath.Join(r.AppDir, "mcp-bridge.exe")
	}
	return "mcp-bridge.exe"
}

func fileExists(path string) bool {
	if strings.TrimSpace(path) == "" {
		return false
	}
	info, err := os.Stat(path)
	if err != nil {
		return false
	}
	return !info.IsDir()
}
