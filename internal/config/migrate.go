package config

import (
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"ai-artifact-workbench/internal/model"
)

// ValidateMigrationTarget 校验新数据目录的合法性。
func ValidateMigrationTarget(oldDir, newDir string) (string, error) {
	raw := strings.TrimSpace(newDir)
	if raw == "" {
		return "", fmt.Errorf("请选择或填写新的数据目录路径。")
	}
	if !filepath.IsAbs(raw) {
		return "", fmt.Errorf("新的数据目录必须填写完整的绝对路径。")
	}
	cleanNew := filepath.Clean(raw)
	cleanOld := filepath.Clean(oldDir)
	if strings.EqualFold(cleanNew, cleanOld) {
		return "", fmt.Errorf("新的数据目录不能与当前数据目录相同。")
	}
	if isDriveRoot(cleanNew) {
		return "", fmt.Errorf("不能直接使用磁盘根目录作为数据目录，请选择独立的文件夹。")
	}
	rel, err := filepath.Rel(cleanOld, cleanNew)
	if err == nil && rel != "." && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return "", fmt.Errorf("新的数据目录不能位于当前数据目录内部，请选择其他位置。")
	}
	if err := os.MkdirAll(cleanNew, 0o755); err != nil {
		return "", fmt.Errorf("无法创建新的数据目录，请检查路径是否可写：%w", err)
	}
	probe, err := os.CreateTemp(cleanNew, ".workbench-write-test-*")
	if err != nil {
		return "", fmt.Errorf("新的数据目录不可写，请选择其他位置。")
	}
	probeName := probe.Name()
	_ = probe.Close()
	_ = os.Remove(probeName)
	if _, err := os.Stat(filepath.Join(cleanNew, "workbench.db")); err == nil {
		return "", fmt.Errorf("目标目录已包含工作台数据，请选择其他目录。")
	}
	if _, err := os.Stat(filepath.Join(cleanNew, "config.json")); err == nil {
		return "", fmt.Errorf("目标目录已包含工作台配置，请选择其他目录。")
	}
	return cleanNew, nil
}

func isDriveRoot(p string) bool {
	if filepath.Dir(p) == p {
		return true
	}
	if len(p) == 3 && p[1] == ':' && (p[2] == '\\' || p[2] == '/') {
		return true
	}
	return false
}

type migrationTracker struct {
	createdDirs  []string
	createdFiles []string
	dirExisted   bool
	newDir       string
}

func (t *migrationTracker) ensureDir(path string) error {
	if _, err := os.Stat(path); err == nil {
		return nil
	}
	if err := os.MkdirAll(path, 0o755); err != nil {
		return err
	}
	t.createdDirs = append(t.createdDirs, path)
	return nil
}

func (t *migrationTracker) trackFile(path string) {
	t.createdFiles = append(t.createdFiles, path)
}

func (t *migrationTracker) rollback() {
	for i := len(t.createdFiles) - 1; i >= 0; i-- {
		_ = os.Remove(t.createdFiles[i])
	}
	for i := len(t.createdDirs) - 1; i >= 0; i-- {
		_ = os.Remove(t.createdDirs[i])
	}
	if !t.dirExisted {
		_ = os.RemoveAll(t.newDir)
	}
}

// CopyDataDir 将旧数据目录完整复制到新目录，数据库通过调用方提供的 vacuum 回调生成一致性快照。
// 任何一步失败都会清理本次在新目录创建的内容，原目录保持不动。
func CopyDataDir(oldDir, newDir string, vacuum func(destDBPath string) error, emit func(stage string, percent int, message string)) error {
	cleanOld := filepath.Clean(oldDir)
	cleanNew := filepath.Clean(newDir)
	notify := func(stage string, percent int, message string) {
		if emit != nil {
			emit(stage, percent, message)
		}
	}

	tracker := &migrationTracker{newDir: cleanNew}
	if _, err := os.Stat(cleanNew); err == nil {
		tracker.dirExisted = true
	}

	fail := func(err error) error {
		tracker.rollback()
		return err
	}

	notify("prepare", 5, "正在准备新的数据目录…")
	if err := tracker.ensureDir(cleanNew); err != nil {
		return fail(fmt.Errorf("创建新的数据目录失败：%w", err))
	}
	for _, sub := range []string{BackupsDir(cleanNew), IconsDir(cleanNew), TempRunDir(cleanNew), LogsDir(cleanNew)} {
		if err := tracker.ensureDir(sub); err != nil {
			return fail(fmt.Errorf("创建数据子目录失败：%w", err))
		}
	}

	notify("copy-config", 15, "正在复制配置文件…")
	if src := ConfigPath(cleanOld); fileExists(src) {
		dst := ConfigPath(cleanNew)
		tracker.trackFile(dst)
		if err := copyFile(src, dst); err != nil {
			return fail(fmt.Errorf("复制配置文件失败：%w", err))
		}
	}

	notify("copy-backups", 30, "正在复制备份文件…")
	if err := copyDirFiles(BackupsDir(cleanOld), BackupsDir(cleanNew), tracker, func(string) bool { return true }); err != nil {
		return fail(fmt.Errorf("复制备份文件失败：%w", err))
	}

	notify("copy-icons", 50, "正在复制图标缓存…")
	if err := copyDirFiles(IconsDir(cleanOld), IconsDir(cleanNew), tracker, func(string) bool { return true }); err != nil {
		return fail(fmt.Errorf("复制图标缓存失败：%w", err))
	}

	notify("copy-logs", 65, "正在复制运行日志…")
	if err := copyDirFiles(LogsDir(cleanOld), LogsDir(cleanNew), tracker, func(string) bool { return true }); err != nil {
		return fail(fmt.Errorf("复制运行日志失败：%w", err))
	}

	notify("copy-db", 80, "正在生成数据库一致性快照…")
	dbDst := DBPath(cleanNew)
	tmpDB := dbDst + ".tmp"
	tracker.trackFile(tmpDB)
	tracker.trackFile(dbDst)
	if err := vacuum(tmpDB); err != nil {
		_ = os.Remove(tmpDB)
		return fail(fmt.Errorf("生成数据库快照失败：%w", err))
	}
	if err := os.Rename(tmpDB, dbDst); err != nil {
		_ = os.Remove(tmpDB)
		return fail(fmt.Errorf("写入新数据库文件失败：%w", err))
	}
	notify("done", 100, "数据目录迁移完成")
	return nil
}

func fileExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		_ = out.Close()
		return err
	}
	if err := out.Sync(); err != nil {
		_ = out.Close()
		return err
	}
	return out.Close()
}

func copyDirFiles(srcDir, dstDir string, tracker *migrationTracker, include func(name string) bool) error {
	entries, err := os.ReadDir(srcDir)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		if !include(name) {
			continue
		}
		dst := filepath.Join(dstDir, name)
		tracker.trackFile(dst)
		if err := copyFile(filepath.Join(srcDir, name), dst); err != nil {
			return err
		}
	}
	return nil
}

// DataDirUsage 统计数据目录内数据库、图标与备份占用的字节数。
type DataDirUsage struct {
	DatabaseBytes int64
	IconsBytes    int64
	BackupsBytes  int64
}

func statFileSize(path string) int64 {
	info, err := os.Stat(path)
	if err != nil {
		return 0
	}
	return info.Size()
}

func dirFilesSize(dir string) int64 {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return 0
	}
	var total int64
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		if info, err := entry.Info(); err == nil {
			total += info.Size()
		}
	}
	return total
}

// ComputeUsage 统计数据目录占用。
func ComputeUsage(dataDir string) DataDirUsage {
	db := statFileSize(DBPath(dataDir)) + statFileSize(DBPath(dataDir)+"-wal") + statFileSize(DBPath(dataDir)+"-shm")
	return DataDirUsage{
		DatabaseBytes: db,
		IconsBytes:    dirFilesSize(IconsDir(dataDir)),
		BackupsBytes:  dirFilesSize(BackupsDir(dataDir)),
	}
}

// NormalizeInputPath 规整用户输入的数据目录路径。
func NormalizeInputPath(input string) string {
	return model.NormalizeWindowsPath(input)
}
