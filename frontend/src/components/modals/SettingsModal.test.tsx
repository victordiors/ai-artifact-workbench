import type { ReactNode } from "react";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { GatewayProvider } from "../../api/gateway";
import { createMockGateway, type MockGateway } from "../../mock/mock-gateway";
import { bindGateway, useWorkbenchStore } from "../../state/store";
import { ThemeProvider } from "../../theme/ThemeContext";
import type { SettingsTab } from "../../types/domain";
import { assertStrictChinese } from "../../test/chinese-text";
import { ToastRegion } from "../common/ToastRegion";
import { ConfirmDialog } from "./ConfirmDialog";
import { SettingsModal } from "./SettingsModal";
import { TextFallbackModal } from "./TextFallbackModal";

let gw: MockGateway;
let unbind: () => void;

beforeEach(() => {
  gw = createMockGateway();
  unbind = bindGateway(gw);
});

afterEach(async () => {
  cleanup();
  unbind?.();
  await gw.dispose();
  useWorkbenchStore.setState({ modalStack: [], toasts: [] });
  useWorkbenchStore.getState().setTheme("qingmo");
});

function StoreModals() {
  const modalStack = useWorkbenchStore((s) => s.modalStack);
  const closeModal = useWorkbenchStore((s) => s.closeModal);
  return (
    <>
      {modalStack.map((entry) => {
        if (entry.type === "confirm") {
          return (
            <ConfirmDialog
              key={entry.id}
              title={entry.title}
              message={entry.message}
              confirmLabel={entry.confirmLabel}
              tone={entry.tone}
              onConfirm={entry.onConfirm}
              onClose={() => closeModal(entry.id)}
            />
          );
        }
        if (entry.type === "text-fallback") {
          return (
            <TextFallbackModal
              key={entry.id}
              title={entry.title}
              text={entry.text}
              onClose={() => closeModal(entry.id)}
            />
          );
        }
        return null;
      })}
    </>
  );
}

function wrap(ui: ReactNode) {
  return (
    <GatewayProvider value={gw}>
      <ThemeProvider>
        {ui}
        <StoreModals />
        <ToastRegion />
      </ThemeProvider>
    </GatewayProvider>
  );
}

function renderSettings(props: { tab?: SettingsTab; onClose: () => void }) {
  return render(wrap(<SettingsModal {...props} />));
}

describe("SettingsModal", () => {
  it("默认显示常规，切换五个页签内容出现且严格中文，tab 属性变化同步切页", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const view = renderSettings({ onClose });

    expect(screen.getByRole("heading", { name: "常规" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "常规" })).toHaveAttribute("aria-current", "page");
    assertStrictChinese(document.body);

    const tabs: Array<{ nav: string; heading: string; content: string }> = [
      { nav: "MCP 服务", heading: "MCP 服务", content: "连接参数" },
      { nav: "AI 推送约定", heading: "AI 推送约定", content: "固定安全约束（不可关闭）" },
      { nav: "客户端一键接入", heading: "客户端一键接入", content: "Trae 编辑器 · 全局配置" },
      { nav: "数据与备份", heading: "数据与备份", content: "备份与恢复" },
      { nav: "常规", heading: "常规", content: "主题选择" },
    ];

    for (const item of tabs) {
      await user.click(screen.getByRole("button", { name: item.nav }));
      expect(screen.getByRole("heading", { name: item.heading })).toBeInTheDocument();
      expect(screen.getAllByText(item.content).length).toBeGreaterThan(0);
      assertStrictChinese(document.body);
    }

    view.rerender(wrap(<SettingsModal tab="mcp" onClose={onClose} />));
    expect(await screen.findByRole("heading", { name: "MCP 服务" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "MCP 服务" })).toHaveAttribute("aria-current", "page");

    view.rerender(wrap(<SettingsModal tab="clients" onClose={onClose} />));
    expect(await screen.findByRole("heading", { name: "客户端一键接入" })).toBeInTheDocument();
    assertStrictChinese(document.body);
  }, 10000);

  it("附加约定保存流程与未保存关闭守卫、切页守卫", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderSettings({ tab: "prompt", onClose });

    const textarea = screen.getByLabelText("附加约定") as HTMLTextAreaElement;
    const saveBtn = screen.getByRole("button", { name: "保存并应用" });
    expect(saveBtn).toBeDisabled();

    await user.clear(textarea);
    await user.type(textarea, "优先放入中文测试目录。");
    expect(await screen.findByText("未保存更改")).toBeInTheDocument();
    expect(saveBtn).toBeEnabled();

    await user.click(saveBtn);
    await waitFor(() => expect(gw.getSnapshot().settings.promptSaved).toBe("优先放入中文测试目录。"), {
      timeout: 3000,
    });
    expect(await screen.findByText("已保存")).toBeInTheDocument();
    expect(saveBtn).toBeDisabled();

    await user.type(textarea, "再补充一句。");
    expect(await screen.findByText("未保存更改")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "关闭设置" }));
    const confirm1 = await screen.findByRole("dialog", { name: "放弃未保存的修改？" });
    await user.click(within(confirm1).getByRole("button", { name: "取消" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "放弃未保存的修改？" })).not.toBeInTheDocument(),
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(textarea.value).toContain("再补充一句。");

    await user.click(screen.getByRole("button", { name: "常规" }));
    const confirm2 = await screen.findByRole("dialog", { name: "放弃未保存的修改？" });
    await user.click(within(confirm2).getByRole("button", { name: "放弃修改" }));
    expect(await screen.findByRole("heading", { name: "常规" })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "AI 推送约定" }));
    expect(screen.getByLabelText("附加约定")).toHaveValue(gw.getSnapshot().settings.promptSaved);

    await user.type(screen.getByLabelText("附加约定"), "未保存尾部");
    expect(await screen.findByText("未保存更改")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "关闭设置" }));
    const confirm3 = await screen.findByRole("dialog", { name: "放弃未保存的修改？" });
    expect(confirm3).toBeInTheDocument();
    assertStrictChinese(document.body);
    await user.click(within(confirm3).getByRole("button", { name: "放弃修改" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  }, 10000);
});
