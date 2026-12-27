import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GatewayProvider } from "../../api/gateway";
import { chooseFiles } from "../../api/shell-bridge";
import { createMockGateway, type MockGateway } from "../../mock/mock-gateway";
import { bindGateway, useWorkbenchStore } from "../../state/store";
import { ThemeProvider } from "../../theme/ThemeContext";
import { assertStrictChinese } from "../../test/chinese-text";
import { ToastRegion } from "../common/ToastRegion";
import { ConfirmDialog } from "../modals/ConfirmDialog";
import { IconPickerModal } from "../modals/IconPicker";
import { ItemEditRunSection } from "../modals/ItemEditRunSection";
import type { ItemFormState } from "../modals/ItemEditBasicSection";
import { TextFallbackModal } from "../modals/TextFallbackModal";
import { buildFolderMenuModel, buildItemMenuModel } from "../navigation/context-menu-model";
import { defaultColorForSubtype, defaultIconForSubtype } from "../../utils/defaults";
import { ClientsSettings } from "./ClientsSettings";
import { DataMigrationModal } from "./DataMigrationModal";
import { DataSettings } from "./DataSettings";
import { GeneralSettings } from "./GeneralSettings";
import { McpSettings } from "./McpSettings";

vi.mock("../../api/shell-bridge", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../api/shell-bridge")>();
  return {
    ...actual,
    chooseFiles: vi.fn(async () => [] as string[]),
    chooseDirectory: vi.fn(async () => ""),
  };
});

const chooseFilesMock = vi.mocked(chooseFiles);
const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

let gw: MockGateway;
let unbind: () => void;

beforeEach(() => {
  gw = createMockGateway({ businessBackend: true });
  unbind = bindGateway(gw);
  chooseFilesMock.mockReset().mockResolvedValue([]);
});

afterEach(async () => {
  cleanup();
  unbind?.();
  await gw.dispose();
  useWorkbenchStore.setState({ modalStack: [], toasts: [], contextMenu: null });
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
  return render(
    <GatewayProvider value={gw}>
      <ThemeProvider>
        {ui}
        <StoreModals />
        <ToastRegion />
      </ThemeProvider>
    </GatewayProvider>,
  );
}

function lastToastMessage(): string {
  const toasts = useWorkbenchStore.getState().toasts;
  return toasts.length > 0 ? toasts[toasts.length - 1].message : "";
}

describe("真实模式设置页占位切换", () => {
  it("客户端页读取快照中的实际配置路径并隐藏预览提示", async () => {
    const user = userEvent.setup();
    await gw.updateSettings({
      traeGlobalPath: "E:\\配置\\mcp.json",
      codexConfigPath: "F:\\配置\\config.toml",
      clientProjectDir: "G:\\我的项目",
    });
    wrap(<ClientsSettings />);

    expect(screen.queryByText(/界面预览模式/)).not.toBeInTheDocument();
    const globalCard = screen.getByRole("region", { name: "Trae 编辑器 · 全局配置" });
    expect(globalCard.querySelector('[data-raw-text="true"]')?.textContent).toBe("E:\\配置\\mcp.json");
    expect(within(globalCard).getByText("写入本机全局配置，对该编辑器内所有项目生效")).toBeInTheDocument();
    const projectCard = screen.getByRole("region", { name: "Trae 编辑器 · 当前项目" });
    await user.click(within(projectCard).getByRole("button", { name: /Trae 编辑器 · 当前项目/ }));
    expect(projectCard.querySelector('[data-raw-text="true"]')?.textContent).toBe(
      "G:\\我的项目\\.trae\\mcp.json",
    );
    const codexCard = screen.getByRole("region", { name: "Codex 命令行 · 全局配置" });
    await user.click(within(codexCard).getByRole("button", { name: /Codex 命令行 · 全局配置/ }));
    expect(codexCard.querySelector('[data-raw-text="true"]')?.textContent).toBe("F:\\配置\\config.toml");
    expect(within(codexCard).queryByText(/当前仅模拟/)).not.toBeInTheDocument();
  });

  it("常规页隐藏界面状态预览区，托盘说明为真实行为，可保存解释器路径", async () => {
    const user = userEvent.setup();
    wrap(<GeneralSettings />);

    expect(screen.queryByText("界面状态预览")).not.toBeInTheDocument();
    expect(screen.queryByText(/当前预览未接入托盘/)).not.toBeInTheDocument();
    expect(screen.getByText(/关闭主窗口后将最小化到系统托盘/)).toBeInTheDocument();

    const input = screen.getByLabelText("Python 解释器路径");
    await user.type(input, "C:\\Python311\\python.exe");
    await user.click(screen.getByRole("button", { name: "保存路径" }));
    await waitFor(() => expect(gw.getSnapshot().settings.pythonPath).toBe("C:\\Python311\\python.exe"));
    expect(lastToastMessage()).toBe("已保存 Python 解释器路径。");
  });

  it("MCP 页隐藏预览提示，端口占用展示中文错误并经空闲端口探测后应用", async () => {
    const user = userEvent.setup();
    const originalUpdate = gw.updateSettings.bind(gw);
    const updateSpy = vi
      .spyOn(gw, "updateSettings")
      .mockRejectedValueOnce(new Error("端口 17865 已被其他程序占用"))
      .mockImplementation((patch) => originalUpdate(patch));
    const freePortSpy = vi.spyOn(gw, "findFreePort").mockResolvedValue(17999);
    wrap(<McpSettings />);

    expect(screen.queryByText(/界面预览模式/)).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "客户端配置状态" })).toBeInTheDocument();

    const portInput = screen.getByLabelText("端口");
    await user.clear(portInput);
    await user.type(portInput, "17865");
    await user.click(screen.getByRole("button", { name: "检查并应用" }));
    expect(await screen.findByText("端口 17865 已被其他程序占用")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "改用空闲端口" }));
    await waitFor(() => expect(freePortSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(portInput).toHaveValue(17999));
    expect(updateSpy).toHaveBeenLastCalledWith({ mcpPort: 17999 });
    expect(lastToastMessage()).toContain("已改用空闲端口 17999");
    expect(screen.queryByText("端口 17865 已被其他程序占用")).not.toBeInTheDocument();
    assertStrictChinese(document.body);
  });

  it("数据页隐藏预览提示，立即备份创建新记录，导出通过保存对话框落盘", async () => {
    const user = userEvent.setup();
    const saveSpy = vi.spyOn(gw, "saveExportFile").mockResolvedValue({
      saved: true,
      path: "H:\\导出\\数据.json",
    });
    wrap(<DataSettings />);

    expect(screen.queryByText(/界面预览模式/)).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "备份与恢复" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "立即备份" }));
    await waitFor(() => expect(lastToastMessage()).toBe("已创建备份"));
    expect(lastToastMessage()).not.toContain("模拟");

    await user.click(screen.getByRole("button", { name: "导出数据" }));
    const dialog = await screen.findByRole("dialog", { name: "导出数据" });
    await user.click(within(dialog).getByRole("button", { name: "生成导出内容" }));
    const saveButton = await within(dialog).findByRole("button", { name: "保存到文件" });
    expect(within(dialog).queryByRole("button", { name: "下载数据文件" })).not.toBeInTheDocument();
    await user.click(saveButton);
    await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(1));
    expect(saveSpy.mock.calls[0][0]).toMatch(/^工作台数据-\d{8}\.json$/);
    expect(saveSpy.mock.calls[0][1]).toContain('"app": "ai-artifact-workbench"');
    await waitFor(() => expect(lastToastMessage()).toBe("数据文件已保存"));
    expect(await within(dialog).findByText("H:\\导出\\数据.json")).toBeInTheDocument();
    assertStrictChinese(document.body);
  });

  it("迁移弹窗真实模式展示等待状态，失败展示中文错误并允许重试，成功后关闭", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const changeSpy = vi
      .spyOn(gw, "changeDataDirectory")
      .mockRejectedValueOnce(new Error("目标目录没有写入权限。"));
    wrap(<DataMigrationModal onClose={onClose} />);

    expect(screen.queryByText(/预览阶段只演示/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("新数据目录"), { target: { value: "I:\\迁移目录" } });
    await user.click(screen.getByRole("button", { name: "开始迁移" }));
    expect(await screen.findByText("目标目录没有写入权限。")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    let resolveMigration: () => void = () => undefined;
    changeSpy.mockReset();
    changeSpy.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveMigration = resolve;
        }),
    );
    await user.click(screen.getByRole("button", { name: "开始迁移" }));
    expect(await screen.findByText("正在迁移数据，请稍候…")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-busy", "true");
    expect(onClose).not.toHaveBeenCalled();
    resolveMigration();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(lastToastMessage()).toBe("数据目录已迁移，原目录已保留为备份副本。");
    expect(changeSpy).toHaveBeenLastCalledWith("I:\\迁移目录");
    assertStrictChinese(document.body);
  });
});

describe("真实模式图标提取与右键菜单系统能力", () => {
  it("图标选择弹窗经选择程序文件调用提取接口并写回真实图标", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const item = gw.getSnapshot().items.find((entry) => entry.deletedAt === null && entry.subtype === "exe")!;
    chooseFilesMock.mockResolvedValue(["C:\\工具\\演示程序.exe"]);
    const extractSpy = vi.spyOn(gw, "extractAppIcon").mockResolvedValue(TINY_PNG);
    const updateSpy = vi.spyOn(gw, "updateItem");
    wrap(<IconPickerModal target="item" targetId={item.id} onClose={onClose} />);

    await user.click(screen.getByRole("button", { name: "选择程序文件…" }));
    expect(await screen.findByText("C:\\工具\\演示程序.exe")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "从程序提取图标" }));
    await waitFor(() => expect(extractSpy).toHaveBeenCalledWith("C:\\工具\\演示程序.exe"));
    expect(await screen.findByText("已从程序读取图标，保存后生效。")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "应用" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(updateSpy).toHaveBeenCalledWith(item.id, { icon: TINY_PNG, iconColor: item.iconColor });
    expect(lastToastMessage()).toBe("已更新图标与颜色");
  });

  it("编辑弹窗运行区真实模式支持按当前程序路径提取图标并显示真实自动运行说明", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const subtype = "exe" as const;
    const form: ItemFormState = {
      name: "演示程序",
      kind: "file",
      subtype,
      filePath: "C:\\工具\\演示程序.exe",
      command: "",
      shell: "cmd",
      folderId: null,
      workDir: "C:\\工具",
      description: "",
      pageUrl: "",
      tags: [],
      icon: defaultIconForSubtype(subtype),
      iconColor: defaultColorForSubtype(subtype),
      runMode: "in_app",
      launchArguments: "",
      keepWindowOpen: false,
      allowConcurrent: false,
      autoLaunch: false,
      delayText: "0",
      envRows: [],
    };
    const extractSpy = vi.spyOn(gw, "extractAppIcon").mockResolvedValue(TINY_PNG);
    wrap(
      <ItemEditRunSection
        form={form}
        errors={{}}
        delayInputRef={{ current: null }}
        onChange={onChange}
      />,
    );

    const toggle = screen.getByRole("button", { name: /图标、运行与环境变量/ });
    if (toggle.getAttribute("aria-expanded") !== "true") await user.click(toggle);
    expect(screen.getByText(/开启后，工作台启动约 1\.5 秒时按延迟秒数自动拉起该产物/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "从程序提取图标" }));
    await waitFor(() => expect(extractSpy).toHaveBeenCalledWith("C:\\工具\\演示程序.exe"));
    expect(onChange).toHaveBeenCalledWith({ icon: TINY_PNG });
    expect(screen.getByText("已从程序读取图标，保存后生效。")).toBeInTheDocument();
  });

  it("右键菜单真实模式调用系统能力，失败时给出中文错误提示", async () => {
    const item = gw
      .getSnapshot()
      .items.find((entry) => entry.deletedAt === null && entry.kind === "file" && entry.subtype !== "exe" && entry.exists);
    expect(item).toBeTruthy();
    const target = item!;
    const fileItem = {
      ...target,
      subtype: "other" as const,
      kind: "file" as const,
      exists: true,
      filePath: "C:\\工具\\说明文档.txt",
    };
    // 确保目标条目具备脚本能力以便出现「用默认程序编辑」入口。
    const scriptItem = {
      ...target,
      subtype: "script_ps" as const,
      kind: "file" as const,
      exists: true,
      filePath: "C:\\工具\\脚本.ps1",
    };
    const locationSpy = vi.spyOn(gw, "openItemLocation").mockResolvedValue(undefined);
    const propsSpy = vi.spyOn(gw, "openItemProperties").mockResolvedValue(undefined);
    const externalSpy = vi.spyOn(gw, "openItemExternal").mockRejectedValueOnce(new Error("默认程序打开失败"));

    const fileModel = buildItemMenuModel(fileItem);
    const locate = fileModel.find((entry) => entry.label === "打开所在目录")!;
    await locate.onSelect?.();
    expect(locationSpy).toHaveBeenCalledWith(fileItem.id);

    const props = fileModel.find((entry) => entry.label === "在资源管理器中查看属性")!;
    await props.onSelect?.();
    expect(propsSpy).toHaveBeenCalledWith(fileItem.id);

    const scriptModel = buildItemMenuModel(scriptItem);
    const editDefault = scriptModel.find((entry) => entry.label === "用默认程序编辑")!;
    await editDefault.onSelect?.();
    expect(externalSpy).toHaveBeenCalledWith(scriptItem.id);
    expect(lastToastMessage()).toBe("默认程序打开失败");

    const folder = gw.getSnapshot().folders.find((entry) => entry.deletedAt === null && entry.linkedPath);
    if (folder) {
      const folderSpy = vi.spyOn(gw, "openFolderLinked").mockResolvedValue(undefined);
      const folderModel = buildFolderMenuModel(folder);
      const openLinked = folderModel.find((entry) => entry.label === "打开关联目录")!;
      await openLinked.onSelect?.();
      expect(folderSpy).toHaveBeenCalledWith(folder.id);
    }
  });
});
