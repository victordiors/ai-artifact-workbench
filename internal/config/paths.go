// Package config 负责数据目录解析、引导指针、非敏感运行时配置与数据迁移。
package config

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"ai-artifact-workbench/internal/model"
)

const (
	// DataDirEnv 是覆盖数据目录的环境变量名。
	DataDirEnv = "WORKBENCH_DATA_DIR"
	// AppDirName 是默认数据目录与引导目录名。
	AppDirName = "ai-artifact-workbench"
	// DefaultPort 是 MCP 默认端口。
	DefaultPort = 17865
	// FixedHost 是 MCP 固定监听地址。
	FixedHost = "127.0.0.1"
)

// DefaultDataDir 返回默认数据目录（%LocalAppData%\ai-artifact-workbench）。
func DefaultDataDir() string {
	if local := strings.TrimSpace(os.Getenv("LOCALAPPDATA")); local != "" {
		return filepath.Join(local, AppDirName)
	}
	if cache, err := os.UserCacheDir(); err == nil && cache != "" {
		return filepath.Join(cache, AppDirName)
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, AppDirName)
}

func locationFilePath() string {
	return filepath.Join(DefaultDataDir(), "location.json")
}

type locationFile struct {
	DataDir string `json:"dataDir"`
}

// ReadLocation 读取引导指针中记录的数据目录；不存在或非法时返回空字符串。
func ReadLocation() string {
	data, err := os.ReadFile(locationFilePath())
	if err != nil {
		return ""
	}
	var loc locationFile
	if err := json.Unmarshal(data, &loc); err != nil {
		return ""
	}
	dir := strings.TrimSpace(loc.DataDir)
	if dir == "" || !filepath.IsAbs(dir) {
		return ""
	}
	return filepath.Clean(dir)
}

// WriteLocation 将当前活动数据目录写入默认目录下的引导指针。
func WriteLocation(dataDir string) error {
	dir := filepath.Clean(strings.TrimSpace(dataDir))
	if !filepath.IsAbs(dir) {
		return fmt.Errorf("数据目录必须是绝对路径。")
	}
	if err := os.MkdirAll(DefaultDataDir(), 0o755); err != nil {
		return fmt.Errorf("写入数据目录记录失败：%w", err)
	}
	payload, err := json.MarshalIndent(locationFile{DataDir: dir}, "", "  ")
	if err != nil {
		return fmt.Errorf("写入数据目录记录失败：%w", err)
	}
	return writeFileAtomic(locationFilePath(), payload)
}

// ClearLocation 删除引导指针，用于迁移失败回滚。
func ClearLocation() {
	_ = os.Remove(locationFilePath())
}

// ResolveDataDir 按「环境变量 > 引导指针 > 默认目录」顺序解析当前活动数据目录。
func ResolveDataDir() string {
	if env := strings.TrimSpace(os.Getenv(DataDirEnv)); env != "" {
		if abs, err := filepath.Abs(env); err == nil {
			return filepath.Clean(abs)
		}
		return filepath.Clean(env)
	}
	if loc := ReadLocation(); loc != "" {
		return loc
	}
	return DefaultDataDir()
}

// EnsureLayout 创建数据目录所需的子目录结构。
func EnsureLayout(dataDir string) error {
	dirs := []string{
		dataDir,
		BackupsDir(dataDir),
		IconsDir(dataDir),
		TempRunDir(dataDir),
		LogsDir(dataDir),
	}
	for _, dir := range dirs {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return fmt.Errorf("创建数据目录结构失败：%w", err)
		}
	}
	return nil
}

// BackupsDir 返回备份目录。
func BackupsDir(dataDir string) string { return filepath.Join(dataDir, "backups") }

// IconsDir 返回图标缓存目录。
func IconsDir(dataDir string) string { return filepath.Join(dataDir, "icons") }

// TempRunDir 返回运行临时脚本目录。
func TempRunDir(dataDir string) string { return filepath.Join(dataDir, "temp-run") }

// LogsDir 返回日志目录。
func LogsDir(dataDir string) string { return filepath.Join(dataDir, "logs") }

// DBPath 返回 SQLite 数据库文件路径。
func DBPath(dataDir string) string { return filepath.Join(dataDir, "workbench.db") }

// ConfigPath 返回 config.json 路径。
func ConfigPath(dataDir string) string { return filepath.Join(dataDir, "config.json") }

// AppExePath 返回当前可执行文件绝对路径。
func AppExePath() string {
	exe, err := os.Executable()
	if err != nil {
		return ""
	}
	if resolved, err := filepath.EvalSymlinks(exe); err == nil {
		exe = resolved
	}
	return filepath.Clean(exe)
}

// writeFileAtomic 通过临时文件 + 替换方式原子写入。
func writeFileAtomic(path string, data []byte) error {
	dir := filepath.Dir(path)
	tmp, err := os.CreateTemp(dir, ".tmp-*")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpName)
		}
	}()
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Rename(tmpName, path); err != nil {
		return err
	}
	cleanup = false
	return nil
}

// TimeStamp 返回备份文件名使用的时间戳片段。
func TimeStamp(t time.Time) string {
	return t.Format("20060102-150405")
}

// NewBackupRecord 构造界面展示用备份记录。
func NewBackupRecord(path string, info os.FileInfo) model.BackupRecord {
	return model.BackupRecord{
		ID:        info.Name(),
		Name:      info.Name(),
		Time:      info.ModTime().UnixMilli(),
		SizeLabel: formatSizeLabel(info.Size()),
		Kind:      BackupKind(info.Name()),
	}
}

func formatSizeLabel(size int64) string {
	if size < 1024 {
		return fmt.Sprintf("%d 字节", size)
	}
	kb := float64(size) / 1024
	if kb < 1024 {
		return fmt.Sprintf("%.1f KB", kb)
	}
	mb := kb / 1024
	return fmt.Sprintf("%.2f MB", mb)
}
