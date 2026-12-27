import { afterEach, describe, expect, it, vi } from "vitest";
import { createMockGateway } from "./mock-gateway";
import type { ItemSummary } from "../types/domain";

function hasCommandField(summary: ItemSummary): boolean {
  return "command" in summary || "env" in summary || "launchArguments" in summary;
}

describe("MockGateway 业务规则", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("列表快照不含命令、环境变量或启动参数，详情按需读取", async () => {
    const gw = createMockGateway();
    const snap = gw.getSnapshot();
    expect(snap.items.length).toBeGreaterThanOrEqual(30);
    expect(snap.items.some(hasCommandField)).toBe(false);
    const detail = await gw.getItemDetail("item-101");
    expect(detail.command).toContain("5173");
    expect(detail.env.API_TOKEN).toBeTruthy();
    await gw.dispose();
  });

  it("默认搜索不搜命令，开启包含命令内容后返回命中编号且摘要无命令", async () => {
    const gw = createMockGateway();
    const without = await gw.searchItems("npm run dev", { scope: "all", currentFolderId: null, includeCommand: false });
    expect(without.items).toHaveLength(0);
    const withCmd = await gw.searchItems("npm run dev", { scope: "all", currentFolderId: null, includeCommand: true });
    expect(withCmd.items.some((i) => i.id === "item-101")).toBe(true);
    expect(withCmd.commandMatchIds).toContain("item-101");
    expect(withCmd.items.some(hasCommandField)).toBe(false);
    await gw.dispose();
  });

  it("路径幂等命中更新原记录，跨目录默认不重复新建", async () => {
    const gw = createMockGateway();
    const before = gw.getSnapshot().items.length;
    const res1 = await gw.createItem({ name: "日志查看工具副本", kind: "file", filePath: "d:\\工具\\日志查看器\\日志查看.exe", folderId: "folder-office" });
    expect(res1.outcome).toBe("updated");
    expect(gw.getSnapshot().items.length).toBe(before);
    const updated = gw.getSnapshot().items.find((i) => i.id === res1.item.id)!;
    expect(updated.folderId).toBe("folder-local");
    const res2 = await gw.createItem({ name: "日志查看工具副本", kind: "file", filePath: "D:\\工具\\日志查看器\\日志查看.exe", folderId: "folder-office" }, { moveToFolder: true });
    expect(gw.getSnapshot().items.find((i) => i.id === res2.item.id)!.folderId).toBe("folder-office");
    await gw.dispose();
  });

  it("页面地址支持创建规范化、更新清空、导入导出保留与打开校验", async () => {
    const gw = createMockGateway();
    const created = await gw.createItem({ name: "页面服务", kind: "command", command: "npm run dev", pageUrl: "127.0.0.1:5173" });
    expect(created.item.pageUrl).toBe("http://127.0.0.1:5173");
    expect((await gw.getItemDetail(created.item.id)).pageUrl).toBe("http://127.0.0.1:5173");
    await expect(gw.openItemPage(created.item.id)).resolves.toBeUndefined();
    await expect(
      gw.createItem({ name: "非法页面", kind: "command", command: "echo bad", pageUrl: "ftp://example.com/a" }),
    ).rejects.toThrow("仅支持普通网页链接");

    const updated = await gw.updateItem(created.item.id, { pageUrl: "https://example.com/app?tab=1" });
    expect(updated.pageUrl).toBe("https://example.com/app?tab=1");
    await expect(gw.updateItem(created.item.id, { pageUrl: "javascript:alert(1)" })).rejects.toThrow("页面地址");
    expect((await gw.getItemDetail(created.item.id)).pageUrl).toBe("https://example.com/app?tab=1");

    const exported = await gw.exportData(false);
    expect(exported.items.find((i) => i.id === created.item.id)?.pageUrl).toBe("https://example.com/app?tab=1");
    const parsed = JSON.parse(JSON.stringify(exported)) as { folders: unknown[]; items: Array<Record<string, unknown>> };
    parsed.items.push({
      id: "imp-page-1",
      name: "导入页面服务",
      kind: "command",
      subtype: "command",
      command: "echo web",
      pageUrl: "127.0.0.1:4173",
      folderId: null,
    });
    await gw.importData(parsed, "merge");
    const imported = gw.getSnapshot().items.find((i) => i.id === "imp-page-1");
    expect(imported?.pageUrl).toBe("http://127.0.0.1:4173");

    await gw.updateItem(created.item.id, { pageUrl: "" });
    await expect(gw.openItemPage(created.item.id)).rejects.toThrow("尚未配置页面地址");
    await expect(gw.openItemPage("missing")).rejects.toThrow("未找到该产物记录");
    await gw.trashItems([created.item.id]);
    await expect(gw.openItemPage(created.item.id)).rejects.toThrow("回收站");
    await gw.dispose();
  });

  it("目录防环与同级重名抛中文错误且数据不变", async () => {
    const gw = createMockGateway();
    await expect(gw.moveFolder("folder-trade", "folder-local")).rejects.toThrow("不能移动到自身或下级目录中");
    await expect(gw.createFolder({ name: "本地服务", parentId: "folder-trade" })).rejects.toThrow("同级目录下已存在");
    await expect(gw.createFolder({ name: "", parentId: null })).rejects.toThrow("请填写目录名称");
    await gw.dispose();
  });

  it("父目录在回收站时单独恢复子项落根级，重名自动加恢复后缀", async () => {
    const gw = createMockGateway();
    const dup = await gw.createItem({ name: "前端预览服务", kind: "command", command: "echo unique-dup", folderId: null });
    await gw.trashFolder("folder-trade");
    const res = await gw.restoreTrashEntries(["item-101"]);
    expect(res.movedToRoot.length).toBeGreaterThan(0);
    expect(res.renamed.some((r) => r.to.startsWith("前端预览服务（恢复）"))).toBe(true);
    const restored = gw.getSnapshot().items.find((i) => i.id === "item-101")!;
    expect(restored.deletedAt).toBeNull();
    expect(restored.folderId).toBeNull();
    expect(dup.outcome).toBe("created");
    await gw.dispose();
  });

  it("移入回收站与移动可撤销，彻底移除只删记录", async () => {
    const gw = createMockGateway();
    const before = gw.getSnapshot().items.length;
    await gw.trashItems(["item-105"]);
    expect(gw.getSnapshot().items.find((i) => i.id === "item-105")!.deletedAt).not.toBeNull();
    expect(await gw.undoLast()).toBe(true);
    expect(gw.getSnapshot().items.find((i) => i.id === "item-105")!.deletedAt).toBeNull();
    await gw.trashItems(["item-105"]);
    await gw.purgeTrashEntries(["item-105"]);
    expect(gw.getSnapshot().items.some((i) => i.id === "item-105")).toBe(false);
    expect(gw.getSnapshot().items.length).toBe(before - 1);
    await gw.dispose();
  });

  it("禁止多开的运行项重复启动返回 already_running 且不增会话", async () => {
    const gw = createMockGateway();
    const first = await gw.launchItem("item-102");
    expect(first.kind).toBe("started");
    const second = await gw.launchItem("item-102");
    expect(second.kind).toBe("already_running");
    expect(gw.getSnapshot().runs.filter((r) => r.itemId === "item-102" && r.status === "running")).toHaveLength(1);
    await gw.dispose();
  });

  it("短时失败退出代码 1 并触发订阅快照；输入回显原文独立成行", async () => {
    vi.useFakeTimers();
    const gw = createMockGateway();
    const res = await gw.launchItem("item-130");
    expect(res.kind).toBe("started");
    if (res.kind !== "started") return;
    let latestLines: string[] = [];
    const off = gw.onRunOutput(res.runId, (lines) => {
      latestLines = lines;
    });
    await gw.sendRunInput(res.runId, "<img src=x onerror=alert(1)>");
    vi.advanceTimersByTime(100);
    expect(latestLines.some((l) => l.startsWith("> ") && l.includes("<img src=x onerror=alert(1)>"))).toBe(true);
    vi.advanceTimersByTime(2000);
    const run = gw.getSnapshot().runs.find((r) => r.id === res.runId)!;
    expect(run.status).toBe("failed");
    expect(run.exitCode).toBe(1);
    off();
    await gw.dispose();
  });

  it("导出不含口令，敏感环境变量脱敏；导入预览与导入可撤销", async () => {
    const gw = createMockGateway();
    const exported = await gw.exportData(true);
    expect(JSON.stringify(exported)).not.toContain("wbk_");
    const item101 = exported.items.find((i) => i.id === "item-101")!;
    expect(item101.env?.API_TOKEN).toBe("••••••");
    const parsed = JSON.parse(JSON.stringify(exported)) as Record<string, unknown>;
    (parsed.folders as unknown[]).push({ id: "imp-f-1", name: "导入测试目录", parentId: null });
    (parsed.items as unknown[]).push({ id: "imp-i-1", name: "导入测试产物", kind: "command", subtype: "command", command: "echo 1", folderId: "imp-f-1", token: "should-drop" });
    const preview = await gw.previewImport(parsed);
    expect(preview.addFolders).toBe(1);
    expect(preview.addItems).toBe(1);
    const countBefore = gw.getSnapshot().items.length;
    await gw.importData(parsed, "merge");
    expect(gw.getSnapshot().items.length).toBe(countBefore + 1);
    await gw.undoLast();
    expect(gw.getSnapshot().items.length).toBe(countBefore);
    await expect(gw.previewImport({ broken: true })).rejects.toThrow("导入文件");
    await gw.dispose();
  });
});
