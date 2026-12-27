import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { GatewayProvider } from "../../api/gateway";
import { createMockGateway } from "../../mock/mock-gateway";
import { assertStrictChinese } from "../../test/chinese-text";
import { bindGateway, useWorkbenchStore } from "../../state/store";
import { FolderEditModal } from "./FolderEditModal";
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

function renderFolder(props: Parameters<typeof FolderEditModal>[0]) {
  return render(
    <GatewayProvider value={gw}>
      <FolderEditModal {...props} />
      <ToastRegion />
    </GatewayProvider>,
  );
}

describe("FolderEditModal", () => {
  it("空名称报错聚焦，合法输入创建目录并提示", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderFolder({ onClose });
    const submit = screen.getByRole("button", { name: "创建" });
    expect(submit).not.toBeDisabled();
    await user.click(submit);
    expect(await screen.findByText("请填写目录名称")).toBeInTheDocument();
    expect(screen.getByLabelText("目录名称")).toHaveFocus();
    expect(screen.getByLabelText("目录名称")).toHaveAttribute("aria-invalid", "true");

    await user.type(screen.getByLabelText("目录名称"), "季度归档");
    await user.type(screen.getByLabelText("关联项目目录"), "D:\\资料\\季度归档");
    await user.click(submit);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    const created = useWorkbenchStore.getState().folders.find((f) => f.name === "季度归档")!;
    expect(created.linkedPath).toBe("D:\\资料\\季度归档");
    assertStrictChinese(document.body);
  });

  it("同级重名由网关报错行内保留输入", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderFolder({ parentId: "folder-trade", onClose });
    const input = screen.getByLabelText("目录名称");
    await user.type(input, "本地服务");
    await user.click(screen.getByRole("button", { name: "创建" }));
    expect(await screen.findByText(/同级目录下已存在名为「本地服务」的目录/)).toBeInTheDocument();
    expect((input as HTMLInputElement).value).toBe("本地服务");
    expect(onClose).not.toHaveBeenCalled();
    assertStrictChinese(document.body);
  });

  it("编辑时上级目录排除自身与后代，支持聚焦关联目录字段并移动父级", async () => {
    const user = userEvent.setup();
    renderFolder({ folderId: "folder-trade", onClose: () => undefined });
    await user.click(screen.getByLabelText("上级目录"));
    expect(screen.getByRole("button", { name: "根级目录" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "电商业务" })).toBeNull();
    expect(screen.queryByRole("button", { name: "本地服务" })).toBeNull();
    expect(screen.queryByRole("button", { name: "发布与运维" })).toBeNull();
    expect(screen.getByRole("button", { name: "数据处理" })).toBeInTheDocument();
    assertStrictChinese(document.body);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: "数据处理" })).toBeNull();
    cleanup();

    const onClose = vi.fn();
    renderFolder({ folderId: "folder-local", focusField: "linkedPath", onClose });
    const linkedInput = screen.getByLabelText("关联项目目录");
    await waitFor(() => expect(linkedInput).toHaveFocus());
    await user.click(screen.getByLabelText("上级目录"));
    expect(screen.queryByRole("button", { name: "本地服务" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "数据处理" }));
    await user.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(useWorkbenchStore.getState().folders.find((f) => f.id === "folder-local")?.parentId).toBe("folder-data");
  });
});
