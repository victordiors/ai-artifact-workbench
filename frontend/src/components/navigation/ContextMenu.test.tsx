import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GatewayProvider } from "../../api/gateway";
import { createMockGateway } from "../../mock/mock-gateway";
import { bindGateway, useWorkbenchStore } from "../../state/store";
import { assertStrictChinese } from "../../test/chinese-text";
import { copyText } from "../../utils/clipboard";
import { ContextMenu } from "./ContextMenu";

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
    expandedCommandItemId: null,
    selectedIds: [],
  });
  gw = createMockGateway();
  unbind = bindGateway(gw);
});

afterEach(async () => {
  cleanup();
  unbind?.();
  unbind = undefined;
  await gw.dispose();
  useWorkbenchStore.setState({ contextMenu: null, modalStack: [], toasts: [], drawerOpen: false, expandedCommandItemId: null });
});

function renderMenuHost() {
  const view = render(
    <GatewayProvider value={gw}>
      <button type="button">菜单触发源</button>
      <ContextMenu />
    </GatewayProvider>,
  );
  const trigger = screen.getByRole("button", { name: "菜单触发源" });
  trigger.focus();
  return { ...view, trigger };
}

function openMenu(kind: "item" | "folder" | "workspace", targetId: string | null, x = 30, y = 30) {
  act(() => {
    useWorkbenchStore.getState().openContextMenu({ kind, targetId, x, y });
  });
}

function keyOnActive(key: string) {
  fireEvent.keyDown(document.activeElement ?? document.body, { key });
}

describe("ContextMenu 渲染、角色与定位", () => {
  it("渲染正确菜单角色，checkbox 执行后保持打开并刷新勾选态，普通项执行后先关闭菜单", async () => {
    renderMenuHost();
    openMenu("item", "item-101");

    const menu = screen.getByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "查看详情" })).toBeInTheDocument();
    expect(within(menu).getAllByRole("separator").length).toBeGreaterThan(0);

    const fav = within(menu).getByRole("menuitemcheckbox", { name: "收藏" });
    expect(fav.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(fav);
    await waitFor(() =>
      expect(screen.getByRole("menuitemcheckbox", { name: "收藏" }).getAttribute("aria-checked")).toBe("false"),
    );
    expect(useWorkbenchStore.getState().contextMenu).not.toBeNull();
    expect(gw.getSnapshot().items.find((i) => i.id === "item-101")?.favorite).toBe(false);

    assertStrictChinese(document.body);
    fireEvent.click(screen.getByRole("menuitem", { name: "查看详情" }));
    expect(useWorkbenchStore.getState().contextMenu).toBeNull();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(useWorkbenchStore.getState().drawerOpen).toBe(true);
    expect(useWorkbenchStore.getState().expandedCommandItemId).toBe("item-101");
  });

  it("靠近视口右下角打开时根菜单坐标翻转且不越界", () => {
    renderMenuHost();
    openMenu("item", "item-101", window.innerWidth - 4, window.innerHeight - 4);
    const menu = screen.getByRole("menu") as HTMLElement;
    const left = Number.parseFloat(menu.style.left);
    const top = Number.parseFloat(menu.style.top);
    expect(left).toBeGreaterThanOrEqual(0);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(left).toBeLessThan(window.innerWidth - 100);
    expect(top).toBeLessThan(window.innerHeight - 100);
    expect(left).toBeLessThanOrEqual(window.innerWidth - 8);
    expect(top).toBeLessThanOrEqual(window.innerHeight - 8);
  });

  it("路径失效项的禁用原因可见但菜单可访问名保持精确中文", () => {
    renderMenuHost();
    openMenu("item", "item-116");
    const disabledEdit = screen.getByRole("menuitem", { name: "用默认程序编辑" });
    expect(disabledEdit.getAttribute("aria-disabled")).toBe("true");
    expect((disabledEdit as HTMLButtonElement).disabled).toBe(true);
    expect(within(disabledEdit).getByText("文件路径已失效，请先重新定位")).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "复制路径" }).getAttribute("aria-disabled")).toBeNull();
    assertStrictChinese(document.body);
  });

  it("菜单打开期间不含命令原文，只有点复制命令才读取详情并复制", async () => {
    const getDetailSpy = vi.spyOn(gw, "getItemDetail");
    renderMenuHost();
    openMenu("item", "item-101");

    expect(document.body.innerHTML).not.toContain("npm run dev");
    expect(getDetailSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("menuitem", { name: "复制命令" }));
    await waitFor(() => expect(mockCopyText).toHaveBeenCalledWith("npm run dev -- --port 5173"));
    expect(getDetailSpy).toHaveBeenCalledWith("item-101");
    expect(document.body.innerHTML).not.toContain("npm run dev");
    expect(useWorkbenchStore.getState().contextMenu).toBeNull();
    assertStrictChinese(document.body);
  });
});

describe("ContextMenu 键盘模型与关闭焦点归还", () => {
  it("上下键循环跳过禁用项和分隔线，Home/End 定位首末可用项", () => {
    renderMenuHost();
    openMenu("item", "item-111");

    keyOnActive("ArrowDown");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "路径失效 · 重新定位文件…" }));

    keyOnActive("ArrowDown");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "复制路径" }));

    keyOnActive("ArrowUp");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "路径失效 · 重新定位文件…" }));

    keyOnActive("End");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "移入回收站" }));

    keyOnActive("Home");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "路径失效 · 重新定位文件…" }));
    assertStrictChinese(document.body);
  });

  it("右进左出子菜单并聚焦父项，Esc 先关子菜单再关整组且归还焦点", () => {
    const { trigger } = renderMenuHost();
    openMenu("folder", "folder-office");

    const parentBtn = screen.getByRole("menuitem", { name: "在此目录下添加产物" }) as HTMLButtonElement;
    parentBtn.focus();
    fireEvent.keyDown(parentBtn, { key: "ArrowRight" });

    expect(screen.getAllByRole("menu")).toHaveLength(2);
    expect(parentBtn.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "添加文件" }));
    assertStrictChinese(document.body);

    keyOnActive("ArrowLeft");
    expect(screen.getAllByRole("menu")).toHaveLength(1);
    expect(document.activeElement).toBe(parentBtn);

    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(screen.getAllByRole("menu")).toHaveLength(2);
    keyOnActive("Escape");
    expect(screen.getAllByRole("menu")).toHaveLength(1);
    expect(useWorkbenchStore.getState().contextMenu).not.toBeNull();
    expect(document.activeElement).toBe(parentBtn);

    keyOnActive("Escape");
    expect(useWorkbenchStore.getState().contextMenu).toBeNull();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("点击菜单外部、窗口缩放与失焦都会关闭菜单", () => {
    renderMenuHost();
    openMenu("workspace", null);
    expect(screen.getByRole("menu")).toBeInTheDocument();

    fireEvent.pointerDown(document.body);
    expect(useWorkbenchStore.getState().contextMenu).toBeNull();

    openMenu("workspace", null);
    fireEvent(window, new Event("resize"));
    expect(useWorkbenchStore.getState().contextMenu).toBeNull();

    openMenu("workspace", null);
    fireEvent(window, new Event("blur"));
    expect(useWorkbenchStore.getState().contextMenu).toBeNull();
  });
});
