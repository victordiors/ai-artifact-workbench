import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { GatewayProvider } from "../../api/gateway";
import { createMockGateway } from "../../mock/mock-gateway";
import { assertStrictChinese } from "../../test/chinese-text";
import { bindGateway, useWorkbenchStore } from "../../state/store";
import { MoveItemsModal } from "./MoveItemsModal";
import { ToastRegion } from "../common/ToastRegion";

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
  });
  await gw.dispose();
});

function renderMove(props: Parameters<typeof MoveItemsModal>[0]) {
  return render(
    <GatewayProvider value={gw}>
      <MoveItemsModal {...props} />
      <ToastRegion />
    </GatewayProvider>,
  );
}

describe("MoveItemsModal", () => {
  it("搜索目录并移动产物调用 store.moveItems 带撤销提示", async () => {
    const user = userEvent.setup();
    useWorkbenchStore.setState({ selectedIds: ["item-126"], bulkMode: true });
    const onClose = vi.fn();
    renderMove({ itemIds: ["item-126"], onClose });
    await user.click(screen.getByLabelText("目标目录"));
    await user.type(screen.getByPlaceholderText("搜索目录"), "办公效率");
    await user.click(screen.getByRole("button", { name: "办公效率" }));
    await user.click(screen.getByRole("button", { name: "确认" }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(gw.getSnapshot().items.find((i) => i.id === "item-126")?.folderId).toBe("folder-office");
    expect(useWorkbenchStore.getState().selectedIds).toHaveLength(0);
    expect(useWorkbenchStore.getState().toasts.some((t) => t.action?.kind === "undo")).toBe(true);
    assertStrictChinese(document.body);
  });

  it("移动目录到自身下级时防环错误行内持久展示且不关闭", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderMove({ itemIds: [], folderIds: ["folder-trade"], onClose });
    await user.click(screen.getByLabelText("目标目录"));
    await user.click(screen.getByRole("button", { name: "展开「电商业务」" }));
    await user.click(screen.getByRole("button", { name: "本地服务" }));
    await user.click(screen.getByRole("button", { name: "确认" }));

    expect(await screen.findByText("不能移动到自身或下级目录中。")).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(screen.getByText("不能移动到自身或下级目录中。")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(gw.getSnapshot().folders.find((f) => f.id === "folder-trade")?.parentId).toBeNull();
    assertStrictChinese(document.body);
  });

  it("树形目录默认折叠、逐级展开，支持根级目录与内联新建目录并移动目录", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderMove({ itemIds: [], folderIds: ["folder-office"], onClose });
    await user.click(screen.getByLabelText("目标目录"));
    expect(screen.getByRole("button", { name: "根级目录" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "电商业务" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "本地服务" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "展开「电商业务」" }));
    expect(screen.getByRole("button", { name: "本地服务" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "收起「电商业务」" }));
    expect(screen.queryByRole("button", { name: "本地服务" })).toBeNull();
    assertStrictChinese(document.body);

    await user.click(screen.getByRole("button", { name: "根级目录" }));
    await user.type(screen.getByLabelText("内联新建目录"), "搬迁暂存");
    await user.click(screen.getByRole("button", { name: "创建并选中" }));
    await waitFor(() => expect(useWorkbenchStore.getState().folders.some((f) => f.name === "搬迁暂存")).toBe(true));
    const created = useWorkbenchStore.getState().folders.find((f) => f.name === "搬迁暂存")!;
    await waitFor(() => expect(screen.getByLabelText("目标目录")).toHaveTextContent("搬迁暂存"));

    await user.click(screen.getByRole("button", { name: "确认" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(useWorkbenchStore.getState().folders.find((f) => f.id === "folder-office")?.parentId).toBe(created.id);
    expect(useWorkbenchStore.getState().toasts.some((t) => t.message === "已移动目录" && t.action?.kind === "undo")).toBe(true);
  });
});
