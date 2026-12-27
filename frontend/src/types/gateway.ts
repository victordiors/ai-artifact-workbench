import type {
  ActivityEntry,
  BackupRecord,
  BackupRestoreResult,
  ClientStatus,
  Folder,
  ItemDetail,
  ItemKind,
  ItemSubtype,
  ItemSummary,
  RestoreResult,
  RunHistoryItem,
  RunMode,
  RunSession,
  RunProfile,
  SearchScope,
  ShellCapabilities,
  ShellType,
  SourceClientKey,
  SourceKey,
  WorkbenchSettings,
} from "./domain";

export interface FolderInput {
  name: string;
  parentId: string | null;
  linkedPath?: string;
  icon?: string;
  iconColor?: string;
}

export interface ItemInput {
  name: string;
  kind: ItemKind;
  subtype: ItemSubtype;
  folderId: string | null;
  filePath: string;
  workDir: string;
  command: string;
  shell: ShellType;
  description: string;
  pageUrl: string;
  tags: string[];
  runMode: RunMode;
  launchArguments: string;
  env: Record<string, string>;
  autoLaunch: boolean;
  autoDelaySec: number;
  allowConcurrent: boolean;
  keepWindowOpen: boolean;
  icon?: string;
  iconColor?: string;
  favorite?: boolean;
  exists?: boolean;
  source?: SourceKey;
  sourceClientKey?: SourceClientKey;
  simulationProfile?: RunProfile;
  acceptsInput?: boolean;
}

export interface ItemWriteResult {
  item: ItemSummary;
  outcome: "created" | "updated";
  message: string;
}

export type LaunchResult =
  | { kind: "started"; runId: string; mode: RunMode; message: string }
  | { kind: "already_running"; runId: string; message: string }
  | { kind: "opened"; message: string };

export interface SearchResult {
  items: ItemSummary[];
  commandMatchIds: string[];
}

export interface ExportDataFile {
  app: "ai-artifact-workbench";
  version: 1;
  exportedAt: number;
  folders: Folder[];
  items: Array<Omit<ItemDetail, "env"> & { env?: Record<string, string> }>;
}

export interface ImportPreviewSummary {
  addFolders: number;
  addItems: number;
  updateItems: number;
  skipped: number;
  totalFolders: number;
  totalItems: number;
}

export interface ImportSummary extends ImportPreviewSummary {
  message: string;
}

export interface GatewaySnapshot {
  folders: Folder[];
  items: ItemSummary[];
  runs: RunSession[];
  activities: ActivityEntry[];
  settings: WorkbenchSettings;
  clients: Record<string, ClientStatus>;
  backups: BackupRecord[];
  capabilities: ShellCapabilities;
  canUndo: boolean;
  previewLoading: boolean;
  portConflictPreview: boolean;
}

export interface PreviewScenarioApi {
  setLoadingPreview(on: boolean): Promise<void>;
  setPortConflictPreview(on: boolean): Promise<void>;
  loadStressItems(count: number): Promise<void>;
  resetDemoData(): Promise<void>;
  simulateFailureDemo(): Promise<void>;
}

export interface WorkbenchGateway {
  getSnapshot(): GatewaySnapshot;
  subscribe(listener: (snapshot: GatewaySnapshot) => void): () => void;

  createFolder(input: FolderInput): Promise<Folder>;
  updateFolder(id: string, patch: Partial<FolderInput>): Promise<Folder>;
  moveFolder(id: string, newParentId: string | null, position?: number): Promise<void>;
  reorderFolder(id: string, direction: "up" | "down"): Promise<void>;
  trashFolder(id: string): Promise<{ batchId: string; count: number }>;

  createItem(input: Partial<ItemInput> & Pick<ItemInput, "name">, options?: { moveToFolder?: boolean }): Promise<ItemWriteResult>;
  updateItem(id: string, patch: Partial<ItemInput>): Promise<ItemSummary>;
  batchMoveItems(ids: string[], folderId: string | null): Promise<{ count: number; message: string }>;
  batchSetTags(ids: string[], tags: string[], mode: "add" | "remove"): Promise<void>;
  setFavorite(ids: string[], favorite: boolean): Promise<void>;
  setRunMode(id: string, mode: RunMode): Promise<void>;
  setAutoLaunch(id: string, enabled: boolean, delaySec?: number): Promise<void>;
  relocateItem(id: string, newPath: string): Promise<void>;
  trashItems(ids: string[]): Promise<{ batchId: string; count: number }>;
  getItemDetail(id: string): Promise<ItemDetail>;

  searchItems(query: string, options: { scope: SearchScope; currentFolderId: string | null; includeCommand: boolean }): Promise<SearchResult>;

  launchItem(id: string, runModeOverride?: RunMode): Promise<LaunchResult>;
  stopRun(runId: string): Promise<void>;
  rerunRun(runId: string): Promise<LaunchResult>;
  sendRunInput(runId: string, text: string): Promise<void>;
  openRunDirectory(runId: string): Promise<string>;
  /** 订阅某次运行的输出：立即回调一次全量缓冲快照，之后每 50ms 批量回调最新全量快照（最多 2000 行）。 */
  onRunOutput(runId: string, cb: (lines: string[]) => void): () => void;
  clearRunOutput(runId: string): void;
  clearFinishedRuns(): void;
  getRunHistory(itemId: string): Promise<RunHistoryItem[]>;

  restoreTrashEntries(ids: string[]): Promise<RestoreResult>;
  purgeTrashEntries(ids: string[]): Promise<void>;
  clearTrash(): Promise<void>;

  clearActivity(): Promise<void>;

  updateSettings(patch: Partial<WorkbenchSettings>): Promise<void>;
  regenerateToken(): Promise<void>;
  getTokenForDisplay(): Promise<string>;
  testMcpConnection(): Promise<{ ok: boolean; message: string }>;
  applyClientConfig(targetId: string): Promise<void>;
  getClientConfigPreview(targetId: string, method: "http" | "stdio", revealToken?: boolean): string;
  copyClientConfigPreview(targetId: string, method: "http" | "stdio"): Promise<string>;
  testClientConnection(targetId: string): Promise<{ ok: boolean; message: string }>;
  backupNow(): Promise<BackupRecord>;
  restoreBackup(name: string): Promise<BackupRestoreResult>;
  deleteBackup(name: string): Promise<void>;
  openBackupsDirectory(): Promise<void>;
  changeDataDirectory(newPath: string): Promise<void>;

  exportData(includeEnv: boolean): Promise<ExportDataFile>;
  previewImport(parsed: unknown): Promise<ImportPreviewSummary>;
  importData(parsed: unknown, mode: "merge" | "replace"): Promise<ImportSummary>;
  undoLast(): Promise<boolean>;

  /** 额外界面能力：端口探测、系统定位/属性/默认程序打开、关联目录与数据目录、图标提取与导出保存。 */
  findFreePort(): Promise<number>;
  openItemLocation(itemId: string): Promise<void>;
  openItemProperties(itemId: string): Promise<void>;
  openItemExternal(itemId: string): Promise<void>;
  openItemPage(itemId: string): Promise<void>;
  openFolderLinked(folderId: string): Promise<void>;
  openDirectory(path: string): Promise<void>;
  openDataDirectory(): Promise<void>;
  extractAppIcon(path: string): Promise<string>;
  saveExportFile(defaultName: string, content: string): Promise<{ saved: boolean; path: string }>;

  previewScenario: PreviewScenarioApi;
}
