import { useState, type ReactNode } from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { GatewayProvider } from "../../api/gateway";
import { createMockGateway } from "../../mock/mock-gateway";
import { assertStrictChinese } from "../../test/chinese-text";
import { bindGateway, useWorkbenchStore } from "../../state/store";
import { ConfirmDialog } from "./ConfirmDialog";
import { ItemEditModal } from "./ItemEditModal";
import { ToastRegion } from "../common/ToastRegion";

const shellFlags = vi.hoisted(() => ({ nativeShell: false }));
vi.mock("../../api/shell-bridge", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../api/shell-bridge")>();
  return { ...actual, isNativeShell: () => shellFlags.nativeShell };
});

let gw: ReturnType<typeof createMockGateway>;
let unbind: () => void;

beforeEach(() => {
  shellFlags.nativeShell = false;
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

function renderModal(ui: ReactNode) {
  return render(
    <GatewayProvider value={gw}>
      {ui}
      <ToastRegion />
    </GatewayProvider>,
  );
}

function DirtyHost({ onClosed }: { onClosed: () => void }) {
  const [open, setOpen] = useState(true);
  const stack = useWorkbenchStore((s) => s.modalStack);
  return (
    <GatewayProvider value={gw}>
      {open && (
        <ItemEditModal
          onClose={() => {
            setOpen(false);
            onClosed();
          }}
        />
      )}
      {stack.map((m) =>
        m.type === "confirm" ? (
          <ConfirmDialog
            key={m.id}
            title={m.title}
            message={m.message}
            confirmLabel={m.confirmLabel}
            tone={m.tone}
            onConfirm={m.onConfirm}
            onClose={() => useWorkbenchStore.getState().closeModal(m.id)}
          />
        ) : null,
      )}
    </GatewayProvider>
  );
}

describe("ItemEditModal", () => {
  it("保存按钮不预置 disabled，空名称与空路径报错并聚焦第一个错误项", async () => {
    const user = userEvent.setup();
    renderModal(<ItemEditModal onClose={() => undefined} />);
    const save = screen.getByRole("button", { name: "添加" });
    expect(save).not.toBeDisabled();
    await user.click(save);

    const nameInput = screen.getByLabelText("名称");
    const pathInput = screen.getByLabelText("文件路径");
    expect(await screen.findByText("请填写名称")).toBeInTheDocument();
    expect(screen.getByText("请填写或选择文件路径")).toBeInTheDocument();
    expect(nameInput).toHaveAttribute("aria-invalid", "true");
    expect(nameInput).toHaveAttribute("aria-describedby", "item-name-error");
    expect(pathInput).toHaveAttribute("aria-invalid", "true");
    expect(nameInput).toHaveFocus();

    await user.type(pathInput, "D:\\工具\\订单助手.exe");
    expect((nameInput as HTMLInputElement).value).toBe("订单助手");
    await user.clear(nameInput);
    await user.click(screen.getByRole("button", { name: "添加" }));
    expect(await screen.findByText("请填写名称")).toBeInTheDocument();
    expect((pathInput as HTMLInputElement).value).toBe("D:\\工具\\订单助手.exe");
    expect((nameInput as HTMLInputElement).value).toBe("");
    assertStrictChinese(document.body);
  });

  it("机器编号式名称给出可读建议，点击建议名称后保存写入网关", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderModal(<ItemEditModal onClose={onClose} />);
    const nameInput = screen.getByLabelText("名称") as HTMLInputElement;
    await user.type(screen.getByLabelText("文件路径"), "D:\\资料\\20261226\\a3f9c2e1b4d7f6a8.png");
    expect(nameInput.value).toBe("20261226 · 图片");

    await user.clear(nameInput);
    await user.type(nameInput, "a3f9c2e1b4d7f6a8");
    expect(screen.getByText("名称像自动生成的编号，建议改成更容易识别的名称")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /使用建议名称/ }));
    expect(nameInput.value).toBe("20261226 · 图片");
    await user.click(screen.getByRole("button", { name: "添加" }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(gw.getSnapshot().items.some((i) => i.name === "20261226 · 图片")).toBe(true);
    assertStrictChinese(document.body);
  });

  it("字段级原生拖放与浏览器 HTML5 拖放都回填路径并自动带出名称与类型", async () => {
    renderModal(<ItemEditModal onClose={() => undefined} />);
    expect(useWorkbenchStore.getState().pendingDropTarget).toBe("item-file-drop-zone");
    expect(document.getElementById("item-file-drop-zone")).toHaveAttribute("data-file-drop-target");

    act(() => {
      useWorkbenchStore.getState().receiveFilesDropped({
        paths: ["D:\\演示资料\\季度对账明细.pdf"],
        targetId: "item-file-drop-zone",
        folderId: "",
      });
    });
    expect((screen.getByLabelText("文件路径") as HTMLInputElement).value).toBe("D:\\演示资料\\季度对账明细.pdf");
    expect((screen.getByLabelText("名称") as HTMLInputElement).value).toBe("季度对账明细");
    expect(useWorkbenchStore.getState().modalStack.filter((m) => m.type === "drop-import")).toHaveLength(0);

    const zone = document.getElementById("item-file-drop-zone")!;
    const file = new File(["demo"], "值班安排.docx", { type: "application/octet-stream" });
    act(() => fireHtml5Drop(zone, file));
    expect((screen.getByLabelText("文件路径") as HTMLInputElement).value).toBe("D:\\演示拖入目录\\值班安排.docx");
    expect((screen.getByLabelText("名称") as HTMLInputElement).value).toBe("值班安排");
    assertStrictChinese(document.body);
  });

  it("原生壳下字段投放区 drop 冒泡到 documentElement，由壳回传真实路径而非模拟路径", () => {
    shellFlags.nativeShell = true;
    renderModal(<ItemEditModal onClose={() => undefined} />);
    const docListener = vi.fn();
    document.documentElement.addEventListener("drop", docListener);
    try {
      const zone = document.getElementById("item-file-drop-zone")!;
      const file = new File(["demo"], "真实值班表.pdf", { type: "application/pdf" });
      const ev = new Event("drop", { bubbles: true, cancelable: true });
      Object.defineProperty(ev, "dataTransfer", { value: { types: ["Files"], files: [file], items: [] } });
      act(() => { zone.dispatchEvent(ev); });

      expect(docListener).toHaveBeenCalledTimes(1);
      expect((screen.getByLabelText("文件路径") as HTMLInputElement).value).toBe("");

      act(() => {
        useWorkbenchStore.getState().receiveFilesDropped({
          paths: ["C:\\真实资料目录\\真实值班表.pdf"],
          targetId: "item-file-drop-zone",
          folderId: "",
        });
      });
      expect((screen.getByLabelText("文件路径") as HTMLInputElement).value).toBe("C:\\真实资料目录\\真实值班表.pdf");
      expect((screen.getByLabelText("名称") as HTMLInputElement).value).toBe("真实值班表");
      expect(useWorkbenchStore.getState().modalStack.some((m) => m.type === "drop-import")).toBe(false);
      assertStrictChinese(document.body);
    } finally {
      document.documentElement.removeEventListener("drop", docListener);
    }
  });

  it("切换为启动命令、选择 PowerShell 并创建命令记录", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderModal(<ItemEditModal initialKind="command" onClose={onClose} />);
    expect(screen.getByRole("button", { name: /^启动命令/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("仅保存在这条记录中，卡片与列表不会显示。")).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "PowerShell" }));
    expect(screen.getByRole("radio", { name: "PowerShell" })).toBeChecked();
    await user.type(screen.getByLabelText("名称"), "服务巡检命令");
    await user.type(screen.getByLabelText("完整命令"), "Get-Service");
    await user.click(screen.getByRole("button", { name: "添加" }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    const created = gw.getSnapshot().items.find((i) => i.name === "服务巡检命令")!;
    expect(created.kind).toBe("command");
    expect((await gw.getItemDetail(created.id)).shell).toBe("powershell");
    assertStrictChinese(document.body);
  });

  it("编辑命令记录切换类型显示影响提示；延迟越界报错且不静默改值；敏感环境变量遮罩可切换", async () => {
    const user = userEvent.setup();
    renderModal(<ItemEditModal itemId="item-101" onClose={() => undefined} />);
    await screen.findByDisplayValue("前端预览服务");
    expect(screen.getByLabelText(/延迟秒数/)).toBeInTheDocument();

    const delayInput = screen.getByLabelText(/延迟秒数/);
    await user.clear(delayInput);
    await user.type(delayInput, "301");
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(await screen.findByText("延迟秒数需为 0 到 300 之间的整数。")).toBeInTheDocument();
    expect((delayInput as HTMLInputElement).value).toBe("301");
    expect(delayInput).toHaveAttribute("aria-invalid", "true");

    const keyInputs = screen.getAllByLabelText("环境变量键名") as HTMLInputElement[];
    const valueInputs = screen.getAllByLabelText("环境变量值") as HTMLInputElement[];
    const sensitiveIdx = keyInputs.findIndex((el) => el.value === "API_TOKEN");
    const normalIdx = keyInputs.findIndex((el) => el.value === "PORT");
    expect(sensitiveIdx).toBeGreaterThanOrEqual(0);
    expect(valueInputs[sensitiveIdx]).toHaveAttribute("type", "password");
    expect(valueInputs[normalIdx]).toHaveAttribute("type", "text");

    await user.click(screen.getByRole("button", { name: "临时显示此值" }));
    expect(valueInputs[sensitiveIdx]).toHaveAttribute("type", "text");
    await user.click(screen.getByRole("button", { name: "隐藏此值" }));
    expect(valueInputs[sensitiveIdx]).toHaveAttribute("type", "password");

    await user.click(screen.getByRole("button", { name: /^文件 \/ 脚本/ }));
    expect(screen.getByText(/已切换产物类型/)).toBeInTheDocument();
    assertStrictChinese(document.body);
  });

  it("编辑保存写入网关、刷新已打开的详情抽屉并提示", async () => {
    const user = userEvent.setup();
    await useWorkbenchStore.getState().openDrawer("item-105");
    const onClose = vi.fn();
    renderModal(<ItemEditModal itemId="item-105" onClose={onClose} />);
    const nameInput = await screen.findByDisplayValue("订单客户端");
    await user.clear(nameInput);
    await user.type(nameInput, "订单桌面助手");
    await user.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect((await gw.getItemDetail("item-105")).name).toBe("订单桌面助手");
    expect(useWorkbenchStore.getState().drawerDetail?.name).toBe("订单桌面助手");
    expect(useWorkbenchStore.getState().toasts.some((t) => t.message === "已保存「订单桌面助手」的修改")).toBe(true);
    assertStrictChinese(document.body);
  });

  it("编辑弹窗可配置页面地址，保存时规范化并在非法时提示", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderModal(<ItemEditModal itemId="item-129" onClose={onClose} />);
    const pageInput = await screen.findByLabelText("页面地址（可选）");
    expect((pageInput as HTMLInputElement).value).toBe("http://127.0.0.1:4173");

    await user.clear(pageInput);
    await user.type(pageInput, "ftp://example.com/app");
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(await screen.findByText("页面地址仅支持普通网页链接，不支持其他协议。")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    await user.clear(pageInput);
    await user.type(pageInput, "127.0.0.1:8080/status");
    await user.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect((await gw.getItemDetail("item-129")).pageUrl).toBe("http://127.0.0.1:8080/status");
    assertStrictChinese(document.body);
  });

  it("有未保存修改时关闭弹出放弃确认，未修改时直接关闭", async () => {
    const user = userEvent.setup();
    const onClosed = vi.fn();
    const { unmount } = render(<DirtyHost onClosed={onClosed} />);
    const nameInput = await screen.findByLabelText("名称");
    await user.type(nameInput, "临时名称");
    await user.click(screen.getByRole("button", { name: "关闭添加产物" }));
    expect(await screen.findByText("放弃未保存的修改？")).toBeInTheDocument();
    expect(onClosed).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "放弃修改" }));
    await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
    unmount();

    const onCloseClean = vi.fn();
    renderModal(<ItemEditModal onClose={onCloseClean} />);
    await user.click(screen.getByRole("button", { name: "关闭添加产物" }));
    expect(onCloseClean).toHaveBeenCalledTimes(1);
    expect(useWorkbenchStore.getState().modalStack.filter((m) => m.type === "confirm")).toHaveLength(0);
  });
});

function fireHtml5Drop(zone: HTMLElement, file: File) {
  const event = new Event("drop", { bubbles: true, cancelable: true }) as DragEvent;
  Object.defineProperty(event, "dataTransfer", {
    value: { types: ["Files"], files: [file] },
  });
  zone.dispatchEvent(event);
}
