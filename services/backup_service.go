package services

import (
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"time"

	"ai-artifact-workbench/internal/config"
	"ai-artifact-workbench/internal/model"
	"ai-artifact-workbench/internal/store"
	"ai-artifact-workbench/internal/syswin"
)

func copyBackupFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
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

// RestoreBackup 把工作台数据库恢复到指定备份；恢复前会自动为当前数据生成一份安全快照。
func (s *WorkbenchService) RestoreBackup(name string) (model.BackupRestoreResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return model.BackupRestoreResult{}, err
	}
	for _, sess := range s.runner.SessionsSnapshot() {
		if sess.Status == "running" {
			return model.BackupRestoreResult{}, errors.New("有任务正在运行，请先停止运行中的任务，再恢复备份。")
		}
	}
	src, err := config.ValidateBackupName(s.dataDir, name)
	if err != nil {
		return model.BackupRestoreResult{}, err
	}

	// 先把所选备份复制到临时文件，避免恢复前的安全快照裁剪掉所选备份后无法恢复。
	tmp := filepath.Join(s.dataDir, fmt.Sprintf(".restore-%d.db", time.Now().UnixNano()))
	cleanupTmp := func() {
		_ = os.Remove(tmp)
		_ = os.Remove(tmp + "-wal")
		_ = os.Remove(tmp + "-shm")
	}
	if err := copyBackupFile(src, tmp); err != nil {
		cleanupTmp()
		return model.BackupRestoreResult{}, errors.New("读取所选备份失败，未做任何修改。")
	}
	defer cleanupTmp()

	check, openErr := store.Open(tmp)
	if openErr != nil {
		return model.BackupRestoreResult{}, errors.New("所选备份无法读取或已损坏，未做任何修改。")
	}
	_ = check.Close()

	safety, backupErr := s.store.BackupToPreserving(s.dataDir, config.PreRestorePrefix, time.Now(), name)
	if backupErr != nil {
		return model.BackupRestoreResult{}, fmt.Errorf("恢复前备份当前数据失败：%v", backupErr)
	}
	safetyPath := filepath.Join(config.BackupsDir(s.dataDir), safety.Name)

	mainDB := config.DBPath(s.dataDir)
	removeMain := func() {
		_ = os.Remove(mainDB)
		_ = os.Remove(mainDB + "-wal")
		_ = os.Remove(mainDB + "-shm")
	}
	reopenFrom := func(srcPath string) error {
		removeMain()
		if err := copyBackupFile(srcPath, mainDB); err != nil {
			return err
		}
		st, err := store.Open(mainDB)
		if err != nil {
			return err
		}
		s.store = st
		s.runner.SwitchStore(st, s.dataDir)
		return nil
	}

	_ = s.store.CheckpointTruncate()
	_ = s.store.Close()

	removeMain()
	if err := copyBackupFile(tmp, mainDB); err != nil {
		if reopenErr := reopenFrom(safetyPath); reopenErr != nil {
			s.logger.Error("恢复备份失败且无法重新打开原数据库：%v", reopenErr)
			return model.BackupRestoreResult{}, errors.New("恢复备份失败，且未能恢复原数据库，请重启工作台后重试。")
		}
		return model.BackupRestoreResult{}, errors.New("写入备份数据失败，已保留恢复前的数据，未做修改。")
	}
	newStore, openErr := store.Open(mainDB)
	if openErr != nil {
		if reopenErr := reopenFrom(safetyPath); reopenErr != nil {
			s.logger.Error("恢复备份后打开数据库失败，且无法回退：%v", reopenErr)
			return model.BackupRestoreResult{}, errors.New("恢复备份失败，且未能回退到原数据库，请重启工作台后重试。")
		}
		return model.BackupRestoreResult{}, errors.New("所选备份无法作为当前数据库打开，已回退到恢复前的数据。")
	}

	s.store = newStore
	s.undoStack = nil
	s.promptExtraCache.Store("")
	s.runner.SwitchStore(newStore, s.dataDir)
	s.logger.Info("已从备份恢复数据库：%s；恢复前安全快照：%s", name, safety.Name)
	s.scheduleChangedLocked()
	return model.BackupRestoreResult{
		Message:          "已恢复到所选备份，恢复前的数据已自动保存为安全备份。",
		SafetyBackupName: safety.Name,
	}, nil
}

// DeleteBackup 删除指定备份文件。
func (s *WorkbenchService) DeleteBackup(name string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return err
	}
	if err := config.DeleteBackupFile(s.dataDir, name); err != nil {
		return err
	}
	s.logger.Info("已删除备份文件：%s", name)
	s.scheduleChangedLocked()
	return nil
}

// OpenBackupsDirectory 在资源管理器中打开备份目录。
func (s *WorkbenchService) OpenBackupsDirectory() error {
	s.mu.Lock()
	if err := s.isReadyLocked(); err != nil {
		s.mu.Unlock()
		return err
	}
	dir := config.BackupsDir(s.dataDir)
	s.mu.Unlock()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return errors.New("创建备份目录失败，请检查数据目录权限。")
	}
	if err := syswin.OpenDirectory(dir); err != nil {
		return errors.New("无法打开备份目录，请检查资源管理器是否可用。")
	}
	return nil
}
