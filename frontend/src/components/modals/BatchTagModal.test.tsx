import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { GatewayProvider } from "../../api/gateway";
import { createMockGateway } from "../../mock/mock-gateway";
import { assertStrictChinese } from "../../test/chinese-text";
import { bindGateway, useWorkbenchStore } from "../../state/store";
import { BatchTagModal } from "./BatchTagModal";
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

function renderBatch(itemIds: string[], onClose: () => void) {
  return render(
    <GatewayProvider value={gw}>
      <BatchTagModal itemIds={itemIds} onClose={onClose} />
      <ToastRegion />
    </GatewayProvider>,
  );
}

describe("BatchTagModal", () => {
  it("空标签报错不关闭；添加标签成功写入多条记录并给出撤销提示", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderBatch(["item-112", "item-115"], onClose);
    await user.click(screen.getByRole("button", { name: "确认" }));
    expect(await screen.findByText("请先输入或选用至少一个标签。")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText("标签"), "重点核对{enter}");
    await user.click(screen.getByRole("button", { name: "确认" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect((await gw.getItemDetail("item-112")).tags).toContain("重点核对");
    expect((await gw.getItemDetail("item-115")).tags).toContain("重点核对");
    expect(
      useWorkbenchStore.getState().toasts.some(
        (t) => t.message === "已为 2 项产物更新标签" && t.action?.kind === "undo",
      ),
    ).toBe(true);
    assertStrictChinese(document.body);
  });

  it("切换移除模式移除现有标签", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderBatch(["item-101", "item-102"], onClose);
    await user.click(screen.getByRole("radio", { name: "移除标签" }));
    await user.click(screen.getByRole("button", { name: "常用" }));
    await user.click(screen.getByRole("button", { name: "确认" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect((await gw.getItemDetail("item-101")).tags).not.toContain("常用");
    expect((await gw.getItemDetail("item-102")).tags).not.toContain("常用");
    expect((await gw.getItemDetail("item-101")).tags).toContain("本地服务");
  });
});
