export type ThemeName = "qingmo" | "wulan" | "yemu";
export type Language = "en" | "zh";
export type ViewMode = "grid" | "list";
export type SortBy = "custom" | "name" | "type" | "createdAt" | "lastLaunched" | "launchCount";
export type SortDir = "asc" | "desc";

export type ItemKind = "file" | "command";
export type ItemSubtype =
  | "exe"
  | "doc"
  | "sheet"
  | "presentation"
  | "pdf"
  | "image"
  | "archive"
  | "shortcut"
  | "other"
  | "script_cmd"
  | "script_ps"
  | "script_other"
  | "command";

export type RunMode = "in_app" | "external_window";
export type ShellType = "cmd" | "powershell";
export type SourceKey = "manual" | "dragdrop" | "import" | "mcp";
export type SourceClientKey =
  | "manual"
  | "dragdrop"
  | "import"
  | "trae"
  | "codex"
  | "other_ai";

export interface Folder {
  id: string;
  parentId: string | null;
  name: string;
  icon: string;
  iconColor: string;
  linkedPath: string;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  deletionBatchId: string | null;
  originalParentId?: string | null;
  originalPathSnapshot?: string;
}

export interface ItemSummary {
  id: string;
  numericId: number;
  folderId: string | null;
  name: string;
  kind: ItemKind;
  subtype: ItemSubtype;
  filePath: string;
  workDir: string;
  description: string;
  pageUrl: string;
  tags: string[];
  favorite: boolean;
  autoLaunch: boolean;
  autoDelaySec: number;
  runMode: RunMode;
  icon: string;
  iconColor: string;
  exists: boolean;
  isRunning: boolean;
  source: SourceKey;
  sourceClientKey: SourceClientKey;
  lastLaunchedAt: number | null;
  launchCount: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  deletionBatchId: string | null;
  sortOrder: number;
  originalFolderId?: string | null;
  originalFolderPathSnapshot?: string;
}

export interface ItemDetail extends ItemSummary {
  command: string;
  shell: ShellType;
  env: Record<string, string>;
  launchArguments: string;
  allowConcurrent: boolean;
  keepWindowOpen: boolean;
}

export type RunStatus = "running" | "exited" | "stopped" | "failed";
export type RunProfile = "long-service" | "quick-success" | "quick-fail";

export interface RunSession {
  id: string;
  itemId: string;
  itemName: string;
  mode: RunMode;
  status: RunStatus;
  pid: number;
  startedAt: number;
  endedAt: number | null;
  exitCode: number | null;
  acceptsInput: boolean;
  folderId: string | null;
  workDir: string;
}

export type ActivityAction =
  | "push"
  | "edit"
  | "move"
  | "launch"
  | "stop"
  | "restore"
  | "remove"
  | "import"
  | "backup"
  | "config"
  | "purge";

export interface ActivityEntry {
  id: string;
  time: number;
  actor: "me" | "ai";
  sourceClientKey: SourceClientKey;
  action: ActivityAction;
  targetId: string | null;
  targetKind: "item" | "folder" | "system";
  targetName: string;
  folderId: string | null;
  summary: string;
}

export type ClientStatus = "unconfigured" | "consistent" | "needs_sync";

export interface WorkbenchSettings {
  mcpEnabled: boolean;
  mcpHost: string;
  mcpPort: number;
  autoBackup: boolean;
  openAtLogin: boolean;
  promptExtra: string;
  promptSaved: string;
  dataDir: string;
  clientProjectDir: string;
  /** 可选 Python 解释器路径；为空表示自动检测 PATH。 */
  pythonPath?: string;
  /** 本机探测到的 Trae 全局 mcp.json 路径。 */
  traeGlobalPath?: string;
  /** 本机探测到的 Codex 配置目录或 config.toml 路径。 */
  codexConfigPath?: string;
  /** 当前工作台可执行文件路径。 */
  appExePath?: string;
  /** 当前界面语言，同时决定 MCP 提示词与工具说明的语言。 */
  language?: Language;
}

export interface RunHistoryItem {
  id: string;
  itemId: string;
  itemName: string;
  mode: RunMode;
  startedAt: number;
  durationMs: number;
  exitCode: number | null;
  status: RunStatus;
  sessionId: string | null;
  availableInPanel: boolean;
}

export interface BackupRecord {
  id: string;
  name: string;
  time: number;
  sizeLabel: string;
  kind?: "auto" | "manual" | "pre-import" | "pre-restore" | "backup" | string;
}

export interface BackupRestoreResult {
  message: string;
  safetyBackupName: string;
}

export interface ShellCapabilities {
  desktopShell: boolean;
  nativeFileDrop: boolean;
  nativeDialogs: boolean;
  trayEnabled: boolean;
  businessBackend: boolean;
}

export type RouteState =
  | { page: "library"; mode: "folder" | "all" | "recent"; folderId: string | null }
  | { page: "trash" }
  | { page: "activity" };

export type TypeGroupFilter = "all" | "images" | "documents" | "archives" | "programs" | "scripts" | "commands";
export type StatusFilter = "all" | "running" | "missing" | "favorite" | "auto";
export type SearchScope = "current" | "all";

export interface FiltersState {
  typeGroup: TypeGroupFilter;
  status: StatusFilter;
  tags: string[];
}

export type SettingsTab = "general" | "mcp" | "prompt" | "clients" | "data";

export type ModalInput =
  | {
      type: "item-edit";
      itemId?: string;
      initialKind?: ItemKind;
      initialSubtype?: ItemSubtype;
      initialFolderId?: string | null;
      initialPath?: string;
    }
  | { type: "folder-edit"; folderId?: string; parentId?: string | null; focusField?: "linkedPath" }
  | { type: "icon-picker"; target: "item" | "folder"; targetId: string; initialTab?: "icon" | "color" }
  | { type: "drop-import"; paths: string[]; folderId: string | null; browserFallback?: boolean }
  | { type: "relocate"; itemId: string }
  | { type: "move-items"; itemIds: string[]; folderIds?: string[] }
  | { type: "batch-tag"; itemIds: string[] }
  | { type: "run-history"; itemId: string }
  | {
      type: "confirm";
      title: string;
      message: string;
      confirmLabel: string;
      tone?: "danger" | "normal";
      onConfirm: () => void | Promise<void>;
    }
  | { type: "text-fallback"; title: string; text: string }
  | { type: "trash-restore-result"; title: string; messages: string[] }
  | { type: "settings"; tab?: SettingsTab };

export type ModalEntry = ModalInput & { id: string };

export interface ContextMenuState {
  kind: "item" | "folder" | "workspace";
  targetId: string | null;
  x: number;
  y: number;
}

export type ToastTone = "info" | "success" | "warning" | "danger";
export interface ToastAction {
  label: string;
  kind: "undo" | "focus-run" | "open-settings-mcp" | "rerun-run";
  runId?: string;
}
export interface ToastItem {
  id: string;
  message: string;
  tone: ToastTone;
  persistent?: boolean;
  durationMs?: number;
  action?: ToastAction;
  secondaryAction?: ToastAction;
  createdAt: number;
}

export interface RestoreResult {
  restoredCount: number;
  messages: string[];
  renamed: Array<{ from: string; to: string }>;
  movedToRoot: string[];
}

export interface TrashEntrySummary {
  kind: "folder" | "item";
  id: string;
  name: string;
  pathLabel: string;
  isFolder: boolean;
  childCount: number;
}

export interface TrashGroup {
  batchId: string;
  primaryName: string;
  deletedAt: number;
  originalLocation: string;
  sourceLabel: string;
  totalCount: number;
  childItemCount: number;
  allIds: string[];
  entries: TrashEntrySummary[];
}
