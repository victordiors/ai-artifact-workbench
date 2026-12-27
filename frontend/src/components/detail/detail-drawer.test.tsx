import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
    selectedIds: [],
    bulkMode: false,
  });
  gw = createMockGateway();
  unbind = bindGateway(gw);
});

afterEach(async () => {
  await act(async () => {
    useWorkbenchStore.getState().closeDrawer();
    useWorkbenchStore.getState().closeContextMenu();
    await new Promise((resolve) => window.setTimeout(resolve, 10));
  });
  cleanup();
  unbind?.();
  unbind = undefined;
  await gw.dispose();
});

async function openItem(id: string, options?: { expandCommand?: boolean; triggerElement?: HTMLElement | null }) {
  await act(async () => {
    await useWorkbenchStore.getState().openDrawer(id, options);
  });
}

describe("详情抽屉命令与敏感值安全", () => {
  it("普通打开命令默认收起且完全不进 DOM，显式显示后才挂载，复制不泄露到提示且收起后再次消失", async () => {
    const secret = "secret-marker-xyz --private-token=abc";
    await gw.updateItem("item-101", { command: secret });
    render(<DetailDrawer />);
    await openItem("item-101");

    const drawer = screen.getByRole("complementary", { name: "产物详情" });
    expect(drawer.hasAttribute("aria-modal")).toBe(false);
    expect(drawer.innerHTML).not.toContain(secret);
    expect(document.body.innerHTML).not.toContain(secret);
    expect(drawer.querySelector("pre")).toBeNull();
    expect(within(drawer).queryByRole("button", { name: "复制命令" })).toBeNull();
    expect(within(drawer).getByText("命令内容默认隐藏，避免误读或泄露。")).toBeInTheDocument();
    assertStrictChinese(document.body);

    fireEvent.click(within(drawer).getByRole("button", { name: "显示命令" }));
    const pre = drawer.querySelector('pre[data-raw-text="true"]');
    expect(pre?.textContent).toBe(secret);
    assertStrictChinese(document.body);

    fireEvent.click(within(drawer).getByRole("button", { name: "复制命令" }));
    await waitFor(() => expect(mockCopyText).toHaveBeenCalledWith(secret));
    const toasts = useWorkbenchStore.getState().toasts;
    expect(toasts.length).toBeGreaterThan(0);
    for (const t of toasts) {
      expect(t.message).not.toContain(secret);
      assertStrictChinese(document.createElement("div"));
      expect(t.message.replace(/PowerShell|CMD|MCP|AI/g, "")).not.toMatch(/[A-Za-z]/);
    }

    fireEvent.click(within(drawer).getByRole("button", { name: "收起命令" }));
    expect(drawer.innerHTML).not.toContain(secret);
    expect(drawer.querySelector("pre")).toBeNull();
    expect(within(drawer).queryByRole("button", { name: "复制命令" })).toBeNull();
  });

  it("展开命令并揭示一个敏感值后切换记录：新命令不自动展开、新环境变量全部遮罩、旧原文清空", async () => {
    const cmdA = "secret-cmd-alpha --run";
    const cmdB = "secret-cmd-beta --serve";
    await gw.updateItem("item-101", {
      command: cmdA,
      env: { API_TOKEN: "secret-token-a", DB_PASSWORD: "secret-pass-a", AUTH_KEY: "secret-auth-a", PORT: "5173" },
    });
    await gw.updateItem("item-102", { command: cmdB, env: { DB_PASSWORD: "secret-pass-b" } });

    const { container } = render(<DetailDrawer />);
    await openItem("item-101");
    fireEvent.click(screen.getByRole("button", { name: "显示命令" }));
    expect(container.innerHTML).toContain(cmdA);

    const envRow = screen.getByText("API_TOKEN").closest("li")!;
    fireEvent.click(within(envRow).getByRole("button", { name: "临时显示此值" }));
    expect(container.innerHTML).toContain("secret-token-a");
    expect(container.innerHTML).not.toContain("secret-pass-a");
    expect(container.innerHTML).not.toContain("secret-auth-a");
    expect(container.textContent).toContain("已设置 4 个（敏感值已隐藏）");

    await openItem("item-102");
    expect(useWorkbenchStore.getState().expandedCommandItemId).toBeNull();
    expect(useWorkbenchStore.getState().revealedEnvKeys).toEqual([]);
    expect(container.innerHTML).not.toContain(cmdA);
    expect(container.innerHTML).not.toContain(cmdB);
    expect(container.innerHTML).not.toContain("secret-pass-a");
    expect(container.innerHTML).not.toContain("secret-pass-b");
    expect(container.innerHTML).not.toContain("secret-token-a");
    expect(container.textContent).toContain("••••••");
    expect(container.textContent).toContain("已设置 1 个（敏感值已隐藏）");

    fireEvent.click(screen.getByRole("button", { name: "显示命令" }));
    expect(container.innerHTML).toContain(cmdB);
    expect(container.innerHTML).not.toContain(cmdA);
    assertStrictChinese(document.body);
  });

  it("非模态抽屉打开聚焦关闭按钮、切条目不抢焦点、Esc 关闭并归还触发源焦点", async () => {
    const { container } = render(
      <div>
        <button type="button">详情触发源按钮</button>
        <DetailDrawer />
      </div>,
    );
    const trigger = screen.getByRole("button", { name: "详情触发源按钮" });
    trigger.focus();
    await openItem("item-101", { triggerElement: trigger });

    const drawer = screen.getByRole("complementary", { name: "产物详情" });
    const closeBtn = within(drawer).getByRole("button", { name: "关闭详情" });
    expect(document.activeElement).toBe(closeBtn);

    const workDirInput = within(drawer).getByLabelText("工作目录");
    workDirInput.focus();
    await openItem("item-102");
    await waitFor(() => expect(useWorkbenchStore.getState().drawerItemId).toBe("item-102"));
    expect(within(drawer).getByText("后端接口服务")).toBeInTheDocument();
    expect(document.activeElement).not.toBe(closeBtn);
    expect(useWorkbenchStore.getState().expandedCommandItemId).toBeNull();

    fireEvent.keyDown(drawer, { key: "Escape" });
    expect(useWorkbenchStore.getState().drawerOpen).toBe(false);
    expect(container.querySelector('[role="complementary"]')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });
});

describe("属性行对齐、纯数字编号与状态操作", () => {
  it("PropertyRow 值列带操作区时标签与值左边界仍一致且背景透明", () => {
    const { container } = render(
      <div>
        <PropertyRow label="完整路径" action={<button type="button">复制路径</button>}>
          <span className="raw-text" data-raw-text="true">D:\工具\示例.exe</span>
        </PropertyRow>
        <PropertyRow label="类型">
          <span>可执行程序</span>
        </PropertyRow>
        <PropertyRow label="环境变量" action={<button type="button">显示命令</button>}>
          <span>未设置环境变量</span>
        </PropertyRow>
      </div>,
    );
    const rows = Array.from(container.querySelectorAll<HTMLElement>("[data-property-label]")).map(
      (el) => el.parentElement!,
    );
    const labels = rows.map((r) => r.querySelector<HTMLElement>("[data-property-label]")!);
    const values = rows.map((r) => r.querySelector<HTMLElement>("[data-property-value]")!);
    expect(new Set(labels.map((el) => el.getBoundingClientRect().left)).size).toBe(1);
    expect(new Set(values.map((el) => el.getBoundingClientRect().left)).size).toBe(1);
    for (const row of rows) {
      expect(getComputedStyle(row).display).toBe("grid");
      expect(row.style.gridTemplateColumns).toBe("88px minmax(0, 1fr)");
    }
    for (const el of [...labels, ...values]) {
      expect(["transparent", "rgba(0, 0, 0, 0)"]).toContain(getComputedStyle(el).backgroundColor);
    }
    assertStrictChinese(container);
  });

  it("内部编号为纯数字且界面不出现内部字符串标识，折叠区默认收起展开后严格中文", async () => {
    render(<DetailDrawer />);
    await openItem("item-101");
    const drawer = screen.getByRole("complementary", { name: "产物详情" });
    expect(drawer.innerHTML).not.toContain("item-101");
    expect(within(drawer).queryByText("CMD（默认）")).toBeNull();

    fireEvent.click(within(drawer).getByRole("button", { name: "记录信息" }));
    const numLabel = Array.from(drawer.querySelectorAll<HTMLElement>("[data-property-label]")).find(
      (el) => el.textContent === "内部编号",
    );
    expect(numLabel).toBeTruthy();
    expect(numLabel!.nextElementSibling?.textContent).toMatch(/^\d+$/);

    fireEvent.click(within(drawer).getByRole("button", { name: "高级运行设置" }));
    expect(within(drawer).getByText("CMD（默认）")).toBeInTheDocument();
    expect(within(drawer).getByText("PowerShell")).toBeInTheDocument();
    assertStrictChinese(document.body);
  });

  it("路径失效显示重新定位入口，仅运行中的条目显示停止按钮", async () => {
    render(<DetailDrawer />);
    await openItem("item-111");
    expect(screen.getByRole("button", { name: "重新定位" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "停止" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "重新定位" }));
    expect(useWorkbenchStore.getState().modalStack.at(-1)?.type).toBe("relocate");
    act(() => useWorkbenchStore.getState().closeModal());

    await openItem("item-105");
    expect(screen.queryByRole("button", { name: "重新定位" })).toBeNull();
    expect(screen.queryByRole("button", { name: "停止" })).toBeNull();

    await openItem("item-101");
    expect(screen.getByRole("button", { name: "停止" })).toBeInTheDocument();
    assertStrictChinese(document.body);
  });
});
