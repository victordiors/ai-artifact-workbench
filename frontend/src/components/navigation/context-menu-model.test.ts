import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MenuItemModel } from "../../types/component-props";
import { createMockGateway } from "../../mock/mock-gateway";
import { bindGateway, useWorkbenchStore } from "../../state/store";
import { copyText } from "../../utils/clipboard";
import { buildFolderMenuModel, buildItemMenuModel, buildWorkspaceMenuModel } from "./context-menu-model";

vi.mock("../../utils/clipboard", () => ({
  copyText: vi.fn().mockResolvedValue(true),
}));

const mockCopyText = vi.mocked(copyText);
let gw: ReturnType<typeof createMockGateway>;
let unbind: (() => void) | undefined;

beforeEach(() => {
  mockCopyText.mockReset().mockResolvedValue(true);
  useWorkbenchStore.setState({ contextMenu: null, modalStack: [], toasts: [], drawerOpen: false });
  gw = createMockGateway();
  unbind = bindGateway(gw);
});

afterEach(async () => {
  unbind?.();
  unbind = undefined;
  await gw.dispose();
  useWorkbenchStore.setState({ contextMenu: null, modalStack: [], toasts: [], drawerOpen: false, expandedCommandItemId: null });
});

function itemById(id: string) {
  return gw.getSnapshot().items.find((i) => i.id === id)!;
}

function folderById(id: string) {
  return gw.getSnapshot().folders.find((f) => f.id === id)!;
}

function labelsOf(model: MenuItemModel[]): string[] {
  return model.filter((m) => m.type !== "separator").map((m) => m.label);
}

function assertLabelsChinese(model: MenuItemModel[]) {
  const walk = (list: MenuItemModel[]) => {
    for (const m of list) {
      if (m.type === "separator") continue;
      const cleaned = m.label.replace(/PowerShell|CMD|MCP|AI/g, "");
      expect(cleaned).not.toMatch(/[A-Za-z]/);
      if (m.disabledReason) expect(m.disabledReason.replace(/PowerShell|CMD|MCP|AI/g, "")).not.toMatch(/[A-Za-z]/);
      if (m.children) walk(m.children);
    }
  };
  walk(model);
}

describe("buildItemMenuModel 分类与显隐规则", () => {
  it("普通文档只给单一打开主操作，不重复运行项", () => {
    const model = buildItemMenuModel(itemById("item-112"));
    const labels = labelsOf(model);
    for (const label of ["打开", "打开所在目录", "复制路径", "查看详情", "重命名与编辑…", "在资源管理器中查看属性", "移入回收站"]) {
      expect(labels).toContain(label);
    }
    expect(labels).not.toContain("在工作台内运行");
    expect(labels).not.toContain("打开独立窗口");
    expect(labels.filter((l) => l === "打开")).toHaveLength(1);
    assertLabelsChinese(model);
  });

  it("可执行程序提供运行、打开所在目录、用默认程序打开与历史入口", () => {
    const model = buildItemMenuModel(itemById("item-105"));
    const labels = labelsOf(model);
    for (const label of [
      "在工作台内运行",
      "打开独立窗口",
      "打开所在目录",
      "复制路径",
      "用默认程序打开",
      "查看历史运行",
      "移入回收站",
    ]) {
      expect(labels).toContain(label);
    }
    expect(labels).not.toContain("复制命令");
    assertLabelsChinese(model);
  });

  it("脚本项具备台内运行、独立窗口、复制路径与脚本文件专属项，不显示复制命令", () => {
    const model = buildItemMenuModel(itemById("item-104"));
    const labels = labelsOf(model);
    for (const label of [
      "在工作台内运行",
      "打开独立窗口",
      "复制路径",
      "打开所在目录",
      "用默认程序编辑",
      "在资源管理器中查看属性",
      "查看历史运行",
      "移动到目录…",
    ]) {
      expect(labels).toContain(label);
    }
    expect(labels).not.toContain("复制命令");
    expect(JSON.stringify(model)).not.toContain("powershell -File");
    assertLabelsChinese(model);
  });

  it("纯命令无复制路径与文件专属项，模型绝不持有命令原文", () => {
    const command = "npm run dev";
    const model = buildItemMenuModel(itemById("item-101"));
    const labels = labelsOf(model);
    expect(labels).toContain("复制命令");
    expect(labels).toContain("移动到目录…");
    expect(labels).not.toContain("复制路径");
    expect(labels).not.toContain("在资源管理器中查看属性");
    expect(labels).not.toContain("用默认程序编辑");
    expect(JSON.stringify(model)).not.toContain(command);
    assertLabelsChinese(model);
  });

  it("查看详情按类型决定是否强制展开命令", async () => {
    const openSpy = vi.fn();
    const cmdModel = buildItemMenuModel(itemById("item-101"), { onOpenDrawer: openSpy });
    cmdModel.find((m) => m.label === "查看详情")!.onSelect!();
    expect(openSpy).toHaveBeenCalledWith("item-101", { expandCommand: true });

    const fileModel = buildItemMenuModel(itemById("item-112"), { onOpenDrawer: openSpy });
    fileModel.find((m) => m.label === "查看详情")!.onSelect!();
    expect(openSpy).toHaveBeenLastCalledWith("item-112", { expandCommand: false });

    const defaultModel = buildItemMenuModel(itemById("item-101"));
    defaultModel.find((m) => m.label === "查看详情")!.onSelect!();
    expect(useWorkbenchStore.getState().drawerOpen).toBe(true);
    expect(useWorkbenchStore.getState().expandedCommandItemId).toBe("item-101");
    useWorkbenchStore.getState().closeDrawer();
  });

  it("路径失效时首项引导重新定位，仅依赖原文件的项禁用，复制路径与资料操作可用", () => {
    for (const [id, targetLabel] of [
      ["item-111", "用默认程序打开"],
      ["item-116", "用默认程序编辑"],
    ] as const) {
      const model = buildItemMenuModel(itemById(id));
      expect(model[0].label).toBe("路径失效 · 重新定位文件…");
      expect(model[0].type).toBe("item");

      const target = model.find((m) => m.label === targetLabel)!;
      expect(target.disabled).toBe(true);
      expect(target.disabledReason).toBe("文件路径已失效，请先重新定位");

      for (const enabledLabel of ["复制路径", "查看详情", "重命名与编辑…", "收藏", "标签…", "移动到目录…", "查看历史运行", "移入回收站"]) {
        const entry = model.find((m) => m.label === enabledLabel);
        expect(entry, `${id} ${enabledLabel}`).toBeTruthy();
        expect(entry!.disabled).not.toBe(true);
      }
      assertLabelsChinese(model);
    }
  });

  it("复制命令只在点击回调里读取最新命令，不在模型阶段请求详情", async () => {
    const getDetailSpy = vi.spyOn(gw, "getItemDetail");
    const model = buildItemMenuModel(itemById("item-101"));
    expect(getDetailSpy).not.toHaveBeenCalled();

    const copyEntry = model.find((m) => m.label === "复制命令")!;
    await copyEntry.onSelect!();
    expect(getDetailSpy).toHaveBeenCalledWith("item-101");
    expect(mockCopyText).toHaveBeenCalledWith("npm run dev -- --port 5173");
    expect(useWorkbenchStore.getState().toasts.some((t) => t.message === "已复制命令")).toBe(true);
  });
});

describe("目录与工作区菜单模型", () => {
  it("目录菜单含二级添加项，关联目录项按 linkedPath 显隐", () => {
    const office = buildFolderMenuModel(folderById("folder-office"));
    const trade = buildFolderMenuModel(folderById("folder-trade"));
    expect(labelsOf(office)).not.toContain("取消关联项目目录");
    expect(labelsOf(office)).not.toContain("打开关联目录");
    expect(labelsOf(trade)).toContain("取消关联项目目录");
    expect(labelsOf(trade)).toContain("打开关联目录");

    const parent = office.find((m) => m.label === "在此目录下添加产物")!;
    expect(parent.children?.map((c) => c.label)).toEqual(["添加文件", "添加命令"]);
    for (const label of ["新建子目录", "重命名目录", "关联项目目录…", "更换目录图标", "更换目录颜色", "上移", "下移", "移入回收站"]) {
      expect(labelsOf(office)).toContain(label);
    }
    assertLabelsChinese(office);
    assertLabelsChinese(trade);
  });

  it("目录二级菜单调用对应新建入口，移入回收站标记 danger", () => {
    const onCreateItem = vi.fn();
    const model = buildFolderMenuModel(folderById("folder-office"), { onCreateItem });
    const parent = model.find((m) => m.label === "在此目录下添加产物")!;
    parent.children![0].onSelect!();
    parent.children![1].onSelect!();
    expect(onCreateItem).toHaveBeenNthCalledWith(1, "file", "folder-office");
    expect(onCreateItem).toHaveBeenNthCalledWith(2, "command", "folder-office");
    expect(model.find((m) => m.label === "移入回收站")?.danger).toBe(true);
  });

  it("工作区空白菜单提供新建与视图切换，绝不提供移入回收站", () => {
    const model = buildWorkspaceMenuModel();
    const labels = labelsOf(model);
    expect(labels).toContain("手动添加文件");
    expect(labels).toContain("手动添加命令");
    expect(labels).toContain("新建目录");
    expect(labels).toContain("全选当前结果");
    expect(labels).not.toContain("移入回收站");
    expect(model.some((m) => m.type === "radio" && m.checked)).toBe(true);
    assertLabelsChinese(model);
  });
});
