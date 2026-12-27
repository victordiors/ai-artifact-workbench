import type {
  ActivityAction,
  ActivityEntry,
  BackupRecord,
  BackupRestoreResult,
  ClientStatus,
  Folder,
  ItemDetail,
  ItemSummary,
  RestoreResult,
  RunHistoryItem,
  RunMode,
  RunProfile,
  RunSession,
  RunStatus,
  SearchScope,
  ShellCapabilities,
  SourceClientKey,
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
import { createSeedData, type InternalDetail, type SeedBundle } from "./seed-data";
import { SimulationEngine } from "./simulation";
import {
  buildExportData,
  computeImportPreview,
  mergeSensitiveEnv,
  normalizeImportPayload,
  sanitizeStringArray,
  type NormalizedImport,
} from "./import-export";
import { canMoveFolder, collectDescendantIds, getFolderPath } from "../utils/folder-tree";
import { defaultColorForSubtype, defaultIconForSubtype, defaultProfileForInput } from "../utils/defaults";
import { getParentPath, inferSubtypeFromPath, normalizeWindowsPath, pathKey } from "../utils/path";
import { normalizePageUrl } from "../utils/page-url";
import { isScriptSubtype } from "../utils/labels";

const DEFAULT_CAPS: ShellCapabilities = {
  desktopShell: false,
  nativeFileDrop: false,
  nativeDialogs: false,
  trayEnabled: false,
  businessBackend: false,
};

interface UndoEntry {
  label: string;
  folders: Folder[];
  details: InternalDetail[];
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toSummary(d: InternalDetail): ItemSummary {
  const {
    command: _c,
    shell: _s,
    env: _e,
    launchArguments: _l,
    allowConcurrent: _a,
    keepWindowOpen: _k,
    simulationProfile: _p,
    acceptsInput: _i,
    ...summary
  } = d;
  return summary;
}

function cloneDetail(d: InternalDetail): InternalDetail {
  return structuredClone(d);
}

function makeToken(): string {
  const bytes = new Uint8Array(12);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return `wbk_${Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

function uniqueSiblingName(name: string, taken: Set<string>): string {
  const lowerTaken = new Set(Array.from(taken).map((n) => n.toLowerCase()));
  if (!lowerTaken.has(name.toLowerCase())) return name;
  const first = `${name}（恢复）`;
  if (!lowerTaken.has(first.toLowerCase())) return first;
  let i = 2;
  while (lowerTaken.has(`${name}（恢复 ${i}）`.toLowerCase())) i++;
  return `${name}（恢复 ${i}）`;
}

export function createDefaultItemInput(partial: Partial<ItemInput> & Pick<ItemInput, "name">): Required<ItemInput> {
  const filePath = partial.filePath ?? "";
  const kind = partial.kind ?? (partial.command ? "command" : "file");
  const subtype = partial.subtype ?? (kind === "command" ? "command" : filePath ? inferSubtypeFromPath(filePath) : "other");
  const parentDir = filePath ? getParentPath(filePath) : "";
  return {
    name: partial.name.trim(),
    kind,
    subtype,
    folderId: partial.folderId ?? null,
    filePath,
    workDir: partial.workDir ?? parentDir,
    command: partial.command ?? "",
    shell: partial.shell ?? (subtype === "script_ps" ? "powershell" : "cmd"),
    description: partial.description ?? "",
    pageUrl: normalizePageUrl(partial.pageUrl ?? ""),
    tags: partial.tags ? [...partial.tags] : [],
    runMode: partial.runMode ?? "in_app",
    launchArguments: partial.launchArguments ?? "",
    env: { ...(partial.env ?? {}) },
    autoLaunch: partial.autoLaunch ?? false,
    autoDelaySec: partial.autoDelaySec ?? 0,
    allowConcurrent: partial.allowConcurrent ?? false,
    keepWindowOpen: partial.keepWindowOpen ?? false,
    icon: partial.icon ?? defaultIconForSubtype(subtype),
    iconColor: partial.iconColor ?? defaultColorForSubtype(subtype),
    favorite: partial.favorite ?? false,
    exists: partial.exists ?? true,
    source: partial.source ?? "manual",
    sourceClientKey: partial.sourceClientKey ?? "manual",
    simulationProfile: partial.simulationProfile ?? defaultProfileForInput(kind, subtype, partial.name),
    acceptsInput: partial.acceptsInput ?? true,
  };
}

export class MockGateway implements WorkbenchGateway {
  private folders: Folder[] = [];
  private detailsMap = new Map<string, InternalDetail>();
  private runs: RunSession[] = [];
  private history: RunHistoryItem[] = [];
  private activities: ActivityEntry[] = [];
  private settings: WorkbenchSettings;
  private clients: Record<string, ClientStatus> = {};
  private backups: BackupRecord[] = [];
  private backupStates = new Map<string, { folders: Folder[]; details: InternalDetail[] }>();
  private capabilities: ShellCapabilities;
  private previewLoading = false;
  private portConflictPreview = false;
  private token = makeToken();
  private undoStack: UndoEntry[] = [];
  private listeners = new Set<(snapshot: GatewaySnapshot) => void>();
  private summaryCache = new WeakMap<InternalDetail, ItemSummary>();
  private cachedSnapshot: GatewaySnapshot | null = null;
  private seq = 1000;
  private batchSeq = 100;
  private pidSeq = 51000;
  private engine: SimulationEngine | null = null;

  readonly previewScenario: PreviewScenarioApi;

  constructor(options?: { capabilities?: Partial<ShellCapabilities>; now?: number }) {
    this.capabilities = { ...DEFAULT_CAPS, ...(options?.capabilities ?? {}) };
    const seed = createSeedData(options?.now);
    this.settings = seed.settings;
    this.applySeed(seed);

    this.previewScenario = {
      setLoadingPreview: async (on) => {
        this.previewLoading = on;
        this.commit();
      },
      setPortConflictPreview: async (on) => {
        this.portConflictPreview = on;
        this.commit();
      },
      loadStressItems: async (count) => {
        this.loadStress(count);
      },
      resetDemoData: async () => {
        this.engine?.dispose();
        this.engine = null;
        this.undoStack = [];
        const fresh = createSeedData(Date.now());
        this.settings = fresh.settings;
        this.applySeed(fresh);
        this.previewLoading = false;
        this.portConflictPreview = false;
        this.clients = { ...fresh.clients };
        this.commit();
      },
      simulateFailureDemo: async () => {
        const target = this.detailsMap.get("item-108") ?? Array.from(this.detailsMap.values()).find((d) => d.deletedAt === null);
        if (!target) return;
        this.startSession(target, "in_app", "quick-fail");
        this.commit();
      },
    };
  }

  private applySeed(seed: SeedBundle) {
    this.folders = seed.folders.map((f) => ({ ...f }));
    this.detailsMap.clear();
    this.summaryCache = new WeakMap();
    for (const d of seed.details) {
      this.detailsMap.set(d.id, cloneDetail(d as InternalDetail) as InternalDetail);
    }
    this.runs = seed.runs.map((r) => ({ ...r }));
    this.activities = seed.activities.map((a) => ({ ...a }));
    this.clients = { ...seed.clients };
    this.backups = seed.backups.map((b) => ({ ...b }));
    this.backupStates.clear();
    for (const b of this.backups) {
      this.backupStates.set(b.name, {
        folders: structuredClone(this.folders),
        details: Array.from(this.detailsMap.values()).map(cloneDetail),
      });
    }
    this.history = this.runs.map((r) => this.toHistory(r, true));
    for (const r of this.runs) this.ensureEngine().seed(r.id, seed.runOutputs[r.id] ?? []);
    this.history.push(
      ...[6, 14, 28].map((hours, i): RunHistoryItem => ({
        id: `history-extra-${i}`,
        itemId: "item-101",
        itemName: "前端预览服务",
        mode: "in_app",
        startedAt: Date.now() - hours * 3_600_000,
        durationMs: (25 - i * 6) * 60_000,
        exitCode: 0,
        status: "exited",
        sessionId: null,
        availableInPanel: false,
      })),
    );
  }

  private get engineFactory() {
    return (runId: string, status: RunStatus, exitCode: number | null) => {
      this.finishRun(runId, status, exitCode);
    };
  }

  private ensureEngine(): SimulationEngine {
    if (!this.engine) this.engine = new SimulationEngine(this.engineFactory);
    return this.engine;
  }

  getSnapshot(): GatewaySnapshot {
    if (this.cachedSnapshot) return this.cachedSnapshot;
    const items: ItemSummary[] = [];
    for (const d of this.detailsMap.values()) {
      let summary = this.summaryCache.get(d);
      if (!summary) {
        summary = toSummary(d);
        this.summaryCache.set(d, summary);
      }
      items.push(summary);
    }
    this.cachedSnapshot = {
      folders: this.folders,
      items,
      runs: this.runs,
      activities: this.activities,
      settings: this.settings,
      clients: this.clients,
      backups: this.backups,
      capabilities: this.capabilities,
      canUndo: this.undoStack.length > 0,
      previewLoading: this.previewLoading,
      portConflictPreview: this.portConflictPreview,
    };
    return this.cachedSnapshot;
  }

  setShellCapabilities(capabilities: Partial<ShellCapabilities>): void {
    this.capabilities = { ...this.capabilities, ...capabilities };
    this.commit();
  }

  subscribe(listener: (snapshot: GatewaySnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private commit() {
    this.cachedSnapshot = null;
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snap));
  }

  private pushUndo(label: string) {
    this.undoStack.push({
      label,
      folders: structuredClone(this.folders),
      details: Array.from(this.detailsMap.values()).map(cloneDetail),
    });
    if (this.undoStack.length > 20) this.undoStack.shift();
  }

  private nextId(prefix: string): string {
    let id = `${prefix}-${++this.seq}`;
    while (this.detailsMap.has(id) || this.folders.some((f) => f.id === id)) id = `${prefix}-${++this.seq}`;
    return id;
  }

  private nextNumericId(): number {
    let max = 1023;
    for (const d of this.detailsMap.values()) if (d.numericId > max) max = d.numericId;
    return max + 1;
  }

  private addActivity(
    action: ActivityAction,
    summary: string,
    target: { id?: string | null; kind?: "item" | "folder" | "system"; name?: string; folderId?: string | null; client?: SourceClientKey } = {},
  ) {
    const client = target.client ?? "manual";
    const actor = client === "manual" || client === "dragdrop" || client === "import" ? "me" : "ai";
    const entry: ActivityEntry = {
      id: `act-${++this.seq}`,
      time: Date.now(),
      actor,
      sourceClientKey: client,
      action,
      targetId: target.id ?? null,
      targetKind: target.kind ?? "system",
      targetName: target.name ?? "工作台",
      folderId: target.folderId ?? null,
      summary,
    };
    this.activities = [entry, ...this.activities].slice(0, 500);
  }

  private folderDisplayName(id: string | null): string {
    if (!id) return "根级目录";
    return this.folders.find((f) => f.id === id)?.name ?? "未知目录";
  }

  private folderFullPath(id: string | null): string {
    const chain = getFolderPath(this.folders, id);
    if (chain.length === 0) return "根级目录";
    return chain.map((f) => f.name).join(" / ");
  }

  private assertActiveFolder(folderId: string | null) {
    if (folderId === null) return;
    const folder = this.folders.find((f) => f.id === folderId);
    if (!folder || folder.deletedAt !== null) throw new Error("所选归属目录不存在或已在回收站中，请重新选择目录。");
  }

  private assertNoSiblingFolderConflict(name: string, parentId: string | null, excludeId?: string) {
    const conflict = this.folders.some(
      (f) => f.deletedAt === null && f.id !== excludeId && f.parentId === parentId && f.name.toLowerCase() === name.toLowerCase(),
    );
    if (conflict) throw new Error(`同级目录下已存在名为「${name}」的目录，请换一个名称。`);
  }

  private validateDelay(sec: number) {
    if (!Number.isInteger(sec) || sec < 0 || sec > 300) {
      throw new Error("延迟秒数需为 0 到 300 之间的整数。");
    }
  }

  async createFolder(input: FolderInput): Promise<Folder> {
    const name = input.name.trim();
    if (!name) throw new Error("请填写目录名称。");
    this.assertActiveFolder(input.parentId);
    this.assertNoSiblingFolderConflict(name, input.parentId);
    this.pushUndo("新建目录");
    const now = Date.now();
    const siblings = this.folders.filter((f) => f.parentId === input.parentId && f.deletedAt === null);
    const folder: Folder = {
      id: this.nextId("folder"),
      parentId: input.parentId,
      name,
      icon: input.icon || "folder",
      iconColor: input.iconColor || "#0B7268",
      linkedPath: input.linkedPath ? normalizeWindowsPath(input.linkedPath) : "",
      sortOrder: siblings.length + 1,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      deletionBatchId: null,
    };
    this.folders = [...this.folders, folder];
    this.addActivity("push", `新建了目录「${name}」`, { id: folder.id, kind: "folder", name, folderId: folder.parentId });
    this.commit();
    return { ...folder };
  }

  async updateFolder(id: string, patch: Partial<FolderInput>): Promise<Folder> {
    const index = this.folders.findIndex((f) => f.id === id && f.deletedAt === null);
    if (index < 0) throw new Error("未找到该目录，可能已被移入回收站。");
    const current = this.folders[index];
    const name = patch.name !== undefined ? patch.name.trim() : current.name;
    if (!name) throw new Error("目录名称不能为空。");
    const parentId = patch.parentId !== undefined ? patch.parentId : current.parentId;
    this.assertActiveFolder(parentId);
    this.assertNoSiblingFolderConflict(name, parentId, id);
    this.pushUndo("修改目录");
    const updated: Folder = {
      ...current,
      name,
      parentId,
      linkedPath: patch.linkedPath !== undefined ? normalizeWindowsPath(patch.linkedPath) : current.linkedPath,
      icon: patch.icon ?? current.icon,
      iconColor: patch.iconColor ?? current.iconColor,
      updatedAt: Date.now(),
    };
    this.folders = this.folders.map((f) => (f.id === id ? updated : f));
    this.addActivity("edit", `更新了目录「${name}」的资料`, { id, kind: "folder", name, folderId: updated.parentId });
    this.commit();
    return { ...updated };
  }

  async moveFolder(id: string, newParentId: string | null, position?: number): Promise<void> {
    const folder = this.folders.find((f) => f.id === id && f.deletedAt === null);
    if (!folder) throw new Error("未找到要移动的目录。");
    this.assertActiveFolder(newParentId);
    if (!canMoveFolder(this.folders, id, newParentId)) throw new Error("不能移动到自身或下级目录中。");
    if (folder.parentId === newParentId && position === undefined) return;
    this.assertNoSiblingFolderConflict(folder.name, newParentId, id);
    this.pushUndo("移动目录");
    this.folders = this.folders.map((f) =>
      f.id === id ? { ...f, parentId: newParentId, sortOrder: position ?? f.sortOrder, updatedAt: Date.now() } : f,
    );
    this.addActivity("move", `将目录「${folder.name}」移动到「${this.folderDisplayName(newParentId)}」`, {
      id,
      kind: "folder",
      name: folder.name,
      folderId: newParentId,
    });
    this.commit();
  }

  async reorderFolder(id: string, direction: "up" | "down"): Promise<void> {
    const target = this.folders.find((f) => f.id === id && f.deletedAt === null);
    if (!target) return;
    const siblings = this.folders
      .filter((f) => f.deletedAt === null && f.parentId === target.parentId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const idx = siblings.findIndex((f) => f.id === id);
    const swapWith = direction === "up" ? siblings[idx - 1] : siblings[idx + 1];
    if (!swapWith) return;
    this.folders = this.folders.map((f) => {
      if (f.id === target.id) return { ...f, sortOrder: swapWith.sortOrder };
      if (f.id === swapWith.id) return { ...f, sortOrder: target.sortOrder };
      return f;
    });
    this.commit();
  }

  async trashFolder(id: string): Promise<{ batchId: string; count: number }> {
    const folder = this.folders.find((f) => f.id === id && f.deletedAt === null);
    if (!folder) throw new Error("未找到要移入回收站的目录。");
    this.pushUndo("移入回收站");
    const batchId = `batch-${Date.now()}-${++this.batchSeq}`;
    const now = Date.now();
    const folderIds = new Set([id, ...collectDescendantIds(this.folders, id)]);
    const originalParent = folder.parentId;
    this.folders = this.folders.map((f) =>
      folderIds.has(f.id) && f.deletedAt === null
        ? { ...f, deletedAt: now, deletionBatchId: batchId, originalParentId: f.id === id ? originalParent : f.parentId, originalPathSnapshot: this.folderFullPath(f.id) }
        : f,
    );
    let itemsCount = 0;
    for (const [itemId, d] of this.detailsMap.entries()) {
      if (d.deletedAt === null && d.folderId && folderIds.has(d.folderId)) {
        this.detailsMap.set(itemId, { ...d, deletedAt: now, deletionBatchId: batchId, originalFolderId: d.folderId, originalFolderPathSnapshot: this.folderFullPath(d.folderId) });
        itemsCount++;
      }
    }
    for (const run of this.runs) {
      if (run.status === "running" && run.folderId && folderIds.has(run.folderId)) this.finishStopImmediately(run.id);
    }
    this.addActivity("remove", `将目录「${folder.name}」及其下级内容移入回收站（未删除原文件）`, {
      id,
      kind: "folder",
      name: folder.name,
      folderId: originalParent,
    });
    this.commit();
    return { batchId, count: folderIds.size + itemsCount };
  }

  async createItem(
    input: Partial<ItemInput> & Pick<ItemInput, "name">,
    options?: { moveToFolder?: boolean },
  ): Promise<ItemWriteResult> {
    const base = createDefaultItemInput(input);
    if (!base.name) throw new Error("请填写名称。");
    this.assertActiveFolder(base.folderId);
    if (base.kind === "file" && !base.filePath.trim()) throw new Error("请填写或选择文件路径。");
    if (base.kind === "command" && !base.command.trim()) throw new Error("请填写完整命令内容。");
    this.validateDelay(base.autoDelaySec);

    const existing = this.findIdempotentMatch(base);
    if (existing) {
      const sameFolder = existing.folderId === base.folderId;
      const targetFolderId = !sameFolder && options?.moveToFolder ? base.folderId : existing.folderId;
      const mergedEnv = input.env !== undefined ? { ...input.env } : existing.env;
      const next: InternalDetail = {
        ...existing,
        ...base,
        pageUrl: input.pageUrl !== undefined ? base.pageUrl : existing.pageUrl,
        folderId: targetFolderId,
        icon: input.icon ?? existing.icon,
        iconColor: input.iconColor ?? existing.iconColor,
        favorite: input.favorite ?? existing.favorite,
        env: mergedEnv,
        updatedAt: Date.now(),
        simulationProfile: input.simulationProfile ?? existing.simulationProfile,
        acceptsInput: input.acceptsInput ?? existing.acceptsInput,
      };
      this.pushUndo("更新已有记录");
      this.detailsMap.set(existing.id, next);
      let message = sameFolder ? "已存在相同路径的记录，已更新原资料" : `该文件已在目录「${this.folderDisplayName(existing.folderId)}」中，已更新原记录`;
      if (base.kind === "command" && !sameFolder) message = "已存在相同路径的记录，已更新原资料";
      this.addActivity("edit", `更新了「${next.name}」的资料`, { id: next.id, kind: "item", name: next.name, folderId: next.folderId });
      this.commit();
      return { item: toSummary(next), outcome: "updated", message };
    }

    this.pushUndo("添加产物");
    const now = Date.now();
    const detail: InternalDetail = {
      ...base,
      id: this.nextId("item"),
      numericId: this.nextNumericId(),
      workDir: base.workDir || (base.kind === "file" ? getParentPath(base.filePath) : ""),
      sortOrder: this.detailsMap.size + 1,
      isRunning: false,
      lastLaunchedAt: null,
      launchCount: 0,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      deletionBatchId: null,
    };
    this.detailsMap.set(detail.id, detail);
    this.addActivity("push", `添加了「${detail.name}」到「${this.folderDisplayName(detail.folderId)}」`, {
      id: detail.id,
      kind: "item",
      name: detail.name,
      folderId: detail.folderId,
      client: detail.sourceClientKey,
    });
    this.commit();
    return { item: toSummary(detail), outcome: "created", message: `已添加「${detail.name}」，未移动原文件` };
  }

  private normalizeCommand(command: string): string {
    return command.trim().replace(/\s+/g, " ").toLowerCase();
  }

  private findIdempotentMatch(base: ItemInput): InternalDetail | undefined {
    const candidates = Array.from(this.detailsMap.values()).filter((d) => d.deletedAt === null);
    if (base.kind === "file" && base.filePath.trim()) {
      const key = pathKey(base.filePath);
      return candidates.find((d) => d.kind === "file" && d.filePath && pathKey(d.filePath) === key);
    }
    if (base.kind === "command" && base.command.trim()) {
      const cmd = this.normalizeCommand(base.command);
      const inFolder = candidates.filter((d) => d.kind === "command" && d.folderId === base.folderId);
      const byCmd = inFolder.find((d) => {
        const w = d.workDir || this.folderLinkedPath(d.folderId) || `C:\\Users\\demo`;
        const newW = base.workDir || this.folderLinkedPath(base.folderId) || `C:\\Users\\demo`;
        return this.normalizeCommand(d.command) === cmd && pathKey(w) === pathKey(newW);
      });
      if (byCmd) return byCmd;
      return inFolder.find((d) => d.name.toLowerCase() === base.name.toLowerCase());
    }
    return undefined;
  }

  private folderLinkedPath(folderId: string | null): string {
    if (!folderId) return "";
    return this.folders.find((f) => f.id === folderId)?.linkedPath ?? "";
  }

  async updateItem(id: string, patch: Partial<ItemInput>): Promise<ItemSummary> {
    const current = this.detailsMap.get(id);
    if (!current) throw new Error("未找到该产物记录，可能已被移除。");
    const name = patch.name !== undefined ? patch.name.trim() : current.name;
    if (!name) throw new Error("名称不能为空。");
    const folderId = patch.folderId !== undefined ? patch.folderId : current.folderId;
    this.assertActiveFolder(folderId);
    const delaySec = patch.autoDelaySec ?? current.autoDelaySec;
    this.validateDelay(delaySec);
    const pageUrl = patch.pageUrl !== undefined ? normalizePageUrl(patch.pageUrl) : current.pageUrl;

    this.pushUndo("修改产物资料");
    const cleanPatch: Partial<InternalDetail> = { ...patch };
    delete cleanPatch.id;
    delete cleanPatch.numericId;
    delete cleanPatch.deletedAt;
    delete cleanPatch.deletionBatchId;
    const next: InternalDetail = {
      ...current,
      ...cleanPatch,
      name,
      pageUrl,
      folderId,
      tags: patch.tags ? sanitizeStringArray(patch.tags) : current.tags,
      env: patch.env ? { ...patch.env } : current.env,
      description: (patch.description ?? current.description).slice(0, 120),
      autoDelaySec: delaySec,
      updatedAt: Date.now(),
      simulationProfile: patch.simulationProfile ?? current.simulationProfile,
      acceptsInput: patch.acceptsInput ?? current.acceptsInput,
    };
    this.detailsMap.set(id, next);
    const summaryText = patch.command !== undefined && patch.command !== current.command ? `更新了「${next.name}」的启动命令内容` : `修改了「${next.name}」的资料`;
    this.addActivity("edit", summaryText, { id, kind: "item", name: next.name, folderId: next.folderId, client: current.sourceClientKey === "trae" || current.sourceClientKey === "codex" ? current.sourceClientKey : "manual" });
    this.commit();
    return toSummary(next);
  }

  async batchMoveItems(ids: string[], folderId: string | null): Promise<{ count: number; message: string }> {
    this.assertActiveFolder(folderId);
    const unique = Array.from(new Set(ids)).filter((id) => {
      const d = this.detailsMap.get(id);
      return d && d.deletedAt === null && d.folderId !== folderId;
    });
    if (unique.length === 0) return { count: 0, message: "所选记录已经在目标目录中，无需移动" };
    this.pushUndo("批量移动");
    const set = new Set(unique);
    for (const id of set) {
      const d = this.detailsMap.get(id)!;
      this.detailsMap.set(id, { ...d, folderId, updatedAt: Date.now() });
    }
    const label = this.folderDisplayName(folderId);
    this.addActivity("move", `将 ${unique.length} 项产物移动到「${label}」`, { folderId, name: label });
    this.commit();
    return { count: unique.length, message: `已移动到「${label}」` };
  }

  async batchSetTags(ids: string[], tags: string[], mode: "add" | "remove"): Promise<void> {
    const clean = sanitizeStringArray(tags);
    if (clean.length === 0) throw new Error("请填写要处理的标签。");
    this.pushUndo("批量修改标签");
    const set = new Set(ids);
    for (const id of set) {
      const d = this.detailsMap.get(id);
      if (!d || d.deletedAt !== null) continue;
      const nextTags = mode === "add" ? Array.from(new Set([...d.tags, ...clean])) : d.tags.filter((t) => !clean.includes(t));
      this.detailsMap.set(id, { ...d, tags: nextTags, updatedAt: Date.now() });
    }
    this.addActivity("edit", `批量${mode === "add" ? "添加" : "移除"}了标签：${clean.join("、")}`, { name: "批量标签" });
    this.commit();
  }

  async setFavorite(ids: string[], favorite: boolean): Promise<void> {
    const set = new Set(ids);
    for (const id of set) {
      const d = this.detailsMap.get(id);
      if (d && d.deletedAt === null) this.detailsMap.set(id, { ...d, favorite, updatedAt: Date.now() });
    }
    this.commit();
  }

  async setRunMode(id: string, mode: RunMode): Promise<void> {
    const d = this.detailsMap.get(id);
    if (!d) throw new Error("未找到该产物记录。");
    this.detailsMap.set(id, { ...d, runMode: mode, updatedAt: Date.now() });
    this.commit();
  }

  async setAutoLaunch(id: string, enabled: boolean, delaySec?: number): Promise<void> {
    const d = this.detailsMap.get(id);
    if (!d) throw new Error("未找到该产物记录。");
    const sec = delaySec ?? d.autoDelaySec;
    this.validateDelay(sec);
    this.detailsMap.set(id, { ...d, autoLaunch: enabled, autoDelaySec: sec, updatedAt: Date.now() });
    this.commit();
  }

  async relocateItem(id: string, newPath: string): Promise<void> {
    const d = this.detailsMap.get(id);
    if (!d) throw new Error("未找到该产物记录。");
    const normalized = normalizeWindowsPath(newPath);
    if (!normalized) throw new Error("请填写或选择新的文件路径。");
    this.pushUndo("重新定位路径");
    const workDir = d.workDir ? d.workDir : getParentPath(normalized);
    this.detailsMap.set(id, { ...d, filePath: normalized, workDir, exists: true, updatedAt: Date.now() });
    this.addActivity("edit", `重新定位了「${d.name}」的文件路径`, { id, kind: "item", name: d.name, folderId: d.folderId });
    this.commit();
  }

  async trashItems(ids: string[]): Promise<{ batchId: string; count: number }> {
    const targets = Array.from(new Set(ids))
      .map((id) => this.detailsMap.get(id))
      .filter((d): d is InternalDetail => Boolean(d && d.deletedAt === null));
    if (targets.length === 0) return { batchId: "", count: 0 };
    this.pushUndo("移入回收站");
    const batchId = `batch-${Date.now()}-${++this.batchSeq}`;
    const now = Date.now();
    for (const d of targets) {
      this.detailsMap.set(d.id, {
        ...d,
        deletedAt: now,
        deletionBatchId: batchId,
        originalFolderId: d.folderId,
        originalFolderPathSnapshot: this.folderFullPath(d.folderId),
      });
      for (const run of this.runs) {
        if (run.itemId === d.id && run.status === "running") this.finishStopImmediately(run.id);
      }
    }
    const first = targets[0];
    const summary = targets.length === 1 ? `将「${first.name}」移入回收站（未删除原文件）` : `将 ${targets.length} 项记录移入回收站（未删除原文件）`;
    this.addActivity("remove", summary, { id: targets.length === 1 ? first.id : null, kind: "item", name: first.name, folderId: first.folderId });
    this.commit();
    return { batchId, count: targets.length };
  }

  async getItemDetail(id: string): Promise<ItemDetail> {
    const d = this.detailsMap.get(id);
    if (!d) throw new Error("未找到该产物的详情记录。");
    const summary = toSummary(d);
    return {
      ...summary,
      tags: [...summary.tags],
      command: d.command,
      shell: d.shell,
      env: { ...d.env },
      launchArguments: d.launchArguments,
      allowConcurrent: d.allowConcurrent,
      keepWindowOpen: d.keepWindowOpen,
    };
  }

  async searchItems(
    query: string,
    options: { scope: SearchScope; currentFolderId: string | null; includeCommand: boolean },
  ): Promise<SearchResult> {
    const q = query.trim().toLowerCase();
    if (!q) return { items: [], commandMatchIds: [] };
    const byId = new Map(this.folders.map((f) => [f.id, f]));
    const isFolderAllowed = (folderId: string | null): boolean => {
      if (options.scope === "all" || options.currentFolderId === null) return true;
      if (folderId === options.currentFolderId) return true;
      if (folderId === null) return false;
      return collectDescendantIds(this.folders, options.currentFolderId).includes(folderId);
    };
    const isActiveItem = (d: InternalDetail): boolean => {
      if (d.deletedAt !== null) return false;
      if (d.folderId !== null) {
        const f = byId.get(d.folderId);
        if (!f || f.deletedAt !== null) return false;
      }
      return isFolderAllowed(d.folderId);
    };

    const items: ItemSummary[] = [];
    const commandMatchIds: string[] = [];
    for (const d of this.detailsMap.values()) {
      if (!isActiveItem(d)) continue;
      const baseHit = d.name.toLowerCase().includes(q) || d.description.toLowerCase().includes(q) || d.tags.some((t) => t.toLowerCase().includes(q));
      const cmdHit = options.includeCommand && d.command ? d.command.toLowerCase().includes(q) : false;
      if (!baseHit && !cmdHit) continue;
      items.push(toSummary(d));
      if (!baseHit && cmdHit) commandMatchIds.push(d.id);
    }
    items.sort((a, b) => {
      if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
      return a.name.localeCompare(b.name, "zh-CN");
    });
    return { items, commandMatchIds };
  }

  async launchItem(id: string, runModeOverride?: RunMode): Promise<LaunchResult> {
    const d = this.detailsMap.get(id);
    if (!d || d.deletedAt !== null) throw new Error("未找到该产物记录，可能已被移入回收站。");
    if (!d.exists) throw new Error(`「${d.name}」的文件路径已失效，请先重新定位。`);
    const isTerminalKind = d.kind === "command" || isScriptSubtype(d.subtype);
    const effectiveMode = runModeOverride ?? d.runMode;

    if (!isTerminalKind && !runModeOverride) {
      const next = { ...d, lastLaunchedAt: Date.now(), launchCount: d.launchCount + 1, updatedAt: Date.now() };
      this.detailsMap.set(id, next);
      this.addActivity("launch", `模拟打开了「${d.name}」（预览未调用系统程序）`, { id, kind: "item", name: d.name, folderId: d.folderId });
      this.commit();
      return { kind: "opened", message: `已模拟打开「${d.name}」（预览未调用系统程序）` };
    }

    return this.startSession(d, effectiveMode);
  }

  private startSession(d: InternalDetail, mode: RunMode, profileOverride?: RunProfile): LaunchResult {
    const runningSame = this.runs.find((r) => r.itemId === d.id && r.status === "running");
    if (runningSame && !d.allowConcurrent) {
      return {
        kind: "already_running",
        runId: runningSame.id,
        message: `「${d.name}」已在运行中，已为你定位到运行面板`,
      };
    }

    const runId = `run-${Date.now()}-${++this.seq}`;
    const profile = profileOverride ?? d.simulationProfile ?? defaultProfileForInput(d.kind, d.subtype, d.name);
    const session: RunSession = {
      id: runId,
      itemId: d.id,
      itemName: d.name,
      mode,
      status: "running",
      pid: this.pidSeq++ % 89999 + 10000,
      startedAt: Date.now(),
      endedAt: null,
      exitCode: null,
      acceptsInput: mode === "external_window" ? false : d.acceptsInput !== false,
      folderId: d.folderId,
      workDir: d.workDir || this.folderLinkedPath(d.folderId) || getParentPath(d.filePath) || `C:\\Users\\demo`,
    };
    this.runs = [session, ...this.runs];
    this.history = [{ ...this.toHistory(session, true) }, ...this.history].slice(0, 2000);
    this.detailsMap.set(d.id, { ...d, lastLaunchedAt: session.startedAt, launchCount: d.launchCount + 1, isRunning: true, updatedAt: Date.now() });
    this.ensureEngine().start(runId, profile, mode);
    const message =
      mode === "external_window"
        ? `已模拟在独立窗口启动「${d.name}」（预览不会打开真实窗口）`
        : `已启动「${d.name}」，正在运行面板输出日志`;
    this.addActivity("launch", `以「${mode === "in_app" ? "工作台内运行" : "独立窗口"}」方式启动了「${d.name}」`, {
      id: d.id,
      kind: "item",
      name: d.name,
      folderId: d.folderId,
    });
    this.commit();
    return { kind: "started", runId, mode, message };
  }

  private toHistory(r: RunSession, available: boolean): RunHistoryItem {
    return {
      id: `hist-${r.id}`,
      itemId: r.itemId,
      itemName: r.itemName,
      mode: r.mode,
      startedAt: r.startedAt,
      durationMs: (r.endedAt ?? Date.now()) - r.startedAt,
      exitCode: r.exitCode,
      status: r.status,
      sessionId: available ? r.id : null,
      availableInPanel: available,
    };
  }

  private syncItemRunning(itemId: string) {
    const d = this.detailsMap.get(itemId);
    if (!d) return;
    const isRunning = this.runs.some((r) => r.itemId === itemId && r.status === "running");
    if (d.isRunning !== isRunning) this.detailsMap.set(itemId, { ...d, isRunning });
  }

  private updateRunRecord(run: RunSession, available: boolean) {
    this.history = this.history.map((h) => (h.id === `hist-${run.id}` ? this.toHistory(run, available) : h));
  }

  private finishRun(runId: string, status: RunStatus, exitCode: number | null) {
    const run = this.runs.find((r) => r.id === runId);
    if (!run || run.status !== "running") return;
    const updated: RunSession = { ...run, status, exitCode, endedAt: Date.now() };
    this.runs = this.runs.map((r) => (r.id === runId ? updated : r));
    this.updateRunRecord(updated, true);
    this.syncItemRunning(updated.itemId);
    this.commit();
  }

  private finishStopImmediately(runId: string) {
    const run = this.runs.find((r) => r.id === runId);
    if (!run || run.status !== "running") return;
    this.ensureEngine().stop(runId);
    const updated: RunSession = { ...run, status: "stopped", endedAt: Date.now(), exitCode: null, acceptsInput: false };
    this.runs = this.runs.map((r) => (r.id === runId ? updated : r));
    this.updateRunRecord(updated, true);
    this.syncItemRunning(updated.itemId);
  }

  async stopRun(runId: string): Promise<void> {
    const run = this.runs.find((r) => r.id === runId);
    if (!run) throw new Error("未找到该运行会话。");
    if (run.status !== "running") return;
    this.finishStopImmediately(run.id);
    this.addActivity("stop", `停止了运行中的「${run.itemName}」`, { id: run.itemId, kind: "item", name: run.itemName, folderId: run.folderId });
    this.commit();
  }

  async rerunRun(runId: string): Promise<LaunchResult> {
    const run = this.runs.find((r) => r.id === runId);
    if (!run) throw new Error("未找到要重跑的运行会话。");
    if (run.status === "running") this.finishStopImmediately(run.id);
    const d = this.detailsMap.get(run.itemId);
    if (!d || d.deletedAt !== null) throw new Error("该产物已不在工作台中，无法重跑。");
    return this.startSession(d, run.mode);
  }

  async sendRunInput(runId: string, text: string): Promise<void> {
    const run = this.runs.find((r) => r.id === runId);
    if (!run || run.status !== "running") throw new Error("任务已结束，无法继续发送输入，可点击重跑。");
    if (!run.acceptsInput) throw new Error("该进程不支持交互输入。");
    const trimmed = text.replace(/[\r\n]+/g, " ");
    if (!trimmed) return;
    const eng = this.ensureEngine();
    eng.push(runId, `> ${trimmed}`);
    eng.push(runId, `已收到一行输入（共 ${trimmed.length} 个字符），任务继续处理中`);
  }

  async openRunDirectory(runId: string): Promise<string> {
    const run = this.runs.find((r) => r.id === runId);
    if (!run) throw new Error("未找到该运行会话。");
    return run.workDir;
  }

  onRunOutput(runId: string, cb: (lines: string[]) => void): () => void {
    return this.ensureEngine().subscribe(runId, cb);
  }

  clearRunOutput(runId: string): void {
    this.ensureEngine().clear(runId);
  }

  clearFinishedRuns(): void {
    const removed = this.runs.filter((r) => r.status !== "running").map((r) => r.id);
    this.runs = this.runs.filter((r) => r.status === "running");
    this.history = this.history.map((h) => (removed.includes(h.sessionId ?? "") ? { ...h, availableInPanel: false, sessionId: null } : h));
    this.ensureEngine().clearAllBuffersFor(removed);
    this.commit();
  }

  async getRunHistory(itemId: string): Promise<RunHistoryItem[]> {
    return this.history
      .filter((h) => h.itemId === itemId)
      .map((h) => {
        const live = this.runs.find((r) => r.id === h.sessionId);
        return live ? { ...this.toHistory(live, true), id: h.id } : { ...h, availableInPanel: false };
      })
      .sort((a, b) => b.startedAt - a.startedAt);
  }

  private expandBatchIds(ids: string[]): Set<string> {
    const result = new Set<string>();
    const allEntities: Array<{ id: string; kind: "folder" | "item"; deletedAt: number | null; batchId: string | null; parentRef: string | null }> = [
      ...this.folders.filter((f) => f.deletedAt !== null).map((f) => ({ id: f.id, kind: "folder" as const, deletedAt: f.deletedAt, batchId: f.deletionBatchId, parentRef: f.originalParentId ?? f.parentId })),
      ...Array.from(this.detailsMap.values()).filter((d) => d.deletedAt !== null).map((d) => ({ id: d.id, kind: "item" as const, deletedAt: d.deletedAt, batchId: d.deletionBatchId, parentRef: d.originalFolderId ?? d.folderId })),
    ];
    const queue = [...ids];
    while (queue.length > 0) {
      const id = queue.shift()!;
      if (result.has(id)) continue;
      result.add(id);
      const direct = allEntities.find((e) => e.id === id);
      if (direct?.kind === "folder") {
        for (const e of allEntities) {
          if (e.batchId === direct.batchId && e.parentRef === id && !result.has(e.id)) queue.push(e.id);
        }
      }
      const asBatch = allEntities.some((e) => e.batchId === id);
      if (asBatch) {
        for (const e of allEntities) if (e.batchId === id && !result.has(e.id)) queue.push(e.id);
      }
    }
    return result;
  }

  async restoreTrashEntries(ids: string[]): Promise<RestoreResult> {
    const targetIds = this.expandBatchIds(ids);
    const result: RestoreResult = { restoredCount: 0, messages: [], renamed: [], movedToRoot: [] };
    const now = Date.now();

    const selectedFolders = this.folders
      .filter((f) => f.deletedAt !== null && targetIds.has(f.id))
      .sort((a, b) => getFolderPath(this.folders, a.id).length - getFolderPath(this.folders, b.id).length);

    const restoredFolderIds = new Set<string>();
    for (const folder of selectedFolders) {
      const originalParent = folder.originalParentId !== undefined ? folder.originalParentId : folder.parentId;
      const parentInTrash = originalParent ? this.folders.some((f) => f.id === originalParent && f.deletedAt !== null) : false;
      const parentExists = originalParent ? this.folders.some((f) => f.id === originalParent) : true;
      let targetParent = originalParent;
      if (!originalParent || parentInTrash || !parentExists) {
        targetParent = null;
        if (originalParent) {
          result.movedToRoot.push(folder.name);
          result.messages.push(`目录「${folder.name}」的父目录不在原位置，已恢复到根级目录`);
        }
      }
      const taken = new Set(this.folders.filter((f) => f.deletedAt === null && f.id !== folder.id && f.parentId === targetParent).map((f) => f.name));
      const finalName = uniqueSiblingName(folder.name, taken);
      if (finalName !== folder.name) {
        result.renamed.push({ from: folder.name, to: finalName });
        result.messages.push(`同级已有同名目录，「${folder.name}」已改名为「${finalName}」`);
      }
      this.folders = this.folders.map((f) =>
        f.id === folder.id
          ? { ...f, name: finalName, parentId: targetParent, deletedAt: null, deletionBatchId: null, updatedAt: now }
          : f,
      );
      restoredFolderIds.add(folder.id);
      result.restoredCount++;
    }

    const selectedItems = Array.from(this.detailsMap.values()).filter((d) => d.deletedAt !== null && targetIds.has(d.id));
    for (const item of selectedItems) {
      const originalFolder = item.originalFolderId !== undefined ? item.originalFolderId : item.folderId;
      const folderOk = originalFolder
        ? this.folders.some((f) => f.id === originalFolder && f.deletedAt === null)
        : true;
      const targetFolder = originalFolder && folderOk ? originalFolder : null;
      if (originalFolder && !folderOk) {
        result.movedToRoot.push(item.name);
        result.messages.push(`「${item.name}」的原所属目录不在原位置，已恢复到根级目录`);
      }
      const taken = new Set(
        Array.from(this.detailsMap.values())
          .filter((d) => d.deletedAt === null && d.id !== item.id && d.folderId === targetFolder)
          .map((d) => d.name),
      );
      const finalName = uniqueSiblingName(item.name, taken);
      if (finalName !== item.name) {
        result.renamed.push({ from: item.name, to: finalName });
        result.messages.push(`同级已有同名记录，「${item.name}」已改名为「${finalName}」`);
      }
      this.detailsMap.set(item.id, {
        ...item,
        name: finalName,
        folderId: targetFolder,
        deletedAt: null,
        deletionBatchId: null,
        updatedAt: now,
      });
      result.restoredCount++;
    }

    if (result.restoredCount > 0) {
      this.addActivity("restore", `从回收站恢复了 ${result.restoredCount} 项记录`, { name: "回收站恢复" });
      this.commit();
    }
    return result;
  }

  async purgeTrashEntries(ids: string[]): Promise<void> {
    const targetIds = this.expandBatchIds(ids);
    let removed = 0;
    this.folders = this.folders.filter((f) => {
      if (f.deletedAt !== null && targetIds.has(f.id)) {
        removed++;
        return false;
      }
      return true;
    });
    for (const id of targetIds) {
      const d = this.detailsMap.get(id);
      if (d && d.deletedAt !== null) {
        this.detailsMap.delete(id);
        removed++;
      }
    }
    if (removed > 0) {
      this.addActivity("purge", `彻底移除了回收站中的 ${removed} 条记录（电脑原文件未受影响）`, { name: "彻底移除记录" });
      this.commit();
    }
  }

  async clearTrash(): Promise<void> {
    const folderCount = this.folders.filter((f) => f.deletedAt !== null).length;
    let itemCount = 0;
    for (const [id, d] of this.detailsMap.entries()) {
      if (d.deletedAt !== null) {
        this.detailsMap.delete(id);
        itemCount++;
      }
    }
    const total = folderCount + itemCount;
    if (total > 0) {
      this.folders = this.folders.filter((f) => f.deletedAt === null);
      this.addActivity("purge", `清空了回收站中的 ${total} 条记录（电脑原文件未受影响）`, { name: "清空回收站" });
      this.commit();
    }
  }

  async clearActivity(): Promise<void> {
    this.activities = [];
    this.commit();
  }

  async updateSettings(patch: Partial<WorkbenchSettings>): Promise<void> {
    this.settings = { ...this.settings, ...patch };
    this.commit();
  }

  async regenerateToken(): Promise<void> {
    this.token = makeToken();
    const next: Record<string, ClientStatus> = { ...this.clients };
    for (const key of Object.keys(next)) {
      if (next[key] === "consistent") next[key] = "needs_sync";
    }
    this.clients = next;
    this.addActivity("config", "重新生成了本机访问口令，已配置客户端标记为需要同步", { name: "访问口令" });
    this.commit();
  }

  async getTokenForDisplay(): Promise<string> {
    return this.token;
  }

  async testMcpConnection(): Promise<{ ok: boolean; message: string }> {
    await delay(900);
    if (!this.settings.mcpEnabled) {
      return { ok: false, message: "本机 MCP 服务尚未开启，请先打开上方开关。" };
    }
    return { ok: true, message: "连接正常：本机服务已响应，已就绪 12 个工具与 1 个使用指南（模拟结果）" };
  }

  async applyClientConfig(targetId: string): Promise<void> {
    if (!(targetId in this.clients)) throw new Error("未知的客户端配置目标。");
    await delay(650);
    this.clients = { ...this.clients, [targetId]: "consistent" };
    this.addActivity("config", "模拟写入了客户端连接配置（未修改本机真实文件）", { name: targetId });
    this.commit();
  }

  getClientConfigPreview(targetId: string, method: "http" | "stdio", revealToken = false): string {
    const credential = revealToken ? this.token : "••••••••••••";
    const port = this.settings.mcpPort;
    if (targetId === "codex") {
      if (method === "stdio") {
        return [
          "[mcp_servers.ai-artifact-workbench]",
          'command = "C:\\\\Tools\\\\AIArtifactWorkbench\\\\mcp-bridge.exe"',
          "args = []",
          `env = { WORKBENCH_MCP_URL = "http://${this.settings.mcpHost}:${port}/mcp", WORKBENCH_MCP_TOKEN = "${credential}" }`,
        ].join("\n");
      }
      return [
        "[mcp_servers.ai-artifact-workbench]",
        `url = "http://${this.settings.mcpHost}:${port}/mcp"`,
        `http_headers = { Authorization = "Bearer ${credential}" }`,
      ].join("\n");
    }
    const serverEntry =
      method === "stdio"
        ? {
            command: "C:\\Tools\\AIArtifactWorkbench\\mcp-bridge.exe",
            args: [],
            env: {
              WORKBENCH_MCP_URL: `http://${this.settings.mcpHost}:${port}/mcp`,
              WORKBENCH_MCP_TOKEN: credential,
            },
          }
        : {
            type: "http",
            url: `http://${this.settings.mcpHost}:${port}/mcp`,
            headers: { Authorization: `Bearer ${credential}` },
          };
    return JSON.stringify({ mcpServers: { "ai-artifact-workbench": serverEntry } }, null, 2);
  }

  async copyClientConfigPreview(targetId: string, method: "http" | "stdio"): Promise<string> {
    return this.getClientConfigPreview(targetId, method, true);
  }

  async testClientConnection(targetId: string): Promise<{ ok: boolean; message: string }> {
    await delay(450);
    const status = this.clients[targetId] ?? "unconfigured";
    if (status === "unconfigured") return { ok: false, message: "尚未写入配置，请先执行一键写入" };
    if (status === "needs_sync") return { ok: false, message: "配置中的口令与当前服务不一致，请重新执行一键写入" };
    if (!this.settings.mcpEnabled) return { ok: false, message: "本机 MCP 服务尚未开启，请先开启服务" };
    return { ok: true, message: "配置检测通过，模拟会话握手正常" };
  }

  private backupStamp(d = new Date()): string {
    return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}${String(d.getSeconds()).padStart(2, "0")}`;
  }

  private captureBackupState(): { folders: Folder[]; details: InternalDetail[] } {
    return {
      folders: structuredClone(this.folders),
      details: Array.from(this.detailsMap.values()).map(cloneDetail),
    };
  }

  private uniqueBackupName(prefix: string): string {
    const base = `${prefix}-${this.backupStamp()}`;
    let name = `${base}.db`;
    for (let i = 2; this.backups.some((b) => b.name === name); i += 1) {
      name = `${base}-${i}.db`;
    }
    return name;
  }

  async backupNow(): Promise<BackupRecord> {
    await delay(300);
    const now = new Date();
    const name = this.uniqueBackupName("workbench");
    const record: BackupRecord = {
      id: name,
      name,
      time: now.getTime(),
      sizeLabel: "约 2 兆",
      kind: "backup",
    };
    this.backups = [record, ...this.backups].slice(0, 20);
    this.backupStates.set(name, this.captureBackupState());
    this.addActivity("backup", "手动创建了一份备份（模拟记录）", { name: record.name });
    this.commit();
    return record;
  }

  async restoreBackup(name: string): Promise<BackupRestoreResult> {
    await delay(400);
    const target = this.backups.find((b) => b.name === name);
    if (!target) throw new Error("未找到该备份文件，可能已被删除");
    if (this.runs.some((r) => r.status === "running")) {
      throw new Error("有任务正在运行，请先停止运行中的任务，再恢复备份。");
    }
    const snapshot = this.backupStates.get(name);
    if (!snapshot) throw new Error("该备份内容无法读取（预览环境仅保留本次预览中创建的备份内容）");
    const safetyName = this.uniqueBackupName("workbench-pre-restore");
    const safety: BackupRecord = {
      id: safetyName,
      name: safetyName,
      time: Date.now(),
      sizeLabel: "约 2 兆",
      kind: "pre-restore",
    };
    this.backupStates.set(safetyName, this.captureBackupState());
    this.backups = [safety, ...this.backups].slice(0, 20);

    this.undoStack = [];
    this.folders = structuredClone(snapshot.folders);
    this.detailsMap.clear();
    this.summaryCache = new WeakMap();
    for (const d of snapshot.details) {
      this.detailsMap.set(d.id, { ...cloneDetail(d), isRunning: false });
    }
    this.addActivity("backup", `从备份「${name}」恢复了工作台数据（模拟）`, { name: "恢复备份" });
    this.commit();
    return {
      message: "已恢复到所选备份，恢复前的数据已自动保存为安全备份。",
      safetyBackupName: safetyName,
    };
  }

  async deleteBackup(name: string): Promise<void> {
    await delay(200);
    if (!this.backups.some((b) => b.name === name)) throw new Error("未找到该备份文件，可能已被删除");
    this.backups = this.backups.filter((b) => b.name !== name);
    this.backupStates.delete(name);
    this.addActivity("backup", `删除了备份文件「${name}」（模拟）`, { name: "删除备份" });
    this.commit();
  }

  async openBackupsDirectory(): Promise<void> {
    return;
  }

  async changeDataDirectory(newPath: string): Promise<void> {
    const normalized = normalizeWindowsPath(newPath);
    if (!normalized) throw new Error("请选择或填写新的数据目录路径。");
    this.settings = { ...this.settings, dataDir: normalized };
    this.addActivity("config", "演示变更了数据目录位置（预览未读写磁盘）", { name: "数据目录" });
    this.commit();
  }

  async exportData(includeEnv: boolean): Promise<ExportDataFile> {
    return buildExportData(this.folders, Array.from(this.detailsMap.values()), includeEnv);
  }

  async previewImport(parsed: unknown): Promise<ImportPreviewSummary> {
    const incoming = normalizeImportPayload(parsed);
    const current: NormalizedImport = {
      folders: this.folders.filter((f) => f.deletedAt === null),
      details: Array.from(this.detailsMap.values()).filter((d) => d.deletedAt === null),
      skipped: 0,
      totalFolders: 0,
      totalItems: 0,
    };
    return computeImportPreview(current, incoming);
  }

  async importData(parsed: unknown, mode: "merge" | "replace"): Promise<ImportSummary> {
    const incoming = normalizeImportPayload(parsed);
    this.pushUndo("导入数据");
    const now = Date.now();
    const summary = computeImportPreview(
      { folders: this.folders, details: Array.from(this.detailsMap.values()), skipped: 0, totalFolders: 0, totalItems: 0 },
      incoming,
    );

    if (mode === "replace") {
      this.folders = incoming.folders.map((f) => ({ ...f }));
      this.detailsMap.clear();
      this.summaryCache = new WeakMap();
      for (const d of incoming.details) {
        this.detailsMap.set(d.id, { ...d, numericId: this.nextNumericId() });
      }
    } else {
      const folderIdMap = new Map<string, string | null>();
      for (const f of incoming.folders) {
        const byId = this.folders.find((x) => x.id === f.id && x.deletedAt === null);
        const byName = this.folders.find(
          (x) => x.deletedAt === null && x.parentId === f.parentId && x.name.toLowerCase() === f.name.toLowerCase(),
        );
        const existing = byId ?? byName;
        if (existing) {
          folderIdMap.set(f.id, existing.id);
          this.folders = this.folders.map((x) =>
            x.id === existing.id ? { ...x, linkedPath: f.linkedPath || x.linkedPath, icon: f.icon || x.icon, iconColor: f.iconColor || x.iconColor, updatedAt: now } : x,
          );
        } else {
          const created: Folder = { ...f, parentId: f.parentId ? folderIdMap.get(f.parentId) ?? (this.folders.some((x) => x.id === f.parentId) ? f.parentId : null) : null };
          folderIdMap.set(f.id, created.id);
          this.folders = [...this.folders, created];
        }
      }

      for (const item of incoming.details) {
        const mappedFolder = item.folderId ? folderIdMap.get(item.folderId) ?? item.folderId : null;
        const folderTarget = this.folders.some((f) => f.id === mappedFolder && f.deletedAt === null) ? mappedFolder : null;
        const byId = this.detailsMap.get(item.id);
        const byPath =
          item.kind === "file" && item.filePath
            ? Array.from(this.detailsMap.values()).find((d) => d.deletedAt === null && d.kind === "file" && pathKey(d.filePath) === pathKey(item.filePath))
            : undefined;
        const existing = byId && byId.deletedAt === null ? byId : byPath;
        if (existing) {
          this.detailsMap.set(existing.id, {
            ...existing,
            ...item,
            id: existing.id,
            folderId: folderTarget,
            env: mergeSensitiveEnv(existing.env, item.env),
            isRunning: existing.isRunning,
            deletedAt: null,
            deletionBatchId: null,
            updatedAt: now,
          });
        } else {
          const id = this.detailsMap.has(item.id) ? this.nextId("item") : item.id;
          this.detailsMap.set(id, { ...item, id, numericId: this.nextNumericId(), folderId: folderTarget });
        }
      }
    }

    this.addActivity("import", `导入数据：新增 ${summary.addItems} 项产物、更新 ${summary.updateItems} 项已有记录`, { name: "导入数据", client: "import" });
    this.commit();
    return {
      ...summary,
      message: `已导入：新增产物 ${summary.addItems} 项，更新 ${summary.updateItems} 项，新增目录 ${summary.addFolders} 个`,
    };
  }

  async undoLast(): Promise<boolean> {
    const entry = this.undoStack.pop();
    if (!entry) return false;
    this.folders = entry.folders;
    const runningIds = new Set(this.runs.filter((r) => r.status === "running").map((r) => r.itemId));
    this.detailsMap.clear();
    this.summaryCache = new WeakMap();
    for (const d of entry.details) {
      this.detailsMap.set(d.id, { ...cloneDetail(d), isRunning: runningIds.has(d.id) });
    }
    this.commit();
    return true;
  }

  async findFreePort(): Promise<number> {
    return 17881;
  }

  async openItemLocation(itemId: string): Promise<void> {
    const detail = this.detailsMap.get(itemId);
    if (!detail) throw new Error("未找到该产物记录，可能已被移除。");
    if (detail.kind === "file" && !detail.exists) throw new Error(`文件路径不存在：${detail.filePath}`);
  }

  async openItemProperties(itemId: string): Promise<void> {
    const detail = this.detailsMap.get(itemId);
    if (!detail) throw new Error("未找到该产物记录，可能已被移除。");
    if (detail.kind !== "file") throw new Error("命令类产物不支持查看文件属性；文件类产物才可查看属性。");
  }

  async openItemExternal(itemId: string): Promise<void> {
    const detail = this.detailsMap.get(itemId);
    if (!detail) throw new Error("未找到该产物记录，可能已被移除。");
    if (detail.kind !== "file") throw new Error("命令类产物不支持用系统默认程序打开，请直接运行。");
    if (!detail.exists) throw new Error(`文件路径不存在：${detail.filePath}`);
  }

  async openItemPage(itemId: string): Promise<void> {
    const detail = this.detailsMap.get(itemId);
    if (!detail) throw new Error("未找到该产物记录，可能已被移除。");
    if (detail.deletedAt !== null) throw new Error("该产物记录在回收站中，请先恢复后再操作。");
    if (!detail.pageUrl.trim()) throw new Error("该产物尚未配置页面地址，请先在编辑产物中填写页面地址。");
    normalizePageUrl(detail.pageUrl);
  }

  async openFolderLinked(folderId: string): Promise<void> {
    const folder = this.folders.find((f) => f.id === folderId && f.deletedAt === null);
    if (!folder) throw new Error("未找到该目录，可能已被移入回收站。");
    if (!folder.linkedPath) throw new Error("该目录尚未设置关联项目目录，可先在目录编辑中填写关联路径。");
  }

  async openDirectory(path: string): Promise<void> {
    if (!path.trim()) throw new Error("目录路径为空，无法打开。");
  }

  async openDataDirectory(): Promise<void> {
    return;
  }

  async extractAppIcon(path: string): Promise<string> {
    void path;
    throw new Error("预览环境未连接桌面后端，无法从程序提取图标，请在桌面端使用。");
  }

  async saveExportFile(defaultName: string, content: string): Promise<{ saved: boolean; path: string }> {
    void defaultName;
    void content;
    return { saved: false, path: "" };
  }

  private loadStress(count: number) {
    const activeCount = Array.from(this.detailsMap.values()).filter((d) => d.deletedAt === null).length;
    if (activeCount >= count) return;
    const activeFolders = this.folders.filter((f) => f.deletedAt === null);
    const now = Date.now();
    for (let i = activeCount + 1; i <= count; i++) {
      const folder = activeFolders[i % activeFolders.length];
      const id = `stress-${i}-${++this.seq}`;
      const detail: InternalDetail = {
        id,
        numericId: this.nextNumericId(),
        folderId: folder?.id ?? null,
        name: `批量测试产物 ${i}`,
        kind: i % 3 === 0 ? "command" : "file",
        subtype: i % 3 === 0 ? "command" : i % 2 === 0 ? "script_ps" : "exe",
        filePath: i % 3 === 0 ? "" : `D:\\压测样本\\工具-${i}.exe`,
        workDir: folder?.linkedPath ?? "D:\\压测样本",
        description: `用于验证长列表滚动与筛选性能的样本 ${i}`,
        pageUrl: "",
        tags: i % 2 === 0 ? ["压测", "自动化"] : ["压测"],
        favorite: i % 17 === 0,
        autoLaunch: false,
        autoDelaySec: 0,
        runMode: "in_app",
        icon: i % 3 === 0 ? "terminal" : "app-window",
        iconColor: "#0B7268",
        exists: true,
        isRunning: false,
        source: "import",
        sourceClientKey: "import",
        lastLaunchedAt: null,
        launchCount: 0,
        createdAt: now - i * 1000,
        updatedAt: now - i * 1000,
        deletedAt: null,
        deletionBatchId: null,
        sortOrder: 1000 + i,
        command: i % 3 === 0 ? `echo ${i}` : "",
        shell: "cmd",
        env: {},
        launchArguments: "",
        allowConcurrent: true,
        keepWindowOpen: false,
        simulationProfile: "quick-success",
        acceptsInput: true,
      };
      this.detailsMap.set(id, detail);
    }
    this.addActivity("import", `载入了 ${count - activeCount} 条性能测试样本记录`, { name: "界面状态预览" });
    this.commit();
  }

  async dispose(): Promise<void> {
    this.engine?.dispose();
  }
}

export function createMockGateway(capabilities?: Partial<ShellCapabilities>): MockGateway {
  return new MockGateway({ capabilities });
}
