package runner

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

type pythonInterpreter struct {
	Exe        string
	PrefixArgs []string
}

type pythonCache struct {
	interp   *pythonInterpreter
	err      error
	cachedAt time.Time
}

const pythonCacheTTL = 10 * time.Minute

func probePython(ctx context.Context, exe string, prefix []string) bool {
	args := append(append([]string{}, prefix...), "--version")
	cmd := exec.CommandContext(ctx, exe, args...)
	cmd.SysProcAttr = hideWindowSysProcAttr()
	out, err := cmd.CombinedOutput()
	if err != nil {
		return false
	}
	return strings.Contains(string(out), "Python ")
}

func isWindowsStoreAlias(path string) bool {
	lower := strings.ToLower(path)
	return strings.Contains(lower, `\windowsapps\`)
}

func pythonCandidates(configured string) ([]pythonInterpreter, bool) {
	configured = strings.TrimSpace(configured)
	if configured != "" {
		return []pythonInterpreter{{Exe: configured}}, true
	}
	candidates := []pythonInterpreter{
		{Exe: "py", PrefixArgs: []string{"-3"}},
		{Exe: "py"},
	}
	for _, name := range []string{"python", "python3"} {
		if full, err := exec.LookPath(name); err == nil && !isWindowsStoreAlias(full) {
			candidates = append(candidates, pythonInterpreter{Exe: full})
		}
	}
	// 常见安装位置。
	if local := os.Getenv("LOCALAPPDATA"); local != "" {
		if matches, err := filepath.Glob(filepath.Join(local, "Programs", "Python", "Python*", "python.exe")); err == nil {
			sort.Sort(sort.Reverse(sort.StringSlice(matches)))
			for _, m := range matches {
				candidates = append(candidates, pythonInterpreter{Exe: m})
			}
		}
	}
	if home, err := os.UserHomeDir(); err == nil {
		for _, rel := range []string{`miniconda3\python.exe`, `anaconda3\python.exe`, `miniforge3\python.exe`, `mambaforge\python.exe`} {
			full := filepath.Join(home, rel)
			if _, statErr := os.Stat(full); statErr == nil {
				candidates = append(candidates, pythonInterpreter{Exe: full})
			}
		}
		if matches, err := filepath.Glob(filepath.Join(home, ".pyenv", "pyenv-win", "versions", "*", "python.exe")); err == nil {
			sort.Sort(sort.Reverse(sort.StringSlice(matches)))
			for _, m := range matches {
				candidates = append(candidates, pythonInterpreter{Exe: m})
			}
		}
	}
	return candidates, false
}

// resolvePython 按「设置指定路径 > py -3 > py > PATH > 常见目录」顺序探测可用 Python 并缓存 10 分钟。
func (m *Manager) resolvePython() (pythonInterpreter, error) {
	configured := m.pythonPath()
	m.mu.Lock()
	cache := m.pyCache
	m.mu.Unlock()
	now := m.nowFunc()
	if (cache.interp != nil || cache.err != nil) && now.Sub(cache.cachedAt) < pythonCacheTTL {
		if cache.err != nil {
			return pythonInterpreter{}, cache.err
		}
		return *cache.interp, nil
	}

	candidates, explicit := pythonCandidates(configured)
	var found *pythonInterpreter
	for i := range candidates {
		candidate := candidates[i]
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		ok := probePython(ctx, candidate.Exe, candidate.PrefixArgs)
		cancel()
		if ok {
			copied := candidate
			found = &copied
			break
		}
	}
	var resultErr error
	if found == nil {
		if explicit {
			resultErr = fmt.Errorf("指定的 Python 解释器不可用：%s，请在设置中检查后重试。", configured)
		} else {
			resultErr = fmt.Errorf("未找到可用的 Python 解释器，请在设置中填写 Python 解释器路径，或安装 Python 后重试。")
		}
	} else {
		m.logger.Info("已选择 Python 解释器：%s %s", found.Exe, strings.Join(found.PrefixArgs, " "))
	}
	m.mu.Lock()
	m.pyCache = pythonCache{interp: found, err: resultErr, cachedAt: now}
	m.mu.Unlock()
	if resultErr != nil {
		return pythonInterpreter{}, resultErr
	}
	return *found, nil
}

// ResetPythonCache 清除探测缓存（供测试与设置变更使用）。
func (m *Manager) ResetPythonCache() {
	m.mu.Lock()
	m.pyCache = pythonCache{}
	m.mu.Unlock()
}
