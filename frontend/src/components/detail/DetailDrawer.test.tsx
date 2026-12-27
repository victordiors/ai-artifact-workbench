import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GatewayProvider } from "../../api/gateway";
import { createMockGateway } from "../../mock/mock-gateway";
import { bindGateway, useWorkbenchStore } from "../../state/store";
import { assertStrictChinese } from "../../test/chinese-text";
import { copyText } from "../../utils/clipboard";
import { DetailDrawer } from "./DetailDrawer";
import { PropertyRow } from "./PropertyRow";

vi.mock("../../utils/clipboard", () => ({
  copyText: vi.fn().mockResolvedValue(true),
}));

const mockCopyText = vi.mocked(copyText);

let gw: ReturnType<typeof createMockGateway>;
let unbind: (() => void) | undefined;

beforeEach(() => {
  mockCopyText.mockReset().mockResolvedValue(true);
  useWorkbenchStore.setState({
    drawerOpen: false,
    drawerItemId: null,
    drawerDetail: null,
    drawerLoading: false,
    expandedCommandItemId: null,
    revealedEnvKeys: [],
    contextMenu: null,
    modalStack: [],
    toasts: [],
  });
  gw = createMockGateway();
  unbind = bindGateway(gw);
});

afterEach(async () => {
  cleanup();
  unbind?.();
  unbind = undefined;
  await gw.dispose();
  useWorkbenchStore.setState({
    drawerOpen: false,
    drawerItemId: null,
    drawerDetail: null,
    expandedCommandItemId: null,
    revealedEnvKeys: [],
    contextMenu: null,
    modalStack: [],
    toasts: [],
  });
});

function renderDrawer() {
  return render(
    <GatewayProvider value={gw}>
      <button type="button">外部详情按钮</button>
      <DetailDrawer />
    </GatewayProvider>,
  );
}

async function openDrawer(id: string) {
  await act(async () => {
    await useWorkbenchStore.getState().openDrawer(id);
  });
}

async function flushAsync() {
  await act(async () => {
    await new Promise((resolve) => window.setTimeout(resolve, 0));
  });
}

describe("DetailDrawer 安全与脱敏", () => {
  it("普通打开默认折叠命令，显式展开后才进 DOM，复制按钮不泄露命令", async () => {
    await gw.updateItem("item-101", { command: "secret-marker-xyz --run" });
    renderDrawer();
    await openDrawer("item-101");

    const drawer = screen.getByRole("complementary", { name: "产物详情" });
    expect(drawer.getAttribute("data-drawer")).toBe("true");
    expect(drawer.hasAttribute("aria-modal")).toBe(false);
    expect(drawer.innerHTML).not.toContain("secret-marker-xyz");
    expect(within(drawer).getByText("命令内容默认隐藏，避免误读或泄露。")).toBeInTheDocument();
    expect(document.activeElement).toBe(within(drawer).getByRole("button", { name: "关闭详情" }));
    assertStrictChinese(document.body);

    fireEvent.click(within(drawer).getByRole("button", { name: "显示命令" }));
    const pre = drawer.querySelector('pre[data-raw-text="true"]');
    expect(pre?.textContent).toContain("secret-marker-xyz --run");
    assertStrictChinese(document.body);

    const copyBtn = within(drawer).getByRole("button", { name: "复制命令" });
    fireEvent.click(copyBtn);
    await waitFor(() => expect(mockCopyText).toHaveBeenCalledWith("secret-marker-xyz --run"));
    expect(copyBtn.textContent).not.toContain("secret-marker-xyz");
    expect(useWorkbenchStore.getState().toasts.some((t) => t.message === "已复制命令")).toBe(true);

    fireEvent.click(within(drawer).getByRole("button", { name: "收起命令" }));
    expect(drawer.innerHTML).not.toContain("secret-marker-xyz");
  });

  it("切换条目强制折叠命令并清空已揭示环境变量，且不抢焦点", async () => {
    await gw.updateItem("item-101", { command: "secret-a-marker --run", env: { API_TOKEN: "secret-a-one" } });
    await gw.updateItem("item-102", { command: "secret-b-marker --serve", env: { DB_PASSWORD: "secret-b-two" } });
    const { container } = renderDrawer();
    await openDrawer("item-101");

    fireEvent.click(screen.getByRole("button", { name: "显示命令" }));
    expect(container.innerHTML).toContain("secret-a-marker");
    fireEvent.click(screen.getByRole("button", { name: "临时显示此值" }));
    expect(container.innerHTML).toContain("secret-a-one");

    await openDrawer("item-102");
    expect(useWorkbenchStore.getState().expandedCommandItemId).toBeNull();
    expect(useWorkbenchStore.getState().revealedEnvKeys).toEqual([]);
    expect(container.innerHTML).not.toContain("secret-a-marker");
    expect(container.innerHTML).not.toContain("secret-b-marker");
    expect(container.innerHTML).not.toContain("secret-b-two");

    fireEvent.click(screen.getByRole("button", { name: "显示命令" }));
    expect(container.innerHTML).toContain("secret-b-marker");

    const workDirInput = screen.getByLabelText("工作目录");
    (workDirInput as HTMLInputElement).focus();
    act(() => {
      useWorkbenchStore.getState().clickItem("item-101", {}, []);
    });
    await flushAsync();

    expect(useWorkbenchStore.getState().expandedCommandItemId).toBeNull();
    expect(container.innerHTML).not.toContain("secret-b-marker");
    expect(document.activeElement).not.toBe(screen.getByRole("button", { name: "关闭详情" }));
  });

  it("敏感环境变量默认遮罩且原文不进 innerHTML，只揭示点击的那一行，Esc 关闭后清空揭示态", async () => {
    await gw.updateItem("item-101", {
      env: { API_TOKEN: "secret-a", DB_PASSWORD: "secret-b", AUTH_KEY: "secret-c", PORT: "5173" },
    });
    const { container } = renderDrawer();
    screen.getByRole("button", { name: "外部详情按钮" }).focus();
    await openDrawer("item-101");

    expect(container.innerHTML).not.toContain("secret-a");
    expect(container.innerHTML).not.toContain("secret-b");
    expect(container.innerHTML).not.toContain("secret-c");
    expect(container.textContent).toContain("已设置 4 个（敏感值已隐藏）");
    expect(container.textContent).toContain("5173");
    expect(container.textContent).toContain("••••••");

    const eyeButtons = screen.getAllByRole("button", { name: "临时显示此值" });
    expect(eyeButtons).toHaveLength(3);
    fireEvent.click(eyeButtons[0]);

    expect(container.innerHTML).toContain("secret-a");
    expect(container.innerHTML).not.toContain("secret-b");
    expect(container.innerHTML).not.toContain("secret-c");
    expect(useWorkbenchStore.getState().revealedEnvKeys).toEqual(["API_TOKEN"]);
    expect(screen.getAllByRole("button", { name: "重新隐藏此值" })).toHaveLength(1);
    assertStrictChinese(document.body);

    fireEvent.keyDown(screen.getByRole("complementary", { name: "产物详情" }), { key: "Escape" });
    expect(useWorkbenchStore.getState().drawerOpen).toBe(false);
    expect(useWorkbenchStore.getState().revealedEnvKeys).toEqual([]);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "外部详情按钮" })));
  });
});

describe("DetailDrawer 属性、编号与字段交互", () => {
  it("PropertyRow 具备固定网格、透明背景和左右对齐容器", () => {
    const { container } = render(
      <div>
        <PropertyRow label="类型" action={<button type="button">复制路径</button>}>
          <span>启动命令</span>
        </PropertyRow>
        <PropertyRow label="环境变量">
          <span>未设置环境变量</span>
        </PropertyRow>
      </div>,
    );
    const labels = Array.from(container.querySelectorAll<HTMLElement>("[data-property-label]"));
    const values = Array.from(container.querySelectorAll<HTMLElement>("[data-property-value]"));
    expect(labels).toHaveLength(2);
    expect(values).toHaveLength(2);
    for (const row of labels.map((el) => el.parentElement as HTMLElement)) {
      expect(row.style.display).toBe("grid");
      expect(row.style.gridTemplateColumns).toBe("88px minmax(0, 1fr)");
      expect(row.style.columnGap).toBe("12px");
      expect(row.style.backgroundColor).toBe("transparent");
    }
    for (const el of [...labels, ...values]) {
      expect(el.style.backgroundColor).toBe("transparent");
      expect(["transparent", "rgba(0, 0, 0, 0)"]).toContain(getComputedStyle(el).backgroundColor);
    }
    expect(new Set(labels.map((el) => el.getBoundingClientRect().left)).size).toBe(1);
    expect(new Set(values.map((el) => el.getBoundingClientRect().left)).size).toBe(1);
    assertStrictChinese(container);
  });

  it("记录信息展示纯数字内部编号而非内部字符串 ID，抽屉全程严格中文", async () => {
    renderDrawer();
    await openDrawer("item-101");
    const drawer = screen.getByRole("complementary", { name: "产物详情" });
    expect(drawer.innerHTML).not.toContain("item-101");

    fireEvent.click(within(drawer).getByRole("button", { name: "记录信息" }));
    const labelNode = Array.from(drawer.querySelectorAll<HTMLElement>("[data-property-label]")).find(
      (el) => el.textContent === "内部编号",
    );
    expect(labelNode).toBeTruthy();
    expect(labelNode?.nextElementSibling?.textContent).toBe("1024");
    expect(drawer.innerHTML).not.toContain("item-101");

    fireEvent.click(within(drawer).getByRole("button", { name: "高级运行设置" }));
    expect(within(drawer).getByText("CMD（默认）")).toBeInTheDocument();
    expect(within(drawer).getByText("PowerShell")).toBeInTheDocument();
    assertStrictChinese(document.body);
  });

  it("延迟秒数非法时保留输入并报中文错，合法时保存；重命名空值与同级冲突持久报错", async () => {
    renderDrawer();
    await openDrawer("item-101");
    const drawer = screen.getByRole("complementary", { name: "产物详情" });

    const delayInput = within(drawer).getByLabelText("延迟秒数");
    fireEvent.change(delayInput, { target: { value: "301" } });
    fireEvent.blur(delayInput);
    expect(await within(drawer).findByText("延迟秒数需为 0 到 300 之间的整数。")).toBeInTheDocument();
    expect((delayInput as HTMLInputElement).value).toBe("301");
    expect((await gw.getItemDetail("item-101")).autoDelaySec).toBe(5);

    fireEvent.change(delayInput, { target: { value: "25" } });
    fireEvent.click(within(drawer).getByRole("button", { name: "应用延迟秒数" }));
    await waitFor(() => expect(useWorkbenchStore.getState().items.find((i) => i.id === "item-101")?.autoDelaySec).toBe(25));

    fireEvent.click(within(drawer).getByRole("button", { name: "前端预览服务" }));
    const nameInput = within(drawer).getByRole("textbox", { name: "重命名产物" });
    fireEvent.change(nameInput, { target: { value: "   " } });
    fireEvent.keyDown(nameInput, { key: "Enter" });
    expect(within(drawer).getByRole("alert").textContent).toContain("名称不能为空");
    expect(within(drawer).getByRole("textbox", { name: "重命名产物" })).toBeInTheDocument();

    fireEvent.change(nameInput, { target: { value: "后端接口服务" } });
    fireEvent.keyDown(nameInput, { key: "Enter" });
    expect(within(drawer).getByRole("alert").textContent).toContain("同级目录下已存在");

    fireEvent.keyDown(nameInput, { key: "Escape" });
    expect(within(drawer).queryByRole("textbox", { name: "重命名产物" })).toBeNull();
    expect(useWorkbenchStore.getState().drawerOpen).toBe(true);

    fireEvent.click(within(drawer).getByRole("button", { name: "前端预览服务" }));
    const renameAgain = within(drawer).getByRole("textbox", { name: "重命名产物" });
    fireEvent.change(renameAgain, { target: { value: "新预览入口" } });
    fireEvent.keyDown(renameAgain, { key: "Enter" });
    await waitFor(() =>
      expect(useWorkbenchStore.getState().items.find((i) => i.id === "item-101")?.name).toBe("新预览入口"),
    );
    assertStrictChinese(document.body);
  });

  it("配置页面地址时显示完整地址与打开入口，未配置时显示未配置且不显示入口", async () => {
    const openSpy = vi.spyOn(gw, "openItemPage");
    renderDrawer();
    await openDrawer("item-101");
    const drawer = screen.getByRole("complementary", { name: "产物详情" });
    expect(within(drawer).getByText("页面地址")).toBeInTheDocument();
    const urlNode = drawer.querySelector('button[data-raw-text="true"]');
    expect(urlNode?.textContent).toBe("http://127.0.0.1:5173");
    const openButtons = within(drawer).getAllByRole("button", { name: "打开页面" });
    expect(openButtons).toHaveLength(2);

    fireEvent.click(openButtons[0]);
    await waitFor(() => expect(openSpy).toHaveBeenCalledWith("item-101"));
    await waitFor(() =>
      expect(useWorkbenchStore.getState().toasts.some((t) => t.message.includes("预览环境未真实打开浏览器"))).toBe(true),
    );
    fireEvent.click(urlNode as HTMLElement);
    await waitFor(() => expect(openSpy).toHaveBeenCalledTimes(2));

    fireEvent.click(within(drawer).getByRole("button", { name: "复制地址" }));
    await waitFor(() => expect(mockCopyText).toHaveBeenCalledWith("http://127.0.0.1:5173"));
    expect(useWorkbenchStore.getState().toasts.some((t) => t.message === "已复制页面地址")).toBe(true);
    assertStrictChinese(document.body);

    await openDrawer("item-102");
    const drawer2 = screen.getByRole("complementary", { name: "产物详情" });
    expect(within(drawer2).getByText("页面地址")).toBeInTheDocument();
    expect(within(drawer2).getByText("未配置")).toBeInTheDocument();
    expect(within(drawer2).queryByRole("button", { name: "打开页面" })).toBeNull();
    assertStrictChinese(document.body);
  });

  it("路径失效项显示重新定位，运行中的记录显示停止入口", async () => {
    renderDrawer();
    await openDrawer("item-111");
    const relocateBtn = screen.getByRole("button", { name: "重新定位" });
    expect(relocateBtn).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "停止" })).toBeNull();
    fireEvent.click(relocateBtn);
    expect(useWorkbenchStore.getState().modalStack.at(-1)?.type).toBe("relocate");

    await openDrawer("item-101");
    const hasRunning = useWorkbenchStore.getState().runs.some((r) => r.itemId === "item-101" && r.status === "running");
    expect(Boolean(screen.queryByRole("button", { name: "停止" }))).toBe(hasRunning);
    assertStrictChinese(document.body);
  });
});

describe("DetailDrawer 点击外部收起", () => {
  it("点击面板外自动收起且不抢走新焦点，面板内与弹窗/菜单浮层内点击保持打开", async () => {
    render(
      <GatewayProvider value={gw}>
        <div id="app-shell-root">
          <button type="button">外部按钮</button>
          <input aria-label="外部输入框" />
          <main id="main-content" tabIndex={-1}>
            外部主区域
          </main>
          <DetailDrawer />
        </div>
      </GatewayProvider>,
    );
    await openDrawer("item-101");
    expect(useWorkbenchStore.getState().drawerOpen).toBe(true);

    // 面板内点击不收起
    const drawer = screen.getByRole("complementary", { name: "产物详情" });
    fireEvent.pointerDown(within(drawer).getByRole("button", { name: "关闭详情" }));
    expect(useWorkbenchStore.getState().drawerOpen).toBe(true);

    // 右键等非主键不收起
    fireEvent.pointerDown(screen.getByRole("button", { name: "外部按钮" }), { button: 2 });
    expect(useWorkbenchStore.getState().drawerOpen).toBe(true);

    // 点击外部输入框：自动收起，且不把焦点抢回主区域或原触发按钮
    const outsideInput = screen.getByLabelText("外部输入框") as HTMLInputElement;
    fireEvent.pointerDown(outsideInput);
    expect(useWorkbenchStore.getState().drawerOpen).toBe(false);
    outsideInput.focus();
    await flushAsync();
    expect(document.activeElement).toBe(outsideInput);

    // 弹窗浮层（portal）内点击不收起
    await openDrawer("item-101");
    const overlay = document.createElement("div");
    overlay.setAttribute("data-modal-overlay", "true");
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);
    fireEvent.pointerDown(dialog);
    expect(useWorkbenchStore.getState().drawerOpen).toBe(true);
    overlay.remove();

    // 点击外部普通区域自动收起
    fireEvent.pointerDown(screen.getByRole("button", { name: "外部按钮" }));
    expect(useWorkbenchStore.getState().drawerOpen).toBe(false);
  });
});
