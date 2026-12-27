// Package runner 是 Windows 本机运行引擎：负责脚本/命令进程创建、Job Object 管理、
// 输出解码与缓冲、交互输入、停止与运行历史。
package runner

import (
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"

	"github.com/google/uuid"

	"ai-artifact-workbench/internal/logging"
	"ai-artifact-workbench/internal/model"
	"ai-artifact-workbench/internal/store"
	"ai-artifact-workbench/internal/syswin"
)

// Hooks 是运行引擎向外发出的回调，避免内部包依赖 Wails。
type Hooks struct {
	OnOutput   func(payload model.RunOutputPayload)
	OnStatus   func(payload model.RunStatusPayload)
	OnChanged  func()
	OnFinished func(session model.RunSession)
}

// LaunchOptions 控制一次运行请求。
type LaunchOptions struct {
	ModeOverride            string
	ExtraArgs               string
	WorkDirOverride         string
	InitiatedBy             string
	WaitSeconds             int
	TailLines               int
	AllowConcurrentOverride *bool
}

// Manager 管理当前进程内的全部运行会话。
type Manager struct {
	store      *store.Store
	dataDir    string
	logger     *logging.Logger
	hooks      Hooks
	pythonPath func() string

	mu        sync.Mutex
	sessions  map[string]*session
	order     []string
	pyCache   pythonCache
	nowFunc   func() time.Time
}

// NewManager 创建运行引擎管理器。
func NewManager(st *store.Store, dataDir string, logger *logging.Logger, hooks Hooks, pythonPath func() string) *Manager {
	if logger == nil {
		logger = logging.Discard()
	}
	if pythonPath == nil {
		pythonPath = func() string { return "" }
	}
	return &Manager{
		store:      st,
		dataDir:    dataDir,
		logger:     logger,
		hooks:      hooks,
		pythonPath: pythonPath,
		sessions:   map[string]*session{},
		nowFunc:    time.Now,
	}
}

// SetHooks 更新运行引擎回调。
func (m *Manager) SetHooks(hooks Hooks) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.hooks = hooks
}

// SwitchStore 在数据目录迁移后切换底层数据库与临时脚本根目录。
func (m *Manager) SwitchStore(st *store.Store, dataDir string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if st != nil {
		m.store = st
	}
	if dataDir != "" {
		m.dataDir = dataDir
	}
}

func (m *Manager) hooksSnapshot() Hooks {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.hooks
}

// Recover 在启动时修正遗留的 running 记录并清理过期临时脚本目录。
func (m *Manager) Recover() error {
	n, err := m.store.RecoverRunningRuns()
	if err != nil {
		return err
	}
	removed := syswin.CleanupStaleTempRun(m.dataDir, nil)
	if n > 0 || removed > 0 {
		m.logger.Info("启动恢复：修正遗留运行记录 %d 条，清理临时脚本目录 %d 个", n, removed)
	}
	return nil
}

func (m *Manager) nowMillis() int64 {
	return m.nowFunc().UnixMilli()
}

// SessionSnapshot 返回某个运行会话的当前状态快照。
func (m *Manager) SessionSnapshot(runID string) (model.RunSession, bool) {
	m.mu.Lock()
	s := m.sessions[runID]
	m.mu.Unlock()
	if s == nil {
		return model.RunSession{}, false
	}
	return s.snapshot(), true
}

// SessionsSnapshot 返回当前进程内全部运行会话（按开始时间倒序）。
func (m *Manager) SessionsSnapshot() []model.RunSession {
	m.mu.Lock()
	list := make([]*session, 0, len(m.sessions))
	for _, s := range m.sessions {
		list = append(list, s)
	}
	m.mu.Unlock()
	result := make([]model.RunSession, 0, len(list))
	for _, s := range list {
		result = append(result, s.snapshot())
	}
	sort.SliceStable(result, func(i, j int) bool {
		if result[i].StartedAt != result[j].StartedAt {
			return result[i].StartedAt > result[j].StartedAt
		}
		return result[i].ID > result[j].ID
	})
	return result
}

// IsItemRunning 判断指定条目是否有正在运行的会话。
func (m *Manager) IsItemRunning(itemID string) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, s := range m.sessions {
		info := s.snapshot()
		if info.ItemID == itemID && info.Status == model.StatusRunning {
			return true
		}
	}
	return false
}

func (m *Manager) runningSessionForItem(itemID string) *session {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, s := range m.sessions {
		info := s.snapshot()
		if info.ItemID == itemID && info.Status == model.StatusRunning {
			return s
		}
	}
	return nil
}

func (m *Manager) findSession(runID string) *session {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.sessions[runID]
}

func (m *Manager) registerSession(s *session) {
	m.mu.Lock()
	m.sessions[s.info.ID] = s
	m.order = append([]string{s.info.ID}, m.order...)
	// 仅保留最近 200 条会话，避免长期运行内存增长。
	if len(m.order) > 200 {
		for _, oldID := range m.order[200:] {
			if old, ok := m.sessions[oldID]; ok {
				if old.snapshot().Status != model.StatusRunning {
					delete(m.sessions, oldID)
				}
			}
		}
		m.order = m.order[:200]
	}
	m.mu.Unlock()
}

func (m *Manager) emitOutput(payload model.RunOutputPayload) {
	hooks := m.hooksSnapshot()
	if hooks.OnOutput != nil {
		hooks.OnOutput(payload)
	}
}

func (m *Manager) emitStatus(payload model.RunStatusPayload) {
	hooks := m.hooksSnapshot()
	if hooks.OnStatus != nil {
		hooks.OnStatus(payload)
	}
}

func (m *Manager) emitChanged() {
	hooks := m.hooksSnapshot()
	if hooks.OnChanged != nil {
		hooks.OnChanged()
	}
}

func (m *Manager) emitFinished(info model.RunSession) {
	hooks := m.hooksSnapshot()
	if hooks.OnFinished != nil {
		hooks.OnFinished(info)
	}
}

func (m *Manager) newRunID() string {
	return uuid.NewString()
}

func (m *Manager) tempRunDir(runID string) string {
	return filepath.Join(m.dataDir, "temp-run", runID)
}

func cleanupTempDir(dir string) {
	if dir == "" {
		return
	}
	_ = os.RemoveAll(dir)
}

// RunStatus 汇总运行状态供 MCP 等调用方读取。
type RunStatus struct {
	RunID      string
	ItemID     string
	ItemName   string
	Mode       string
	Status     string
	ExitCode   *int
	StartedAt  int64
	EndedAt    *int64
	PID        int
	TailOutput []string
	Tracked    bool
	Error      string
}

// StatusOf 查询运行状态；当前进程未跟踪时回退数据库记录。
func (m *Manager) StatusOf(runID string) (*RunStatus, error) {
	if s := m.findSession(runID); s != nil {
		info := s.snapshot()
		lines := s.output.Tail(50)
		return &RunStatus{
			RunID: info.ID, ItemID: info.ItemID, ItemName: info.ItemName, Mode: info.Mode,
			Status: info.Status, ExitCode: info.ExitCode, StartedAt: info.StartedAt,
			EndedAt: info.EndedAt, PID: info.PID, TailOutput: lines, Tracked: true,
		}, nil
	}
	rec, err := m.store.RunRecordByID(runID)
	if err != nil {
		return nil, err
	}
	if rec == nil {
		return nil, nil
	}
	return &RunStatus{
		RunID: rec.ID, ItemID: rec.ItemID, ItemName: rec.ItemName, Mode: rec.Mode,
		Status: rec.Status, ExitCode: rec.ExitCode, StartedAt: rec.StartedAt,
		EndedAt: rec.EndedAt, PID: rec.PID, TailOutput: []string{}, Tracked: false, Error: rec.ErrorMessage,
	}, nil
}

// ErrorMessage 生成中文可读错误。
func ErrorMessage(format string, args ...any) error {
	return fmt.Errorf(format, args...)
}
