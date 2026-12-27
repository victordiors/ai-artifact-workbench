import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import App from "./App";
import { getActiveGateway, useWorkbenchStore } from "./state/store";
import { assertStrictChinese } from "./test/chinese-text";

function findCard(itemId: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(itemId)}"]`);
  if (!el) throw new Error(`未找到产物卡片：${itemId}`);
  return el;
}

beforeEach(() => {
  render(<App />);
  act(() => {
    useWorkbenchStore.getState().setInitialLoading(false);
  });
});

afterEach(() => {
  cleanup();
  const st = useWorkbenchStore.getState();
  st.setBulkMode(false);
  st.closeDrawer();
  st.exitSearch();
  useWorkbenchStore.setState({
    modalStack: [],
    toasts: [],
    contextMenu: null,
    includeCommand: false,
    filters: { typeGroup: "all", status: "all", tags: [] },
  });
});

describe("桌面骨架与产物主流程集成测试", () => {
  it("卡片不渲染命令；单击只选中；详情按钮折叠打开；右键查看详情展开命令；切换条目恢复折叠", async () => {
    act(() => useWorkbenchStore.getState().openFolder("folder-local"));
    const detail = await getActiveGateway().getItemDetail("item-101");
    const commandMarker = detail.command.split(" ")[0] || detail.command;
    const card = findCard("item-101");
    expect(card.innerHTML).not.toContain(detail.command);
    assertStrictChinese(document.body);

    fireEvent.click(card);
    expect(useWorkbenchStore.getState().selectedIds).toEqual(["item-101"]);
    expect(useWorkbenchStore.getState().drawerOpen).toBe(false);

    fireEvent.click(within(card).getByRole("button", { name: "查看详情" }));
    await waitFor(() => expect(useWorkbenchStore.getState().drawerOpen).toBe(true));
    const drawer = screen.getByRole("complementary", { name: "产物详情" });
    expect(drawer.textContent).not.toContain(commandMarker);
    expect(drawer.textContent).toContain("命令内容默认隐藏");

    act(() => useWorkbenchStore.getState().closeDrawer());
    expect(useWorkbenchStore.getState().drawerOpen).toBe(false);

    fireEvent.contextMenu(findCard("item-101"), { clientX: 320, clientY: 260 });
    const menu = await screen.findByRole("menu");
    expect(menu.textContent).not.toContain(commandMarker);
    fireEvent.click(within(menu).getByRole("menuitem", { name: "查看详情" }));
    await waitFor(() => expect(useWorkbenchStore.getState().drawerOpen).toBe(true));
    await waitFor(() => {
      expect(screen.getByRole("complementary", { name: "产物详情" }).textContent).toContain(commandMarker);
    });

    act(() => useWorkbenchStore.getState().openFolder("folder-local"));
    act(() => useWorkbenchStore.getState().clickItem("item-102", {}, ["item-101", "item-102"]));
    await waitFor(() => expect(useWorkbenchStore.getState().drawerItemId).toBe("item-102"));
    expect(useWorkbenchStore.getState().expandedCommandItemId).toBeNull();
  });

  it("开启包含命令内容后命中命令显示徽标，回车只打开详情展开命令而不启动", async () => {
    const gw = getActiveGateway();
    const uniqueCmd = "npm run serve --cmdmarker773";
    await act(async () => {
      await gw.updateItem("item-101", { command: uniqueCmd });
      useWorkbenchStore.getState().setIncludeCommand(true);
      useWorkbenchStore.getState().openFolder("folder-local");
    });

    const switchEl = screen.getByRole("switch", { name: "包含命令内容" });
    expect(switchEl.getAttribute("aria-checked")).toBe("true");

    const input = screen.getByRole("combobox", { name: "搜索产物" });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "cmdmarker773" } });

    await waitFor(
      () => {
        expect(useWorkbenchStore.getState().commandMatchIds).toContain("item-101");
        expect(useWorkbenchStore.getState().searchActive).toBe(true);
      },
      { timeout: 2000 },
    );
    await waitFor(() => expect(screen.getAllByText("命中命令内容").length).toBeGreaterThan(0));
    assertStrictChinese(document.body);

    const card = findCard("item-101");
    const beforeCount = useWorkbenchStore.getState().items.find((i) => i.id === "item-101")!.launchCount;
    card.focus();
    fireEvent.keyDown(card, { key: "Enter" });

    await waitFor(() => {
      expect(useWorkbenchStore.getState().drawerOpen).toBe(true);
      expect(useWorkbenchStore.getState().expandedCommandItemId).toBe("item-101");
    });
    const afterCount = useWorkbenchStore.getState().items.find((i) => i.id === "item-101")!.launchCount;
    expect(afterCount).toBe(beforeCount);
    await waitFor(() => expect(screen.getByRole("complementary", { name: "产物详情" }).textContent).toContain("cmdmarker773"));
  });

  it("搜索建议无词与有词状态、列表视图、侧栏收起、批量选择均符合中文规范", async () => {
    const input = screen.getByRole("combobox", { name: "搜索产物" });
    fireEvent.focus(input);
    expect(await screen.findByRole("listbox", { name: "搜索建议" })).toBeTruthy();
    assertStrictChinese(document.body);

    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(screen.getByRole("button", { name: "收起目录栏" }));
    expect(useWorkbenchStore.getState().sidebarCollapsed).toBe(true);
    assertStrictChinese(document.body);
    fireEvent.click(screen.getByRole("button", { name: "展开目录栏" }));
    expect(useWorkbenchStore.getState().sidebarCollapsed).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "列表视图" }));
    expect(useWorkbenchStore.getState().viewMode).toBe("list");
    expect(screen.getByRole("grid", { name: "产物列表" })).toBeTruthy();
    assertStrictChinese(document.body);

    fireEvent.keyDown(document.body, { key: "a", ctrlKey: true });
    expect(useWorkbenchStore.getState().selectedIds.length).toBeGreaterThan(0);
    expect(screen.getByText(/已选择 \d+ 项/)).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(useWorkbenchStore.getState().selectedIds.length).toBe(0);
    expect(useWorkbenchStore.getState().bulkMode).toBe(false);
  });

  it("空目录、筛选无结果、最近使用与工作区空白菜单中文检查", () => {
    act(() => useWorkbenchStore.getState().openFolder("folder-empty"));
    expect(screen.getByText("这里还没有产物")).toBeTruthy();
    expect(screen.getByRole("button", { name: "添加文件" })).toBeTruthy();
    assertStrictChinese(document.body);

    act(() => useWorkbenchStore.getState().openFolder("folder-local"));
    act(() => useWorkbenchStore.getState().setStatusFilter("missing"));
    expect(screen.getByText("没有找到匹配的产物")).toBeTruthy();
    assertStrictChinese(document.body);

    act(() => useWorkbenchStore.getState().goRecent());
    assertStrictChinese(document.body);

    act(() => useWorkbenchStore.getState().goAll());
    const main = document.getElementById("main-content")!;
    fireEvent.contextMenu(main, { clientX: 500, clientY: 300 });
    expect(screen.getByRole("menu")).toBeTruthy();
    assertStrictChinese(document.body);
  });
});
