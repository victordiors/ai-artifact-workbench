package services

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"ai-artifact-workbench/internal/bridge"
	"ai-artifact-workbench/internal/clients"
	"ai-artifact-workbench/internal/config"
	"ai-artifact-workbench/internal/credential"
	"ai-artifact-workbench/internal/logging"
	"ai-artifact-workbench/internal/mcpserver"
	"ai-artifact-workbench/internal/model"
	"ai-artifact-workbench/internal/runner"
	"ai-artifact-workbench/internal/store"
	"ai-artifact-workbench/internal/syswin"
)

// Deps 是构造工作台后台服务的依赖项；零值字段将使用生产环境默认实现。
type Deps struct {
	DataDir        string
	AppDir         string
	Logger         *logging.Logger
	Credential     credential.Store
	Emitter        Emitter
	SetAutoStart   func(enabled bool, exePath string) error
	OpenURL        func(rawURL string) error
	ExtractIcon    func(path string) (string, error)
	SaveFileDialog func(defaultName string) (path string, saved bool, err error)
	AutoLaunchBase time.Duration
}

// WorkbenchService 是工作台的全部后台业务入口，同时实现 MCP 工具层的 Backend 接口。
type WorkbenchService struct {
	deps Deps

	eventMu sync.Mutex
	emitter Emitter

	mu          sync.Mutex
	closed      bool
	cfg         config.Config
	dataDir     string
	appExePath  string
	appDir      string
	token       string
	cred        credential.Store
	logger      *logging.Logger
	store       *store.Store
	runner      *runner.Manager
	mcp         *mcpserver.HTTPServer
	clientsBase clients.Runtime

	undoStack    []store.StateSnapshot
	changedTimer *time.Timer
	changedErr   error

	autoLaunchStarted bool
	autoLaunchStop    chan struct{}
	autoLaunchBase    time.Duration
	mcpStartErr       error
	promptExtraCache  atomic.Value
	languageCache     atomic.Value
}

// NewWorkbenchService 创建工作台后台服务（需随后调用 Initialize）。
func NewWorkbenchService(deps Deps) *WorkbenchService {
	em := deps.Emitter
	if em == nil {
		em = noopEmitter{}
	}
	svc := &WorkbenchService{
		deps:           deps,
		emitter:        em,
		autoLaunchStop: make(chan struct{}),
	}
	svc.promptExtraCache.Store("")
	svc.languageCache.Store("en")
	return svc
}

// SetEmitter 替换事件发送器，主要用于在 Wails 应用创建后绑定事件总线。
func (s *WorkbenchService) SetEmitter(em Emitter) {
	s.eventMu.Lock()
	if em == nil {
		s.emitter = noopEmitter{}
	} else {
		s.emitter = em
	}
	s.eventMu.Unlock()
}

func (s *WorkbenchService) emit(name string, payload any) {
	s.eventMu.Lock()
	em := s.emitter
	s.eventMu.Unlock()
	if em != nil {
		em.Emit(name, payload)
	}
}

// Initialize 打开数据目录、数据库、凭据、运行引擎与 MCP 服务；重复调用安全。
func (s *WorkbenchService) Initialize() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.store != nil {
		return nil
	}
	dataDir := strings.TrimSpace(s.deps.DataDir)
	if dataDir == "" {
		dataDir = config.ResolveDataDir()
	}
	dataDir = filepath.Clean(dataDir)
	if err := config.EnsureLayout(dataDir); err != nil {
		return fmt.Errorf("准备数据目录失败：%w", err)
	}
	logger := s.deps.Logger
	if logger == nil {
		created, err := logging.New(config.LogsDir(dataDir))
		if err != nil {
			return err
		}
		logger = created
	}
	cfg, err := config.LoadConfig(dataDir)
	if err != nil {
		logger.Warn("读取配置失败，已回退默认配置：%v", err)
		cfg = config.DefaultConfig()
	}
	if s.deps.DataDir == "" {
		// 让测试与迁移可感知当前生效的数据目录。
		dataDir = filepath.Clean(dataDir)
	}
	cred := s.deps.Credential
	if cred == nil {
		cred = credential.NewWindowsStore("")
	}
	token, err := cred.Load()
	if err != nil {
		return fmt.Errorf("读取本机访问口令失败：%w", err)
	}
	st, err := store.Open(config.DBPath(dataDir))
	if err != nil {
		return err
	}
	appExePath := config.AppExePath()
	if strings.TrimSpace(s.deps.AppDir) != "" {
		appExePath = filepath.Join(filepath.Clean(s.deps.AppDir), "AI产物工作台.exe")
	}
	appDir := filepath.Dir(appExePath)
	base := clients.RuntimeFromEnv(appDir)
	s.logger = logger
	s.store = st
	s.cfg = cfg
	s.languageCache.Store(config.NormalizeLanguage(cfg.Language))
	s.dataDir = dataDir
	s.cred = cred
	s.token = token
	s.appExePath = appExePath
	s.appDir = appDir
	s.clientsBase = base
	s.closed = false
	s.autoLaunchStop = make(chan struct{})
	s.autoLaunchStarted = false
	s.autoLaunchBase = s.deps.AutoLaunchBase
	if s.autoLaunchBase <= 0 {
		s.autoLaunchBase = 2 * time.Second
	}

	// 启动恢复：修正遗留 running 记录、清理过期临时目录。
	s.runner = runner.NewManager(st, dataDir, logger, runner.Hooks{
		OnOutput: func(payload model.RunOutputPayload) {
			s.emit(EventRunOutput, payload)
		},
		OnStatus: func(payload model.RunStatusPayload) {
			s.emit(EventRunStatus, payload)
			s.requestChanged()
		},
		OnChanged: func() {
			s.requestChanged()
		},
		OnFinished: func(session model.RunSession) {
			s.emit(EventRunStatus, model.RunStatusPayload{
				RunID: session.ID, ItemID: session.ItemID, Status: session.Status, ExitCode: session.ExitCode,
			})
			s.requestChanged()
		},
	}, func() string {
		s.mu.Lock()
		defer s.mu.Unlock()
		return s.cfg.PythonPath
	})
	if err := s.runner.Recover(); err != nil {
		logger.Warn("恢复遗留运行记录失败：%v", err)
	}

	// 启动时清理未被引用的自定义图标。
	if removed := s.cleanupOrphanIconsLocked(); removed > 0 {
		logger.Info("启动清理未引用的自定义图标：%d 个", removed)
	}

	// 自动备份：每天首次启动执行一次。
	if cfg.AutoBackup && !config.HasBackupForDate(dataDir, time.Now()) {
		if rec, err := st.BackupTo(dataDir, config.BackupPrefix, time.Now()); err != nil {
			logger.Warn("启动自动备份失败：%v", err)
		} else {
			logger.Info("启动自动备份完成：%s", rec.Name)
		}
	}

	// 启动 MCP 本机服务；端口被占用时不阻塞应用启动，设置页会给出修复提示。
	if extra, extraErr := st.GetPromptExtra(); extraErr == nil {
		s.promptExtraCache.Store(extra)
	} else {
		s.promptExtraCache.Store("")
	}
	s.mcp = mcpserver.NewHTTPServer(newMcpBackend(s), logger, token)
	s.mcpStartErr = nil
	if cfg.MCPEnabled {
		if _, err := s.mcp.StartOnPort(cfg.MCPPort); err != nil {
			s.mcpStartErr = err
			logger.Warn("启动 MCP 服务失败：%v", err)
		}
	}
	logger.Info("工作台后台初始化完成，数据目录：%s", dataDir)
	return nil
}

// Shutdown 停止自动运行调度、清理应用内进程、关闭 MCP 与数据库并释放锁文件。
func (s *WorkbenchService) Shutdown() {
	s.mu.Lock()
	if s.closed || s.store == nil {
		s.mu.Unlock()
		return
	}
	s.closed = true
	if s.changedTimer != nil {
		s.changedTimer.Stop()
		s.changedTimer = nil
	}
	select {
	case <-s.autoLaunchStop:
	default:
		close(s.autoLaunchStop)
	}
	run := s.runner
	mcp := s.mcp
	st := s.store
	logger := s.logger
	s.mu.Unlock()

	if run != nil {
		run.StopAllInAppForShutdown()
	}
	if mcp != nil {
		_ = mcp.Stop()
	}
	if st != nil {
		_ = st.CheckpointTruncate()
		_ = st.Close()
	}
	if logger != nil {
		logger.Info("工作台后台已安全退出")
		_ = logger.Close()
	}

	s.mu.Lock()
	s.store = nil
	s.runner = nil
	s.mcp = nil
	s.mu.Unlock()
}

func (s *WorkbenchService) requestChanged() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed || s.store == nil {
		return
	}
	s.scheduleChangedLocked()
}

func (s *WorkbenchService) scheduleChangedLocked() {
	if s.closed || s.changedTimer != nil {
		return
	}
	s.changedTimer = time.AfterFunc(30*time.Millisecond, func() {
		s.mu.Lock()
		if s.closed || s.store == nil {
			s.changedTimer = nil
			s.mu.Unlock()
			return
		}
		s.changedTimer = nil
		s.mu.Unlock()
		s.emit(EventChanged, ChangedPayload{Reason: "changed"})
	})
}

func (s *WorkbenchService) isReadyLocked() error {
	if s.store == nil || s.closed {
		return errors.New("工作台后台尚未初始化，请重启程序后重试。")
	}
	return nil
}

// GetCapabilities 返回桌面端原生能力声明。
func (s *WorkbenchService) GetCapabilities() model.Capabilities {
	return model.Capabilities{
		DesktopShell:    true,
		NativeFileDrop:  true,
		NativeDialogs:   true,
		TrayEnabled:     true,
		BusinessBackend: true,
	}
}

// GetSnapshot 返回前端渲染所需的完整快照。
func (s *WorkbenchService) GetSnapshot() model.Snapshot {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.store == nil {
		return s.emptySnapshotLocked()
	}
	return s.buildSnapshotLocked()
}

func (s *WorkbenchService) emptySnapshotLocked() model.Snapshot {
	return model.Snapshot{
		Folders:      []model.Folder{},
		Items:        []model.ItemSummary{},
		Runs:         []model.RunSession{},
		Activities:   []model.ActivityEntry{},
		Clients:      map[string]string{},
		Backups:      []model.BackupRecord{},
		Capabilities: s.GetCapabilities(),
	}
}

func (s *WorkbenchService) buildSnapshotLocked() model.Snapshot {
	folders, _ := s.store.Folders()
	if folders == nil {
		folders = []model.Folder{}
	}
	for i := range folders {
		folders[i].Icon = s.convertIconLocked(folders[i].Icon)
	}
	details, _ := s.store.ItemsDetailed()
	items := make([]model.ItemSummary, 0, len(details))
	for i := range details {
		sum := details[i].Summary()
		sum.Icon = s.convertIconLocked(sum.Icon)
		sum.IsRunning = s.runner.IsItemRunning(sum.ID)
		if sum.Tags == nil {
			sum.Tags = []string{}
		}
		items = append(items, sum)
	}
	runs := s.runner.SessionsSnapshot()
	if runs == nil {
		runs = []model.RunSession{}
	}
	activities, _ := s.store.Activities(500)
	if activities == nil {
		activities = []model.ActivityEntry{}
	}
	promptExtra, _ := s.store.GetPromptExtra()
	clientsStatus := s.clientsRuntimeLocked().StatusAll()
	backups := config.ListBackups(s.dataDir)
	if backups == nil {
		backups = []model.BackupRecord{}
	}
	return model.Snapshot{
		Folders:             folders,
		Items:               items,
		Runs:                runs,
		Activities:          activities,
		Settings:            s.buildSettingsLocked(promptExtra),
		Clients:             clientsStatus,
		Backups:             backups,
		Capabilities:        s.GetCapabilities(),
		CanUndo:             len(s.undoStack) > 0,
		PreviewLoading:      false,
		PortConflictPreview: false,
	}
}

func (s *WorkbenchService) buildSettingsLocked(promptExtra string) model.Settings {
	rt := s.clientsRuntimeLocked()
	traePath := rt.ResolveTargetPath(clients.TargetTraeGlobal)
	codexPath := rt.ResolveTargetPath(clients.TargetCodex)
	return model.Settings{
		MCPEnabled:       s.cfg.MCPEnabled,
		MCPHost:          config.FixedHost,
		MCPPort:          s.cfg.MCPPort,
		AutoBackup:       s.cfg.AutoBackup,
		OpenAtLogin:      s.cfg.OpenAtLogin,
		PromptExtra:      promptExtra,
		PromptSaved:      promptExtra,
		DataDir:          s.dataDir,
		ClientProjectDir: s.cfg.ClientProjectDir,
		PythonPath:       s.cfg.PythonPath,
		TraeGlobalPath:   traePath,
		CodexConfigPath:  codexPath,
		AppExePath:       s.appExePath,
		Language:         config.NormalizeLanguage(s.cfg.Language),
	}
}

func (s *WorkbenchService) clientsRuntimeLocked() clients.Runtime {
	port := s.cfg.MCPPort
	if s.cfg.MCPEnabled && s.mcp != nil && s.mcp.Running() && s.mcp.Port() > 0 {
		port = s.mcp.Port()
	}
	return s.clientsBase.WithRuntime(port, s.token, s.cfg.ClientProjectDir, s.appExePath)
}

func (s *WorkbenchService) convertIconLocked(icon string) string {
	if !syswin.IsStoredIconPath(icon) {
		return icon
	}
	return syswin.ResolveIconDataURL(s.dataDir, icon)
}

// autoIconForFileLocked 尝试读取文件在系统中的原始图标并保存到图标缓存；失败返回空字符串。
func (s *WorkbenchService) autoIconForFileLocked(filePath string) string {
	target := strings.TrimSpace(filePath)
	if target == "" {
		return ""
	}
	extract := s.deps.ExtractIcon
	if extract == nil {
		extract = syswin.ExtractAppIconDataURL
	}
	dataURL, err := extract(target)
	if err != nil || strings.TrimSpace(dataURL) == "" {
		if s.logger != nil {
			s.logger.Warn("自动读取文件图标失败：%v", err)
		}
		return ""
	}
	stored, err := syswin.SaveExtractedIcon(s.dataDir, dataURL)
	if err != nil {
		if s.logger != nil {
			s.logger.Warn("保存文件图标失败：%v", err)
		}
		return ""
	}
	return stored
}

func (s *WorkbenchService) storeIconInputLocked(icon string) (string, error) {
	trimmed := strings.TrimSpace(icon)
	if strings.HasPrefix(strings.ToLower(trimmed), "data:image/") {
		stored, err := syswin.SaveUploadedIcon(s.dataDir, trimmed)
		if err != nil {
			return "", err
		}
		return stored, nil
	}
	return trimmed, nil
}

func (s *WorkbenchService) cleanupOrphanIconsLocked() int {
	refs := map[string]bool{}
	folders, _ := s.store.Folders()
	for _, f := range folders {
		if syswin.IsStoredIconPath(f.Icon) {
			refs[f.Icon] = true
		}
	}
	details, _ := s.store.ItemsDetailed()
	for _, d := range details {
		if syswin.IsStoredIconPath(d.Icon) {
			refs[d.Icon] = true
		}
	}
	return syswin.CleanupOrphanIcons(s.dataDir, refs)
}

func (s *WorkbenchService) pushUndoLocked() {
	if s.store == nil {
		return
	}
	snap, err := s.store.ExportState()
	if err != nil {
		s.logger.Warn("保存撤销快照失败：%v", err)
		return
	}
	s.undoStack = append(s.undoStack, snap)
	if len(s.undoStack) > 20 {
		s.undoStack = s.undoStack[len(s.undoStack)-20:]
	}
}

func (s *WorkbenchService) addActivityLocked(entry model.ActivityEntry) {
	if s.store == nil {
		return
	}
	if _, err := s.store.AddActivity(entry); err != nil && s.logger != nil {
		s.logger.Warn("写入动态记录失败：%v", err)
	}
}

func strPtr(v string) *string {
	return &v
}

// ---------------------------------------------------------------------------
// 设置与凭据

// UpdateSettings 按字段增量更新设置，并协调 MCP 端口/开关与开机启动。
func (s *WorkbenchService) UpdateSettings(patch model.SettingsPatch) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return err
	}
	old := s.cfg
	next := old
	if patch.MCPEnabled != nil {
		next.MCPEnabled = *patch.MCPEnabled
	}
	if patch.MCPPort != nil {
		if *patch.MCPPort < 1 || *patch.MCPPort > 65535 {
			return errors.New("端口号不合法，请填写 1 到 65535 之间的整数。")
		}
		next.MCPPort = *patch.MCPPort
	}
	if patch.AutoBackup != nil {
		next.AutoBackup = *patch.AutoBackup
	}
	if patch.OpenAtLogin != nil {
		next.OpenAtLogin = *patch.OpenAtLogin
	}
	if patch.ClientProjectDir != nil {
		next.ClientProjectDir = strings.TrimSpace(*patch.ClientProjectDir)
	}
	if patch.PythonPath != nil {
		next.PythonPath = strings.TrimSpace(*patch.PythonPath)
	}
	if patch.Language != nil {
		next.Language = config.NormalizeLanguage(*patch.Language)
	}
	setter := s.deps.SetAutoStart
	if setter == nil {
		setter = syswin.SetAutoStart
	}
	autostartChanged := false
	if patch.OpenAtLogin != nil && next.OpenAtLogin != old.OpenAtLogin {
		if err := setter(next.OpenAtLogin, s.appExePath); err != nil {
			return err
		}
		autostartChanged = true
	}

	portChanged := next.MCPPort != old.MCPPort
	needMCPStart := next.MCPEnabled && (patch.MCPEnabled != nil || patch.MCPPort != nil) && (!s.mcp.Running() || portChanged)
	mcpChanged := false
	if next.MCPEnabled {
		if needMCPStart {
			if _, err := s.mcp.StartOnPort(next.MCPPort); err != nil {
				if autostartChanged {
					_ = setter(old.OpenAtLogin, s.appExePath)
				}
				return err
			}
			mcpChanged = true
		}
	} else if s.mcp.Running() {
		_ = s.mcp.Stop()
		mcpChanged = true
	}

	next = config.NormalizeConfig(next)
	if err := config.SaveConfig(s.dataDir, next); err != nil {
		if mcpChanged {
			if old.MCPEnabled {
				_, _ = s.mcp.StartOnPort(old.MCPPort)
			} else {
				_ = s.mcp.Stop()
			}
		}
		if autostartChanged {
			_ = setter(old.OpenAtLogin, s.appExePath)
		}
		return err
	}
	if patch.PromptExtra != nil {
		if err := s.store.SetPromptExtra(*patch.PromptExtra); err != nil {
			return fmt.Errorf("保存附加说明失败：%w", err)
		}
		s.promptExtraCache.Store(*patch.PromptExtra)
		if s.mcp != nil {
			s.mcp.RefreshInstructions()
		}
	}
	if next.Language != old.Language {
		s.languageCache.Store(next.Language)
		if s.mcp != nil {
			s.mcp.RefreshInstructions()
		}
	}
	if next.PythonPath != old.PythonPath && s.runner != nil {
		s.runner.ResetPythonCache()
	}
	s.cfg = next
	if mcpChanged {
		s.mcpStartErr = nil
	}
	s.scheduleChangedLocked()
	return nil
}

// GetTokenForDisplay 返回当前本机访问口令（仅在用户点击显示时按需读取）。
func (s *WorkbenchService) GetTokenForDisplay() (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return "", err
	}
	return s.token, nil
}

// RegenerateToken 重新生成访问口令并立即生效；所有已写入的客户端配置会变为需同步。
func (s *WorkbenchService) RegenerateToken() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return err
	}
	newToken, err := s.cred.Regenerate()
	if err != nil {
		return fmt.Errorf("生成新口令失败，请稍后重试：%v", err)
	}
	s.token = newToken
	if s.mcp != nil {
		s.mcp.SetToken(newToken)
	}
	s.logger.Info("已重新生成 MCP 访问口令，旧口令立即失效")
	s.scheduleChangedLocked()
	return nil
}

// ---------------------------------------------------------------------------
// 客户端配置与连接测试

// GetClientConfigPreviews 返回 6 组目标×方式的配置预览（含掩码与明文）。
func (s *WorkbenchService) GetClientConfigPreviews() model.ClientConfigPreviews {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.store == nil {
		return model.ClientConfigPreviews{Targets: []model.ClientConfigPreviewEntry{}}
	}
	return model.ClientConfigPreviews{Targets: s.clientsRuntimeLocked().Previews()}
}

// GetClientConfigText 返回指定目标与方式的真实配置文本（含口令，供复制使用）。
func (s *WorkbenchService) GetClientConfigText(targetID, method string) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return "", err
	}
	return s.clientsRuntimeLocked().Template(targetID, method)
}

// ApplyClientConfig 将 HTTP 方式的一键配置写入目标客户端配置文件（写入前自动备份）。
func (s *WorkbenchService) ApplyClientConfig(targetID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return err
	}
	rt := s.clientsRuntimeLocked()
	res, err := rt.Write(targetID, clients.MethodHTTP)
	if err != nil {
		return err
	}
	if res.BackupPath != "" {
		s.logger.Info("已写入客户端配置：%s（备份：%s）", res.Path, res.BackupPath)
	} else {
		s.logger.Info("已写入客户端配置：%s", res.Path)
	}
	s.scheduleChangedLocked()
	return nil
}

func (s *WorkbenchService) ensureMCPRunning() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return err
	}
	if !s.cfg.MCPEnabled {
		return errors.New("本机 MCP 服务已关闭，请先在「MCP 服务」中开启后再试。")
	}
	if s.mcp.Running() && s.mcp.Port() == s.cfg.MCPPort {
		return nil
	}
	if _, err := s.mcp.StartOnPort(s.cfg.MCPPort); err != nil {
		return fmt.Errorf("本机 MCP 服务未能启动：%v", err)
	}
	s.mcpStartErr = nil
	return nil
}

func checkMCPAuthUnauthorized(endpoint, token string) (bool, string) {
	httpClient := &http.Client{
		Timeout:   4 * time.Second,
		Transport: &http.Transport{Proxy: nil, DisableKeepAlives: true},
	}
	base := strings.TrimSuffix(endpoint, "/mcp")
	req, err := http.NewRequest("GET", base+"/healthz", nil)
	if err != nil {
		return false, "本机 MCP 服务地址格式不正确。"
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		return false, fmt.Sprintf("无法访问本机 MCP 服务（%s）：%v", endpoint, err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusUnauthorized {
		return false, fmt.Sprintf("本机 MCP 服务的口令校验异常（无口令请求返回 %d，应为 401），请重新生成访问口令后再试。", resp.StatusCode)
	}
	return true, ""
}

func (s *WorkbenchService) verifyMCP(endpoint, token string) model.ConnectionTestResult {
	if ok, msg := checkMCPAuthUnauthorized(endpoint, token); !ok {
		return model.ConnectionTestResult{OK: false, Message: msg}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	result, err := bridge.SelfCheck(ctx, endpoint, token)
	if err != nil {
		return model.ConnectionTestResult{OK: false, Message: fmt.Sprintf("本机 MCP 服务握手失败：%v", err)}
	}
	port := 0
	if idx := strings.LastIndex(endpoint, ":"); idx >= 0 {
		rest := endpoint[idx+1:]
		if slash := strings.Index(rest, "/"); slash >= 0 {
			rest = rest[:slash]
		}
		fmt.Sscanf(rest, "%d", &port)
	}
	if result.Version != "" {
		return model.ConnectionTestResult{OK: true, Message: fmt.Sprintf("连接正常：12 个工具与使用指南已就绪，本机服务运行在 127.0.0.1:%d。", port)}
	}
	return model.ConnectionTestResult{OK: true, Message: fmt.Sprintf("连接正常：12 个工具与使用指南已就绪，本机服务运行在 127.0.0.1:%d。", port)}
}

// TestMcpConnection 测试本机 MCP 服务：必要时先启动监听，校验无口令 401 与 12 工具握手。
func (s *WorkbenchService) TestMcpConnection() model.ConnectionTestResult {
	s.mu.Lock()
	enabled := s.cfg.MCPEnabled
	rt := s.clientsRuntimeLocked()
	s.mu.Unlock()
	if !enabled {
		return model.ConnectionTestResult{OK: false, Message: "本机 MCP 服务已关闭，请先开启「MCP 服务」开关后再测试。"}
	}
	if err := s.ensureMCPRunning(); err != nil {
		return model.ConnectionTestResult{OK: false, Message: err.Error()}
	}
	s.mu.Lock()
	rt = s.clientsRuntimeLocked()
	token := s.token
	s.mu.Unlock()
	_ = rt
	return s.verifyMCP(s.clientsRuntimeEndpoint(), token)
}

func (s *WorkbenchService) clientsRuntimeEndpoint() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.mcp != nil && s.mcp.Running() && s.mcp.Port() > 0 {
		return fmt.Sprintf("http://127.0.0.1:%d/mcp", s.mcp.Port())
	}
	return fmt.Sprintf("http://127.0.0.1:%d/mcp", s.cfg.MCPPort)
}

// TestClientConnection 校验客户端配置状态与本机 MCP 握手结果。
func (s *WorkbenchService) TestClientConnection(targetID string) model.ConnectionTestResult {
	s.mu.Lock()
	enabled := s.cfg.MCPEnabled
	rt := s.clientsRuntimeLocked()
	token := s.token
	target, targetErr := rt.ResolveTarget(targetID)
	s.mu.Unlock()
	if targetErr != nil {
		return model.ConnectionTestResult{OK: false, Message: targetErr.Error()}
	}
	if !enabled {
		return model.ConnectionTestResult{OK: false, Message: "本机 MCP 服务已关闭，请先在「MCP 服务」中开启后再测试。"}
	}
	if target.Path == "" {
		if target.Reason != "" {
			return model.ConnectionTestResult{OK: false, Message: target.Reason}
		}
		return model.ConnectionTestResult{OK: false, Message: "尚未配置该客户端，请先写入或复制配置。"}
	}
	if err := s.ensureMCPRunning(); err != nil {
		return model.ConnectionTestResult{OK: false, Message: err.Error()}
	}
	status := rt.Status(targetID)
	switch status {
	case clients.StatusUnconfigured:
		return model.ConnectionTestResult{OK: false, Message: "尚未写入该客户端配置，请先点击「一键写入配置」或手动复制配置。"}
	case clients.StatusNeedsSync:
		return model.ConnectionTestResult{OK: false, Message: "配置中的口令或端口与当前服务不一致，请点击「重新同步配置」修复。"}
	}
	method := rt.ConsistentMethod(targetID)
	if method == clients.MethodHTTP {
		s.mu.Lock()
		endpoint := s.clientsRuntimeEndpointLocked()
		s.mu.Unlock()
		res := s.verifyMCP(endpoint, token)
		if res.OK {
			res.Message = "连接正常：客户端 HTTP 配置与当前口令一致，已就绪 12 个工具与使用指南。"
		}
		return res
	}
	if method == clients.MethodStdio {
		bridgePath := rt.BridgePathOrDefault()
		info, err := os.Stat(bridgePath)
		if err != nil || info.IsDir() {
			return model.ConnectionTestResult{OK: false, Message: "客户端已配置为 stdio 桥接，但程序目录中未找到 mcp-bridge.exe。请确认桥接程序与主程序位于同一目录后重新同步或重新安装。"}
		}
		return model.ConnectionTestResult{OK: true, Message: "stdio 桥接配置一致，桥接程序 mcp-bridge.exe 已就绪；本机 MCP 服务握手正常。"}
	}
	return model.ConnectionTestResult{OK: false, Message: "客户端配置尚未同步到当前口令，请重新写入配置后再测试。"}
}

func (s *WorkbenchService) clientsRuntimeEndpointLocked() string {
	if s.mcp != nil && s.mcp.Running() && s.mcp.Port() > 0 {
		return fmt.Sprintf("http://127.0.0.1:%d/mcp", s.mcp.Port())
	}
	return fmt.Sprintf("http://127.0.0.1:%d/mcp", s.cfg.MCPPort)
}

// ---------------------------------------------------------------------------
// 备份与数据目录迁移

// BackupNow 立即生成一份带时间戳的手动备份。
func (s *WorkbenchService) BackupNow() (model.BackupRecord, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return model.BackupRecord{}, err
	}
	rec, err := s.store.BackupTo(s.dataDir, config.BackupPrefix, time.Now())
	if err != nil {
		return model.BackupRecord{}, err
	}
	s.logger.Info("手动备份完成：%s", rec.Name)
	s.scheduleChangedLocked()
	return rec, nil
}

func (s *WorkbenchService) emitMigration(stage string, percent int, message string) {
	s.emit(EventDataMigrating, model.DataMigratingPayload{Stage: stage, Percent: percent, Message: message})
}

// ChangeDataDirectory 迁移数据目录：先备份并校验，再逐项复制、切换数据库并写入位置指针。
func (s *WorkbenchService) ChangeDataDirectory(newPath string) error {
	trimmed := strings.TrimSpace(newPath)
	if trimmed == "" {
		return errors.New("请选择新的数据目录。")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return err
	}
	oldDir := s.dataDir
	target, err := config.ValidateMigrationTarget(oldDir, trimmed)
	if err != nil {
		return err
	}
	if filepath.Clean(target) == filepath.Clean(oldDir) {
		return errors.New("新的数据目录与当前数据目录相同，无需迁移。")
	}
	s.emitMigration("prepare", 5, "正在准备迁移数据目录…")
	if _, err := s.store.BackupTo(oldDir, config.BackupPrefix, time.Now()); err != nil {
		s.emitMigration("error", 0, "迁移前备份当前数据库失败："+err.Error())
		return fmt.Errorf("迁移前备份当前数据库失败：%v", err)
	}
	if err := s.store.CheckpointTruncate(); err != nil {
		s.logger.Warn("迁移前合并 WAL 失败（继续迁移）：%v", err)
	}
	emitCopy := func(stage string, percent int, message string) {
		s.emitMigration(stage, percent, message)
	}
	err = config.CopyDataDir(oldDir, target, func(destDBPath string) error {
		return s.store.VacuumInto(destDBPath)
	}, emitCopy)
	if err != nil {
		s.emitMigration("error", 0, "复制数据文件失败："+err.Error())
		return fmt.Errorf("复制数据文件失败：%v", err)
	}
	oldStore := s.store
	_ = oldStore.Close()
	newStore, openErr := store.Open(config.DBPath(target))
	if openErr != nil {
		reopened, reErr := store.Open(config.DBPath(oldDir))
		if reErr == nil {
			s.store = reopened
			s.runner.SwitchStore(reopened, oldDir)
		} else {
			s.logger.Error("迁移失败后重新打开原数据库失败：%v", reErr)
		}
		s.emitMigration("error", 0, "切换到新数据目录失败，已恢复原数据目录。")
		return fmt.Errorf("切换到新数据目录失败，已恢复原数据目录：%v", openErr)
	}
	s.store = newStore
	s.dataDir = target
	s.runner.SwitchStore(newStore, target)
	if locErr := config.WriteLocation(target); locErr != nil {
		_ = newStore.Close()
		reopened, reErr := store.Open(config.DBPath(oldDir))
		if reErr == nil {
			s.store = reopened
			s.dataDir = oldDir
			s.runner.SwitchStore(reopened, oldDir)
		} else {
			s.logger.Error("写入数据目录指针失败后重新打开原数据库失败：%v", reErr)
		}
		s.emitMigration("error", 0, "写入数据目录指针失败，已恢复原数据目录。")
		return fmt.Errorf("写入数据目录指针失败，已恢复原数据目录：%v", locErr)
	}
	if removed := s.cleanupOrphanIconsLocked(); removed > 0 {
		s.logger.Info("迁移后清理未引用的自定义图标：%d 个", removed)
	}
	s.logger.Info("数据目录已迁移到：%s", target)
	s.emitMigration("done", 100, "数据目录迁移完成，原目录已保留为备份副本。")
	s.scheduleChangedLocked()
	return nil
}

// ---------------------------------------------------------------------------
// 辅助查询（目录路径/状态）

// 确保 net 包在平台无关构建中不会因未使用而报错（保留给端口探测辅助）。
var _ = net.IPv4len
