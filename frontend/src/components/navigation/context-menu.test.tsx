import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MenuItemModel } from "../../types/component-props";
import { createMockGateway } from "../../mock/mock-gateway";
import { bindGateway, useWorkbenchStore } from "../../state/store";
import { assertStrictChinese } from "../../test/chinese-text";
import { copyText } from "../../utils/clipboard";
import { ContextMenu } from "./ContextMenu";
import { buildFolderMenuModel, buildItemMenuModel, buildWorkspaceMenuModel } from "./context-menu-model";

vi.mock("../../utils/clipboard", () => ({
  copyText: vi.fn().mockResolvedValue(true),
}));

const mockCopyText = vi.mocked(copyText);
let gw: ReturnType<typeof createMockGateway>;
let unbind: (() => void) | undefined;

beforeEach(() => {
  mockCopyText.mockReset().mockResolvedValue(true);
  useWorkbenchStore.setState({
    contextMenu: null,
    modalStack: [],
    toasts: [],
    drawerOpen: false,
    drawerItemId: null,
    drawerDetail: null,
    expandedCommandItemId: null,
    revealedEnvKeys: [],
    selectedIds: [],
    bulkMode: false,
  });
  gw = createMockGateway();
  unbind = bindGateway(gw);
});

afterEach(async () => {
  await act(async () => {
    useWorkbenchStore.getState().closeContextMenu();
    useWorkbenchStore.getState().closeDrawer();
    await new Promise((resolve) => window.setTimeout(resolve, 10));
  });
  cleanup();
  unbind?.();
  unbind = undefined;
  await gw.dispose();
});

function item(id: string) {
  return gw.getSnapshot().items.find((i) => i.id === id)!;
}

function folder(id: string) {
  return gw.getSnapshot().folders.find((f) => f.id === id)!;
}

function labels(model: MenuItemModel[]): string[] {
  return model.filter((m) => m.type !== "separator").map((m) => m.label);
}

function assertMenuTextChinese(model: MenuItemModel[]) {
  for (const m of model) {
    if (m.type === "separator") continue;
    for (const text of [m.label, m.disabledReason ?? ""]) {
      expect(text.replace(/PowerShell|CMD|MCP|AI/g, "")).not.toMatch(/[A-Za-z]/);
    }
    expect(m.label).not.toMatch(/删除.*文件|删除.*硬盘|永久删除/);
    if (m.children) assertMenuTextChinese(m.children);
  }
}

function renderMenu() {
  render(
    <div>
      <button type="button">外部菜单触发按钮</button>
      <ContextMenu />
    </div>,
  );
  const trigger = screen.getByRole("button", { name: "外部菜单触发按钮" });
  trigger.focus();
  return trigger;
}

function openMenu(kind: "item" | "folder" | "workspace", targetId: string | null, x = 40, y = 40) {
  act(() => {
    useWorkbenchStore.getState().openContextMenu({ kind, targetId, x, y });
  });
}

describe("右键菜单纯函数模型规则", () => {
  it("纯命令与脚本菜单项显隐正确，绝不包含命令原文或删除磁盘文件语义", () => {
    const pureCmd = buildItemMenuModel(item("item-101"));
    const pureLabels = labels(pureCmd);
    expect(pureLabels).toContain("在工作台内运行");
    expect(pureLabels).toContain("打开独立窗口");
    expect(pureLabels).toContain("复制命令");
    expect(pureLabels).toContain("移动到目录…");
    expect(pureLabels).toContain("标签…");
    expect(pureLabels).not.toContain("复制路径");
    expect(pureLabels).not.toContain("在资源管理器中查看属性");
    expect(pureLabels).not.toContain("用默认程序编辑");
    expect(JSON.stringify(pureCmd)).not.toContain("npm run dev");
    assertMenuTextChinese(pureCmd);

    const script = buildItemMenuModel(item("item-104"));
    const scriptLabels = labels(script);
    for (const text of ["在工作台内运行", "打开独立窗口", "打开所在目录", "复制路径", "用默认程序编辑", "在资源管理器中查看属性", "查看历史运行"]) {
      expect(scriptLabels).toContain(text);
    }
    expect(scriptLabels).not.toContain("复制命令");
    expect(JSON.stringify(script)).not.toContain("powershell -File");
    assertMenuTextChinese(script);

    const doc = buildItemMenuModel(item("item-112"));
    expect(labels(doc).filter((l) => l === "打开")).toHaveLength(1);
    expect(labels(doc)).toContain("复制路径");
    expect(labels(doc)).toContain("移动到目录…");
    assertMenuTextChinese(doc);
  });

  it("路径失效项首项引导重新定位，禁用依赖原文件的操作但保留复制路径，禁用原因为中文", () => {
    const model = buildItemMenuModel(item("item-111"));
    expect(model[0].label).toContain("路径失效");
    expect(model[0].label).toContain("重新定位");
    for (const text of ["用默认程序打开", "在工作台内运行", "打开所在目录"]) {
      const entry = model.find((m) => m.label === text)!;
      expect(entry.disabled).toBe(true);
      expect(entry.disabledReason).toBeTruthy();
    }
    expect(model.find((m) => m.label === "复制路径")?.disabled).not.toBe(true);

    const missingScript = buildItemMenuModel(item("item-116"));
    const editDefault = missingScript.find((m) => m.label === "用默认程序编辑")!;
    expect(editDefault.disabled).toBe(true);
    expect(editDefault.disabledReason).toBeTruthy();
    assertMenuTextChinese(model);
    assertMenuTextChinese(missingScript);
  });

  it("目录与工作区菜单包含完整入口与父子结构且文字纯中文", () => {
    const linked = buildFolderMenuModel(folder("folder-trade"));
    const unlinked = buildFolderMenuModel(folder("folder-office"));
    expect(labels(linked)).toContain("取消关联项目目录");
    expect(labels(unlinked)).not.toContain("取消关联项目目录");
    const sub = linked.find((m) => m.label === "在此目录下添加产物")!;
    expect(sub.children?.map((c) => c.label)).toEqual(["添加文件", "添加命令"]);
    for (const text of ["新建子目录", "重命名目录", "关联项目目录…", "更换目录图标", "更换目录颜色", "上移", "下移", "移入回收站"]) {
      expect(labels(linked)).toContain(text);
    }
    assertMenuTextChinese(linked);
    assertMenuTextChinese(unlinked);

    const ws = buildWorkspaceMenuModel();
    for (const text of ["新建目录", "手动添加文件", "手动添加命令"]) {
      expect(labels(ws)).toContain(text);
    }
    expect(labels(ws)).not.toContain("移入回收站");
    assertMenuTextChinese(ws);
  });
});

describe("ContextMenu 组件交互、定位与键盘模型", () => {
  it("菜单不泄露命令原文，仅在点击复制命令时读取并复制；菜单文字严格中文", async () => {
    renderMenu();
    const getDetailSpy = vi.spyOn(gw, "getItemDetail");
    openMenu("item", "item-101");

    expect(screen.getByRole("menu")).toBeInTheDocument();
    expect(getDetailSpy).not.toHaveBeenCalled();
    expect(document.body.innerHTML).not.toContain("npm run dev");
    assertStrictChinese(document.body);

    fireEvent.click(screen.getByRole("menuitem", { name: "复制命令" }));
    await waitFor(() => expect(mockCopyText).toHaveBeenCalledWith("npm run dev -- --port 5173"));
    expect(getDetailSpy).toHaveBeenCalledWith("item-101");
    expect(useWorkbenchStore.getState().contextMenu).toBeNull();
    expect(document.body.innerHTML).not.toContain("npm run dev");
    assertStrictChinese(document.body);
  });

  it("右键「查看详情」打开抽屉并仅对该命令展开命令，普通打开默认收起", async () => {
    renderMenu();
    openMenu("item", "item-101");
    fireEvent.click(screen.getByRole("menuitem", { name: "查看详情" }));
    expect(useWorkbenchStore.getState().contextMenu).toBeNull();
    expect(useWorkbenchStore.getState().drawerOpen).toBe(true);
    expect(useWorkbenchStore.getState().expandedCommandItemId).toBe("item-101");

    act(() => useWorkbenchStore.getState().closeDrawer());
    await openMenuAfterClose();
    await act(async () => {
      await useWorkbenchStore.getState().openDrawer("item-102");
    });
    expect(useWorkbenchStore.getState().drawerOpen).toBe(true);
    expect(useWorkbenchStore.getState().expandedCommandItemId).toBeNull();
  });

  async function openMenuAfterClose() {
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 10));
    });
  }

  it("靠近视口右下角时菜单固定定位且坐标不越出视口，子菜单右侧不足时向左展开", () => {
    renderMenu();
    openMenu("folder", "folder-office", window.innerWidth - 4, window.innerHeight - 4);
    const rootMenu = screen.getByRole("menu");
    expect(rootMenu.style.position).toBe("fixed");
    const left = Number.parseFloat(rootMenu.style.left);
    const top = Number.parseFloat(rootMenu.style.top);
    expect(left).toBeGreaterThanOrEqual(8);
    expect(top).toBeGreaterThanOrEqual(8);
    expect(left).toBeLessThan(window.innerWidth - 100);
    expect(top).toBeLessThan(window.innerHeight - 100);

    const parentBtn = screen.getByRole("menuitem", { name: "在此目录下添加产物" });
    vi.spyOn(parentBtn, "getBoundingClientRect").mockReturnValue({
      left: window.innerWidth - 240,
      right: window.innerWidth - 12,
      top: window.innerHeight - 120,
      bottom: window.innerHeight - 88,
      width: 228,
      height: 32,
      x: window.innerWidth - 240,
      y: window.innerHeight - 120,
      toJSON: () => ({}),
    });
    fireEvent.click(parentBtn);
    const menus = screen.getAllByRole("menu");
    expect(menus.length).toBe(2);
    const subMenu = menus[1] as HTMLElement;
    const subLeft = Number.parseFloat(subMenu.style.left);
    expect(subLeft).toBeGreaterThanOrEqual(8);
    expect(subLeft).toBeLessThan(window.innerWidth - 12 - 150);
  });

  it("上下键跳过禁用项与分隔线，右进左出子菜单，Esc 分层关闭并归还焦点给触发源", () => {
    const trigger = renderMenu();
    openMenu("item", "item-111");

    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "路径失效 · 重新定位文件…" }));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "复制路径" }));
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "移入回收站" }));
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "路径失效 · 重新定位文件…" }));

    act(() => useWorkbenchStore.getState().closeContextMenu());
    expect(document.activeElement).toBe(trigger);

    openMenu("folder", "folder-office");
    const parentBtn = screen.getByRole("menuitem", { name: "在此目录下添加产物" });
    parentBtn.focus();
    fireEvent.keyDown(parentBtn, { key: "ArrowRight" });
    expect(screen.getAllByRole("menu")).toHaveLength(2);
    expect(parentBtn.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "添加文件" }));

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.getAllByRole("menu")).toHaveLength(1);
    expect(useWorkbenchStore.getState().contextMenu).not.toBeNull();
    expect(document.activeElement).toBe(parentBtn);

    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(screen.getAllByRole("menu")).toHaveLength(2);
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    expect(screen.getAllByRole("menu")).toHaveLength(1);
    expect(document.activeElement).toBe(parentBtn);

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(useWorkbenchStore.getState().contextMenu).toBeNull();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("点击菜单外部关闭且不泄露英文，禁用项带中文原因提示", () => {
    renderMenu();
    openMenu("item", "item-116");
    const disabled = screen.getByRole("menuitem", { name: "用默认程序编辑" });
    expect(disabled.getAttribute("aria-disabled")).toBe("true");
    expect(within(disabled).getByText(/文件路径已失效/)).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "复制路径" }).getAttribute("aria-disabled")).toBeNull();
    assertStrictChinese(document.body);

    fireEvent.pointerDown(document.body);
    expect(useWorkbenchStore.getState().contextMenu).toBeNull();
  });
});
