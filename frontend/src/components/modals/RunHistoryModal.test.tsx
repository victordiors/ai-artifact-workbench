import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { GatewayProvider } from "../../api/gateway";
import { createMockGateway } from "../../mock/mock-gateway";
import { assertStrictChinese } from "../../test/chinese-text";
import { bindGateway, useWorkbenchStore } from "../../state/store";
import type { RunHistoryItem } from "../../types/domain";
import { RunHistoryModal } from "./RunHistoryModal";

let gw: ReturnType<typeof createMockGateway>;
let unbind: () => void;

beforeEach(() => {
  gw = createMockGateway();
  unbind = bindGateway(gw);
});

afterEach(async () => {
  cleanup();
  unbind();
  useWorkbenchStore.setState({
    modalStack: [],
    toasts: [],
    contextMenu: null,
    selectedIds: [],
    bulkMode: false,
    pendingDropTarget: null,
    drawerOpen: false,
    drawerItemId: null,
    drawerDetail: null,
    runPanelExpanded: false,
  });
  await gw.dispose();
});

function renderHistory(itemId: string, onClose: () => void) {
  return render(
    <GatewayProvider value={gw}>
      <RunHistoryModal itemId={itemId} onClose={onClose} />
    </GatewayProvider>,
  );
}

describe("RunHistoryModal", () => {
  it("展示条目名称、中文运行方式与结果，点击在运行面板查看跳转并展开面板", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    useWorkbenchStore.setState({ runPanelExpanded: false, activeRunId: null });
    renderHistory("item-101", onClose);

    expect(await screen.findByText("前端预览服务的运行历史")).toBeInTheDocument();
    expect(await screen.findByText("运行中")).toBeInTheDocument();
    expect(screen.getByText(/进行中 · /)).toBeInTheDocument();
    expect(screen.getAllByText("已退出（代码 0）").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("台内运行").length).toBeGreaterThanOrEqual(1);
    assertStrictChinese(document.body);

    await user.click(screen.getByRole("button", { name: "在运行面板查看" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(useWorkbenchStore.getState().activeRunId).toBe("run-seed-live");
    expect(useWorkbenchStore.getState().runPanelExpanded).toBe(true);
  });

  it("空历史显示纯中文空态；失败与已停止状态显示中文徽标", async () => {
    const created = await gw.createItem({ name: "尚无记录任务", kind: "command", command: "echo demo" });
    renderHistory(created.item.id, () => undefined);
    expect(await screen.findByText(/还没有运行历史/)).toBeInTheDocument();
    assertStrictChinese(document.body);
    cleanup();

    const rows: RunHistoryItem[] = [
      { id: "h1", itemId: "item-101", itemName: "前端预览服务", mode: "external_window", startedAt: Date.now() - 5000, durationMs: 4200, exitCode: 1, status: "failed", sessionId: null, availableInPanel: false },
      { id: "h2", itemId: "item-101", itemName: "前端预览服务", mode: "in_app", startedAt: Date.now() - 9000, durationMs: 1200, exitCode: null, status: "stopped", sessionId: null, availableInPanel: false },
      { id: "h3", itemId: "item-101", itemName: "前端预览服务", mode: "in_app", startedAt: Date.now() - 12000, durationMs: 0, exitCode: null, status: "failed", sessionId: null, availableInPanel: false },
    ];
    vi.spyOn(gw, "getRunHistory").mockResolvedValue(rows);
    renderHistory("item-101", () => undefined);
    await screen.findByText("已退出（代码 1）");
    expect(screen.getByText("已停止")).toBeInTheDocument();
    expect(screen.getByText("启动失败")).toBeInTheDocument();
    expect(screen.getByText("独立窗口")).toBeInTheDocument();
    assertStrictChinese(document.body);
    await waitFor(() => expect(screen.queryByText("正在读取运行历史…")).toBeNull());
  });
});
