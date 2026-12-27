package store

import (
	"fmt"
	"os"
	"path/filepath"
	"time"

	"github.com/google/uuid"

	"ai-artifact-workbench/internal/config"
	"ai-artifact-workbench/internal/model"
)

// BackupTo 使用 VACUUM INTO 在备份目录生成一致性快照并裁剪超过 20 份的旧备份。
func (s *Store) BackupTo(dataDir, prefix string, now time.Time) (model.BackupRecord, error) {
	return s.backupTo(dataDir, prefix, now, "")
}

// BackupToPreserving 与 BackupTo 相同，但裁剪旧备份时始终保留 preserveName 指定的文件。
// 用于从某份备份恢复前生成安全快照，避免把正在恢复的来源备份裁掉。
func (s *Store) BackupToPreserving(dataDir, prefix string, now time.Time, preserveName string) (model.BackupRecord, error) {
	return s.backupTo(dataDir, prefix, now, preserveName)
}

func (s *Store) backupTo(dataDir, prefix string, now time.Time, preserveName string) (model.BackupRecord, error) {
	dir := config.BackupsDir(dataDir)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return model.BackupRecord{}, fmt.Errorf("创建备份目录失败：%w", err)
	}
	tmp := filepath.Join(dir, ".tmp-"+uuid.NewString()+".db")
	if err := s.VacuumInto(tmp); err != nil {
		_ = os.Remove(tmp)
		return model.BackupRecord{}, err
	}
	name := config.UniqueBackupName(dir, prefix, now)
	dst := filepath.Join(dir, name)
	if err := os.Rename(tmp, dst); err != nil {
		_ = os.Remove(tmp)
		return model.BackupRecord{}, fmt.Errorf("保存备份文件失败：%w", err)
	}
	config.PruneBackupsExcept(dataDir, config.MaxBackups, preserveName)
	info, err := os.Stat(dst)
	if err != nil {
		return model.BackupRecord{}, fmt.Errorf("读取备份文件信息失败：%w", err)
	}
	return config.NewBackupRecord(dst, info), nil
}
