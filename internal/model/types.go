// Package model 定义跨层共享的 JSON 契约与领域数据结构。
package model

const (
	KindFile    = "file"
	KindCommand = "command"

	RunModeInApp    = "in_app"
	RunModeExternal = "external_window"

	ShellCMD        = "cmd"
	ShellPowerShell = "powershell"

	StatusRunning = "running"
	StatusExited  = "exited"
	StatusStopped = "stopped"
	StatusFailed  = "failed"

	ClientUnconfigured = "unconfigured"
	ClientConsistent   = "consistent"
	ClientNeedsSync    = "needs_sync"

	SourceManual   = "manual"
	SourceDragDrop = "dragdrop"
	SourceImport   = "import"
	SourceMCP      = "mcp"

	ActorMe = "me"
	ActorAI = "ai"
)

// Folder 是虚拟多级目录，只保存路径引用，不搬移磁盘目录。
type Folder struct {
	ID                   string  `json:"id"`
	ParentID             *string `json:"parentId"`
	Name                 string  `json:"name"`
	Icon                 string  `json:"icon"`
	IconColor            string  `json:"iconColor"`
	LinkedPath           string  `json:"linkedPath"`
	SortOrder            int     `json:"sortOrder"`
	CreatedAt            int64   `json:"createdAt"`
	UpdatedAt            int64   `json:"updatedAt"`
	DeletedAt            *int64  `json:"deletedAt"`
	DeletionBatchID      *string `json:"deletionBatchId"`
	OriginalParentID     *string `json:"originalParentId,omitempty"`
	OriginalPathSnapshot string  `json:"originalPathSnapshot,omitempty"`
}

// ItemSummary 是列表与卡片使用的摘要，绝不包含命令原文与敏感环境变量。
type ItemSummary struct {
	ID                         string   `json:"id"`
	NumericID                  int64    `json:"numericId"`
	FolderID                   *string  `json:"folderId"`
	Name                       string   `json:"name"`
	Kind                       string   `json:"kind"`
	Subtype                    string   `json:"subtype"`
	FilePath                   string   `json:"filePath"`
	WorkDir                    string   `json:"workDir"`
	Description                string   `json:"description"`
	PageURL                    string   `json:"pageUrl"`
	Tags                       []string `json:"tags"`
	Favorite                   bool     `json:"favorite"`
	AutoLaunch                 bool     `json:"autoLaunch"`
	AutoDelaySec               int      `json:"autoDelaySec"`
	RunMode                    string   `json:"runMode"`
	Icon                       string   `json:"icon"`
	IconColor                  string   `json:"iconColor"`
	Exists                     bool     `json:"exists"`
	IsRunning                  bool     `json:"isRunning"`
	Source                     string   `json:"source"`
	SourceClientKey            string   `json:"sourceClientKey"`
	LastLaunchedAt             *int64   `json:"lastLaunchedAt"`
	LaunchCount                int      `json:"launchCount"`
	CreatedAt                  int64    `json:"createdAt"`
	UpdatedAt                  int64    `json:"updatedAt"`
	DeletedAt                  *int64   `json:"deletedAt"`
	DeletionBatchID            *string  `json:"deletionBatchId"`
	SortOrder                  int      `json:"sortOrder"`
	OriginalFolderID           *string  `json:"originalFolderId,omitempty"`
	OriginalFolderPathSnapshot string   `json:"originalFolderPathSnapshot,omitempty"`
}

// ItemDetail 是包含命令、参数与环境变量的完整记录，仅详情与编辑场景返回。
type ItemDetail struct {
	ID                         string            `json:"id"`
	NumericID                  int64             `json:"numericId"`
	FolderID                   *string           `json:"folderId"`
	Name                       string            `json:"name"`
	Kind                       string            `json:"kind"`
	Subtype                    string            `json:"subtype"`
	FilePath                   string            `json:"filePath"`
	WorkDir                    string            `json:"workDir"`
	Description                string            `json:"description"`
	Tags                       []string          `json:"tags"`
	Favorite                   bool              `json:"favorite"`
	AutoLaunch                 bool              `json:"autoLaunch"`
	AutoDelaySec               int               `json:"autoDelaySec"`
	RunMode                    string            `json:"runMode"`
	Icon                       string            `json:"icon"`
	IconColor                  string            `json:"iconColor"`
	Exists                     bool              `json:"exists"`
	IsRunning                  bool              `json:"isRunning"`
	Source                     string            `json:"source"`
	SourceClientKey            string            `json:"sourceClientKey"`
	LastLaunchedAt             *int64            `json:"lastLaunchedAt"`
	LaunchCount                int               `json:"launchCount"`
	CreatedAt                  int64             `json:"createdAt"`
	UpdatedAt                  int64             `json:"updatedAt"`
	DeletedAt                  *int64            `json:"deletedAt"`
	DeletionBatchID            *string           `json:"deletionBatchId"`
	SortOrder                  int               `json:"sortOrder"`
	OriginalFolderID           *string           `json:"originalFolderId,omitempty"`
	OriginalFolderPathSnapshot string            `json:"originalFolderPathSnapshot,omitempty"`
	Command                    string            `json:"command"`
	Shell                      string            `json:"shell"`
	Env                        map[string]string `json:"env"`
	PageURL                    string            `json:"pageUrl"`
	LaunchArguments            string            `json:"launchArguments"`
	AllowConcurrent            bool              `json:"allowConcurrent"`
	KeepWindowOpen             bool              `json:"keepWindowOpen"`
	ExternalID                 string            `json:"-"`
}

// Summary 将完整记录裁剪为不含命令与环境的摘要。
func (d ItemDetail) Summary() ItemSummary {
	tags := d.Tags
	if tags == nil {
		tags = []string{}
	}
	return ItemSummary{
		ID:                         d.ID,
		NumericID:                  d.NumericID,
		FolderID:                   d.FolderID,
		Name:                       d.Name,
		Kind:                       d.Kind,
		Subtype:                    d.Subtype,
		FilePath:                   d.FilePath,
		WorkDir:                    d.WorkDir,
		Description:                d.Description,
		PageURL:                    d.PageURL,
		Tags:                       append([]string{}, tags...),
		Favorite:                   d.Favorite,
		AutoLaunch:                 d.AutoLaunch,
		AutoDelaySec:               d.AutoDelaySec,
		RunMode:                    d.RunMode,
		Icon:                       d.Icon,
		IconColor:                  d.IconColor,
		Exists:                     d.Exists,
		IsRunning:                  d.IsRunning,
		Source:                     d.Source,
		SourceClientKey:            d.SourceClientKey,
		LastLaunchedAt:             d.LastLaunchedAt,
		LaunchCount:                d.LaunchCount,
		CreatedAt:                  d.CreatedAt,
		UpdatedAt:                  d.UpdatedAt,
		DeletedAt:                  d.DeletedAt,
		DeletionBatchID:            d.DeletionBatchID,
		SortOrder:                  d.SortOrder,
		OriginalFolderID:           d.OriginalFolderID,
		OriginalFolderPathSnapshot: d.OriginalFolderPathSnapshot,
	}
}

// RunSession 是运行面板展示的一次运行会话。
type RunSession struct {
	ID           string  `json:"id"`
	ItemID       string  `json:"itemId"`
	ItemName     string  `json:"itemName"`
	Mode         string  `json:"mode"`
	Status       string  `json:"status"`
	PID          int     `json:"pid"`
	StartedAt    int64   `json:"startedAt"`
	EndedAt      *int64  `json:"endedAt"`
	ExitCode     *int    `json:"exitCode"`
	AcceptsInput bool    `json:"acceptsInput"`
	FolderID     *string `json:"folderId"`
	WorkDir      string  `json:"workDir"`
}

// ActivityEntry 是动态记录中的一条操作流水。
type ActivityEntry struct {
	ID              string  `json:"id"`
	Time            int64   `json:"time"`
	Actor           string  `json:"actor"`
	SourceClientKey string  `json:"sourceClientKey"`
	Action          string  `json:"action"`
	TargetID        *string `json:"targetId"`
	TargetKind      string  `json:"targetKind"`
	TargetName      string  `json:"targetName"`
	FolderID        *string `json:"folderId"`
	Summary         string  `json:"summary"`
}

// RunHistoryItem 是运行历史列表中的一条记录。
type RunHistoryItem struct {
	ID               string  `json:"id"`
	ItemID           string  `json:"itemId"`
	ItemName         string  `json:"itemName"`
	Mode             string  `json:"mode"`
	StartedAt        int64   `json:"startedAt"`
	DurationMs       int64   `json:"durationMs"`
	ExitCode         *int    `json:"exitCode"`
	Status           string  `json:"status"`
	SessionID        *string `json:"sessionId"`
	AvailableInPanel bool    `json:"availableInPanel"`
}

// BackupRecord 是备份文件列表项。
type BackupRecord struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Time      int64  `json:"time"`
	SizeLabel string `json:"sizeLabel"`
	Kind      string `json:"kind"`
}

// BackupRestoreResult 是从备份恢复后的结果。
type BackupRestoreResult struct {
	Message          string `json:"message"`
	SafetyBackupName string `json:"safetyBackupName"`
}

// Settings 是前端设置页使用的完整设置视图。
type Settings struct {
	MCPEnabled       bool   `json:"mcpEnabled"`
	MCPHost          string `json:"mcpHost"`
	MCPPort          int    `json:"mcpPort"`
	AutoBackup       bool   `json:"autoBackup"`
	OpenAtLogin      bool   `json:"openAtLogin"`
	PromptExtra      string `json:"promptExtra"`
	PromptSaved      string `json:"promptSaved"`
	DataDir          string `json:"dataDir"`
	ClientProjectDir string `json:"clientProjectDir"`
	PythonPath       string `json:"pythonPath"`
	TraeGlobalPath   string `json:"traeGlobalPath"`
	CodexConfigPath  string `json:"codexConfigPath"`
	AppExePath       string `json:"appExePath"`
	Language         string `json:"language"`
}

// SettingsPatch 用于仅更新设置中的部分字段。
type SettingsPatch struct {
	MCPEnabled       *bool   `json:"mcpEnabled,omitempty"`
	MCPPort          *int    `json:"mcpPort,omitempty"`
	AutoBackup       *bool   `json:"autoBackup,omitempty"`
	OpenAtLogin      *bool   `json:"openAtLogin,omitempty"`
	PromptExtra      *string `json:"promptExtra,omitempty"`
	ClientProjectDir *string `json:"clientProjectDir,omitempty"`
	PythonPath       *string `json:"pythonPath,omitempty"`
	Language         *string `json:"language,omitempty"`
}

// Capabilities 描述桌面壳与后台具备的能力。
type Capabilities struct {
	DesktopShell    bool `json:"desktopShell"`
	NativeFileDrop  bool `json:"nativeFileDrop"`
	NativeDialogs   bool `json:"nativeDialogs"`
	TrayEnabled     bool `json:"trayEnabled"`
	BusinessBackend bool `json:"businessBackend"`
}

// Snapshot 是前端一次性获取的完整界面快照。
type Snapshot struct {
	Folders             []Folder          `json:"folders"`
	Items               []ItemSummary     `json:"items"`
	Runs                []RunSession      `json:"runs"`
	Activities          []ActivityEntry   `json:"activities"`
	Settings            Settings          `json:"settings"`
	Clients             map[string]string `json:"clients"`
	Backups             []BackupRecord    `json:"backups"`
	Capabilities        Capabilities      `json:"capabilities"`
	CanUndo             bool              `json:"canUndo"`
	PreviewLoading      bool              `json:"previewLoading"`
	PortConflictPreview bool              `json:"portConflictPreview"`
}

// FolderInput 用于新建目录。
type FolderInput struct {
	Name       string  `json:"name"`
	ParentID   *string `json:"parentId"`
	LinkedPath *string `json:"linkedPath,omitempty"`
	Icon       *string `json:"icon,omitempty"`
	IconColor  *string `json:"iconColor,omitempty"`
}

// FolderPatch 用于修改目录的部分字段。
type FolderPatch struct {
	Name       *string `json:"name,omitempty"`
	ParentID   *string `json:"parentId,omitempty"`
	LinkedPath *string `json:"linkedPath,omitempty"`
	Icon       *string `json:"icon,omitempty"`
	IconColor  *string `json:"iconColor,omitempty"`
}

// ItemInput 用于手动新建或 MCP 推送产物。
type ItemInput struct {
	Name            string            `json:"name"`
	Kind            *string           `json:"kind,omitempty"`
	Subtype         *string           `json:"subtype,omitempty"`
	FolderID        *string           `json:"folderId,omitempty"`
	FilePath        *string           `json:"filePath,omitempty"`
	WorkDir         *string           `json:"workDir,omitempty"`
	Command         *string           `json:"command,omitempty"`
	Shell           *string           `json:"shell,omitempty"`
	Description     *string           `json:"description,omitempty"`
	PageURL         *string           `json:"pageUrl,omitempty"`
	Tags            []string          `json:"tags,omitempty"`
	RunMode         *string           `json:"runMode,omitempty"`
	LaunchArguments *string           `json:"launchArguments,omitempty"`
	Env             map[string]string `json:"env,omitempty"`
	AutoLaunch      *bool             `json:"autoLaunch,omitempty"`
	AutoDelaySec    *int              `json:"autoDelaySec,omitempty"`
	AllowConcurrent *bool             `json:"allowConcurrent,omitempty"`
	KeepWindowOpen  *bool             `json:"keepWindowOpen,omitempty"`
	Icon            *string           `json:"icon,omitempty"`
	IconColor       *string           `json:"iconColor,omitempty"`
	Favorite        *bool             `json:"favorite,omitempty"`
	Exists          *bool             `json:"exists,omitempty"`
	Source          *string           `json:"source,omitempty"`
	SourceClientKey *string           `json:"sourceClientKey,omitempty"`
	ExternalID      string            `json:"externalId,omitempty"`
	AcceptsInput    *bool             `json:"acceptsInput,omitempty"`
}

// ItemPatch 用于修改产物记录；指针为 nil 表示未提供该字段。
type ItemPatch struct {
	Name            *string           `json:"name,omitempty"`
	Kind            *string           `json:"kind,omitempty"`
	Subtype         *string           `json:"subtype,omitempty"`
	FolderID        *string           `json:"folderId,omitempty"`
	ClearFolder     bool              `json:"clearFolder,omitempty"`
	FilePath        *string           `json:"filePath,omitempty"`
	WorkDir         *string           `json:"workDir,omitempty"`
	Command         *string           `json:"command,omitempty"`
	Shell           *string           `json:"shell,omitempty"`
	Description     *string           `json:"description,omitempty"`
	PageURL         *string           `json:"pageUrl,omitempty"`
	Tags            []string          `json:"tags,omitempty"`
	RunMode         *string           `json:"runMode,omitempty"`
	LaunchArguments *string           `json:"launchArguments,omitempty"`
	Env             map[string]string `json:"env,omitempty"`
	AutoLaunch      *bool             `json:"autoLaunch,omitempty"`
	AutoDelaySec    *int              `json:"autoDelaySec,omitempty"`
	AllowConcurrent *bool             `json:"allowConcurrent,omitempty"`
	KeepWindowOpen  *bool             `json:"keepWindowOpen,omitempty"`
	Icon            *string           `json:"icon,omitempty"`
	IconColor       *string           `json:"iconColor,omitempty"`
	Favorite        *bool             `json:"favorite,omitempty"`
	Source          *string           `json:"source,omitempty"`
	SourceClientKey *string           `json:"sourceClientKey,omitempty"`
}

// ItemWriteResult 是新建或幂等更新后的返回。
type ItemWriteResult struct {
	Item    ItemSummary `json:"item"`
	Outcome string      `json:"outcome"`
	Message string      `json:"message"`
}

// SearchOptions 控制搜索范围与是否匹配命令原文。
type SearchOptions struct {
	Scope           string  `json:"scope"`
	CurrentFolderID *string `json:"currentFolderId"`
	IncludeCommand  bool    `json:"includeCommand"`
}

// SearchResult 返回命中摘要与只在命令中命中的条目编号。
type SearchResult struct {
	Items           []ItemSummary `json:"items"`
	CommandMatchIDs []string      `json:"commandMatchIds"`
}

// LaunchResult 对前端运行操作与 MCP 启动工具提供统一结果。
type LaunchResult struct {
	Kind       string   `json:"kind"`
	RunID      string   `json:"runId,omitempty"`
	Mode       string   `json:"mode,omitempty"`
	Message    string   `json:"message"`
	Status     string   `json:"status,omitempty"`
	ItemID     string   `json:"itemId,omitempty"`
	ItemName   string   `json:"itemName,omitempty"`
	ExitCode   *int     `json:"exitCode,omitempty"`
	TailOutput []string `json:"tailOutput,omitempty"`
	ErrorCode  string   `json:"errorCode,omitempty"`
	NextStep   string   `json:"nextStep,omitempty"`
}

// RestoreResult 描述回收站恢复的结果与提醒。
type RestoreResult struct {
	RestoredCount int            `json:"restoredCount"`
	Messages      []string       `json:"messages"`
	Renamed       []RenamedEntry `json:"renamed"`
	MovedToRoot   []string       `json:"movedToRoot"`
}

// RenamedEntry 记录恢复时自动改名的前后名称。
type RenamedEntry struct {
	From string `json:"from"`
	To   string `json:"to"`
}

// TrashResult 是移入回收站后的批次与数量。
type TrashResult struct {
	BatchID string `json:"batchId"`
	Count   int    `json:"count"`
}

// BatchMoveResult 是批量移动的结果。
type BatchMoveResult struct {
	Count   int    `json:"count"`
	Message string `json:"message"`
}

// ExportDataFile 是导出的 JSON 文件结构。
type ExportDataFile struct {
	App        string       `json:"app"`
	Version    int          `json:"version"`
	ExportedAt int64        `json:"exportedAt"`
	Folders    []Folder     `json:"folders"`
	Items      []ExportItem `json:"items"`
}

// ExportItem 是导出文件中一条产物记录。
type ExportItem struct {
	ID              string            `json:"id"`
	NumericID       int64             `json:"numericId"`
	FolderID        *string           `json:"folderId"`
	Name            string            `json:"name"`
	Kind            string            `json:"kind"`
	Subtype         string            `json:"subtype"`
	FilePath        string            `json:"filePath"`
	WorkDir         string            `json:"workDir"`
	Description     string            `json:"description"`
	PageURL         string            `json:"pageUrl"`
	Tags            []string          `json:"tags"`
	Favorite        bool              `json:"favorite"`
	AutoLaunch      bool              `json:"autoLaunch"`
	AutoDelaySec    int               `json:"autoDelaySec"`
	RunMode         string            `json:"runMode"`
	Icon            string            `json:"icon"`
	IconColor       string            `json:"iconColor"`
	Exists          bool              `json:"exists"`
	IsRunning       bool              `json:"isRunning"`
	Source          string            `json:"source"`
	SourceClientKey string            `json:"sourceClientKey"`
	LastLaunchedAt  *int64            `json:"lastLaunchedAt"`
	LaunchCount     int               `json:"launchCount"`
	CreatedAt       int64             `json:"createdAt"`
	UpdatedAt       int64             `json:"updatedAt"`
	DeletedAt       *int64            `json:"deletedAt"`
	DeletionBatchID *string           `json:"deletionBatchId"`
	SortOrder       int               `json:"sortOrder"`
	Command         string            `json:"command"`
	Shell           string            `json:"shell"`
	Env             map[string]string `json:"env,omitempty"`
	LaunchArguments string            `json:"launchArguments"`
	AllowConcurrent bool              `json:"allowConcurrent"`
	KeepWindowOpen  bool              `json:"keepWindowOpen"`
}

// ImportPreviewSummary 是导入预览的统计。
type ImportPreviewSummary struct {
	AddFolders   int `json:"addFolders"`
	AddItems     int `json:"addItems"`
	UpdateItems  int `json:"updateItems"`
	Skipped      int `json:"skipped"`
	TotalFolders int `json:"totalFolders"`
	TotalItems   int `json:"totalItems"`
}

// ImportSummary 是执行导入后的返回。
type ImportSummary struct {
	AddFolders   int    `json:"addFolders"`
	AddItems     int    `json:"addItems"`
	UpdateItems  int    `json:"updateItems"`
	Skipped      int    `json:"skipped"`
	TotalFolders int    `json:"totalFolders"`
	TotalItems   int    `json:"totalItems"`
	Message      string `json:"message"`
}

// RunOutputPayload 是运行输出事件与快照查询载荷。
type RunOutputPayload struct {
	RunID string   `json:"runId"`
	Seq   int64    `json:"seq"`
	Lines []string `json:"lines"`
	Reset bool     `json:"reset"`
}

// RunStatusPayload 是运行状态变化事件载荷。
type RunStatusPayload struct {
	RunID    string `json:"runId"`
	ItemID   string `json:"itemId"`
	Status   string `json:"status"`
	ExitCode *int   `json:"exitCode"`
}

// DataMigratingPayload 是数据目录迁移进度事件载荷。
type DataMigratingPayload struct {
	Stage   string `json:"stage"`
	Percent int    `json:"percent"`
	Message string `json:"message"`
}

// ConnectionTestResult 是 MCP 或客户端连接测试结果。
type ConnectionTestResult struct {
	OK      bool   `json:"ok"`
	Message string `json:"message"`
}

// ClientConfigPreviews 缓存客户端配置的掩码与明文预览。
type ClientConfigPreviews struct {
	Targets []ClientConfigPreviewEntry `json:"targets"`
}

// ClientConfigPreviewEntry 是单个目标的一种配置方式预览。
type ClientConfigPreviewEntry struct {
	TargetID string `json:"targetId"`
	Method   string `json:"method"`
	Masked   string `json:"masked"`
	Revealed string `json:"revealed"`
	Path     string `json:"path"`
}

// SaveExportResult 是保存导出文件的结果。
type SaveExportResult struct {
	Saved bool   `json:"saved"`
	Path  string `json:"path"`
}
