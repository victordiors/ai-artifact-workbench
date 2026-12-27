import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { GatewayProvider } from "../../api/gateway";
import { createMockGateway } from "../../mock/mock-gateway";
import { assertStrictChinese } from "../../test/chinese-text";
import { bindGateway, useWorkbenchStore } from "../../state/store";
import { DropImportModal } from "./DropImportModal";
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

function renderDrop(props: Parameters<typeof DropImportModal>[0]) {
  return render(
    <GatewayProvider value={gw}>
      <DropImportModal {...props} />
      <ToastRegion />
    </GatewayProvider>,
  );
}

describe("DropImportModal", () => {
  it("推断中文类型不显示扩展名、幂等行提示、默认不移动目录与动态计数汇总", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const beforeCount = gw.getSnapshot().items.length;
    renderDrop({
      paths: [
        "D:\\工具\\日志查看器\\日志查看.exe",
        "D:\\导入\\季度总结.docx",
        "D:\\导入\\说明手册.pdf",
        "D:\\导入\\清理缓存.cmd",
        "D:\\带 空格\\启动器.exe",
      ],
      folderId: "folder-office",
      onClose,
    });

    expect(screen.getByText("共识别 5 个文件，默认加入「办公效率」")).toBeInTheDocument();
    expect(screen.getAllByText("已存在，将更新")).toHaveLength(1);
    expect(screen.getAllByText("可添加")).toHaveLength(4);
    expect(screen.getByText("文字文档")).toBeInTheDocument();
    expect(screen.getByText("PDF 文档")).toBeInTheDocument();
    expect(screen.getByText("脚本（CMD）")).toBeInTheDocument();
    expect(screen.getAllByLabelText(/个文件运行方式/)).toHaveLength(3);
    expect(
      screen.getByText("路径中的空格不影响登记；后续在命令或启动参数中引用该路径时，请给路径加上引号。"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("将已存在的记录移到本次选择的目录")).not.toBeChecked();
    expect(screen.getByLabelText("添加后打开第一个产物的详情")).not.toBeChecked();
    assertStrictChinese(document.body);

    for (let i = 1; i <= 5; i++) {
      await user.click(screen.getByLabelText(`选择第 ${i} 个文件`));
    }
    const zeroBtn = screen.getByRole("button", { name: "加入工作台（0 项）" });
    expect(zeroBtn).not.toBeDisabled();
    await user.click(zeroBtn);
    expect(screen.getByText("请至少勾选一项文件")).toBeInTheDocument();

    for (let i = 1; i <= 3; i++) {
      await user.click(screen.getByLabelText(`选择第 ${i} 个文件`));
    }
    await user.click(screen.getByRole("button", { name: "加入工作台（3 项）" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(gw.getSnapshot().items.length).toBe(beforeCount + 2);
    expect(gw.getSnapshot().items.find((i) => i.id === "item-106")?.folderId).toBe("folder-local");
    expect(
      useWorkbenchStore.getState().toasts.some(
        (t) => t.message === "已加入 2 项，更新 1 项已有记录（未移动原文件）" && t.action?.kind === "undo",
      ),
    ).toBe(true);
    assertStrictChinese(document.body);
  });

  it("目标目录使用可展开树形选择并可切换归属目录", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderDrop({ paths: ["D:\\演示拖入目录\\说明.pdf"], folderId: null, onClose });
    expect(screen.getByText("共识别 1 个文件，默认加入「根级目录」")).toBeInTheDocument();

    await user.click(screen.getByLabelText("目标目录"));
    expect(screen.getByRole("button", { name: "根级目录" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "本地服务" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "展开「电商业务」" }));
    await user.click(screen.getByRole("button", { name: "本地服务" }));
    expect(screen.getByText("共识别 1 个文件，默认加入「电商业务 / 本地服务」")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "加入工作台（1 项）" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    const created = gw.getSnapshot().items.find((i) => i.name === "说明");
    expect(created?.folderId).toBe("folder-local");
    assertStrictChinese(document.body);
  });

  it("浏览器回退提示、打开第一个产物详情与取消零副作用", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderDrop({ paths: ["D:\\演示拖入目录\\说明.pdf"], folderId: null, browserFallback: true, onClose });
    expect(screen.getByText("浏览器预览无法读取完整磁盘路径，以下为可修改的演示路径")).toBeInTheDocument();
    expect(screen.getByText("共识别 1 个文件，默认加入「根级目录」")).toBeInTheDocument();
    await user.click(screen.getByLabelText("添加后打开第一个产物的详情"));
    await user.click(screen.getByRole("button", { name: "加入工作台（1 项）" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(useWorkbenchStore.getState().drawerOpen).toBe(true);
    expect(useWorkbenchStore.getState().drawerItemId).not.toBeNull();

    cleanup();
    useWorkbenchStore.setState({ drawerOpen: false, drawerItemId: null, drawerDetail: null, toasts: [] });
    const beforeCount = gw.getSnapshot().items.length;
    const onCancel = vi.fn();
    renderDrop({ paths: ["D:\\另一个\\新工具.exe"], folderId: null, onClose: onCancel });
    await user.type(screen.getByLabelText("第 1 个文件名称"), "改过的名字");
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(gw.getSnapshot().items.length).toBe(beforeCount);
  });
});
