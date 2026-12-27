package mcpserver

import (
	"encoding/json"
	"strings"
)

// ToolMeta 是工具输出中不参与 JSON 序列化的摘要与错误标记。
type ToolMeta struct {
	Summary string `json:"-"`
	IsError bool   `json:"-"`
}

// ItemCandidate 是名称匹配失败或歧义时返回的候选摘要。
type ItemCandidate struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	FolderPath  string `json:"folderPath"`
	Description string `json:"description"`
	InTrash     bool   `json:"inTrash,omitempty"`
}

// ErrorFields 是各工具 Out 中统一的业务错误字段。
type ErrorFields struct {
	ErrorCode  string          `json:"errorCode,omitempty"`
	Message    string          `json:"message,omitempty"`
	NextStep   string          `json:"nextStep,omitempty"`
	Candidates []ItemCandidate `json:"candidates"`
}

// WorkbenchGuideIn 是工作台使用指南工具入参。
type WorkbenchGuideIn struct {
	IncludeTree *bool `json:"includeTree,omitempty" jsonschema:"是否附带当前目录树与条目清单简表，默认 true；传 false 只返回说明正文与目录摘要"`
}

// WorkbenchGuideOut 是工作台使用指南工具返回。
type WorkbenchGuideOut struct {
	ToolMeta
	Guide            string                 `json:"guide" jsonschema:"完整 Markdown 使用指南"`
	DirectorySummary []DirectorySummaryItem `json:"directorySummary" jsonschema:"目录路径、目录 ID 与各目录产物数摘要"`
	MCPVersion       string                 `json:"mcpVersion" jsonschema:"MCP 服务版本号"`
}

// ListDirectoriesIn 是列出目录工具入参。
type ListDirectoriesIn struct {
	IncludeItemCount  *bool `json:"includeItemCount,omitempty" jsonschema:"是否返回每个目录的产物数量，默认 true"`
	IncludeLinkedPath *bool `json:"includeLinkedPath,omitempty" jsonschema:"是否返回目录关联的项目路径，默认 true"`
}

// DirectoryItem 是目录列表中的一项。
type DirectoryItem struct {
	ID                  string  `json:"id" jsonschema:"目录唯一 ID"`
	ParentID            *string `json:"parentId" jsonschema:"父目录 ID，根级目录为 null"`
	Path                string  `json:"path" jsonschema:"目录层级路径，形如 父/子"`
	Name                string  `json:"name" jsonschema:"目录名称"`
	LinkedDirectoryPath *string `json:"linkedDirectoryPath,omitempty" jsonschema:"关联的项目目录路径"`
	ItemCount           *int    `json:"itemCount,omitempty" jsonschema:"该目录下未删除的产物数量"`
	SortOrder           int     `json:"sortOrder" jsonschema:"同级排序值"`
}

// ListDirectoriesOut 是列出目录工具返回。
type ListDirectoriesOut struct {
	ToolMeta
	ErrorFields
	Directories []DirectoryItem `json:"directories" jsonschema:"所有正常目录（不含回收站）"`
}

// CreateDirectoryIn 是创建或补全目录工具入参。
type CreateDirectoryIn struct {
	Path                string `json:"path,omitempty" jsonschema:"目标目录层级路径，如 电商项目/脚本；也接受 parentId+name 的等价写法"`
	ParentID            string `json:"parentId,omitempty" jsonschema:"父目录 ID，与 name 配合使用；为空表示从根级创建"`
	Name                string `json:"name,omitempty" jsonschema:"单级目录名称，与 parentId 配合使用；Path 优先"`
	LinkedDirectoryPath string `json:"linkedDirectoryPath,omitempty" jsonschema:"关联的项目目录绝对路径（选填）；磁盘不存在时只警告不拦截"`
	Icon                string `json:"icon,omitempty" jsonschema:"目录图标标识，如 folder、terminal 等"`
	Color               string `json:"color,omitempty" jsonschema:"图标强调色，十六进制色值如 #0B7268"`
}

// CreateDirectoryOut 是创建或补全目录工具返回。
type CreateDirectoryOut struct {
	ToolMeta
	ErrorFields
	DirectoryID    string   `json:"directoryId" jsonschema:"最终目录的 ID"`
	Path           string   `json:"path" jsonschema:"最终目录的层级路径"`
	CreatedIDs     []string `json:"createdIds" jsonschema:"本次新建的各级目录 ID，已存在则不会包含"`
	AlreadyExisted bool     `json:"alreadyExisted" jsonschema:"目标目录原本是否已存在"`
	Warnings       []string `json:"warnings,omitempty" jsonschema:"中文提醒列表"`
}

// ListItemsIn 是查询产物列表工具入参。
type ListItemsIn struct {
	FolderID     string `json:"folderId,omitempty" jsonschema:"限定目录 ID；不传表示全部目录"`
	FolderPath   string `json:"folderPath,omitempty" jsonschema:"限定目录层级路径，如 电商项目；与 folderId 同时传入时 folderId 优先"`
	Recursive    bool   `json:"recursive,omitempty" jsonschema:"是否包含所有下级目录，默认 false 仅查本层直接子项"`
	Query        string `json:"query,omitempty" jsonschema:"按名称、说明、标签模糊搜索（不搜索命令原文）"`
	Kind         string `json:"kind,omitempty" jsonschema:"按类型过滤：file 或 command；不传表示全部"`
	Tag          string `json:"tag,omitempty" jsonschema:"按标签精确过滤"`
	FavoriteOnly bool   `json:"favoriteOnly,omitempty" jsonschema:"是否只返回收藏的产物"`
	Limit        *int   `json:"limit,omitempty" jsonschema:"返回数量上限，默认 50，最大 200"`
	Offset       *int   `json:"offset,omitempty" jsonschema:"分页偏移，默认 0"`
}

// ListItemOut 是列表中的产物摘要，绝不包含 command 字段。
type ListItemOut struct {
	ID               string   `json:"id"`
	Name             string   `json:"name"`
	Kind             string   `json:"kind"`
	Subtype          string   `json:"subtype"`
	FilePath         string   `json:"filePath"`
	WorkingDirectory string   `json:"workingDirectory"`
	FolderID         *string  `json:"folderId"`
	FolderPath       string   `json:"folderPath"`
	Description      string   `json:"description"`
	PageURL          string   `json:"pageUrl"`
	Tags             []string `json:"tags"`
	Favorite         bool     `json:"favorite"`
	Icon             string   `json:"icon"`
	Color            string   `json:"color"`
	IsRunning        bool     `json:"isRunning"`
	Exists           bool     `json:"exists"`
	SourceClient     string   `json:"sourceClient"`
	UpdatedAt        int64    `json:"updatedAt"`
}

// ListItemsOut 是查询产物列表工具返回。
type ListItemsOut struct {
	ToolMeta
	ErrorFields
	Items []ListItemOut `json:"items" jsonschema:"产物摘要列表，不包含命令原文"`
	Total int           `json:"total" jsonschema:"过滤后的总数量（分页前）"`
	Hint  string        `json:"hint,omitempty" jsonschema:"提示信息，例如目录不存在时建议先查看目录树"`
}

// GetItemIn 是查看单个产物详情工具入参。
type GetItemIn struct {
	ID         string `json:"id,omitempty" jsonschema:"产物 ID，精确查找且优先于 name"`
	Name       string `json:"name,omitempty" jsonschema:"产物名称；未传 id 时按精确同名查找，0 个给相似候选，多个返回歧义候选"`
	FolderID   string `json:"folderId,omitempty" jsonschema:"按名称查找时限定目录 ID"`
	FolderPath string `json:"folderPath,omitempty" jsonschema:"按名称查找时限定目录层级路径"`
}

// ItemDetailOut 是完整产物详情（含命令与脱敏后的环境变量）。
type ItemDetailOut struct {
	ID                     string            `json:"id"`
	NumericID              int64             `json:"numericId"`
	Name                   string            `json:"name"`
	Kind                   string            `json:"kind"`
	Subtype                string            `json:"subtype"`
	FilePath               string            `json:"filePath"`
	WorkingDirectory       string            `json:"workingDirectory"`
	Command                string            `json:"command"`
	Shell                  string            `json:"shell"`
	RunMode                string            `json:"runMode"`
	LaunchArguments        string            `json:"launchArguments"`
	Env                    map[string]string `json:"env" jsonschema:"环境变量；敏感键值一律显示为掩码"`
	FolderID               *string           `json:"folderId"`
	FolderPath             string            `json:"folderPath"`
	Description            string            `json:"description"`
	PageURL                string            `json:"pageUrl"`
	Tags                   []string          `json:"tags"`
	Favorite               bool              `json:"favorite"`
	Icon                   string            `json:"icon"`
	Color                  string            `json:"color"`
	AutoLaunch             bool              `json:"autoLaunch"`
	AutoLaunchDelaySeconds int               `json:"autoLaunchDelaySeconds"`
	AllowConcurrent        bool              `json:"allowConcurrent"`
	IsRunning              bool              `json:"isRunning"`
	Exists                 bool              `json:"exists"`
	SourceClient           string            `json:"sourceClient"`
	UpdatedAt              int64             `json:"updatedAt"`
}

// GetItemOut 是查看单个产物详情工具返回。
type GetItemOut struct {
	ToolMeta
	ErrorFields
	Item *ItemDetailOut `json:"item,omitempty"`
}

// PushItemIn 是推送或更新产物工具入参。
type PushItemIn struct {
	Name             string            `json:"name,omitempty" jsonschema:"简洁清晰的中文名称；命令类强烈必填"`
	Kind             string            `json:"kind" jsonschema:"必填：file（文件路径）或 command（一行启动命令）"`
	FilePath         string            `json:"filePath,omitempty" jsonschema:"当 kind 为 file 时必填文件绝对路径；也支持相对路径但必须同时给 workingDirectory"`
	Command          string            `json:"command,omitempty" jsonschema:"当 kind 为 command 时必填的完整命令原文"`
	WorkingDirectory string            `json:"workingDirectory,omitempty" jsonschema:"工作目录绝对路径；未填时按归属目录关联路径→系统用户目录兜底并在 warnings 提醒"`
	FolderID         string            `json:"folderId,omitempty" jsonschema:"归属目录 ID；与 folderPath 二选一"`
	FolderPath       string            `json:"folderPath,omitempty" jsonschema:"归属目录层级路径，如 电商项目/脚本；不存在时默认逐级创建"`
	AutoCreateFolder *bool             `json:"autoCreateFolder,omitempty" jsonschema:"folderPath 不存在时是否自动创建，默认 true"`
	Description      string            `json:"description,omitempty" jsonschema:"一两句话中文说明，建议写清用途与访问地址"`
	PageURL          string            `json:"pageUrl,omitempty" jsonschema:"命令启动后提供网页或界面的访问地址（http/https，选填）；不传则保持原值"`
	Icon             string            `json:"icon,omitempty" jsonschema:"图标标识名"`
	Color            string            `json:"color,omitempty" jsonschema:"图标强调色，十六进制色值"`
	Tags             []string          `json:"tags,omitempty" jsonschema:"标签数组"`
	Shell            string            `json:"shell,omitempty" jsonschema:"命令解释器：cmd（默认）或 powershell"`
	RunMode          string            `json:"runMode,omitempty" jsonschema:"运行方式：in_app（默认，工作台内运行）或 external_window（独立窗口）"`
	LaunchArguments  string            `json:"launchArguments,omitempty" jsonschema:"启动参数，拼接在命令或脚本之后"`
	Env              map[string]string `json:"env,omitempty" jsonschema:"环境变量（仅 kind=command 生效；kind=file 会被忽略）"`
	AutoLaunch       bool              `json:"autoLaunch,omitempty" jsonschema:"是否随工作台启动自动运行，默认 false"`
	ExternalID       string            `json:"externalId,omitempty" jsonschema:"外部幂等键，同来源客户端下相同值会更新既有记录"`
	ID               string            `json:"id,omitempty" jsonschema:"系统保留字段，传入会被忽略并自动生成新 ID"`
	Favorite         *bool             `json:"favorite,omitempty" jsonschema:"系统保留字段，传入会被忽略"`
	Source           string            `json:"source,omitempty" jsonschema:"系统保留字段，传入会被忽略"`
	LastLaunchedAt   *int64            `json:"lastLaunchedAt,omitempty" jsonschema:"系统保留字段，传入会被忽略"`
	SourceClientKey  string            `json:"sourceClientKey,omitempty" jsonschema:"系统保留字段，传入会被忽略"`
}

// PushItemOut 是推送或更新产物工具返回。
type PushItemOut struct {
	ToolMeta
	ErrorFields
	ItemID       string   `json:"itemId,omitempty" jsonschema:"产物 ID"`
	Name         string   `json:"name,omitempty" jsonschema:"产物名称"`
	FolderPath   string   `json:"folderPath,omitempty" jsonschema:"最终归属目录层级路径"`
	Action       string   `json:"action,omitempty" jsonschema:"created 或 updated"`
	Warnings     []string `json:"warnings" jsonschema:"中文提醒列表"`
	ResolvedPath string   `json:"resolvedPath,omitempty" jsonschema:"文件类产物的解析后绝对路径"`
}

// UpdateItemIn 是修改产物资料工具入参，支持区分未传与显式置空。
type UpdateItemIn struct {
	ID                     string            `json:"id" jsonschema:"必填：要修改的产物精确 ID，可先用 get_item 获取"`
	Name                   *string           `json:"name,omitempty" jsonschema:"新的中文名称；传空字符串会校验失败"`
	Description            *string           `json:"description,omitempty" jsonschema:"新的说明，传空字符串表示清空"`
	PageURL                *string           `json:"pageUrl,omitempty" jsonschema:"页面地址（http/https）；不传保持原值，传空字符串表示清空"`
	Icon                   *string           `json:"icon,omitempty" jsonschema:"新的图标标识"`
	Color                  *string           `json:"color,omitempty" jsonschema:"新的强调色十六进制值"`
	Tags                   *[]string         `json:"tags,omitempty" jsonschema:"新的标签数组；传空数组表示清空"`
	FolderID               *string           `json:"folderId,omitempty" jsonschema:"归属目录 ID；传空字符串或 null 移回根目录，不传保持原值"`
	FolderPath             *string           `json:"folderPath,omitempty" jsonschema:"归属目录层级路径；传空字符串或 null 移回根目录，不传保持原值"`
	FilePath               *string           `json:"filePath,omitempty" jsonschema:"新的文件路径（仅文件类）"`
	WorkingDirectory       *string           `json:"workingDirectory,omitempty" jsonschema:"新的工作目录，传空字符串表示清空"`
	Command                *string           `json:"command,omitempty" jsonschema:"新的命令原文（仅命令类）"`
	Shell                  *string           `json:"shell,omitempty" jsonschema:"命令解释器：cmd 或 powershell"`
	RunMode                *string           `json:"runMode,omitempty" jsonschema:"运行方式：in_app 或 external_window"`
	LaunchArguments        *string           `json:"launchArguments,omitempty" jsonschema:"启动参数，传空字符串表示清空"`
	Env                    map[string]string `json:"env,omitempty" jsonschema:"整体替换环境变量 map；传 null 或空对象表示清空，不传保持原值"`
	Favorite               *bool             `json:"favorite,omitempty" jsonschema:"是否收藏"`
	AutoLaunch             *bool             `json:"autoLaunch,omitempty" jsonschema:"是否自动运行"`
	AutoLaunchDelaySeconds *int              `json:"autoLaunchDelaySeconds,omitempty" jsonschema:"自动运行延迟秒数，范围 0~300"`
	AllowConcurrent        *bool             `json:"allowConcurrent,omitempty" jsonschema:"是否允许同一产物同时运行多个实例"`

	folderIDProvided       bool
	folderIDExplicitNull   bool
	folderPathProvided     bool
	folderPathExplicitNull bool
	envProvided            bool
	envExplicitNull        bool
}

// UnmarshalJSON 记录 folderId/folderPath/env 是否出现以及是否为显式 null。
func (in *UpdateItemIn) UnmarshalJSON(data []byte) error {
	type alias UpdateItemIn
	var tmp alias
	if err := json.Unmarshal(data, &tmp); err != nil {
		return err
	}
	*in = UpdateItemIn(tmp)
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	if v, ok := raw["folderId"]; ok {
		in.folderIDProvided = true
		in.folderIDExplicitNull = strings.TrimSpace(string(v)) == "null"
	}
	if v, ok := raw["folderPath"]; ok {
		in.folderPathProvided = true
		in.folderPathExplicitNull = strings.TrimSpace(string(v)) == "null"
	}
	if v, ok := raw["env"]; ok {
		in.envProvided = true
		in.envExplicitNull = strings.TrimSpace(string(v)) == "null"
		if in.envExplicitNull {
			in.Env = nil
		}
	}
	return nil
}

// FolderIntent 返回 folderId 参数的显式意图。
func (in *UpdateItemIn) FolderIntent() (provided bool, explicitNull bool, value string) {
	if in.folderIDProvided {
		if in.folderIDExplicitNull || in.FolderID == nil {
			return true, true, ""
		}
		return true, false, *in.FolderID
	}
	return false, false, ""
}

// FolderPathIntent 返回 folderPath 参数的显式意图。
func (in *UpdateItemIn) FolderPathIntent() (provided bool, explicitNull bool, value string) {
	if in.folderPathProvided {
		if in.folderPathExplicitNull || in.FolderPath == nil {
			return true, true, ""
		}
		return true, false, *in.FolderPath
	}
	return false, false, ""
}

// EnvIntent 返回 env 参数是否提供；provided 为 true 且 value 为 nil/空表示清空。
func (in *UpdateItemIn) EnvIntent() (provided bool, value map[string]string) {
	if !in.envProvided {
		return false, nil
	}
	if in.envExplicitNull {
		return true, map[string]string{}
	}
	if in.Env == nil {
		return true, map[string]string{}
	}
	return true, in.Env
}

// UpdateItemOut 是修改产物资料工具返回。
type UpdateItemOut struct {
	ToolMeta
	ErrorFields
	ItemID        string   `json:"itemId,omitempty"`
	UpdatedFields []string `json:"updatedFields" jsonschema:"本次实际修改的字段名列表"`
	Warnings      []string `json:"warnings" jsonschema:"中文提醒列表"`
}

// MoveToTrashIn 是把记录或目录移入回收站工具入参。
type MoveToTrashIn struct {
	ItemIDs   []string `json:"itemIds,omitempty" jsonschema:"要移入回收站的产物 ID 列表"`
	FolderIDs []string `json:"folderIds,omitempty" jsonschema:"要移入回收站的目录 ID 列表，其下所有子目录与产物一并进入同一批次"`
	Reason    string   `json:"reason,omitempty" jsonschema:"备注原因，会写入动态记录摘要"`
}

// MoveToTrashOut 是移入回收站工具返回。
type MoveToTrashOut struct {
	ToolMeta
	ErrorFields
	DeletionBatchID    string `json:"deletionBatchId,omitempty" jsonschema:"本次软删批次 ID，可用于整体恢复"`
	TrashedItemCount   int    `json:"trashedItemCount" jsonschema:"移入回收站的产物数量（含目录下的子记录）"`
	TrashedFolderCount int    `json:"trashedFolderCount" jsonschema:"移入回收站的目录数量（含子目录）"`
}

// RestoreFromTrashIn 是从回收站恢复工具入参。
type RestoreFromTrashIn struct {
	DeletionBatchID string   `json:"deletionBatchId,omitempty" jsonschema:"要整体恢复的删除批次 ID；与 itemIds/folderIds 可组合使用"`
	ItemIDs         []string `json:"itemIds,omitempty" jsonschema:"要恢复的产物 ID 列表"`
	FolderIDs       []string `json:"folderIds,omitempty" jsonschema:"要恢复的目录 ID 列表"`
}

// RestoreFromTrashOut 是从回收站恢复工具返回。
type RestoreFromTrashOut struct {
	ToolMeta
	ErrorFields
	RestoredItemCount   int      `json:"restoredItemCount" jsonschema:"恢复的产物数量"`
	RestoredFolderCount int      `json:"restoredFolderCount" jsonschema:"恢复的目录数量"`
	Warnings            []string `json:"warnings" jsonschema:"中文提醒列表，例如父目录缺失已回根或同级重名已改名"`
}

// LaunchItemIn 是启动产物工具入参。
type LaunchItemIn struct {
	ID                       string `json:"id,omitempty" jsonschema:"产物 ID，精确查找且优先于 name"`
	Name                     string `json:"name,omitempty" jsonschema:"产物名称；同名多个会返回候选，不要自行猜测"`
	FolderPath               string `json:"folderPath,omitempty" jsonschema:"按名称查找时限定目录层级路径"`
	WaitSeconds              *int   `json:"waitSeconds,omitempty" jsonschema:"等待运行结束的秒数，默认 3，范围 0~30；长驻服务超时后会返回运行中状态与 runId"`
	ExtraArgs                string `json:"extraArgs,omitempty" jsonschema:"本次临时附加的命令行参数，不修改库存配置"`
	WorkingDirectoryOverride string `json:"workingDirectoryOverride,omitempty" jsonschema:"本次临时覆盖工作目录，不修改库存配置"`
	AllowConcurrent          *bool  `json:"allowConcurrent,omitempty" jsonschema:"本次是否允许并存运行；默认沿用条目设置"`
	TailLines                *int   `json:"tailLines,omitempty" jsonschema:"返回尾部输出的行数，默认 30，范围 1~500"`
}

// LaunchItemOut 是启动产物工具返回。
type LaunchItemOut struct {
	ToolMeta
	ErrorFields
	ItemID     string   `json:"itemId,omitempty" jsonschema:"产物 ID"`
	Name       string   `json:"name,omitempty" jsonschema:"产物名称"`
	RunID      string   `json:"runId,omitempty" jsonschema:"运行会话 ID；工作台内运行与已运行任务有值"`
	Mode       string   `json:"mode,omitempty" jsonschema:"运行方式：in_app、external_window 或 opened"`
	Status     string   `json:"status,omitempty" jsonschema:"运行状态：opened、running、exited、stopped、failed、already_running"`
	ExitCode   *int     `json:"exitCode" jsonschema:"退出码；未结束或独立窗口未跟踪为 null"`
	TailOutput []string `json:"tailOutput" jsonschema:"最近输出行纯文本"`
	Message    string   `json:"message,omitempty" jsonschema:"给用户看的中文结果说明"`
}

// GetRunStatusIn 是查询运行状态工具入参。
type GetRunStatusIn struct {
	RunID     string `json:"runId,omitempty" jsonschema:"运行会话 ID，优先于 itemId"`
	ItemID    string `json:"itemId,omitempty" jsonschema:"产物 ID；未传 runId 时查询该产物最近一次运行"`
	TailLines *int   `json:"tailLines,omitempty" jsonschema:"返回尾部输出的行数，默认 80，范围 1~500"`
}

// GetRunStatusOut 是查询运行状态工具返回。
type GetRunStatusOut struct {
	ToolMeta
	ErrorFields
	RunID           string   `json:"runId,omitempty"`
	ItemID          string   `json:"itemId,omitempty"`
	Status          string   `json:"status,omitempty"`
	PID             int      `json:"pid,omitempty"`
	StartedAt       int64    `json:"startedAt,omitempty"`
	EndedAt         *int64   `json:"endedAt"`
	ExitCode        *int     `json:"exitCode"`
	TailOutput      []string `json:"tailOutput"`
	OutputAvailable bool     `json:"outputAvailable" jsonschema:"当前会话是否还能读取输出；重启工作台后历史任务为 false"`
}

// StopRunIn 是停止运行任务工具入参。
type StopRunIn struct {
	RunID  string `json:"runId,omitempty" jsonschema:"要停止的运行会话 ID"`
	ItemID string `json:"itemId,omitempty" jsonschema:"产物 ID；未传 runId 时停止该产物的所有运行实例"`
}

// StopRunResult 是单个运行任务的停止结果。
type StopRunResult struct {
	RunID   string `json:"runId"`
	Stopped bool   `json:"stopped"`
	Message string `json:"message"`
}

// StopRunOut 是停止运行任务工具返回。
type StopRunOut struct {
	ToolMeta
	ErrorFields
	StoppedCount int             `json:"stoppedCount"`
	Results      []StopRunResult `json:"results"`
}

// Backend 是 MCP 工具层调用的共享业务核心，由 services.WorkbenchService 实现。
type Backend interface {
	GuideSnapshot() (GuideSnapshot, error)
	ListDirectoriesForMcp(in ListDirectoriesIn) (ListDirectoriesOut, error)
	CreateDirectoryForMcp(in CreateDirectoryIn, clientKey string) (CreateDirectoryOut, error)
	ListItemsForMcp(in ListItemsIn) (ListItemsOut, error)
	GetItemForMcp(in GetItemIn) (GetItemOut, error)
	PushItemForMcp(in PushItemIn, clientKey string) (PushItemOut, error)
	UpdateItemForMcp(in UpdateItemIn, clientKey string) (UpdateItemOut, error)
	MoveToTrashForMcp(in MoveToTrashIn, clientKey string) (MoveToTrashOut, error)
	RestoreFromTrashForMcp(in RestoreFromTrashIn, clientKey string) (RestoreFromTrashOut, error)
	LaunchItemForMcp(in LaunchItemIn, clientKey string) (LaunchItemOut, error)
	GetRunStatusForMcp(in GetRunStatusIn) (GetRunStatusOut, error)
	StopRunForMcp(in StopRunIn, clientKey string) (StopRunOut, error)
	PromptExtra() string
}
