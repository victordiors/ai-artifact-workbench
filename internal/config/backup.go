package config

import (
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"ai-artifact-workbench/internal/model"
)

const (
	// BackupPrefix 是自动与手动备份文件前缀。
	BackupPrefix = "workbench"
	// PreImportPrefix 是替换导入前自动备份文件前缀。
	PreImportPrefix = "workbench-pre-import"
	// PreRestorePrefix 是从备份恢复前自动生成的安全快照前缀。
	PreRestorePrefix = "workbench-pre-restore"
	// MaxBackups 是保留的备份文件数量上限。
	MaxBackups = 20
)

// BackupKind 根据文件名判断备份类型，供界面显示可读标题。
func BackupKind(name string) string {
	switch {
	case strings.HasPrefix(name, PreImportPrefix+"-"):
		return "pre-import"
	case strings.HasPrefix(name, PreRestorePrefix+"-"):
		return "pre-restore"
	case strings.HasPrefix(name, BackupPrefix+"-"):
		return "backup"
	default:
		return "backup"
	}
}

// ValidateBackupName 校验备份文件名，并返回备份目录内的完整路径。
func ValidateBackupName(dataDir, name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" || name != filepath.Base(name) || strings.ContainsAny(name, `/\`) {
		return "", fmt.Errorf("备份文件名不合法")
	}
	if !strings.HasPrefix(name, BackupPrefix) || !strings.HasSuffix(strings.ToLower(name), ".db") {
		return "", fmt.Errorf("备份文件名不合法")
	}
	full := filepath.Join(BackupsDir(dataDir), name)
	info, err := os.Stat(full)
	if err != nil || info.IsDir() {
		return "", fmt.Errorf("未找到该备份文件，可能已被删除")
	}
	return full, nil
}

// DeleteBackupFile 删除指定备份文件。
func DeleteBackupFile(dataDir, name string) error {
	full, err := ValidateBackupName(dataDir, name)
	if err != nil {
		return err
	}
	return os.Remove(full)
}

// BackupName 生成带时间戳的备份文件名。
func BackupName(prefix string, t time.Time) string {
	return fmt.Sprintf("%s-%s.db", prefix, TimeStamp(t))
}

// UniqueBackupName 生成不与现有文件冲突的备份文件名。
func UniqueBackupName(dir, prefix string, t time.Time) string {
	name := BackupName(prefix, t)
	if _, err := os.Stat(filepath.Join(dir, name)); err != nil {
		return name
	}
	base := strings.TrimSuffix(name, ".db")
	for i := 2; ; i++ {
		candidate := fmt.Sprintf("%s-%d.db", base, i)
		if _, err := os.Stat(filepath.Join(dir, candidate)); err != nil {
			return candidate
		}
	}
}

// ListBackupFiles 返回按修改时间倒序排列的备份文件信息。
func ListBackupFiles(dataDir string) []os.FileInfo {
	entries, err := os.ReadDir(BackupsDir(dataDir))
	if err != nil {
		return []os.FileInfo{}
	}
	files := make([]os.FileInfo, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		if !strings.HasSuffix(strings.ToLower(name), ".db") {
			continue
		}
		if !strings.HasPrefix(name, BackupPrefix) {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			continue
		}
		files = append(files, info)
	}
	sort.SliceStable(files, func(i, j int) bool {
		return files[i].ModTime().After(files[j].ModTime())
	})
	return files
}

// ListBackups 返回前端快照使用的备份列表。
func ListBackups(dataDir string) []model.BackupRecord {
	files := ListBackupFiles(dataDir)
	records := make([]model.BackupRecord, 0, len(files))
	for _, info := range files {
		records = append(records, NewBackupRecord(filepath.Join(BackupsDir(dataDir), info.Name()), info))
	}
	return records
}

// PruneBackups 只保留最近 keep 份备份，删除更旧的备份文件。
func PruneBackups(dataDir string, keep int) {
	PruneBackupsExcept(dataDir, keep, "")
}

// PruneBackupsExcept 只保留最近 keep 份备份，但始终保留 preserveName 指定的文件。
func PruneBackupsExcept(dataDir string, keep int, preserveName string) {
	if keep < 1 {
		keep = 1
	}
	files := ListBackupFiles(dataDir)
	if len(files) <= keep {
		return
	}
	kept := 0
	for _, info := range files {
		name := info.Name()
		if name == preserveName {
			continue
		}
		if kept < keep {
			kept++
			continue
		}
		_ = os.Remove(filepath.Join(BackupsDir(dataDir), name))
	}
}

// HasBackupForDate 判断备份目录中是否已有指定日期的备份。
func HasBackupForDate(dataDir string, day time.Time) bool {
	prefix := BackupName("", day)
	// prefix 形如 "-YYYYMMDD-HHMMSS.db"，只取日期段。
	stamp := day.Format("20060102")
	files := ListBackupFiles(dataDir)
	for _, info := range files {
		name := info.Name()
		if strings.Contains(name, "-"+stamp+"-") {
			return true
		}
	}
	_ = prefix
	return false
}
