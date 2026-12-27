import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  NativeGateway,
  normalizeGatewayError,
  type NativeRuntimeAdapter,
  type WorkbenchBinding,
} from "./native-gateway";

type Handler = (data: unknown) => void;

class FakeRuntime implements NativeRuntimeAdapter {
  handlers = new Map<string, Set<Handler>>();

  onEvent(name: string, handler: Handler): () => void {
    const set = this.handlers.get(name) ?? new Set<Handler>();
    set.add(handler);
    this.handlers.set(name, set);
    return () => {
      set.delete(handler);
    };
  }

  emit(name: string, data: unknown): void {
    for (const handler of Array.from(this.handlers.get(name) ?? [])) {
      handler(data);
    }
  }

  count(name: string): number {
    return this.handlers.get(name)?.size ?? 0;
  }
}

interface FakeBinding {
  binding: WorkbenchBinding;
  calls: Record<string, ReturnType<typeof vi.fn>>;
  raw: Record<string, unknown>;
  setSnapshot: (patch: Record<string, unknown>) => void;
  setPreview: (targets: unknown[]) => void;
  setResult: (method: string, value: unknown) => void;
  reject: (method: string, error: unknown) => void;
  getOutput: ReturnType<typeof vi.fn>;
}

const BASE_SNAPSHOT = {
  folders: [
    {
      id: "folder-1",
      parentId: null,
      name: "项目目录",
      icon: "folder",
      iconColor: "#0B7268",
      linkedPath: "D:\\项目",
      sortOrder: 1,
      createdAt: 1000,
      updatedAt: 1000,
      deletedAt: null,
      deletionBatchId: null,
    },
  ],
  items: [
    {
      id: "item-1",
      numericId: 1,
      folderId: "folder-1",
      name: "示例脚本",
      kind: "file",
      subtype: "script_ps",
      filePath: "D:\\项目\\run.ps1",
      workDir: "D:\\项目",
      description: "说明",
      pageUrl: "http://127.0.0.1:5173",
      tags: ["脚本"],
      favorite: false,
      autoLaunch: false,
      autoDelaySec: 0,
      runMode: "in_app",
      icon: "terminal",
      iconColor: "#0B7268",
      exists: true,
      isRunning: false,
      source: "manual",
      sourceClientKey: "manual",
      lastLaunchedAt: null,
      launchCount: 0,
      createdAt: 1000,
      updatedAt: 1000,
      deletedAt: null,
      deletionBatchId: null,
      sortOrder: 0,
    },
  ],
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
    dataDir: "C:\\data",
    clientProjectDir: "D:\\演示项目",
    pythonPath: "",
    traeGlobalPath: "C:\\Users\\demo\\mcp.json",
    codexConfigPath: "C:\\Users\\demo\\config.toml",
    appExePath: "C:\\app\\AI产物工作台.exe",
  },
  clients: { "trae-global": "consistent", codex: "needs_sync", "trae-project": "unconfigured" },
  backups: [],
  canUndo: false,
};

function folderRaw(id = "folder-1", name = "项目目录"): Record<string, unknown> {
  return {
    id,
    parentId: null,
    name,
    icon: "folder",
    iconColor: "#0B7268",
    linkedPath: "",
    sortOrder: 1,
    createdAt: 1000,
    updatedAt: 1000,
    deletedAt: null,
    deletionBatchId: null,
  };
}

function itemRaw(): Record<string, unknown> {
  return { ...BASE_SNAPSHOT.items[0], name: "新名称" };
}

function createFakeBinding(): FakeBinding {
  const calls: Record<string, ReturnType<typeof vi.fn>> = {};
  const raw: Record<string, unknown> = { snapshot: BASE_SNAPSHOT, previews: { targets: [] } };
  const results: Record<string, unknown> = {
    CreateFolder: folderRaw(),
    UpdateFolder: folderRaw(),
    MoveFolder: undefined,
    ReorderFolder: undefined,
    TrashFolder: { batchId: "batch-f", count: 2 },
    CreateItem: { item: itemRaw(), outcome: "updated", message: "已更新" },
    UpdateItem: itemRaw(),
    BatchMoveItems: { count: 2, message: "已移动 2 项" },
    BatchSetTags: undefined,
    SetFavorite: undefined,
    SetRunMode: undefined,
    SetAutoLaunch: undefined,
    RelocateItem: undefined,
    TrashItems: { batchId: "batch-i", count: 1 },
    GetItemDetail: { ...itemRaw(), command: "echo 1", shell: "powershell", env: { A: "1" } },
    SearchItems: { items: [itemRaw()], commandMatchIds: ["item-1"] },
    LaunchItem: { kind: "started", runId: "run-1", mode: "external_window", message: "已启动" },
    RerunRun: { kind: "started", runId: "run-2", mode: "in_app", message: "" },
    StopRun: undefined,
    SendRunInput: undefined,
    OpenRunDirectory: "D:\\项目",
    GetRunHistory: [
      {
        id: "h1",
        itemId: "item-1",
        itemName: "示例脚本",
        mode: "in_app",
        startedAt: 100,
        durationMs: 500,
        exitCode: 0,
        status: "exited",
        sessionId: "run-1",
        availableInPanel: true,
      },
    ],
    RestoreTrashEntries: {
      restoredCount: 1,
      messages: ["已恢复 1 项"],
      renamed: [{ from: "A", to: "A（2）" }],
      movedToRoot: ["folder-x"],
    },
    PurgeTrashEntries: undefined,
    ClearTrash: undefined,
    ClearActivity: undefined,
    UpdateSettings: undefined,
    RegenerateToken: undefined,
    GetTokenForDisplay: "wbk_test_token",
    TestMcpConnection: { ok: true, message: "连接正常" },
    ApplyClientConfig: undefined,
    GetClientConfigText: "完整配置文本",
    TestClientConnection: { ok: false, message: "需要同步" },
    BackupNow: { id: "b1", name: "备份-1", time: 1000, sizeLabel: "约 1 兆" },
    RestoreBackup: { message: "已恢复", safetyBackupName: "workbench-pre-restore-1.db" },
    DeleteBackup: undefined,
    OpenBackupsDirectory: undefined,
    ChangeDataDirectory: undefined,
    ExportData: { app: "ai-artifact-workbench", version: 1, exportedAt: 1000, folders: [], items: [] },
    PreviewImport: { addFolders: 1, addItems: 2, updateItems: 3, skipped: 0, totalFolders: 2, totalItems: 5 },
    ImportData: {
      addFolders: 1,
      addItems: 2,
      updateItems: 3,
      skipped: 0,
      totalFolders: 2,
      totalItems: 5,
      message: "已导入",
    },
    UndoLast: true,
    FindFreePort: 17999,
    OpenItemLocation: undefined,
    OpenItemProperties: undefined,
    OpenItemExternal: undefined,
    OpenItemPage: undefined,
    OpenFolderLinked: undefined,
    OpenDirectory: undefined,
    OpenDataDirectory: undefined,
    ExtractAppIcon: "data:image/png;base64,AAAA",
    SaveExportFile: { saved: true, path: "C:\\out\\data.json" },
    ClearFinishedRuns: undefined,
  };
  const overrides: Record<string, unknown> = {};
  const rejections: Record<string, unknown> = {};

  const getOutput = vi.fn(async (runId: string) => {
    if (overrides.GetRunOutput) return overrides.GetRunOutput;
    return { runId, seq: 0, lines: [], reset: false };
  });

  const getFn = (name: string): ReturnType<typeof vi.fn> => {
    if (calls[name]) return calls[name];
    let fn: ReturnType<typeof vi.fn>;
    if (name === "GetSnapshot") {
      fn = vi.fn(async () => raw.snapshot);
    } else if (name === "GetClientConfigPreviews") {
      fn = vi.fn(async () => raw.previews);
    } else if (name === "GetRunOutput") {
      fn = getOutput;
    } else {
      fn = vi.fn(async (...args: unknown[]) => {
        if (rejections[name] !== undefined) throw rejections[name];
        if (name in overrides) {
          const value = overrides[name];
          return typeof value === "function" ? (value as (...a: unknown[]) => unknown)(...args) : value;
        }
        return results[name];
      });
    }
    calls[name] = fn;
    return fn;
  };

  const binding = new Proxy(
    {},
    {
      get(_target, prop: string) {
        return getFn(prop);
      },
    },
  ) as unknown as WorkbenchBinding;

  return {
    binding,
    calls,
    raw,
    getOutput,
    setSnapshot(patch) {
      raw.snapshot = { ...(raw.snapshot as Record<string, unknown>), ...patch };
    },
    setPreview(targets) {
      raw.previews = { targets };
    },
    setResult(method, value) {
      overrides[method] = value;
    },
    reject(method, error) {
      rejections[method] = error;
    },
  };
}

function wait(ms = 20): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeGateway() {
  const fake = createFakeBinding();
  const runtime = new FakeRuntime();
  const gw = new NativeGateway({ binding: fake.binding, runtime });
  return { gw, fake, runtime };
}

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("NativeGateway 初始化与快照同步", () => {
  it("构造时为引导快照，initialize 后加载真实快照与预览缓存并只刷新一次", async () => {
    const { gw, fake, runtime } = makeGateway();
    fake.setPreview([
      {
        targetId: "trae-global",
        method: "http",
        masked: "需替换<mcpServers>{}</mcpServers>",
        revealed: "需替换<mcpServers>{\"token\":\"wbk_test\"}</mcpServers>",
      },
      { targetId: "trae-global", method: "stdio", masked: "标准输入输出配置", revealed: "标准输入输出完整配置" },
    ]);

    const boot = gw.getSnapshot();
    expect(boot.previewLoading).toBe(true);
    expect(boot.folders).toEqual([]);
    expect(boot.items).toEqual([]);
    expect(boot.capabilities).toEqual({
      desktopShell: true,
      nativeFileDrop: true,
      nativeDialogs: true,
      trayEnabled: true,
      businessBackend: true,
    });
    expect(boot.settings.mcpPort).toBe(17865);
    expect(gw.getClientConfigPreview("trae-global", "http")).toBe("");

    const listener = vi.fn();
    const off = gw.subscribe(listener);
    await gw.initialize();

    expect(fake.calls.GetSnapshot ?? vi.fn()).toHaveBeenCalledTimes(1);
    const snapshot = gw.getSnapshot();
    expect(snapshot.previewLoading).toBe(false);
    expect(snapshot.portConflictPreview).toBe(false);
    expect(snapshot.folders).toHaveLength(1);
    expect(snapshot.folders[0].name).toBe("项目目录");
    expect(snapshot.items).toHaveLength(1);
    expect(snapshot.items[0].name).toBe("示例脚本");
    expect(snapshot.items[0].pageUrl).toBe("http://127.0.0.1:5173");
    expect(snapshot.items[0].tags).toEqual(["脚本"]);
    expect(snapshot.items[0].exists).toBe(true);
    expect(snapshot.settings.pythonPath).toBe("");
    expect(snapshot.settings.traeGlobalPath).toBe("C:\\Users\\demo\\mcp.json");
    expect(snapshot.settings.codexConfigPath).toBe("C:\\Users\\demo\\config.toml");
    expect(snapshot.settings.appExePath).toBe("C:\\app\\AI产物工作台.exe");
    expect(snapshot.clients).toEqual({
      "trae-global": "consistent",
      codex: "needs_sync",
      "trae-project": "unconfigured",
    });
    expect(snapshot.capabilities.businessBackend).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    expect(gw.getClientConfigPreview("trae-global", "http")).toContain("需替换");
    expect(gw.getClientConfigPreview("trae-global", "http")).not.toContain("wbk_test");
    expect(gw.getClientConfigPreview("trae-global", "http", true)).toContain("wbk_test");
    expect(gw.getClientConfigPreview("trae-global", "stdio")).toBe("标准输入输出配置");

    expect(runtime.count("workbench:changed")).toBe(1);
    expect(runtime.count("workbench:run-status")).toBe(1);
    expect(runtime.count("workbench:run-output")).toBe(1);

    // 重复 initialize 不重复拉取。
    await gw.initialize();
    expect(fake.calls.GetSnapshot).toHaveBeenCalledTimes(1);

    off();
    gw.dispose();
    expect(runtime.count("workbench:changed")).toBe(0);
    expect(runtime.count("workbench:run-status")).toBe(0);
    expect(runtime.count("workbench:run-output")).toBe(0);
  });

  it("workbench:changed 与 workbench:run-status 的短时间连续事件合并为一次快照刷新", async () => {
    const { gw, fake, runtime } = makeGateway();
    await gw.initialize();
    const baseCalls = fake.calls.GetSnapshot.mock.calls.length;

    runtime.emit("workbench:changed", { reason: "one" });
    runtime.emit("workbench:changed", { reason: "two" });
    runtime.emit("workbench:changed", { reason: "three" });
    await wait(70);
    expect(fake.calls.GetSnapshot.mock.calls.length).toBe(baseCalls + 1);

    runtime.emit("workbench:run-status", { runId: "r1", status: "exited" });
    runtime.emit("workbench:run-status", { runId: "r1", status: "exited" });
    await wait(60);
    expect(fake.calls.GetSnapshot.mock.calls.length).toBe(baseCalls + 2);

    gw.dispose();
  });

  it("initialize 失败时安全降级为加载完成且不抛出", async () => {
    const badBinding = new Proxy(
      {},
      {
        get(_target, prop: string) {
          if (prop === "GetSnapshot") return vi.fn(async () => Promise.reject(new Error("rpc failed")));
          if (prop === "GetClientConfigPreviews") return vi.fn(async () => ({ targets: [] }));
          return vi.fn(async () => undefined);
        },
      },
    ) as unknown as WorkbenchBinding;
    const runtime = new FakeRuntime();
    const gw = new NativeGateway({ binding: badBinding, runtime });
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await gw.initialize();
    expect(gw.getSnapshot().previewLoading).toBe(false);
    expect(gw.getSnapshot().capabilities.businessBackend).toBe(true);
    consoleSpy.mockRestore();
    gw.dispose();
  });
});

describe("NativeGateway 方法委托与参数归一化", () => {
  it("更新产物时把 folderId 清空转为 clearFolder 并剥离模拟字段", async () => {
    const { gw, fake } = makeGateway();
    await gw.initialize();
    const before = fake.calls.GetSnapshot.mock.calls.length;

    const updated = await gw.updateItem("item-1", {
      name: "新名称",
      folderId: null,
      pageUrl: "http://127.0.0.1:5173",
      simulationProfile: "quick-success",
    } as never);
    expect(fake.calls.UpdateItem).toHaveBeenCalledWith("item-1", { name: "新名称", pageUrl: "http://127.0.0.1:5173", clearFolder: true });
    expect(updated.name).toBe("新名称");
    expect(fake.calls.GetSnapshot.mock.calls.length).toBe(before + 1);

    await gw.updateItem("item-1", { folderId: "" });
    expect(fake.calls.UpdateItem).toHaveBeenLastCalledWith("item-1", { clearFolder: true });

    await gw.updateItem("item-1", { folderId: "folder-1", launchArguments: "--flag" });
    expect(fake.calls.UpdateItem).toHaveBeenLastCalledWith("item-1", {
      folderId: "folder-1",
      launchArguments: "--flag",
    });
    gw.dispose();
  });

  it("更新设置仅透传真实后端支持的字段", async () => {
    const { gw, fake } = makeGateway();
    await gw.initialize();

    await gw.updateSettings({
      mcpEnabled: false,
      mcpPort: 17900,
      autoBackup: false,
      openAtLogin: true,
      promptExtra: "约定",
      clientProjectDir: "D:\\项目",
      pythonPath: "C:\\Python\\python.exe",
      promptSaved: "旧字段",
      mcpHost: "0.0.0.0",
      traeGlobalPath: "C:\\ignored",
      dataDir: "C:\\ignored",
    });
    expect(fake.calls.UpdateSettings).toHaveBeenCalledWith({
      mcpEnabled: false,
      mcpPort: 17900,
      autoBackup: false,
      openAtLogin: true,
      promptExtra: "约定",
      clientProjectDir: "D:\\项目",
      pythonPath: "C:\\Python\\python.exe",
    });
    gw.dispose();
  });

  it("目录、条目、运行、回收站与数据方法按真实绑定签名委托并刷新快照", async () => {
    const { gw, fake } = makeGateway();
    await gw.initialize();

    const folder = await gw.createFolder({ name: "新目录", parentId: null, icon: "folder", iconColor: "#123456" });
    expect(fake.calls.CreateFolder).toHaveBeenCalledWith({
      name: "新目录",
      parentId: null,
      linkedPath: undefined,
      icon: "folder",
      iconColor: "#123456",
    });
    expect(folder.id).toBe("folder-1");

    await gw.updateFolder("folder-1", { name: "改名", parentId: null, linkedPath: "" });
    expect(fake.calls.UpdateFolder).toHaveBeenCalledWith("folder-1", {
      name: "改名",
      parentId: null,
      linkedPath: "",
    });

    await gw.moveFolder("folder-1", null);
    expect(fake.calls.MoveFolder).toHaveBeenCalledWith("folder-1", null, null);
    await gw.moveFolder("folder-1", "folder-2", 3);
    expect(fake.calls.MoveFolder).toHaveBeenLastCalledWith("folder-1", "folder-2", 3);

    await gw.reorderFolder("folder-1", "up");
    expect(fake.calls.ReorderFolder).toHaveBeenCalledWith("folder-1", "up");
    expect(await gw.trashFolder("folder-1")).toEqual({ batchId: "batch-f", count: 2 });

    const created = await gw.createItem(
      { name: "脚本", kind: "file", subtype: "script_ps", filePath: "D:\\a.ps1", simulationProfile: "x" } as never,
      { moveToFolder: true },
    );
    expect(fake.calls.CreateItem).toHaveBeenCalledWith(
      { name: "脚本", kind: "file", subtype: "script_ps", filePath: "D:\\a.ps1" },
      true,
    );
    expect(created).toMatchObject({ outcome: "updated", message: "已更新" });

    await gw.batchMoveItems(["item-1"], null);
    expect(fake.calls.BatchMoveItems).toHaveBeenCalledWith(["item-1"], null);
    expect(await gw.batchMoveItems(["item-1"], null)).toEqual({ count: 2, message: "已移动 2 项" });
    await gw.batchSetTags(["item-1"], ["标签"], "add");
    expect(fake.calls.BatchSetTags).toHaveBeenCalledWith(["item-1"], ["标签"], "add");
    await gw.setFavorite(["item-1"], true);
    expect(fake.calls.SetFavorite).toHaveBeenCalledWith(["item-1"], true);
    await gw.setRunMode("item-1", "external_window");
    expect(fake.calls.SetRunMode).toHaveBeenCalledWith("item-1", "external_window");
    await gw.setAutoLaunch("item-1", true, 8);
    expect(fake.calls.SetAutoLaunch).toHaveBeenCalledWith("item-1", true, 8);
    await gw.setAutoLaunch("item-1", false);
    expect(fake.calls.SetAutoLaunch).toHaveBeenLastCalledWith("item-1", false, null);
    await gw.relocateItem("item-1", "D:\\new.ps1");
    expect(fake.calls.RelocateItem).toHaveBeenCalledWith("item-1", "D:\\new.ps1");
    expect(await gw.trashItems(["item-1"])).toEqual({ batchId: "batch-i", count: 1 });

    const detail = await gw.getItemDetail("item-1");
    expect(detail.command).toBe("echo 1");
    expect(detail.shell).toBe("powershell");
    expect(detail.env).toEqual({ A: "1" });
    const searched = await gw.searchItems("脚本", {
      scope: "all",
      currentFolderId: null,
      includeCommand: true,
    });
    expect(fake.calls.SearchItems).toHaveBeenCalledWith("脚本", {
      scope: "all",
      currentFolderId: null,
      includeCommand: true,
    });
    expect(searched.items).toHaveLength(1);
    expect(searched.commandMatchIds).toEqual(["item-1"]);

    await gw.launchItem("item-1", "external_window");
    expect(fake.calls.LaunchItem).toHaveBeenCalledWith("item-1", "external_window");
    expect(await gw.launchItem("item-1")).toEqual({
      kind: "started",
      runId: "run-1",
      mode: "external_window",
      message: "已启动",
    });
    await gw.stopRun("run-1");
    expect(fake.calls.StopRun).toHaveBeenCalledWith("run-1");
    expect((await gw.rerunRun("run-1")).kind).toBe("started");
    await gw.sendRunInput("run-1", "y\n");
    expect(fake.calls.SendRunInput).toHaveBeenCalledWith("run-1", "y\n");
    expect(await gw.openRunDirectory("run-1")).toBe("D:\\项目");
    const history = await gw.getRunHistory("item-1");
    expect(fake.calls.GetRunHistory).toHaveBeenCalledWith("item-1");
    expect(history).toEqual([
      {
        id: "h1",
        itemId: "item-1",
        itemName: "示例脚本",
        mode: "in_app",
        startedAt: 100,
        durationMs: 500,
        exitCode: 0,
        status: "exited",
        sessionId: "run-1",
        availableInPanel: true,
      },
    ]);

    const restored = await gw.restoreTrashEntries(["item-1"]);
    expect(fake.calls.RestoreTrashEntries).toHaveBeenCalledWith(["item-1"]);
    expect(restored).toEqual({
      restoredCount: 1,
      messages: ["已恢复 1 项"],
      renamed: [{ from: "A", to: "A（2）" }],
      movedToRoot: ["folder-x"],
    });
    await gw.purgeTrashEntries(["item-1"]);
    expect(fake.calls.PurgeTrashEntries).toHaveBeenCalledWith(["item-1"]);
    await gw.clearTrash();
    expect(fake.calls.ClearTrash).toHaveBeenCalled();
    await gw.clearActivity();
    expect(fake.calls.ClearActivity).toHaveBeenCalled();

    expect(await gw.getTokenForDisplay()).toBe("wbk_test_token");
    await gw.regenerateToken();
    expect(fake.calls.RegenerateToken).toHaveBeenCalled();
    expect(await gw.testMcpConnection()).toEqual({ ok: true, message: "连接正常" });
    await gw.applyClientConfig("trae-global");
    expect(fake.calls.ApplyClientConfig).toHaveBeenCalledWith("trae-global");
    expect(await gw.testClientConnection("codex")).toEqual({ ok: false, message: "需要同步" });

    expect(await gw.backupNow()).toEqual({ id: "b1", name: "备份-1", time: 1000, sizeLabel: "约 1 兆", kind: "backup" });
    expect(await gw.restoreBackup("workbench-1.db")).toEqual({
      message: "已恢复",
      safetyBackupName: "workbench-pre-restore-1.db",
    });
    expect(fake.calls.RestoreBackup).toHaveBeenCalledWith("workbench-1.db");
    await gw.deleteBackup("workbench-1.db");
    expect(fake.calls.DeleteBackup).toHaveBeenCalledWith("workbench-1.db");
    await gw.openBackupsDirectory();
    expect(fake.calls.OpenBackupsDirectory).toHaveBeenCalled();
    await gw.changeDataDirectory("D:\\新数据");
    expect(fake.calls.ChangeDataDirectory).toHaveBeenCalledWith("D:\\新数据");

    expect(await gw.undoLast()).toBe(true);
    expect(fake.calls.UndoLast).toHaveBeenCalled();
    gw.dispose();
  });

  it("导入导出映射保持结构并刷新快照", async () => {
    const { gw, fake } = makeGateway();
    await gw.initialize();

    const exported = await gw.exportData(true);
    expect(fake.calls.ExportData).toHaveBeenCalledWith(true);
    expect(exported.app).toBe("ai-artifact-workbench");
    expect(exported.version).toBe(1);
    expect(exported.exportedAt).toBe(1000);

    expect(await gw.previewImport({ any: true })).toEqual({
      addFolders: 1,
      addItems: 2,
      updateItems: 3,
      skipped: 0,
      totalFolders: 2,
      totalItems: 5,
    });
    expect(fake.calls.PreviewImport).toHaveBeenCalledWith({ any: true });

    const imported = await gw.importData({ any: true }, "replace");
    expect(fake.calls.ImportData).toHaveBeenCalledWith({ any: true }, "replace");
    expect(imported.message).toBe("已导入");
    expect(imported.addItems).toBe(2);
    gw.dispose();
  });

  it("额外界面能力委托正确且不触发快照刷新，预览场景在真实网关下为空操作", async () => {
    const { gw, fake } = makeGateway();
    await gw.initialize();
    const baseCalls = fake.calls.GetSnapshot.mock.calls.length;

    expect(await gw.findFreePort()).toBe(17999);
    await gw.openItemLocation("item-1");
    await gw.openItemProperties("item-1");
    await gw.openItemExternal("item-1");
    await gw.openItemPage("item-1");
    await gw.openFolderLinked("folder-1");
    await gw.openDirectory("D:\\目录");
    await gw.openDataDirectory();
    expect(await gw.extractAppIcon("C:\\a.exe")).toBe("data:image/png;base64,AAAA");
    expect(await gw.saveExportFile("data.json", "content")).toEqual({ saved: true, path: "C:\\out\\data.json" });

    expect(fake.calls.OpenItemLocation).toHaveBeenCalledWith("item-1");
    expect(fake.calls.OpenItemProperties).toHaveBeenCalledWith("item-1");
    expect(fake.calls.OpenItemExternal).toHaveBeenCalledWith("item-1");
    expect(fake.calls.OpenItemPage).toHaveBeenCalledWith("item-1");
    expect(fake.calls.OpenFolderLinked).toHaveBeenCalledWith("folder-1");
    expect(fake.calls.OpenDirectory).toHaveBeenCalledWith("D:\\目录");
    expect(fake.calls.OpenDataDirectory).toHaveBeenCalledWith();
    expect(fake.calls.ExtractAppIcon).toHaveBeenCalledWith("C:\\a.exe");
    expect(fake.calls.SaveExportFile).toHaveBeenCalledWith("data.json", "content");
    expect(fake.calls.GetSnapshot.mock.calls.length).toBe(baseCalls);

    const bindingKeysBefore = Object.keys(fake.calls).sort();
    await gw.previewScenario.resetDemoData();
    await gw.previewScenario.simulateFailureDemo();
    await gw.previewScenario.setLoadingPreview(false);
    await gw.previewScenario.setPortConflictPreview(false);
    await gw.previewScenario.loadStressItems(10);
    expect(Object.keys(fake.calls).sort()).toEqual(bindingKeysBefore);
    expect(fake.calls.GetSnapshot.mock.calls.length).toBe(baseCalls);
    gw.dispose();
  });

  it("复制配置原文会读取完整口令文本并更新预览缓存", async () => {
    const { gw, fake } = makeGateway();
    fake.setPreview([
      { targetId: "trae-global", method: "http", masked: "脱敏文本", revealed: "旧口令文本" },
    ]);
    fake.setResult("GetClientConfigText", "完整口令 wbk_real");
    await gw.initialize();

    expect(gw.getClientConfigPreview("trae-global", "http")).toBe("脱敏文本");
    expect(await gw.copyClientConfigPreview("trae-global", "http")).toBe("完整口令 wbk_real");
    expect(fake.calls.GetClientConfigText).toHaveBeenCalledWith("trae-global", "http");
    expect(gw.getClientConfigPreview("trae-global", "http")).toBe("脱敏文本");
    expect(gw.getClientConfigPreview("trae-global", "http", true)).toBe("完整口令 wbk_real");
    gw.dispose();
  });
});

describe("NativeGateway 错误归一化", () => {
  it("提取中文消息并剥离英文前缀与堆栈，未知英文给出中文兜底", () => {
    expect(
      normalizeGatewayError(
        new Error("rpc error: code = Unknown desc = 目录名称不能为空\n\tat main.handler\n\tgoroutine 12 [running]:"),
      ),
    ).toBe("目录名称不能为空");
    expect(
      normalizeGatewayError(new Error("Error: failed to invoke method UpdateItem: 端口 17865 已被其他程序占用    at C:/x.ts:1")),
    ).toBe("端口 17865 已被其他程序占用");
    expect(normalizeGatewayError("failed to invoke method CreateFolder: 保存失败")).toBe("保存失败");
    expect(normalizeGatewayError({ cause: new Error("迁移数据目录失败") })).toBe("迁移数据目录失败");
    expect(normalizeGatewayError(new Error("something went wrong"))).toBe("操作失败，请稍后重试。");
    expect(normalizeGatewayError(null, "自定义兜底")).toBe("自定义兜底");
  });

  it("绑定抛出的错误在网关层转换为纯中文错误", async () => {
    const { gw, fake } = makeGateway();
    await gw.initialize();
    fake.reject("CreateFolder", new Error("rpc error: code = Unknown desc = 目录名称不能为空\n\tat main.CreateFolder"));
    await expect(gw.createFolder({ name: "", parentId: null })).rejects.toThrow("目录名称不能为空");
    try {
      await gw.createFolder({ name: "", parentId: null });
      throw new Error("应当抛出错误");
    } catch (err) {
      const message = (err as Error).message;
      expect(message).toBe("目录名称不能为空");
      expect(message).not.toMatch(/rpc|Unknown|main\./i);
    }

    fake.reject("FindFreePort", new Error("network failure"));
    await expect(gw.findFreePort()).rejects.toThrow("探测空闲端口失败，请稍后重试。");
    gw.dispose();
  });
});

describe("NativeGateway 运行输出状态机", () => {
  it("订阅后先挂事件再对齐快照，按序号接收、忽略过期、断层重拉、支持重置与 2000 行上限", async () => {
    const { gw, fake, runtime } = makeGateway();
    fake.setResult("GetRunOutput", { runId: "run-1", seq: 0, lines: ["第一行"], reset: false });
    await gw.initialize();

    const cb = vi.fn();
    const off = gw.onRunOutput("run-1", cb);
    expect(cb).toHaveBeenLastCalledWith([]);
    await wait(15);
    expect(fake.getOutput).toHaveBeenCalledWith("run-1");
    expect(cb).toHaveBeenLastCalledWith(["第一行"]);

    // 事件先挂载完成后再连续追加。
    runtime.emit("workbench:run-output", { runId: "run-1", seq: 1, lines: ["第一行", "第二行"], reset: false });
    runtime.emit("workbench:run-output", { runId: "run-1", seq: 2, lines: ["第一行", "第二行", "第三行"], reset: false });
    await wait(15);
    expect(cb).toHaveBeenLastCalledWith(["第一行", "第二行", "第三行"]);

    // 过期序号忽略。
    const callsBeforeStale = cb.mock.calls.length;
    runtime.emit("workbench:run-output", { runId: "run-1", seq: 1, lines: ["旧数据"], reset: false });
    await wait(15);
    expect(cb).toHaveBeenLastCalledWith(["第一行", "第二行", "第三行"]);
    expect(cb.mock.calls.length).toBe(callsBeforeStale);

    // 断层触发重新拉取全量快照。
    fake.setResult("GetRunOutput", {
      runId: "run-1",
      seq: 4,
      lines: ["第一行", "第二行", "第三行", "第四行", "第五行"],
      reset: false,
    });
    const fetchBeforeGap = fake.getOutput.mock.calls.length;
    runtime.emit("workbench:run-output", { runId: "run-1", seq: 4, lines: ["断层数据"], reset: false });
    await wait(20);
    expect(fake.getOutput.mock.calls.length).toBe(fetchBeforeGap + 1);
    expect(cb).toHaveBeenLastCalledWith(["第一行", "第二行", "第三行", "第四行", "第五行"]);

    // 重置事件清空缓冲。
    runtime.emit("workbench:run-output", { runId: "run-1", seq: 5, lines: [], reset: true });
    await wait(15);
    expect(cb).toHaveBeenLastCalledWith([]);

    // 超过 2000 行时保留末尾 2000 行。
    const many = Array.from({ length: 2500 }, (_, i) => `行-${i + 1}`);
    runtime.emit("workbench:run-output", { runId: "run-1", seq: 6, lines: many, reset: false });
    await wait(15);
    const latest = cb.mock.calls[cb.mock.calls.length - 1][0] as string[];
    expect(latest).toHaveLength(2000);
    expect(latest[0]).toBe("行-501");
    expect(latest[1999]).toBe("行-2500");

    // 本地清屏同步清空回调并通知后端。
    gw.clearRunOutput("run-1");
    expect(cb).toHaveBeenLastCalledWith([]);
    expect(fake.calls.ClearRunOutput).toHaveBeenCalledWith("run-1");

    // 取消订阅后不再接收事件且释放状态。
    off();
    runtime.emit("workbench:run-output", { runId: "run-1", seq: 7, lines: ["不应出现"], reset: false });
    await wait(15);
    expect(cb).toHaveBeenLastCalledWith([]);

    // 其他运行的事件不影响已释放状态，且不会触发意外异常。
    runtime.emit("workbench:run-output", { runId: "run-unknown", seq: 1, lines: ["x"], reset: false });
    gw.dispose();
  });

  it("订阅早于 initialize 时会在绑定就绪后自动拉取一次快照", async () => {
    const fake = createFakeBinding();
    const runtime = new FakeRuntime();
    fake.setResult("GetRunOutput", { runId: "run-9", seq: 3, lines: ["启动前缓冲"], reset: false });
    const gw = new NativeGateway({ binding: fake.binding, runtime });
    const cb = vi.fn();
    const off = gw.onRunOutput("run-9", cb);
    expect(cb).toHaveBeenLastCalledWith([]);

    await gw.initialize();
    await wait(20);
    expect(fake.getOutput).toHaveBeenCalledWith("run-9");
    expect(cb).toHaveBeenLastCalledWith(["启动前缓冲"]);
    off();
    gw.dispose();
  });

  it("冷启动先到的新事件不会被随后返回的旧快照覆盖", async () => {
    const { gw, fake, runtime } = makeGateway();
    let resolveFetch: (value: unknown) => void = () => undefined;
    fake.getOutput.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );
    await gw.initialize();
    const cb = vi.fn();
    const off = gw.onRunOutput("run-2", cb);
    // 在初始快照返回前先收到序号为 2 的事件。
    runtime.emit("workbench:run-output", { runId: "run-2", seq: 2, lines: ["事件新行"], reset: false });
    await wait(10);
    expect(cb).toHaveBeenLastCalledWith(["事件新行"]);
    // 随后旧快照 seq=0 返回，应被忽略。
    resolveFetch({ runId: "run-2", seq: 0, lines: ["旧行"], reset: false });
    await wait(15);
    expect(cb).toHaveBeenLastCalledWith(["事件新行"]);
    off();
    gw.dispose();
  });
});
