import type {
  ActivityEntry,
  BackupRecord,
  BackupRestoreResult,
  ClientStatus,
  Folder,
  ItemDetail,
  ItemSummary,
  RestoreResult,
  RunHistoryItem,
  RunSession,
  ShellCapabilities,
  WorkbenchSettings,
} from "../types/domain";
import type {
  ExportDataFile,
  FolderInput,
  GatewaySnapshot,
  ImportPreviewSummary,
  ImportSummary,
  ItemInput,
  ItemWriteResult,
  LaunchResult,
  PreviewScenarioApi,
  SearchResult,
  WorkbenchGateway,
} from "../types/gateway";

export type WorkbenchBinding = typeof import("../../bindings/ai-artifact-workbench/services/workbenchservice");

export interface NativeRuntimeAdapter {
  onEvent(name: string, handler: (data: unknown) => void): () => void;
}

export interface NativeGatewayDeps {
  binding?: WorkbenchBinding;
  runtime?: NativeRuntimeAdapter;
  loadBinding?: () => Promise<WorkbenchBinding>;
  loadRuntime?: () => Promise<NativeRuntimeAdapter>;
}

const REAL_CAPABILITIES: ShellCapabilities = {
  desktopShell: true,
  nativeFileDrop: true,
  nativeDialogs: true,
  trayEnabled: true,
  businessBackend: true,
};

const DEFAULT_FALLBACK = "操作失败，请稍后重试。";

function hasChinese(text: string): boolean {
  return /[\u4e00-\u9fff]/.test(text);
}

/**
 * 把 Wails / RPC 抛出的英文前缀与堆栈归一化为面向用户的中文错误信息。
 */
export function normalizeGatewayError(error: unknown, fallback = DEFAULT_FALLBACK): string {
  let raw = "";
  if (typeof error === "string") {
    raw = error;
  } else if (error && typeof error === "object") {
    const record = error as { message?: unknown; cause?: unknown; error?: unknown };
    if (typeof record.message === "string") raw = record.message;
    else if (typeof record.error === "string") raw = record.error;
    else if (record.cause) raw = normalizeGatewayError(record.cause, "");
    else {
      try {
        raw = JSON.stringify(error);
      } catch {
        raw = "";
      }
    }
  } else if (error !== undefined && error !== null) {
    raw = String(error);
  }
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !/^at\s+/i.test(line) && !/^goroutine\s+\d+/i.test(line));
  for (const line of lines) {
    if (!hasChinese(line)) continue;
    const index = line.search(/[\u4e00-\u9fff]/);
    const candidate = (index > 0 ? line.slice(index) : line).replace(/\s+at\s+\S+:\d+.*$/i, "").trim();
    if (candidate) return candidate;
  }
  const cleaned = lines
    .join(" ")
    .replace(/^(error|rpc error|call error|invoke error|exception)\s*[:：]?\s*/i, "")
    .replace(/^failed to invoke method[^:：]*[:：]\s*/i, "")
    .trim();
  if (cleaned && hasChinese(cleaned)) return cleaned;
  return fallback;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return fallback;
  return String(value);
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function asNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  return asNumber(value, 0);
}

function asNullableString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return String(value);
}

function asBool(value: unknown, fallback = false): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value === "true" || value === "1";
  return fallback;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

function normalizeFolder(raw: unknown): Folder {
  const r = asRecord(raw);
  return {
    id: asString(r.id),
    parentId: asNullableString(r.parentId),
    name: asString(r.name),
    icon: asString(r.icon),
    iconColor: asString(r.iconColor),
    linkedPath: asString(r.linkedPath),
    sortOrder: asNumber(r.sortOrder),
    createdAt: asNumber(r.createdAt),
    updatedAt: asNumber(r.updatedAt),
    deletedAt: asNullableNumber(r.deletedAt),
    deletionBatchId: asNullableString(r.deletionBatchId),
    originalParentId: r.originalParentId === undefined ? undefined : asNullableString(r.originalParentId),
    originalPathSnapshot: r.originalPathSnapshot === undefined ? undefined : asString(r.originalPathSnapshot),
  };
}

function normalizeItemSummary(raw: unknown): ItemSummary {
  const r = asRecord(raw);
  const kind = r.kind === "command" ? "command" : "file";
  return {
    id: asString(r.id),
    numericId: asNumber(r.numericId),
    folderId: asNullableString(r.folderId),
    name: asString(r.name),
    kind,
    subtype: asString(r.subtype, "other") as ItemSummary["subtype"],
    filePath: asString(r.filePath),
    workDir: asString(r.workDir),
    description: asString(r.description),
    pageUrl: asString(r.pageUrl),
    tags: asStringArray(r.tags),
    favorite: asBool(r.favorite),
    autoLaunch: asBool(r.autoLaunch),
    autoDelaySec: asNumber(r.autoDelaySec),
    runMode: r.runMode === "external_window" ? "external_window" : "in_app",
    icon: asString(r.icon),
    iconColor: asString(r.iconColor),
    exists: asBool(r.exists, true),
    isRunning: asBool(r.isRunning),
    source: asString(r.source, "manual") as ItemSummary["source"],
    sourceClientKey: asString(r.sourceClientKey, "manual") as ItemSummary["sourceClientKey"],
    lastLaunchedAt: asNullableNumber(r.lastLaunchedAt),
    launchCount: asNumber(r.launchCount),
    createdAt: asNumber(r.createdAt),
    updatedAt: asNumber(r.updatedAt),
    deletedAt: asNullableNumber(r.deletedAt),
    deletionBatchId: asNullableString(r.deletionBatchId),
    sortOrder: asNumber(r.sortOrder),
    originalFolderId: r.originalFolderId === undefined ? undefined : asNullableString(r.originalFolderId),
    originalFolderPathSnapshot:
      r.originalFolderPathSnapshot === undefined ? undefined : asString(r.originalFolderPathSnapshot),
  };
}

function normalizeItemDetail(raw: unknown): ItemDetail {
  const r = asRecord(raw);
  const envRaw = asRecord(r.env);
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(envRaw)) {
    env[key] = asString(value);
  }
  const base = normalizeItemSummary(raw);
  return {
    ...base,
    command: asString(r.command),
    shell: r.shell === "powershell" ? "powershell" : "cmd",
    env,
    launchArguments: asString(r.launchArguments),
    allowConcurrent: asBool(r.allowConcurrent),
    keepWindowOpen: asBool(r.keepWindowOpen),
  };
}

function normalizeRunSession(raw: unknown): RunSession {
  const r = asRecord(raw);
  const status = r.status === "exited" || r.status === "stopped" || r.status === "failed" ? r.status : "running";
  return {
    id: asString(r.id),
    itemId: asString(r.itemId),
    itemName: asString(r.itemName),
    mode: r.mode === "external_window" ? "external_window" : "in_app",
    status,
    pid: asNumber(r.pid),
    startedAt: asNumber(r.startedAt),
    endedAt: asNullableNumber(r.endedAt),
    exitCode: asNullableNumber(r.exitCode),
    acceptsInput: asBool(r.acceptsInput),
    folderId: asNullableString(r.folderId),
    workDir: asString(r.workDir),
  };
}

function normalizeActivity(raw: unknown): ActivityEntry {
  const r = asRecord(raw);
  const actions: ActivityEntry["action"][] = [
    "push",
    "edit",
    "move",
    "launch",
    "stop",
    "restore",
    "remove",
    "import",
    "backup",
    "config",
    "purge",
  ];
  const actionRaw = asString(r.action, "edit") as ActivityEntry["action"];
  const targetKindRaw = asString(r.targetKind, "system");
  return {
    id: asString(r.id),
    time: asNumber(r.time),
    actor: r.actor === "ai" ? "ai" : "me",
    sourceClientKey: asString(r.sourceClientKey, "manual") as ActivityEntry["sourceClientKey"],
    action: actions.includes(actionRaw) ? actionRaw : "edit",
    targetId: asNullableString(r.targetId),
    targetKind: targetKindRaw === "item" || targetKindRaw === "folder" ? targetKindRaw : "system",
    targetName: asString(r.targetName),
    folderId: asNullableString(r.folderId),
    summary: asString(r.summary),
  };
}

function normalizeSettings(raw: unknown): WorkbenchSettings {
  const r = asRecord(raw);
  const promptExtra = asString(r.promptExtra);
  const promptSavedRaw = r.promptSaved;
  return {
    mcpEnabled: asBool(r.mcpEnabled, true),
    mcpHost: asString(r.mcpHost, "127.0.0.1"),
    mcpPort: asNumber(r.mcpPort, 17865),
    autoBackup: asBool(r.autoBackup, true),
    openAtLogin: asBool(r.openAtLogin),
    promptExtra,
    promptSaved: promptSavedRaw === undefined ? promptExtra : asString(promptSavedRaw),
    dataDir: asString(r.dataDir),
    clientProjectDir: asString(r.clientProjectDir),
    pythonPath: asString(r.pythonPath),
    traeGlobalPath: asString(r.traeGlobalPath),
    codexConfigPath: asString(r.codexConfigPath),
    appExePath: asString(r.appExePath),
  };
}

function normalizeClients(raw: unknown): Record<string, ClientStatus> {
  const r = asRecord(raw);
  const out: Record<string, ClientStatus> = {};
  for (const [key, value] of Object.entries(r)) {
    const status = asString(value);
    out[key] = status === "consistent" || status === "needs_sync" ? status : "unconfigured";
  }
  return out;
}

function normalizeBackup(raw: unknown): BackupRecord {
  const r = asRecord(raw);
  return {
    id: asString(r.id),
    name: asString(r.name),
    time: asNumber(r.time),
    sizeLabel: asString(r.sizeLabel),
    kind: asString(r.kind, "backup"),
  };
}

function normalizeBackupRestoreResult(raw: unknown): BackupRestoreResult {
  const r = asRecord(raw);
  return {
    message: asString(r.message),
    safetyBackupName: asString(r.safetyBackupName),
  };
}

function normalizeRestoreResult(raw: unknown): RestoreResult {
  const r = asRecord(raw);
  const renamed = Array.isArray(r.renamed)
    ? r.renamed.map((entry) => {
        const item = asRecord(entry);
        return { from: asString(item.from), to: asString(item.to) };
      })
    : [];
  return {
    restoredCount: asNumber(r.restoredCount),
    messages: asStringArray(r.messages),
    renamed,
    movedToRoot: asStringArray(r.movedToRoot),
  };
}

function normalizeRunHistory(raw: unknown): RunHistoryItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((entry) => {
    const r = asRecord(entry);
    const status = r.status === "exited" || r.status === "stopped" || r.status === "failed" ? r.status : "running";
    return {
      id: asString(r.id),
      itemId: asString(r.itemId),
      itemName: asString(r.itemName),
      mode: r.mode === "external_window" ? "external_window" : "in_app",
      startedAt: asNumber(r.startedAt),
      durationMs: asNumber(r.durationMs),
      exitCode: asNullableNumber(r.exitCode),
      status,
      sessionId: asNullableString(r.sessionId),
      availableInPanel: asBool(r.availableInPanel),
    };
  });
}

function normalizeLaunchResult(raw: unknown): LaunchResult {
  const r = asRecord(raw);
  const kind = asString(r.kind);
  const message = asString(r.message);
  if (kind === "started") {
    return {
      kind: "started",
      runId: asString(r.runId),
      mode: r.mode === "external_window" ? "external_window" : "in_app",
      message,
    };
  }
  if (kind === "already_running") {
    return { kind: "already_running", runId: asString(r.runId), message };
  }
  return { kind: "opened", message };
}

function normalizePreviewSummary(raw: unknown): ImportPreviewSummary {
  const r = asRecord(raw);
  return {
    addFolders: asNumber(r.addFolders),
    addItems: asNumber(r.addItems),
    updateItems: asNumber(r.updateItems),
    skipped: asNumber(r.skipped),
    totalFolders: asNumber(r.totalFolders),
    totalItems: asNumber(r.totalItems),
  };
}

function bootstrapSnapshot(): GatewaySnapshot {
  return {
    folders: [],
    items: [],
    runs: [],
    activities: [],
    settings: normalizeSettings({}),
    clients: {},
    backups: [],
    capabilities: { ...REAL_CAPABILITIES },
    canUndo: false,
    previewLoading: true,
    portConflictPreview: false,
  };
}

function buildCreateItemInput(input: Partial<ItemInput> & Pick<ItemInput, "name">): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (key === "simulationProfile") continue;
    if (value === undefined) continue;
    out[key] = value;
  }
  return out;
}

function buildItemPatch(patch: Partial<ItemInput>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (key === "simulationProfile") continue;
    if (value === undefined) continue;
    out[key] = value;
  }
  if ("folderId" in patch) {
    if (patch.folderId === null || patch.folderId === "") {
      out.clearFolder = true;
      delete out.folderId;
    }
  }
  return out;
}

interface OutputState {
  lines: string[];
  lastSeq: number;
  callbacks: Set<(lines: string[]) => void>;
  notifyTimer: ReturnType<typeof setTimeout> | null;
  resyncPending: boolean;
}

const MAX_OUTPUT_LINES = 2000;

async function defaultLoadBinding(): Promise<WorkbenchBinding> {
  return await import("../../bindings/ai-artifact-workbench/services/workbenchservice");
}

async function defaultLoadRuntime(): Promise<NativeRuntimeAdapter> {
  const mod = await import("@wailsio/runtime");
  return {
    onEvent(name, handler) {
      const off = mod.Events.On(name, (event: unknown) => {
        const record = asRecord(event);
        const data = "data" in record ? record.data : event;
        handler(data);
      });
      return () => {
        try {
          if (typeof off === "function") {
            (off as () => void)();
          }
        } catch {
          // 忽略取消订阅时的运行时错误
        }
      };
    },
  };
}

/**
 * 真实桌面壳网关：通过 Wails 绑定调用 Go 业务服务，并订阅运行时事件。
 * 浏览器预览环境不会实例化本类，避免动态导入的绑定模块加载失败。
 */
export class NativeGateway implements WorkbenchGateway {
  private binding: WorkbenchBinding | null = null;
  private runtime: NativeRuntimeAdapter | null = null;
  private readonly deps: NativeGatewayDeps;
  private readonly listeners = new Set<(snapshot: GatewaySnapshot) => void>();
  private readonly previews = new Map<string, { masked: string; revealed: string }>();
  private readonly outputStates = new Map<string, OutputState>();
  private readonly unsubscribers: Array<() => void> = [];

  private snapshot: GatewaySnapshot = bootstrapSnapshot();
  private initialized = false;
  private initializing: Promise<void> | null = null;
  private refreshPromise: Promise<GatewaySnapshot> | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(deps: NativeGatewayDeps = {}) {
    this.deps = deps;
  }

  getSnapshot(): GatewaySnapshot {
    return this.snapshot;
  }

  subscribe(listener: (snapshot: GatewaySnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;
    if (this.initializing) return this.initializing;
    this.initializing = this.doInitialize();
    try {
      await this.initializing;
    } finally {
      this.initializing = null;
    }
  }

  private async doInitialize(): Promise<void> {
    try {
      const binding = this.deps.binding ?? (await (this.deps.loadBinding ?? defaultLoadBinding)());
      const runtime = this.deps.runtime ?? (await (this.deps.loadRuntime ?? defaultLoadRuntime)());
      this.binding = binding;
      this.runtime = runtime;
      this.attachEvents();
      // 初始化前已订阅的运行输出需要在绑定就绪后对齐一次快照。
      for (const runId of this.outputStates.keys()) {
        void this.syncRunOutput(runId);
      }
    } catch (error) {
      console.error("初始化桌面网关失败：", error);
      this.snapshot = { ...this.snapshot, previewLoading: false };
      this.notify();
      return;
    }
    try {
      await this.refreshSnapshot();
    } catch (error) {
      console.error("读取工作台快照失败：", error);
      this.snapshot = { ...this.snapshot, previewLoading: false };
      this.notify();
    }
    this.initialized = true;
  }

  private attachEvents(): void {
    const runtime = this.runtime;
    if (!runtime) return;
    this.unsubscribers.push(
      runtime.onEvent("workbench:changed", () => {
        this.scheduleSnapshotRefresh(30);
      }),
    );
    this.unsubscribers.push(
      runtime.onEvent("workbench:run-status", () => {
        this.scheduleSnapshotRefresh(20);
      }),
    );
    this.unsubscribers.push(
      runtime.onEvent("workbench:run-output", (payload) => {
        this.handleRunOutputEvent(payload);
      }),
    );
  }

  dispose(): void {
    this.disposed = true;
    if (this.refreshTimer) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    for (const off of this.unsubscribers.splice(0)) {
      try {
        off();
      } catch {
        // 忽略取消订阅异常
      }
    }
    for (const state of this.outputStates.values()) {
      if (state.notifyTimer) clearTimeout(state.notifyTimer);
    }
    this.outputStates.clear();
    this.listeners.clear();
  }

  private notify(): void {
    for (const listener of Array.from(this.listeners)) {
      try {
        listener(this.snapshot);
      } catch (error) {
        console.error("快照订阅回调异常：", error);
      }
    }
  }

  private scheduleSnapshotRefresh(delay = 30): void {
    if (this.disposed) return;
    if (this.refreshTimer) return;
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      if (this.disposed) return;
      void this.refreshSnapshot().catch((error) => {
        console.error("同步工作台快照失败：", error);
      });
    }, delay);
  }

  private async runRefresh(): Promise<GatewaySnapshot> {
    if (!this.binding) throw new Error("后台服务尚未就绪，请稍后重试。");
    const binding = this.binding;
    const job = (async () => {
      const [rawSnapshot, rawPreviews] = await Promise.all([
        binding.GetSnapshot(),
        binding.GetClientConfigPreviews().catch(() => null),
      ]);
      if (rawPreviews) {
        this.applyPreviews(rawPreviews);
      }
      const raw = asRecord(rawSnapshot);
      const snapshot: GatewaySnapshot = {
        folders: Array.isArray(raw.folders) ? raw.folders.map(normalizeFolder) : [],
        items: Array.isArray(raw.items) ? raw.items.map(normalizeItemSummary) : [],
        runs: Array.isArray(raw.runs) ? raw.runs.map(normalizeRunSession) : [],
        activities: Array.isArray(raw.activities) ? raw.activities.map(normalizeActivity) : [],
        settings: normalizeSettings(raw.settings),
        clients: normalizeClients(raw.clients),
        backups: Array.isArray(raw.backups) ? raw.backups.map(normalizeBackup) : [],
        capabilities: { ...REAL_CAPABILITIES },
        canUndo: asBool(raw.canUndo),
        previewLoading: false,
        portConflictPreview: false,
      };
      this.snapshot = snapshot;
      this.notify();
      return snapshot;
    })();
    this.refreshPromise = job;
    try {
      return await job;
    } catch (error) {
      throw new Error(normalizeGatewayError(error, "同步工作台数据失败，请稍后重试。"));
    } finally {
      if (this.refreshPromise === job) this.refreshPromise = null;
    }
  }

  private async refreshSnapshot(): Promise<GatewaySnapshot> {
    if (this.disposed) return this.snapshot;
    if (!this.binding) {
      await this.initialize();
      if (!this.binding) return this.snapshot;
    }
    // 与 workbench:changed 去重：正在刷新时合并为一次追加刷新，保证调用方拿到变更后的数据。
    for (;;) {
      if (this.refreshPromise) {
        try {
          await this.refreshPromise;
        } catch {
          // 忽略前一次刷新的错误，继续尝试本轮
        }
        continue;
      }
      return await this.runRefresh();
    }
  }

  private applyPreviews(raw: unknown): void {
    const r = asRecord(raw);
    const targets = Array.isArray(r.targets) ? r.targets : [];
    this.previews.clear();
    for (const entry of targets) {
      const item = asRecord(entry);
      const targetId = asString(item.targetId);
      const method = asString(item.method, "http");
      if (!targetId) continue;
      this.previews.set(`${targetId}:${method}`, {
        masked: asString(item.masked),
        revealed: asString(item.revealed),
      });
    }
  }

  private async call<T>(label: string, fn: (binding: WorkbenchBinding) => Promise<T>): Promise<T> {
    if (!this.binding) {
      await this.initialize();
    }
    if (!this.binding) throw new Error("后台服务尚未就绪，请稍后重试。");
    try {
      return await fn(this.binding);
    } catch (error) {
      throw new Error(normalizeGatewayError(error, `${label}失败，请稍后重试。`));
    }
  }

  private async mutate<T>(
    label: string,
    fn: (binding: WorkbenchBinding) => Promise<T>,
  ): Promise<T> {
    const result = await this.call(label, fn);
    try {
      await this.refreshSnapshot();
    } catch (error) {
      console.error("刷新工作台快照失败：", error);
    }
    return result;
  }

  // -------------------------------------------------------------------------
  // 文件夹

  async createFolder(input: FolderInput): Promise<Folder> {
    const raw = await this.mutate("创建文件夹", (b) =>
      b.CreateFolder({
        name: input.name,
        parentId: input.parentId ?? null,
        linkedPath: input.linkedPath,
        icon: input.icon,
        iconColor: input.iconColor,
      } as never),
    );
    return normalizeFolder(raw);
  }

  async updateFolder(id: string, patch: Partial<FolderInput>): Promise<Folder> {
    const payload: Record<string, unknown> = {};
    for (const key of ["name", "parentId", "linkedPath", "icon", "iconColor"] as const) {
      if (patch[key] !== undefined) payload[key] = patch[key];
    }
    const raw = await this.mutate("更新文件夹", (b) => b.UpdateFolder(id, payload as never));
    return normalizeFolder(raw);
  }

  async moveFolder(id: string, newParentId: string | null, position?: number): Promise<void> {
    await this.mutate("移动文件夹", (b) => b.MoveFolder(id, newParentId ?? null, position ?? null));
  }

  async reorderFolder(id: string, direction: "up" | "down"): Promise<void> {
    await this.mutate("调整文件夹顺序", (b) => b.ReorderFolder(id, direction));
  }

  async trashFolder(id: string): Promise<{ batchId: string; count: number }> {
    const raw = await this.mutate("移入回收站", (b) => b.TrashFolder(id));
    const r = asRecord(raw);
    return { batchId: asString(r.batchId), count: asNumber(r.count) };
  }

  // -------------------------------------------------------------------------
  // 产物条目

  async createItem(
    input: Partial<ItemInput> & Pick<ItemInput, "name">,
    options?: { moveToFolder?: boolean },
  ): Promise<ItemWriteResult> {
    const raw = await this.mutate("保存产物", (b) =>
      b.CreateItem(buildCreateItemInput(input) as never, Boolean(options?.moveToFolder)),
    );
    const r = asRecord(raw);
    return {
      item: normalizeItemSummary(r.item),
      outcome: r.outcome === "updated" ? "updated" : "created",
      message: asString(r.message),
    };
  }

  async updateItem(id: string, patch: Partial<ItemInput>): Promise<ItemSummary> {
    const raw = await this.mutate("更新产物", (b) => b.UpdateItem(id, buildItemPatch(patch) as never));
    return normalizeItemSummary(raw);
  }

  async batchMoveItems(ids: string[], folderId: string | null): Promise<{ count: number; message: string }> {
    const raw = await this.mutate("批量移动", (b) => b.BatchMoveItems(ids, folderId ?? null));
    const r = asRecord(raw);
    return { count: asNumber(r.count), message: asString(r.message) };
  }

  async batchSetTags(ids: string[], tags: string[], mode: "add" | "remove"): Promise<void> {
    await this.mutate("批量处理标签", (b) => b.BatchSetTags(ids, tags, mode));
  }

  async setFavorite(ids: string[], favorite: boolean): Promise<void> {
    await this.mutate("收藏操作", (b) => b.SetFavorite(ids, favorite));
  }

  async setRunMode(id: string, mode: ItemSummary["runMode"]): Promise<void> {
    await this.mutate("设置运行方式", (b) => b.SetRunMode(id, mode));
  }

  async setAutoLaunch(id: string, enabled: boolean, delaySec?: number): Promise<void> {
    await this.mutate("设置自动运行", (b) => b.SetAutoLaunch(id, enabled, delaySec ?? null));
  }

  async relocateItem(id: string, newPath: string): Promise<void> {
    await this.mutate("重新定位文件", (b) => b.RelocateItem(id, newPath));
  }

  async trashItems(ids: string[]): Promise<{ batchId: string; count: number }> {
    const raw = await this.mutate("移入回收站", (b) => b.TrashItems(ids));
    const r = asRecord(raw);
    return { batchId: asString(r.batchId), count: asNumber(r.count) };
  }

  async getItemDetail(id: string): Promise<ItemDetail> {
    const raw = await this.call("读取产物详情", (b) => b.GetItemDetail(id));
    return normalizeItemDetail(raw);
  }

  async searchItems(
    query: string,
    options: { scope: "current" | "all"; currentFolderId: string | null; includeCommand: boolean },
  ): Promise<SearchResult> {
    const raw = await this.call("搜索产物", (b) =>
      b.SearchItems(query, {
        scope: options.scope,
        currentFolderId: options.currentFolderId ?? null,
        includeCommand: Boolean(options.includeCommand),
      }),
    );
    const r = asRecord(raw);
    return {
      items: Array.isArray(r.items) ? r.items.map(normalizeItemSummary) : [],
      commandMatchIds: asStringArray(r.commandMatchIds),
    };
  }

  // -------------------------------------------------------------------------
  // 运行控制与输出

  async launchItem(id: string, runModeOverride?: ItemSummary["runMode"]): Promise<LaunchResult> {
    const raw = await this.mutate("启动产物", (b) => b.LaunchItem(id, runModeOverride ?? ""));
    return normalizeLaunchResult(raw);
  }

  async stopRun(runId: string): Promise<void> {
    await this.mutate("停止运行", (b) => b.StopRun(runId));
  }

  async rerunRun(runId: string): Promise<LaunchResult> {
    const raw = await this.mutate("重新运行", (b) => b.RerunRun(runId));
    return normalizeLaunchResult(raw);
  }

  async sendRunInput(runId: string, text: string): Promise<void> {
    await this.call("发送输入", (b) => b.SendRunInput(runId, text));
  }

  async openRunDirectory(runId: string): Promise<string> {
    const raw = await this.call("打开运行目录", (b) => b.OpenRunDirectory(runId));
    return asString(raw);
  }

  onRunOutput(runId: string, cb: (lines: string[]) => void): () => void {
    if (!runId) {
      cb([]);
      return () => undefined;
    }
    let state = this.outputStates.get(runId);
    const isNew = !state;
    if (!state) {
      state = {
        lines: [],
        lastSeq: -1,
        callbacks: new Set(),
        notifyTimer: null,
        resyncPending: false,
      };
      this.outputStates.set(runId, state);
    }
    state.callbacks.add(cb);
    // 立即回调一次当前缓冲快照。
    try {
      cb(state.lines.slice());
    } catch (error) {
      console.error("运行输出回调异常：", error);
    }
    if (isNew || !this.binding) {
      if (this.binding) {
        void this.syncRunOutput(runId);
      }
    }
    return () => {
      const current = this.outputStates.get(runId);
      if (!current) return;
      current.callbacks.delete(cb);
      if (current.callbacks.size === 0) {
        if (current.notifyTimer) clearTimeout(current.notifyTimer);
        this.outputStates.delete(runId);
      }
    };
  }

  private scheduleOutputNotify(runId: string): void {
    const state = this.outputStates.get(runId);
    if (!state || state.notifyTimer) return;
    state.notifyTimer = setTimeout(() => {
      const current = this.outputStates.get(runId);
      if (!current) return;
      current.notifyTimer = null;
      const lines = current.lines.slice();
      for (const cb of Array.from(current.callbacks)) {
        try {
          cb(lines);
        } catch (error) {
          console.error("运行输出回调异常：", error);
        }
      }
    }, 0);
  }

  private notifyOutputNow(runId: string): void {
    const state = this.outputStates.get(runId);
    if (!state) return;
    if (state.notifyTimer) {
      clearTimeout(state.notifyTimer);
      state.notifyTimer = null;
    }
    const lines = state.lines.slice();
    for (const cb of Array.from(state.callbacks)) {
      try {
        cb(lines);
      } catch (error) {
        console.error("运行输出回调异常：", error);
      }
    }
  }

  private applyOutputPayload(runId: string, payload: unknown, fromFetch: boolean): void {
    const state = this.outputStates.get(runId);
    if (!state) return;
    const r = asRecord(payload);
    const seq = asNumber(r.seq, -1);
    if (seq < 0) return;
    const reset = asBool(r.reset);
    const nextLines = reset ? [] : asStringArray(r.lines).slice(-MAX_OUTPUT_LINES);
    if (fromFetch) {
      // 拉取快照时，若已有更新的事件先到，则丢弃过期快照。
      if (state.lastSeq >= 0 && seq < state.lastSeq) return;
      state.lastSeq = seq;
      state.lines = nextLines;
      this.scheduleOutputNotify(runId);
      return;
    }
    if (state.lastSeq < 0 || seq === state.lastSeq + 1) {
      state.lastSeq = seq;
      state.lines = nextLines;
      this.scheduleOutputNotify(runId);
      return;
    }
    if (seq <= state.lastSeq) return;
    // 序号出现断层，重新拉取全量快照对齐。
    void this.resyncOutput(runId);
  }

  private handleRunOutputEvent(payload: unknown): void {
    const data = asRecord(payload);
    const runId = asString(data.runId ?? data.RunID);
    if (!runId) return;
    if (!this.outputStates.has(runId)) return;
    this.applyOutputPayload(runId, data, false);
  }

  private async syncRunOutput(runId: string): Promise<void> {
    if (!this.binding) return;
    const binding = this.binding;
    try {
      const payload = await binding.GetRunOutput(runId);
      this.applyOutputPayload(runId, payload, true);
    } catch (error) {
      console.error("读取运行输出失败：", error);
    }
  }

  private async resyncOutput(runId: string): Promise<void> {
    const state = this.outputStates.get(runId);
    if (!state || state.resyncPending) return;
    state.resyncPending = true;
    try {
      await this.syncRunOutput(runId);
    } finally {
      const current = this.outputStates.get(runId);
      if (current) current.resyncPending = false;
    }
  }

  clearRunOutput(runId: string): void {
    const state = this.outputStates.get(runId);
    if (state) {
      state.lines = [];
      this.notifyOutputNow(runId);
    }
    if (this.binding) {
      const binding = this.binding;
      void binding.ClearRunOutput(runId).catch((error) => {
        console.error("清空运行输出失败：", error);
      });
    }
  }

  clearFinishedRuns(): void {
    if (!this.binding) return;
    void this.mutate("清理已结束会话", (b) => b.ClearFinishedRuns()).catch((error) => {
      console.error("清理已结束会话失败：", error);
    });
  }

  async getRunHistory(itemId: string): Promise<RunHistoryItem[]> {
    const raw = await this.call("读取运行历史", (b) => b.GetRunHistory(itemId ?? ""));
    return normalizeRunHistory(raw);
  }

  // -------------------------------------------------------------------------
  // 回收站与动态

  async restoreTrashEntries(ids: string[]): Promise<RestoreResult> {
    const raw = await this.mutate("恢复回收站记录", (b) => b.RestoreTrashEntries(ids));
    return normalizeRestoreResult(raw);
  }

  async purgeTrashEntries(ids: string[]): Promise<void> {
    await this.mutate("彻底清理回收站记录", (b) => b.PurgeTrashEntries(ids));
  }

  async clearTrash(): Promise<void> {
    await this.mutate("清空回收站", (b) => b.ClearTrash());
  }

  async clearActivity(): Promise<void> {
    await this.mutate("清空动态记录", (b) => b.ClearActivity());
  }

  // -------------------------------------------------------------------------
  // 设置、MCP 与客户端配置

  async updateSettings(patch: Partial<WorkbenchSettings>): Promise<void> {
    const payload: Record<string, unknown> = {};
    for (const key of [
      "mcpEnabled",
      "mcpPort",
      "autoBackup",
      "openAtLogin",
      "promptExtra",
      "clientProjectDir",
      "pythonPath",
    ] as const) {
      if (patch[key] !== undefined) payload[key] = patch[key];
    }
    await this.mutate("保存设置", (b) => b.UpdateSettings(payload as never));
  }

  async regenerateToken(): Promise<void> {
    await this.mutate("重新生成访问口令", (b) => b.RegenerateToken());
  }

  async getTokenForDisplay(): Promise<string> {
    const raw = await this.call("读取访问口令", (b) => b.GetTokenForDisplay());
    return asString(raw);
  }

  async testMcpConnection(): Promise<{ ok: boolean; message: string }> {
    const raw = await this.call("测试 MCP 连接", (b) => b.TestMcpConnection());
    const r = asRecord(raw);
    return { ok: asBool(r.ok), message: asString(r.message) };
  }

  async applyClientConfig(targetId: string): Promise<void> {
    await this.mutate("写入客户端配置", (b) => b.ApplyClientConfig(targetId));
  }

  getClientConfigPreview(targetId: string, method: "http" | "stdio", revealToken = false): string {
    const entry = this.previews.get(`${targetId}:${method}`);
    if (!entry) return "";
    return revealToken ? entry.revealed : entry.masked;
  }

  async copyClientConfigPreview(targetId: string, method: "http" | "stdio"): Promise<string> {
    const text = await this.call("读取客户端配置", (b) => b.GetClientConfigText(targetId, method));
    const key = `${targetId}:${method}`;
    const existing = this.previews.get(key);
    if (existing) {
      this.previews.set(key, { masked: existing.masked, revealed: text });
    } else if (this.binding) {
      const rawPreviews = await this.binding.GetClientConfigPreviews().catch(() => null);
      if (rawPreviews) {
        this.applyPreviews(rawPreviews);
        const refreshed = this.previews.get(key);
        if (refreshed) this.previews.set(key, { masked: refreshed.masked, revealed: text });
      }
    }
    return text;
  }

  async testClientConnection(targetId: string): Promise<{ ok: boolean; message: string }> {
    const raw = await this.call("测试客户端连接", (b) => b.TestClientConnection(targetId));
    const r = asRecord(raw);
    return { ok: asBool(r.ok), message: asString(r.message) };
  }

  async backupNow(): Promise<BackupRecord> {
    const raw = await this.mutate("立即备份", (b) => b.BackupNow());
    return normalizeBackup(raw);
  }

  async restoreBackup(name: string): Promise<BackupRestoreResult> {
    const raw = await this.mutate("恢复备份", (b) => b.RestoreBackup(name));
    return normalizeBackupRestoreResult(raw);
  }

  async deleteBackup(name: string): Promise<void> {
    await this.mutate("删除备份", (b) => b.DeleteBackup(name));
  }

  async openBackupsDirectory(): Promise<void> {
    await this.call("打开备份目录", (b) => b.OpenBackupsDirectory());
  }

  async changeDataDirectory(newPath: string): Promise<void> {
    await this.mutate("迁移数据目录", (b) => b.ChangeDataDirectory(newPath));
  }

  // -------------------------------------------------------------------------
  // 导入导出与撤销

  async exportData(includeEnv: boolean): Promise<ExportDataFile> {
    const raw = await this.call("导出数据", (b) => b.ExportData(includeEnv));
    const r = asRecord(raw);
    const folders = Array.isArray(r.folders) ? r.folders.map(normalizeFolder) : [];
    const items = Array.isArray(r.items)
      ? r.items.map((entry) => {
          const detail = normalizeItemDetail(entry);
          const record = asRecord(entry);
          const envRaw = asRecord(record.env);
          const env: Record<string, string> = {};
          for (const [key, value] of Object.entries(envRaw)) env[key] = asString(value);
          const hasEnv = record.env !== null && record.env !== undefined;
          const { env: _ignored, ...withoutEnv } = detail;
          void _ignored;
          return hasEnv ? { ...withoutEnv, env } : withoutEnv;
        })
      : [];
    return {
      app: "ai-artifact-workbench",
      version: 1,
      exportedAt: asNumber(r.exportedAt, Date.now()),
      folders,
      items,
    } as ExportDataFile;
  }

  async previewImport(parsed: unknown): Promise<ImportPreviewSummary> {
    const raw = await this.call("解析导入文件", (b) => b.PreviewImport(parsed ?? null));
    return normalizePreviewSummary(raw);
  }

  async importData(parsed: unknown, mode: "merge" | "replace"): Promise<ImportSummary> {
    const raw = await this.mutate("导入数据", (b) => b.ImportData(parsed ?? null, mode));
    const base = normalizePreviewSummary(raw);
    const r = asRecord(raw);
    return { ...base, message: asString(r.message) };
  }

  async undoLast(): Promise<boolean> {
    const raw = await this.mutate("撤销上一步", (b) => b.UndoLast());
    return asBool(raw);
  }

  // -------------------------------------------------------------------------
  // 额外界面能力

  async findFreePort(): Promise<number> {
    const raw = await this.call("探测空闲端口", (b) => b.FindFreePort());
    return asNumber(raw);
  }

  async openItemLocation(itemId: string): Promise<void> {
    await this.call("打开产物位置", (b) => b.OpenItemLocation(itemId));
  }

  async openItemProperties(itemId: string): Promise<void> {
    await this.call("查看产物属性", (b) => b.OpenItemProperties(itemId));
  }

  async openItemExternal(itemId: string): Promise<void> {
    await this.call("用默认程序打开", (b) => b.OpenItemExternal(itemId));
  }

  async openItemPage(itemId: string): Promise<void> {
    await this.call("打开页面", (b) => b.OpenItemPage(itemId));
  }

  async openFolderLinked(folderId: string): Promise<void> {
    await this.call("打开关联目录", (b) => b.OpenFolderLinked(folderId));
  }

  async openDirectory(path: string): Promise<void> {
    await this.call("打开目录", (b) => b.OpenDirectory(path));
  }

  async openDataDirectory(): Promise<void> {
    await this.call("打开数据目录", (b) => b.OpenDataDirectory());
  }

  async extractAppIcon(path: string): Promise<string> {
    const raw = await this.call("提取程序图标", (b) => b.ExtractAppIcon(path));
    return asString(raw);
  }

  async saveExportFile(defaultName: string, content: string): Promise<{ saved: boolean; path: string }> {
    const raw = await this.call("保存导出文件", (b) => b.SaveExportFile(defaultName, content));
    const r = asRecord(raw);
    return { saved: asBool(r.saved), path: asString(r.path) };
  }

  previewScenario: PreviewScenarioApi = {
    setLoadingPreview: async () => undefined,
    setPortConflictPreview: async () => undefined,
    loadStressItems: async () => undefined,
    resetDemoData: async () => undefined,
    simulateFailureDemo: async () => undefined,
  };
}
