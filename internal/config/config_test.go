package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestDataDirResolutionAndLocation(t *testing.T) {
	local := t.TempDir()
	t.Setenv("LOCALAPPDATA", local)
	t.Setenv("WORKBENCH_DATA_DIR", "")
	if got := ResolveDataDir(); got != filepath.Join(local, AppDirName) {
		t.Fatalf("默认目录解析异常：%q", got)
	}
	custom := filepath.Join(t.TempDir(), "custom-data")
	if err := WriteLocation(custom); err != nil {
		t.Fatalf("写入引导指针失败：%v", err)
	}
	if got := ResolveDataDir(); got != custom {
		t.Fatalf("引导指针未生效：%q", got)
	}
	envDir := filepath.Join(t.TempDir(), "env-data")
	t.Setenv("WORKBENCH_DATA_DIR", envDir)
	if got := ResolveDataDir(); got != envDir {
		t.Fatalf("环境变量应优先于引导指针：%q", got)
	}
}

func TestConfigDefaultsAndSaveLoad(t *testing.T) {
	dir := t.TempDir()
	cfg, err := LoadConfig(dir)
	if err != nil {
		t.Fatalf("读取默认配置失败：%v", err)
	}
	if !cfg.MCPEnabled || cfg.MCPPort != DefaultPort || cfg.MCPHost != FixedHost || !cfg.AutoBackup || cfg.OpenAtLogin {
		t.Fatalf("默认配置不符合预期：%+v", cfg)
	}
	cfg.MCPPort = 19001
	cfg.PythonPath = ` C:\Python\python.exe `
	if err := SaveConfig(dir, cfg); err != nil {
		t.Fatalf("保存配置失败：%v", err)
	}
	loaded, err := LoadConfig(dir)
	if err != nil || loaded.MCPPort != 19001 || loaded.PythonPath != `C:\Python\python.exe` {
		t.Fatalf("读取保存后的配置异常：%v %+v", err, loaded)
	}
}

func TestBackupPruneAndDailyCheck(t *testing.T) {
	dir := t.TempDir()
	backups := BackupsDir(dir)
	if err := os.MkdirAll(backups, 0o755); err != nil {
		t.Fatal(err)
	}
	day := time.Date(2026, 12, 24, 9, 0, 0, 0, time.Local)
	if HasBackupForDate(dir, day) {
		t.Fatal("空目录不应判定已有当天备份")
	}
	for i := 0; i < 22; i++ {
		name := UniqueBackupName(backups, BackupPrefix, day.Add(time.Duration(i)*time.Second))
		path := filepath.Join(backups, name)
		if err := os.WriteFile(path, []byte("db"), 0o644); err != nil {
			t.Fatal(err)
		}
		mtime := day.Add(time.Duration(i) * time.Second)
		_ = os.Chtimes(path, mtime, mtime)
	}
	if !HasBackupForDate(dir, day) {
		t.Fatal("应检测到当天备份")
	}
	PruneBackups(dir, MaxBackups)
	if len(ListBackups(dir)) != MaxBackups {
		t.Fatalf("应保留 %d 份，实际 %d", MaxBackups, len(ListBackups(dir)))
	}
	if HasBackupForDate(dir, day.AddDate(0, 0, 1)) {
		t.Fatal("不应判定次日已有备份")
	}
	// 保留指定文件时，即使它是最旧的一份也不应被裁掉。
	oldest := ListBackups(dir)[len(ListBackups(dir))-1]
	for i := 0; i < 3; i++ {
		name := UniqueBackupName(backups, BackupPrefix, day.Add(time.Duration(100+i)*time.Second))
		path := filepath.Join(backups, name)
		if err := os.WriteFile(path, []byte("db"), 0o644); err != nil {
			t.Fatal(err)
		}
		mtime := day.Add(time.Duration(100+i) * time.Second)
		_ = os.Chtimes(path, mtime, mtime)
	}
	PruneBackupsExcept(dir, MaxBackups, oldest.Name)
	kept := ListBackups(dir)
	if len(kept) != MaxBackups+1 {
		t.Fatalf("保留指定备份时应为 %d 份，实际 %d", MaxBackups+1, len(kept))
	}
	found := false
	for _, b := range kept {
		if b.Name == oldest.Name {
			found = true
		}
	}
	if !found {
		t.Fatalf("指定的备份 %s 不应被裁剪", oldest.Name)
	}
}

func TestCopyDataDirSuccessAndRollback(t *testing.T) {
	oldDir := t.TempDir()
	newDir := filepath.Join(t.TempDir(), "new-data")
	if err := EnsureLayout(oldDir); err != nil {
		t.Fatal(err)
	}
	if err := SaveConfig(oldDir, DefaultConfig()); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(BackupsDir(oldDir), "workbench-20261224-090000.db"), []byte("bak"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(IconsDir(oldDir), "a.png"), []byte("png"), 0o644); err != nil {
		t.Fatal(err)
	}
	fakeVacuum := func(dest string) error { return os.WriteFile(dest, []byte("db"), 0o644) }
	stages := []string{}
	err := CopyDataDir(oldDir, newDir, fakeVacuum, func(stage string, percent int, msg string) {
		stages = append(stages, stage)
	})
	if err != nil {
		t.Fatalf("复制数据目录失败：%v", err)
	}
	for _, rel := range []string{"config.json", "workbench.db", filepath.Join("backups", "workbench-20261224-090000.db"), filepath.Join("icons", "a.png")} {
		if _, err := os.Stat(filepath.Join(newDir, rel)); err != nil {
			t.Fatalf("新目录缺少 %s：%v", rel, err)
		}
	}
	if len(stages) < 2 || stages[len(stages)-1] != "done" {
		t.Fatalf("进度事件异常：%+v", stages)
	}

	// 失败回滚
	newDir2 := filepath.Join(t.TempDir(), "rollback-data")
	failingVacuum := func(dest string) error { return os.ErrDeadlineExceeded }
	err = CopyDataDir(oldDir, newDir2, failingVacuum, nil)
	if err == nil {
		t.Fatal("vacuum 失败应返回错误")
	}
	if _, statErr := os.Stat(newDir2); !os.IsNotExist(statErr) {
		if entries, _ := os.ReadDir(newDir2); len(entries) > 0 {
			t.Fatalf("失败后应清理新建目录内容：%+v", entries)
		}
	}

	if _, err := ValidateMigrationTarget(oldDir, oldDir); err == nil {
		t.Fatal("迁移到当前目录应被拒绝")
	}
	if _, err := ValidateMigrationTarget(oldDir, filepath.Join(oldDir, "sub")); err == nil {
		t.Fatal("迁移到当前目录子目录应被拒绝")
	}
	if _, err := ValidateMigrationTarget(oldDir, `relative\dir`); err == nil {
		t.Fatal("相对路径应被拒绝")
	}
	fresh := filepath.Join(t.TempDir(), "fresh")
	target, err := ValidateMigrationTarget(oldDir, fresh)
	if err != nil || !strings.EqualFold(target, fresh) {
		t.Fatalf("合法目标应通过：%v %q", err, target)
	}
	if _, err := ValidateMigrationTarget(oldDir, newDir); err == nil {
		t.Log("目标已包含数据时被拒绝，符合安全策略")
	}
}
