import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import type { ActivityEntry } from "../types/domain";
import { createMockGateway, type MockGateway } from "../mock/mock-gateway";
import { bindGateway, useWorkbenchStore } from "../state/store";
import { GatewayProvider } from "../api/gateway";
import { ThemeProvider } from "../theme/ThemeContext";
import { ConfirmDialog } from "../components/modals/ConfirmDialog";
import { Modal } from "../components/modals/Modal";
import { ToastRegion } from "../components/common/ToastRegion";
import { assertStrictChinese } from "../test/chinese-text";
import { TrashView } from "./TrashView";
import { ActivityView } from "./ActivityView";

let gw: MockGateway;
let unbind: () => void;

function TestModalHost() {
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
        if (entry.type === "trash-restore-result") {
          return (
            <Modal key={entry.id} title={entry.title} onClose={() => closeModal(entry.id)}>
              <ul>
                {entry.messages.map((m, i) => (
                  <li key={i}>{m}</li>
                ))}
              </ul>
            </Modal>
          );
        }
        return null;
      })}
    </>
  );
}

function renderWithProviders(ui: ReactNode) {
  return render(
    <GatewayProvider value={gw}>
      <ThemeProvider>
        {ui}
        <TestModalHost />
        <ToastRegion />
      </ThemeProvider>
    </GatewayProvider>,
  );
}

function assertAttrsChinese(root: ParentNode) {
  const els = root.querySelectorAll("[aria-label], [title], [placeholder]");
  els.forEach((el) => {
    for (const attr of ["aria-label", "title", "placeholder"]) {
      const val = el.getAttribute(attr);
      if (!val) continue;
      expect(val.replace(/PowerShell|CMD|MCP|AI/g, ""), `${attr}=${val}`).not.toMatch(/[A-Za-z]/);
    }
  });
}

describe("TrashView 回收站主区页面", () => {
  beforeEach(() => {
    gw = createMockGateway();
    unbind = bindGateway(gw);
    useWorkbenchStore.getState().setInitialLoading(false);
    useWorkbenchStore.setState({ modalStack: [], toasts: [], route: { page: "trash" } });
  });

  afterEach(async () => {
    cleanup();
    unbind();
    await gw.dispose();
  });

  it("空态展示插画说明且清空按钮禁用、无恢复按钮，安全说明横幅完整", () => {
    const { container } = renderWithProviders(<TrashView />);
    expect(screen.getByRole("heading", { name: "回收站", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("这里仅管理工作台记录。恢复或彻底移除都不会删除、移动你电脑上的原文件。")).toBeInTheDocument();
    expect(screen.getByText("回收站是空的")).toBeInTheDocument();
    expect(screen.getByText("移入回收站的记录只影响工作台，不影响原文件。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "清空回收站" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: /恢复/ })).toBeNull();
    assertStrictChinese(container);
    assertAttrsChinese(container);
  });

  it("彻底移除所选弹确认框含原文件承诺、默认聚焦取消，确认后记录消失且无撤销提示", async () => {
    await act(async () => {
      await useWorkbenchStore.getState().trashItems(["item-112"]);
    });
    act(() => useWorkbenchStore.getState().clearToasts());
    renderWithProviders(<TrashView />);

    const check = screen.getByLabelText("选择 发布审批说明");
    fireEvent.click(check);
    expect(screen.getByRole("button", { name: "恢复所选（1）" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "彻底移除所选" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("电脑上的原文件不会被删除");

    const okBtn = dialog.querySelector("[data-confirm-ok]") as HTMLButtonElement;
    const cancelBtn = dialog.querySelector("[data-confirm-cancel]") as HTMLButtonElement;
    expect(okBtn.textContent).toBe("彻底移除 1 条记录");
    expect(okBtn.textContent).toMatch(/\d+/);
    await waitFor(() => expect(cancelBtn).toHaveFocus());

    assertStrictChinese(document.body);
    assertAttrsChinese(document.body);

    fireEvent.click(okBtn);
    await waitFor(() => expect(useWorkbenchStore.getState().items.some((i) => i.id === "item-112")).toBe(false));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText("回收站是空的")).toBeInTheDocument();
    const toasts = useWorkbenchStore.getState().toasts;
    expect(toasts.some((t) => t.message.includes("撤销") || t.action?.kind === "undo")).toBe(false);
    expect(toasts.some((t) => t.message === "已彻底移除 1 条工作台记录")).toBe(true);
  });

  it("清空回收站二次确认含承诺文案且取消后不删除，确认后清空", async () => {
    await act(async () => {
      await useWorkbenchStore.getState().trashItems(["item-112", "item-115"]);
    });
    renderWithProviders(<TrashView />);

    fireEvent.click(screen.getByRole("button", { name: "清空回收站" }));
    let dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("电脑上的原文件不会被删除");
    expect(dialog.querySelector("[data-confirm-ok]")).toHaveTextContent("清空回收站");
    await waitFor(() => expect(dialog.querySelector("[data-confirm-cancel]")).toHaveFocus());

    fireEvent.click(dialog.querySelector("[data-confirm-cancel]")!);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(useWorkbenchStore.getState().items.find((i) => i.id === "item-112")?.deletedAt).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "清空回收站" }));
    dialog = await screen.findByRole("dialog");
    fireEvent.click(dialog.querySelector("[data-confirm-ok]")!);
    await waitFor(() => expect(useWorkbenchStore.getState().items.some((i) => i.deletedAt !== null)).toBe(false));
    expect(screen.getByText("回收站是空的")).toBeInTheDocument();
  });

  it("恢复整批无异常时仅提示成功；父目录在回收站且同名冲突时落根改名并弹恢复结果明细", async () => {
    await act(async () => {
      await gw.trashItems(["item-112"]);
    });
    renderWithProviders(<TrashView />);

    expect(screen.getByText(/含下级共 1 项/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "恢复整批" }));
    await waitFor(() => expect(useWorkbenchStore.getState().items.find((i) => i.id === "item-112")?.deletedAt).toBeNull());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(useWorkbenchStore.getState().toasts.some((t) => t.message === "已恢复 1 项记录")).toBe(true);

    cleanup();
    useWorkbenchStore.setState({ modalStack: [], toasts: [] });
    await act(async () => {
      await gw.createItem({ name: "前端预览服务", kind: "command", command: "echo unique-dup", folderId: null });
      await gw.trashFolder("folder-trade");
    });
    renderWithProviders(<TrashView />);

    fireEvent.click(screen.getByLabelText("选择 前端预览服务"));
    fireEvent.click(screen.getByRole("button", { name: "恢复所选（1）" }));

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("恢复结果说明");
    expect(dialog).toHaveTextContent("已恢复到根级目录");
    expect(dialog).toHaveTextContent("前端预览服务（恢复）");
    assertStrictChinese(document.body);
    assertAttrsChinese(document.body);

    const restored = useWorkbenchStore.getState().items.find((i) => i.id === "item-101")!;
    expect(restored.deletedAt).toBeNull();
    expect(restored.folderId).toBeNull();
    expect(restored.name).toMatch(/^前端预览服务（恢复/);
  });
});

describe("ActivityView 动态记录主区页面", () => {
  beforeEach(() => {
    gw = createMockGateway();
    unbind = bindGateway(gw);
    useWorkbenchStore.getState().setInitialLoading(false);
    useWorkbenchStore.setState({ modalStack: [], toasts: [], route: { page: "activity" }, selectedIds: [] });
  });

  afterEach(async () => {
    cleanup();
    unbind();
    await gw.dispose();
  });

  it("按操作者与动作类型筛选，空筛选可清除，底部标注最多 500 条", () => {
    const { container } = renderWithProviders(<ActivityView />);
    const rowIds = () => Array.from(container.querySelectorAll("[data-entry-id]")).map((el) => el.getAttribute("data-entry-id"));

    expect(rowIds()).toHaveLength(10);
    fireEvent.click(screen.getByRole("button", { name: "智能体" }));
    expect(screen.getByRole("button", { name: "智能体" })).toHaveAttribute("aria-pressed", "true");
    const aiIds = rowIds();
    expect(aiIds.length).toBeGreaterThan(0);
    for (const id of aiIds) {
      expect(useWorkbenchStore.getState().activities.find((a) => a.id === id)?.actor).toBe("ai");
    }

    fireEvent.change(screen.getByLabelText("动作类型"), { target: { value: "launch" } });
    expect(screen.getByText("没有符合筛选条件的动态记录")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "清除筛选" }));
    expect(rowIds()).toHaveLength(10);

    fireEvent.change(screen.getByLabelText("动作类型"), { target: { value: "launch" } });
    const launchIds = rowIds();
    expect(launchIds.length).toBe(2);
    for (const id of launchIds) {
      expect(useWorkbenchStore.getState().activities.find((a) => a.id === id)?.action).toBe("launch");
    }

    expect(screen.getByText("最多展示最近 500 条记录")).toBeInTheDocument();
    assertStrictChinese(container);
    assertAttrsChinese(container);
  });

  it("定位存在项跳到对应目录并选中该项；对象已删除或系统项定位禁用并提示原因", async () => {
    const { container } = renderWithProviders(<ActivityView />);
    const getBtn = (entryId: string) => {
      const row = container.querySelector(`[data-entry-id="${entryId}"]`) as HTMLElement;
      return within(row).getByRole("button", { name: "定位" });
    };

    expect(getBtn("act-6")).toBeDisabled();
    expect(getBtn("act-6")).toHaveAttribute("title", "对象已不在当前目录中");

    const targetBtn = getBtn("act-3");
    expect(targetBtn).toBeEnabled();
    fireEvent.click(targetBtn);
    expect(useWorkbenchStore.getState().route).toEqual({ page: "library", mode: "folder", folderId: "folder-local" });
    expect(useWorkbenchStore.getState().selectedIds).toEqual(["item-101"]);

    await act(async () => {
      await gw.trashItems(["item-101"]);
    });
    expect(getBtn("act-3")).toBeDisabled();
    expect(getBtn("act-3")).toHaveAttribute("title", "对象已不在当前目录中");
    assertStrictChinese(container);
  });

  it("清空动态记录需二次确认，确认后仅清空动态列表", async () => {
    renderWithProviders(<ActivityView />);
    const beforeItems = useWorkbenchStore.getState().items.length;

    fireEvent.click(screen.getByRole("button", { name: "清空动态记录" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("不会影响目录、产物或电脑上的任何文件");
    const cancelBtn = dialog.querySelector("[data-confirm-cancel]") as HTMLButtonElement;
    await waitFor(() => expect(cancelBtn).toHaveFocus());

    fireEvent.click(dialog.querySelector("[data-confirm-ok]")!);
    await waitFor(() => expect(useWorkbenchStore.getState().activities).toHaveLength(0));
    expect(useWorkbenchStore.getState().items.length).toBe(beforeItems);
    expect(screen.getByText("暂无动态记录")).toBeInTheDocument();
    expect(useWorkbenchStore.getState().toasts.some((t) => t.message === "已清空动态记录")).toBe(true);
    assertStrictChinese(document.body);
  });

  it("超过 50 条记录时启用虚拟滚动并仅渲染可见窗口", async () => {
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
    Object.defineProperty(HTMLElement.prototype, "clientHeight", { value: 560, configurable: true });
    try {
      const base = useWorkbenchStore.getState().activities[0];
      const many: ActivityEntry[] = Array.from({ length: 200 }, (_, i) => ({
        ...base,
        id: `act-many-${i}`,
        summary: `第 ${i + 1} 条模拟操作记录`,
      }));
      useWorkbenchStore.setState({ activities: many });
      const { container } = renderWithProviders(<ActivityView />);
      await waitFor(() => {
        const rendered = container.querySelectorAll("[data-entry-id]");
        expect(rendered.length).toBeGreaterThan(0);
        expect(rendered.length).toBeLessThan(100);
      });
      expect(screen.getByText("最多展示最近 500 条记录")).toBeInTheDocument();
      assertStrictChinese(container);
    } finally {
      if (original) Object.defineProperty(HTMLElement.prototype, "clientHeight", original);
    }
  });
});
