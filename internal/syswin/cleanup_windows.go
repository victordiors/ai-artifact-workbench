package syswin

import (
	"os"
	"path/filepath"
	"regexp"
)

var tempRunDirPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

// CleanupStaleTempRun 清理 temp-run 中不属于当前活动运行且命名合法的临时脚本目录。
// 仅允许处理 temp-run 直接子级、符合运行编号格式的目录，其他文件与目录一律不碰。
func CleanupStaleTempRun(dataDir string, activeRunIDs map[string]bool) int {
	tempDir := filepath.Join(dataDir, "temp-run")
	absTemp, err := filepath.Abs(tempDir)
	if err != nil {
		return 0
	}
	entries, err := os.ReadDir(absTemp)
	if err != nil {
		return 0
	}
	removed := 0
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		name := entry.Name()
		if !tempRunDirPattern.MatchString(name) {
			continue
		}
		if activeRunIDs != nil && activeRunIDs[name] {
			continue
		}
		full := filepath.Join(absTemp, name)
		clean, err := filepath.Abs(full)
		if err != nil || filepath.Dir(clean) != absTemp {
			continue
		}
		if err := os.RemoveAll(clean); err == nil {
			removed++
		}
	}
	return removed
}
