import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { GatewayProvider } from "../../api/gateway";
import { createMockGateway } from "../../mock/mock-gateway";
import { assertStrictChinese } from "../../test/chinese-text";
import { bindGateway, useWorkbenchStore } from "../../state/store";
import { PRESET_COLORS } from "../icons/AppIcon";
import { ToastRegion } from "../common/ToastRegion";
import { IconPickerModal, IconPickerPanel } from "./IconPicker";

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

describe("IconPicker", () => {
  it("分组展示、中文名称与分组名搜索、色板选择与应用回调", async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    const onCancel = vi.fn();
    render(
      <IconPickerPanel icon="star" color="#0B7268" onApply={onApply} onCancel={onCancel} />,
    );
    expect(screen.getByRole("heading", { name: "选择图标" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "选择颜色" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "常用" })).toBeInTheDocument();

    const search = screen.getByPlaceholderText("搜索图标名称");
    await user.type(search, "数据库");
    const dbBtn = screen.getByRole("button", { name: "数据库" });
    await user.click(dbBtn);
    expect(dbBtn).toHaveAttribute("aria-pressed", "true");

    await user.clear(search);
    await user.type(search, "工具");
    expect(screen.getByRole("button", { name: "扳手工具" })).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, "不存在的图标词");
    expect(screen.getByText("没有找到匹配的图标，请换个中文名称试试。")).toBeInTheDocument();
    await user.clear(search);

    const colorBtn = screen.getByRole("button", { name: "选择颜色 2" });
    await user.click(colorBtn);
    expect(colorBtn).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "应用" }));
    expect(onApply).toHaveBeenCalledWith({ icon: "database", color: PRESET_COLORS[1] });
    assertStrictChinese(document.body);
  });

  it("取消回调、定位高亮与恢复默认图标颜色", async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    const onCancel = vi.fn();
    render(
      <IconPickerPanel icon="star" color="#DC2626" initialTab="color" onApply={onApply} onCancel={onCancel} />,
    );
    expect(document.querySelector('[data-section="color"]')).toHaveAttribute("data-highlight", "true");
    expect(document.querySelector('[data-section="icon"]')).toHaveAttribute("data-highlight", "false");
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "恢复默认图标与颜色" }));
    await user.click(screen.getByRole("button", { name: "应用" }));
    expect(onApply).toHaveBeenCalledWith({ icon: "folder", color: "#0B7268" });
    assertStrictChinese(document.body);
  });

  it("上传图片拒绝非法类型与超过 2 兆的文件，合法图片读取成功", async () => {
    const onApply = vi.fn();
    render(
      <IconPickerPanel icon="folder" color="#0B7268" onApply={onApply} onCancel={() => undefined} />,
    );
    const fileInput = screen.getByLabelText("选择要上传的图片文件") as HTMLInputElement;

    fireEvent.change(fileInput, { target: { files: [new File(["gif"], "动图.gif", { type: "image/gif" })] } });
    expect(await screen.findByText(/图片格式不支持/)).toBeInTheDocument();

    const big = new File(["x"], "大图.png", { type: "image/png" });
    Object.defineProperty(big, "size", { value: 2 * 1024 * 1024 + 1 });
    fireEvent.change(fileInput, { target: { files: [big] } });
    expect(await screen.findByText("图片大小不能超过 2 兆，请换一张较小的图片")).toBeInTheDocument();
    expect(screen.queryByText(/MB/i)).toBeNull();
    assertStrictChinese(document.body);

    fireEvent.change(fileInput, { target: { files: [new File(["png-bytes"], "小图.png", { type: "image/png" })] } });
    await waitFor(() => expect(document.querySelector('img[src^="data:image/png;base64,"]')).not.toBeNull());
    await userEvent.click(screen.getByRole("button", { name: "应用" }));
    expect(onApply.mock.calls[0][0].icon.startsWith("data:image/png;base64,")).toBe(true);
  });

  it("从程序提取图标使用示意图标并给出预览提示", async () => {
    const onApply = vi.fn();
    render(
      <IconPickerPanel icon="folder" color="#0B7268" onApply={onApply} onCancel={() => undefined} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "从程序提取图标" }));
    expect(screen.getByText("预览阶段使用示意图标，接入桌面端后自动读取程序自带图标")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "应用" }));
    expect(onApply).toHaveBeenCalledWith({ icon: "app-window", color: "#0B7268" });
  });

  it("IconPickerModal 应用后更新产物与目录的图标颜色并提示", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <GatewayProvider value={gw}>
        <IconPickerModal target="item" targetId="item-106" onClose={onClose} />
        <ToastRegion />
      </GatewayProvider>,
    );
    await user.click(screen.getByRole("button", { name: "星标" }));
    await user.click(screen.getByRole("button", { name: "应用" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(useWorkbenchStore.getState().items.find((i) => i.id === "item-106")?.icon).toBe("star");
    expect(useWorkbenchStore.getState().toasts.some((t) => t.message === "已更新图标与颜色")).toBe(true);
    assertStrictChinese(document.body);

    cleanup();
    const onFolderClose = vi.fn();
    render(
      <GatewayProvider value={gw}>
        <IconPickerModal target="folder" targetId="folder-office" initialTab="icon" onClose={onFolderClose} />
      </GatewayProvider>,
    );
    await user.click(screen.getByRole("button", { name: "调色板" }));
    await user.click(screen.getByRole("button", { name: "应用" }));
    await waitFor(() => expect(onFolderClose).toHaveBeenCalledTimes(1));
    expect(useWorkbenchStore.getState().folders.find((f) => f.id === "folder-office")?.icon).toBe("palette");
  });
});
