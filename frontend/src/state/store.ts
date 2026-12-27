import { create } from "zustand";
import type {
  ActivityEntry,
  BackupRecord,
  ClientStatus,
  ContextMenuState,
  FiltersState,
  Folder,
  ItemDetail,
  ItemKind,
  ItemSubtype,
  ItemSummary,
  Language,
  ModalEntry,
  ModalInput,
  RouteState,
  RunMode,
  RunSession,
  SearchScope,
  SettingsTab,
  ShellCapabilities,
  SortBy,
  SortDir,
  StatusFilter,
  ThemeName,
  ToastItem,
  ToastTone,
  TypeGroupFilter,
  ViewMode,
  WorkbenchSettings,
} from "../types/domain";
import type { LaunchResult, WorkbenchGateway } from "../types/gateway";
import type { NativeDropPayload } from "../api/shell-bridge";
import { loadPreferences, savePreferences } from "./preferences";
import { setLanguage as setI18nLanguage } from "../i18n";

let activeGateway: WorkbenchGateway | null = null;
const fieldDropHandlers = new Map<string, (path: string) => void>();
let modalSeq = 0;
let toastSeq = 0;
let drawerSeq = 0;
let searchSeq = 0;
let drawerTriggerEl: HTMLElement | null = null;
let firstSnapshotApplied = false;
let languageSynced = false;
const seenRunStatus = new Map<string, string>();

export function registerFieldDropHandler(targetId: string, handler: (path: string) => void): () => void {
  fieldDropHandlers.set(targetId, handler);
  return () => {
    if (fieldDropHandlers.get(targetId) === handler) fieldDropHandlers.delete(targetId);
  };
}

export function getActiveGateway(): WorkbenchGateway {
  if (!activeGateway) throw new Error("网关尚未绑定到界面状态层");
  return activeGateway;
}

const DEFAULT_CAPS: ShellCapabilities = {
  desktopShell: false,
  nativeFileDrop: false,
  nativeDialogs: false,
  trayEnabled: false,
  businessBackend: false,
};

export interface WorkbenchStore {
  ready: boolean;
  initialLoading: boolean;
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

  theme: ThemeName;
  language: Language;
  viewMode: ViewMode;
  sidebarCollapsed: boolean;
  showSubfolders: boolean;
  favoriteFirst: boolean;
  sortBy: SortBy;
  sortDir: SortDir;

  route: RouteState;
  history: RouteState[];
  historyIndex: number;
  expandedFolderIds: string[];

  selectedIds: string[];
  selectionAnchorId: string | null;
  bulkMode: boolean;

  filters: FiltersState;
  searchQuery: string;
  searchActive: boolean;
  searchScope: SearchScope;
  includeCommand: boolean;
  searchResultIds: string[] | null;
  commandMatchIds: string[];
  recentSearches: string[];

  drawerOpen: boolean;
  drawerItemId: string | null;
  drawerDetail: ItemDetail | null;
  drawerLoading: boolean;
  expandedCommandItemId: string | null;
  revealedEnvKeys: string[];

  runPanelExpanded: boolean;
  runPanelHeight: number;
  activeRunId: string | null;

  contextMenu: ContextMenuState | null;
  modalStack: ModalEntry[];
  toasts: ToastItem[];
  pendingDropTarget: string | null;

  applySnapshot: (snap: ReturnType<WorkbenchGateway["getSnapshot"]>) => void;
  setInitialLoading: (v: boolean) => void;
  updateShellCapabilities: (caps: Partial<ShellCapabilities>) => void;

  setTheme: (theme: ThemeName) => void;
  setLanguage: (language: Language) => void;
  setViewMode: (mode: ViewMode) => void;
  reducedTransparency: boolean;
  setReducedTransparency: (v: boolean) => void;
  setSidebarCollapsed: (v: boolean) => void;
  toggleSidebar: () => void;
  setShowSubfolders: (v: boolean) => void;
  setFavoriteFirst: (v: boolean) => void;
  setSort: (by: SortBy, dir?: SortDir) => void;

  navigate: (route: RouteState) => void;
  goBack: () => void;
  goForward: () => void;
  openFolder: (folderId: string | null) => void;
  goAll: () => void;
  goRecent: () => void;
  goTrash: () => void;
  goActivity: () => void;
  toggleFolderExpanded: (id: string) => void;
  setFolderExpanded: (id: string, open: boolean) => void;

  clickItem: (id: string, modifiers: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }, visibleIds: string[]) => void;
  selectSingle: (id: string | null) => void;
  toggleSelected: (id: string) => void;
  setSelectedIds: (ids: string[]) => void;
  clearSelection: () => void;
  setBulkMode: (v: boolean) => void;

  setTypeGroupFilter: (typeGroup: TypeGroupFilter) => void;
  setStatusFilter: (status: StatusFilter) => void;
  toggleTagFilter: (tag: string) => void;
  clearFilters: () => void;
  setIncludeCommand: (v: boolean) => void;
  setSearchScope: (scope: SearchScope) => void;
  setSearchQuery: (text: string) => void;
  runSearch: (text: string, scopeOverride?: SearchScope) => Promise<void>;
  exitSearch: () => void;
  commitRecentSearch: (text: string) => void;
  clearRecentSearches: () => void;

  openDrawer: (itemId: string, options?: { expandCommand?: boolean; triggerElement?: HTMLElement | null }) => Promise<void>;
  closeDrawer: (options?: { restoreFocus?: boolean }) => void;
  refreshDrawer: () => Promise<void>;
  toggleCommandExpanded: (itemId: string) => void;
  toggleEnvRevealed: (key: string) => void;

  setRunPanelExpanded: (v: boolean) => void;
  toggleRunPanel: () => void;
  setRunPanelHeight: (height: number) => void;
  setActiveRun: (runId: string | null) => void;
  focusRun: (runId: string) => void;
  launchItem: (id: string, runModeOverride?: RunMode) => Promise<LaunchResult | null>;
  stopRun: (runId: string) => Promise<void>;
  rerunRun: (runId: string) => Promise<void>;

  openContextMenu: (menu: ContextMenuState) => void;
  closeContextMenu: () => void;

  openModal: (input: ModalInput) => string;
  closeModal: (id?: string) => void;
  closeTopModal: () => boolean;
  openConfirm: (input: { title: string; message: string; confirmLabel: string; tone?: "danger" | "normal"; onConfirm: () => void | Promise<void> }) => string;
  openSettings: (tab?: SettingsTab) => void;
  openItemCreate: (kind: ItemKind, folderId?: string | null, subtype?: ItemSubtype) => void;
  openItemEdit: (itemId: string) => void;

  pushToast: (input: { message: string; tone?: ToastTone; persistent?: boolean; durationMs?: number; action?: ToastItem["action"]; secondaryAction?: ToastItem["secondaryAction"] }) => string;
  dismissToast: (id: string) => void;
  clearToasts: () => void;
  undo: () => Promise<void>;
  trashItems: (ids: string[]) => Promise<void>;
  trashFolder: (folderId: string, parentId?: string | null) => Promise<void>;
  moveItems: (ids: string[], folderId: string | null) => Promise<boolean>;

  setPendingDropTarget: (targetId: string | null) => void;
  receiveFilesDropped: (payload: NativeDropPayload) => void;
  receiveBrowserDrop: (fileNames: string[], folderId: string | null) => void;

  toggleFavorite: (ids: string[], favorite?: boolean) => Promise<void>;
}

const initialPrefs = loadPreferences();
setI18nLanguage(initialPrefs.language);

export const useWorkbenchStore = create<WorkbenchStore>((set, get) => ({
  ready: false,
  initialLoading: true,
  folders: [],
  items: [],
  runs: [],
  activities: [],
  settings: {
    mcpEnabled: true,
    mcpHost: "127.0.0.1",
    mcpPort: 17865,
    autoBackup: true,
    openAtLogin: false,
    promptExtra: "",
    promptSaved: "",
    dataDir: "",
    clientProjectDir: "D:\\演示项目",
    pythonPath: "",
    traeGlobalPath: "",
    codexConfigPath: "",
    appExePath: "",
  },
  clients: {},
  backups: [],
  capabilities: DEFAULT_CAPS,
  canUndo: false,
  previewLoading: false,
  portConflictPreview: false,

  theme: initialPrefs.theme,
  language: initialPrefs.language,
  viewMode: initialPrefs.viewMode,
  sidebarCollapsed: initialPrefs.sidebarCollapsed,
  showSubfolders: initialPrefs.showSubfolders,
  favoriteFirst: initialPrefs.favoriteFirst,
  reducedTransparency: initialPrefs.reducedTransparency,
  sortBy: initialPrefs.sortBy,
  sortDir: initialPrefs.sortDir,

  route: { page: "library", mode: "all", folderId: null },
  history: [{ page: "library", mode: "all", folderId: null }],
  historyIndex: 0,
  expandedFolderIds: ["folder-trade", "folder-data"],

  selectedIds: [],
  selectionAnchorId: null,
  bulkMode: false,

  filters: { typeGroup: "all", status: "all", tags: [] },
  searchQuery: "",
  searchActive: false,
  searchScope: "current",
  includeCommand: false,
  searchResultIds: null,
  commandMatchIds: [],
  recentSearches: [],

  drawerOpen: false,
  drawerItemId: null,
  drawerDetail: null,
  drawerLoading: false,
  expandedCommandItemId: null,
  revealedEnvKeys: [],

  runPanelExpanded: false,
  runPanelHeight: 240,
  activeRunId: "run-seed-live",

  contextMenu: null,
  modalStack: [],
  toasts: [],
  pendingDropTarget: null,

  applySnapshot: (snap) => {
    const state = get();
    const newlyFailed = snap.runs.filter(
      (r) => r.status === "failed" && (seenRunStatus.get(r.id) === "running" || (firstSnapshotApplied && !seenRunStatus.has(r.id))),
    );
    seenRunStatus.clear();
    for (const r of snap.runs) seenRunStatus.set(r.id, r.status);
    firstSnapshotApplied = true;

    set({
      folders: snap.folders,
      items: snap.items,
      runs: snap.runs,
      activities: snap.activities,
      settings: snap.settings,
      clients: snap.clients,
      backups: snap.backups,
      capabilities: snap.capabilities,
      canUndo: snap.canUndo,
      previewLoading: snap.previewLoading,
      portConflictPreview: snap.portConflictPreview,
      ready: true,
      showSubfolders: state.showSubfolders,
    });

    if (!languageSynced && snap.capabilities.businessBackend && !snap.previewLoading) {
      languageSynced = true;
      const preferred = loadPreferences().language;
      if (snap.settings.language && snap.settings.language !== preferred && activeGateway) {
        void activeGateway.updateSettings({ language: preferred }).catch(() => undefined);
      }
    }

    for (const run of newlyFailed) {
      get().pushToast({
        message: `「${run.itemName}」异常退出（代码 1），可查看输出或立即重跑`,
        tone: "danger",
        persistent: true,
        action: { label: "查看输出", kind: "focus-run", runId: run.id },
        secondaryAction: { label: "重跑", kind: "rerun-run", runId: run.id },
      });
    }

    if (state.drawerOpen && state.drawerItemId) {
      const id = state.drawerItemId;
      if (!snap.items.some((i) => i.id === id && i.deletedAt === null)) {
        get().closeDrawer();
      } else if (state.drawerDetail) {
        const detailItem = snap.items.find((i) => i.id === id);
        if (detailItem) {
          set((s) => ({
            drawerDetail: s.drawerDetail ? { ...s.drawerDetail, ...detailItem } : null,
          }));
        }
      }
    }
  },

  setInitialLoading: (v) => set({ initialLoading: v }),
  updateShellCapabilities: (caps) =>
    set((s) => ({ capabilities: { ...s.capabilities, ...caps } })),

  setTheme: (theme) => {
    set({ theme });
    savePreferences({ theme });
  },
  setLanguage: (language) => {
    set({ language });
    savePreferences({ language });
    setI18nLanguage(language);
    if (activeGateway) {
      void activeGateway.updateSettings({ language }).catch(() => undefined);
    }
  },
  setViewMode: (viewMode) => {
    set({ viewMode });
    savePreferences({ viewMode });
  },
  setReducedTransparency: (reducedTransparency) => {
    set({ reducedTransparency });
    savePreferences({ reducedTransparency });
  },
  setSidebarCollapsed: (sidebarCollapsed) => {
    set({ sidebarCollapsed });
    savePreferences({ sidebarCollapsed });
  },
  toggleSidebar: () => {
    const next = !get().sidebarCollapsed;
    set({ sidebarCollapsed: next });
    savePreferences({ sidebarCollapsed: next });
  },
  setShowSubfolders: (showSubfolders) => {
    set({ showSubfolders });
    savePreferences({ showSubfolders });
  },
  setFavoriteFirst: (favoriteFirst) => {
    set({ favoriteFirst });
    savePreferences({ favoriteFirst });
  },
  setSort: (sortBy, dir) => {
    const sortDir = dir ?? (sortBy === "name" || sortBy === "type" || sortBy === "custom" ? "asc" : "desc");
    set({ sortBy, sortDir });
    savePreferences({ sortBy, sortDir });
  },

  navigate: (route) => {
    const s = get();
    const nextHistory = [...s.history.slice(0, s.historyIndex + 1), route].slice(-100);
    const defaultScope: SearchScope = route.page === "library" && (route.mode === "all" || route.mode === "recent") ? "all" : "current";
    set({
      route,
      history: nextHistory,
      historyIndex: nextHistory.length - 1,
      selectedIds: [],
      selectionAnchorId: null,
      bulkMode: false,
      contextMenu: null,
      searchScope: defaultScope,
    });
    if (s.searchActive) get().exitSearch();
  },
  goBack: () => {
    const s = get();
    if (s.historyIndex <= 0) return;
    const idx = s.historyIndex - 1;
    set({ historyIndex: idx, route: s.history[idx], selectedIds: [], bulkMode: false });
  },
  goForward: () => {
    const s = get();
    if (s.historyIndex >= s.history.length - 1) return;
    const idx = s.historyIndex + 1;
    set({ historyIndex: idx, route: s.history[idx], selectedIds: [], bulkMode: false });
  },
  openFolder: (folderId) => {
    get().navigate({ page: "library", mode: "folder", folderId });
  },
  goAll: () => get().navigate({ page: "library", mode: "all", folderId: null }),
  goRecent: () => get().navigate({ page: "library", mode: "recent", folderId: null }),
  goTrash: () => get().navigate({ page: "trash" }),
  goActivity: () => get().navigate({ page: "activity" }),

  toggleFolderExpanded: (id) =>
    set((s) => ({
      expandedFolderIds: s.expandedFolderIds.includes(id)
        ? s.expandedFolderIds.filter((x) => x !== id)
        : [...s.expandedFolderIds, id],
    })),
  setFolderExpanded: (id, open) =>
    set((s) => ({
      expandedFolderIds: open
        ? s.expandedFolderIds.includes(id) ? s.expandedFolderIds : [...s.expandedFolderIds, id]
        : s.expandedFolderIds.filter((x) => x !== id),
    })),

  clickItem: (id, modifiers, visibleIds) => {
    const s = get();
    if (modifiers.ctrlKey || modifiers.metaKey) {
      set((state) => {
        const exists = state.selectedIds.includes(id);
        return {
          selectedIds: exists ? state.selectedIds.filter((x) => x !== id) : [...state.selectedIds, id],
          selectionAnchorId: id,
          bulkMode: true,
        };
      });
      return;
    }
    if (modifiers.shiftKey && (s.selectionAnchorId || s.selectedIds[0])) {
      const anchor = s.selectionAnchorId ?? s.selectedIds[0];
      const a = visibleIds.indexOf(anchor);
      const b = visibleIds.indexOf(id);
      if (a >= 0 && b >= 0) {
        const [start, end] = a < b ? [a, b] : [b, a];
        set({ selectedIds: visibleIds.slice(start, end + 1), bulkMode: true });
        return;
      }
    }
    if (s.bulkMode) {
      get().toggleSelected(id);
      return;
    }
    set({ selectedIds: [id], selectionAnchorId: id });
    if (s.drawerOpen && s.drawerItemId !== id) void loadDetailIntoDrawer(id, false);
  },

  selectSingle: (id) => {
    if (!id) {
      set({ selectedIds: [], selectionAnchorId: null });
      return;
    }
    set({ selectedIds: [id], selectionAnchorId: id });
    if (get().drawerOpen && get().drawerItemId !== id) void loadDetailIntoDrawer(id, false);
  },

  toggleSelected: (id) =>
    set((s) => {
      const exists = s.selectedIds.includes(id);
      const selectedIds = exists ? s.selectedIds.filter((x) => x !== id) : [...s.selectedIds, id];
      return { selectedIds, selectionAnchorId: exists ? s.selectionAnchorId : id, bulkMode: true };
    }),
  setSelectedIds: (ids) => set({ selectedIds: Array.from(new Set(ids)), bulkMode: true }),
  clearSelection: () => set({ selectedIds: [], selectionAnchorId: null }),
  setBulkMode: (bulkMode) => set((s) => ({ bulkMode, selectedIds: bulkMode ? s.selectedIds : [], selectionAnchorId: bulkMode ? s.selectionAnchorId : null })),

  setTypeGroupFilter: (typeGroup) => set((s) => ({ filters: { ...s.filters, typeGroup } })),
  setStatusFilter: (status) => set((s) => ({ filters: { ...s.filters, status } })),
  toggleTagFilter: (tag) =>
    set((s) => {
      const has = s.filters.tags.includes(tag);
      return { filters: { ...s.filters, tags: has ? s.filters.tags.filter((t) => t !== tag) : [...s.filters.tags, tag] } };
    }),
  clearFilters: () => set({ filters: { typeGroup: "all", status: "all", tags: [] } }),

  setIncludeCommand: (includeCommand) => {
    set({ includeCommand });
    const q = get().searchQuery;
    if (q.trim()) void get().runSearch(q);
  },
  setSearchScope: (searchScope) => {
    set({ searchScope });
    const q = get().searchQuery;
    if (q.trim()) void get().runSearch(q, searchScope);
  },
  setSearchQuery: (searchQuery) => set({ searchQuery }),

  runSearch: async (text, scopeOverride) => {
    const gw = getActiveGateway();
    const trimmed = text.trim();
    const scope = scopeOverride ?? get().searchScope;
    if (!trimmed) {
      get().exitSearch();
      return;
    }
    const reqId = ++searchSeq;
    const routeNow = get().route;
    const currentFolderId = routeNow.page === "library" ? routeNow.folderId : null;
    set({ searchScope: scope, searchQuery: trimmed });
    try {
      const res = await gw.searchItems(trimmed, { scope, currentFolderId, includeCommand: get().includeCommand });
      if (reqId !== searchSeq) return;
      set({
        searchActive: true,
        searchResultIds: res.items.map((i) => i.id),
        commandMatchIds: res.commandMatchIds,
      });
    } catch (err) {
      get().pushToast({ message: err instanceof Error ? err.message : "搜索失败，请稍后重试", tone: "danger" });
    }
  },

  exitSearch: () => {
    searchSeq++;
    set({ searchActive: false, searchQuery: "", searchResultIds: null, commandMatchIds: [] });
  },
  commitRecentSearch: (text) => {
    const t = text.trim();
    if (!t) return;
    set((s) => ({ recentSearches: [t, ...s.recentSearches.filter((x) => x !== t)].slice(0, 5) }));
  },
  clearRecentSearches: () => set({ recentSearches: [] }),

  openDrawer: async (itemId, options) => {
    const activeEl = typeof document !== "undefined" ? document.activeElement : null;
    if (options?.triggerElement) drawerTriggerEl = options.triggerElement;
    else if (activeEl instanceof HTMLElement && !activeEl.closest('aside[aria-label="产物详情"]')) drawerTriggerEl = activeEl;
    set({ drawerOpen: true, drawerItemId: itemId, expandedCommandItemId: options?.expandCommand ? itemId : null, revealedEnvKeys: [] });
    await loadDetailIntoDrawer(itemId, false, options?.expandCommand ? itemId : null);
  },
  closeDrawer: (options) => {
    drawerSeq++;
    const restoreFocus = options?.restoreFocus !== false;
    set({ drawerOpen: false, drawerDetail: null, drawerLoading: false, expandedCommandItemId: null, revealedEnvKeys: [] });
    const target = drawerTriggerEl;
    drawerTriggerEl = null;
    if (restoreFocus && typeof window !== "undefined") {
      window.setTimeout(() => {
        if (target && target.isConnected) target.focus();
        else document.getElementById("main-content")?.focus();
      }, 0);
    }
  },
  refreshDrawer: async () => {
    const id = get().drawerItemId;
    if (!id || !get().drawerOpen) return;
    await loadDetailIntoDrawer(id, true);
  },
  toggleCommandExpanded: (itemId) =>
    set((s) => ({
      expandedCommandItemId: s.expandedCommandItemId === itemId ? null : itemId,
    })),
  toggleEnvRevealed: (key) =>
    set((s) => ({
      revealedEnvKeys: s.revealedEnvKeys.includes(key) ? s.revealedEnvKeys.filter((k) => k !== key) : [...s.revealedEnvKeys, key],
    })),

  setRunPanelExpanded: (runPanelExpanded) => set({ runPanelExpanded }),
  toggleRunPanel: () => set((s) => ({ runPanelExpanded: !s.runPanelExpanded })),
  setRunPanelHeight: (height) => {
    const max = typeof window !== "undefined" ? Math.floor(window.innerHeight * 0.65) : 520;
    const clamped = Math.max(200, Math.min(max, Math.round(height)));
    set({ runPanelHeight: clamped, runPanelExpanded: true });
  },
  setActiveRun: (activeRunId) => set({ activeRunId }),
  focusRun: (runId) => {
    const exists = get().runs.some((r) => r.id === runId);
    if (!exists) return;
    set({ activeRunId: runId, runPanelExpanded: true });
  },

  launchItem: async (id, runModeOverride) => {
    try {
      const res = await getActiveGateway().launchItem(id, runModeOverride);
      if (res.kind === "started") {
        if (res.mode === "in_app") {
          set({ activeRunId: res.runId, runPanelExpanded: true });
        } else {
          set({ activeRunId: res.runId });
        }
        get().pushToast({ message: res.message, tone: "info" });
      } else if (res.kind === "already_running") {
        set({ activeRunId: res.runId, runPanelExpanded: true });
        get().pushToast({ message: res.message, tone: "warning" });
      } else {
        get().pushToast({ message: res.message, tone: "success" });
      }
      return res;
    } catch (err) {
      get().pushToast({
        message: err instanceof Error ? err.message : "启动失败，请稍后重试",
        tone: "danger",
        durationMs: 6000,
      });
      return null;
    }
  },
  stopRun: async (runId) => {
    try {
      await getActiveGateway().stopRun(runId);
      get().pushToast({ message: "已发送停止指令，任务已结束", tone: "info" });
    } catch (err) {
      get().pushToast({ message: err instanceof Error ? err.message : "停止任务失败", tone: "danger" });
    }
  },
  rerunRun: async (runId) => {
    try {
      const res = await getActiveGateway().rerunRun(runId);
      if (res.kind === "started" || res.kind === "already_running") {
        set({ activeRunId: res.runId, runPanelExpanded: true });
      }
      get().pushToast({ message: res.message, tone: res.kind === "already_running" ? "warning" : "info" });
    } catch (err) {
      get().pushToast({ message: err instanceof Error ? err.message : "重跑失败", tone: "danger" });
    }
  },

  openContextMenu: (menu) => set({ contextMenu: menu, searchActive: get().searchActive }),
  closeContextMenu: () => set({ contextMenu: null }),

  openModal: (input) => {
    const id = `modal-${++modalSeq}`;
    set((s) => {
      if (input.type === "settings") {
        const existing = s.modalStack.find((m) => m.type === "settings");
        if (existing) {
          const updated: ModalEntry = { ...input, id: existing.id, type: "settings" } as ModalEntry;
          return { modalStack: [...s.modalStack.filter((m) => m.id !== existing.id), updated] };
        }
      }
      return { modalStack: [...s.modalStack, { ...input, id } as ModalEntry] };
    });
    return id;
  },
  closeModal: (id) =>
    set((s) => {
      if (s.modalStack.length === 0) return s;
      if (!id) return { modalStack: s.modalStack.slice(0, -1) };
      return { modalStack: s.modalStack.filter((m) => m.id !== id) };
    }),
  closeTopModal: () => {
    if (get().modalStack.length === 0) return false;
    get().closeModal();
    return true;
  },
  openConfirm: (input) => get().openModal({ type: "confirm", ...input }),
  openSettings: (tab) => {
    get().closeContextMenu();
    get().openModal({ type: "settings", tab: tab ?? "general" });
  },
  openItemCreate: (kind, folderId, subtype) => {
    const s = get();
    const targetFolder = folderId !== undefined
      ? folderId
      : s.route.page === "library" && s.route.mode === "folder"
        ? s.route.folderId
        : null;
    get().closeContextMenu();
    get().openModal({ type: "item-edit", initialKind: kind, initialFolderId: targetFolder, initialSubtype: subtype });
  },
  openItemEdit: (itemId) => {
    get().closeContextMenu();
    get().openModal({ type: "item-edit", itemId });
  },

  pushToast: ({ message, tone = "info", persistent = false, durationMs, action, secondaryAction }) => {
    const id = `toast-${++toastSeq}`;
    set((s) => {
      const deduped = s.toasts.filter((t) => !(t.persistent && t.message === message));
      return {
        toasts: [...deduped.slice(-4), { id, message, tone, persistent, durationMs, action, secondaryAction, createdAt: Date.now() }],
      };
    });
    return id;
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  clearToasts: () => set({ toasts: [] }),

  undo: async () => {
    try {
      const ok = await getActiveGateway().undoLast();
      get().pushToast({
        message: ok ? "已撤销上一步操作" : "当前没有可撤销的操作",
        tone: ok ? "success" : "info",
      });
      void get().refreshDrawer();
    } catch (err) {
      get().pushToast({ message: err instanceof Error ? err.message : "撤销失败", tone: "danger" });
    }
  },

  trashItems: async (ids) => {
    if (ids.length === 0) return;
    try {
      const { count } = await getActiveGateway().trashItems(ids);
      if (count === 0) return;
      const s = get();
      set({ selectedIds: [], selectionAnchorId: null, bulkMode: false });
      if (s.drawerItemId && ids.includes(s.drawerItemId)) get().closeDrawer();
      get().pushToast({
        message: count === 1 ? "已移入回收站（原文件未受影响）" : `已将 ${count} 项记录移入回收站`,
        tone: "info",
        durationMs: 5000,
        action: { label: "撤销", kind: "undo" },
      });
    } catch (err) {
      get().pushToast({ message: err instanceof Error ? err.message : "移入回收站失败", tone: "danger" });
    }
  },

  trashFolder: async (folderId, parentId) => {
    try {
      const res = await getActiveGateway().trashFolder(folderId);
      const s = get();
      if (s.route.page === "library" && s.route.mode === "folder" && s.route.folderId === folderId) {
        get().navigate({ page: "library", mode: "folder", folderId: parentId ?? null });
      }
      get().pushToast({
        message: `已将目录移入回收站（共 ${res.count} 项记录，原文件未删除）`,
        tone: "info",
        durationMs: 5000,
        action: { label: "撤销", kind: "undo" },
      });
    } catch (err) {
      get().pushToast({ message: err instanceof Error ? err.message : "移入回收站失败", tone: "danger" });
    }
  },

  moveItems: async (ids, folderId) => {
    try {
      const res = await getActiveGateway().batchMoveItems(ids, folderId);
      set({ selectedIds: [], selectionAnchorId: null, bulkMode: false });
      get().pushToast({
        message: res.message,
        tone: res.count > 0 ? "success" : "info",
        durationMs: res.count > 0 ? 5000 : 3500,
        action: res.count > 0 ? { label: "撤销", kind: "undo" } : undefined,
      });
      void get().refreshDrawer();
      return res.count > 0;
    } catch (err) {
      get().pushToast({ message: err instanceof Error ? err.message : "移动失败，请检查目标目录", tone: "danger", persistent: true });
      return false;
    }
  },

  setPendingDropTarget: (pendingDropTarget) => set({ pendingDropTarget }),

  receiveFilesDropped: (payload) => {
    const paths = Array.from(new Set((payload.paths ?? []).map((p) => p.trim()).filter(Boolean)));
    if (paths.length === 0) return;
    const fieldHandler =
      fieldDropHandlers.get(payload.targetId) ||
      (get().pendingDropTarget ? fieldDropHandlers.get(get().pendingDropTarget!) : undefined);
    const isFieldTarget =
      payload.targetId === "relocate-drop-zone" ||
      payload.targetId === "item-file-drop-zone" ||
      Boolean(get().pendingDropTarget && payload.targetId === get().pendingDropTarget);
    if (isFieldTarget || fieldHandler) {
      set({ pendingDropTarget: null });
      if (fieldHandler) fieldHandler(paths[0]);
      else get().pushToast({ message: "该输入位置当前未在编辑中，已将文件转入预览导入", tone: "info" });
      if (fieldHandler) return;
    }
    const s = get();
    const folderId = payload.folderId || (s.route.page === "library" && s.route.mode === "folder" ? s.route.folderId : null);
    get().openModal({ type: "drop-import", paths, folderId, browserFallback: false });
  },

  receiveBrowserDrop: (fileNames, folderId) => {
    const paths = Array.from(new Set(fileNames.map((n) => `D:\\演示拖入目录\\${n}`)));
    if (paths.length === 0) return;
    get().openModal({ type: "drop-import", paths, folderId, browserFallback: true });
  },

  toggleFavorite: async (ids, favorite) => {
    try {
      const items = get().items;
      const allFav = ids.length > 0 && ids.every((id) => items.find((i) => i.id === id)?.favorite);
      const targetValue = favorite !== undefined ? favorite : !allFav;
      await getActiveGateway().setFavorite(ids, targetValue);
    } catch (err) {
      get().pushToast({ message: err instanceof Error ? err.message : "收藏状态更新失败", tone: "danger", persistent: true });
    }
  },
}));

async function loadDetailIntoDrawer(itemId: string, keepExpansions: boolean, forceExpandedId?: string | null) {
  const gw = getActiveGateway();
  const reqId = ++drawerSeq;
  const current = useWorkbenchStore.getState();
  const sameItem = current.drawerDetail?.id === itemId;
  useWorkbenchStore.setState((s) => ({
    drawerOpen: true,
    drawerItemId: itemId,
    drawerLoading: true,
    drawerDetail: sameItem ? s.drawerDetail : null,
    expandedCommandItemId:
      forceExpandedId !== undefined
        ? forceExpandedId
        : keepExpansions && sameItem
          ? s.expandedCommandItemId
          : null,
    revealedEnvKeys: keepExpansions && sameItem ? s.revealedEnvKeys : [],
  }));
  try {
    const detail = await gw.getItemDetail(itemId);
    if (reqId !== drawerSeq) return;
    const stillOpenFor = useWorkbenchStore.getState();
    if (!stillOpenFor.drawerOpen || stillOpenFor.drawerItemId !== itemId) return;
    useWorkbenchStore.setState((s) => ({
      drawerDetail: detail,
      drawerLoading: false,
      expandedCommandItemId: forceExpandedId !== undefined ? forceExpandedId : keepExpansions && sameItem ? s.expandedCommandItemId : null,
      revealedEnvKeys: keepExpansions && sameItem ? s.revealedEnvKeys : [],
    }));
  } catch (err) {
    if (reqId !== drawerSeq) return;
    useWorkbenchStore.setState({ drawerLoading: false });
    useWorkbenchStore.getState().pushToast({
      message: err instanceof Error ? err.message : "读取详情失败",
      tone: "danger",
    });
  }
}

export function bindGateway(gateway: WorkbenchGateway): () => void {
  activeGateway = gateway;
  firstSnapshotApplied = false;
  seenRunStatus.clear();
  const initial = gateway.getSnapshot();
  languageSynced = false;
  useWorkbenchStore.getState().applySnapshot(initial);
  useWorkbenchStore.setState({
    activeRunId: useWorkbenchStore.getState().activeRunId && initial.runs.some((r) => r.id === useWorkbenchStore.getState().activeRunId)
      ? useWorkbenchStore.getState().activeRunId
      : initial.runs.find((r) => r.status === "running")?.id ?? initial.runs[0]?.id ?? null,
    showSubfolders: loadPreferences().showSubfolders,
  });
  useWorkbenchStore.getState().setInitialLoading(true);
  const timer = window.setTimeout(() => {
    useWorkbenchStore.getState().setInitialLoading(false);
  }, 300);
  const unsubscribe = gateway.subscribe((snap) => useWorkbenchStore.getState().applySnapshot(snap));

  return () => {
    window.clearTimeout(timer);
    unsubscribe();
    if (activeGateway === gateway) activeGateway = null;
  };
}
