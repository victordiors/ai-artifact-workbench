import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { GatewayProvider } from "../../api/gateway";
import { createMockGateway } from "../../mock/mock-gateway";
import { assertStrictChinese } from "../../test/chinese-text";
import { bindGateway, useWorkbenchStore } from "../../state/store";
import { RelocateModal } from "./RelocateModal";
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

function renderRelocate(itemId: string, onClose: () => void) {
  return render(
    <GatewayProvider value={gw}>
      <RelocateModal itemId={itemId} onClose={onClose} />
      <ToastRegion />
    </GatewayProvider>,
  );
}

describe("RelocateModal", () => {
  it("字段级拖放 handler 只回填输入框，不打开批量导入弹窗", async () => {
    renderRelocate("item-111", () => undefined);
    expect(useWorkbenchStore.getState().pendingDropTarget).toBe("relocate-drop-zone");
    expect(screen.getByText("D:\\旧工具\\旧版开票.exe")).toHaveAttribute("data-raw-text", "true");

    act(() => {
      useWorkbenchStore.getState().receiveFilesDropped({
        paths: ["D:\\新位置\\新版开票工具.exe"],
        targetId: "workspace-drop-zone",
        folderId: "",
      });
    });
    expect((screen.getByLabelText("新文件路径") as HTMLInputElement).value).toBe("D:\\新位置\\新版开票工具.exe");
    expect(useWorkbenchStore.getState().modalStack).toHaveLength(0);
    expect(useWorkbenchStore.getState().modalStack.some((m) => m.type === "drop-import")).toBe(false);
    assertStrictChinese(document.body);
  });

  it("原生壳下外部文件 drop 冒泡到 documentElement 由壳解析真实路径，不填浏览器模拟路径", () => {
    shellFlags.nativeShell = true;
    renderRelocate("item-111", () => undefined);
    const docListener = vi.fn();
    document.documentElement.addEventListener("drop", docListener);
    try {
      const zone = document.getElementById("relocate-drop-zone")!;
      const file = new File(["demo"], "原生文件.pdf", { type: "application/pdf" });
      const ev = new Event("drop", { bubbles: true, cancelable: true });
      Object.defineProperty(ev, "dataTransfer", { value: { types: ["Files"], files: [file], items: [] } });
      act(() => { zone.dispatchEvent(ev); });

      expect(docListener).toHaveBeenCalledTimes(1);
      expect((screen.getByLabelText("新文件路径") as HTMLInputElement).value).toBe("");

      act(() => {
        useWorkbenchStore.getState().receiveFilesDropped({
          paths: ["C:\\真实磁盘目录\\原生文件.pdf"],
          targetId: "relocate-drop-zone",
          folderId: "",
        });
      });
      expect((screen.getByLabelText("新文件路径") as HTMLInputElement).value).toBe("C:\\真实磁盘目录\\原生文件.pdf");
      expect(useWorkbenchStore.getState().modalStack.some((m) => m.type === "drop-import")).toBe(false);
      assertStrictChinese(document.body);
    } finally {
      document.documentElement.removeEventListener("drop", docListener);
    }
  });

  it("空路径报错保留输入，成功后更新路径并给出撤销提示", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderRelocate("item-111", onClose);
    const input = screen.getByLabelText("新文件路径");
    await user.click(screen.getByRole("button", { name: "确认" }));
    expect(await screen.findByText("请填写或选择新的文件路径。")).toBeInTheDocument();
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(onClose).not.toHaveBeenCalled();

    await user.type(input, "D:\\恢复目录\\新版开票工具.exe");
    await user.click(screen.getByRole("button", { name: "确认" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    const updated = gw.getSnapshot().items.find((i) => i.id === "item-111")!;
    expect(updated.filePath).toBe("D:\\恢复目录\\新版开票工具.exe");
    expect(updated.exists).toBe(true);
    expect(
      useWorkbenchStore.getState().toasts.some(
        (t) => t.message === "已更新文件路径，记录已恢复正常使用" && t.action?.kind === "undo",
      ),
    ).toBe(true);
    assertStrictChinese(document.body);
  });

  it("网关失败时行内中文报错并保留输入内容", async () => {
    vi.spyOn(gw, "relocateItem").mockRejectedValueOnce(new Error("该文件正被占用，请关闭后再试。"));
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderRelocate("item-111", onClose);
    const input = screen.getByLabelText("新文件路径");
    await user.type(input, "D:\\占用目录\\工具.exe");
    await user.click(screen.getByRole("button", { name: "确认" }));
    expect(await screen.findByText("该文件正被占用，请关闭后再试。")).toBeInTheDocument();
    expect((input as HTMLInputElement).value).toBe("D:\\占用目录\\工具.exe");
    expect(onClose).not.toHaveBeenCalled();
    assertStrictChinese(document.body);
  });
});
