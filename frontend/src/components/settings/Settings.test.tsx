import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { GatewayProvider } from "../../api/gateway";
import { createMockGateway, type MockGateway } from "../../mock/mock-gateway";
import { bindGateway, useWorkbenchStore } from "../../state/store";
import { ThemeProvider } from "../../theme/ThemeContext";
import { assertStrictChinese } from "../../test/chinese-text";
import { ConfirmDialog } from "../modals/ConfirmDialog";
import { TextFallbackModal } from "../modals/TextFallbackModal";
import { ToastRegion } from "../common/ToastRegion";
import { ClientsSettings } from "./ClientsSettings";
import { DataSettings } from "./DataSettings";
import { GeneralSettings } from "./GeneralSettings";
import { McpSettings } from "./McpSettings";

let gw: MockGateway;
let unbind: () => void;

beforeEach(() => {
  gw = createMockGateway();
  unbind = bindGateway(gw);
});

afterEach(async () => {
  cleanup();
  unbind?.();
  await gw.dispose();
  useWorkbenchStore.setState({ modalStack: [], toasts: [], runPanelExpanded: false });
  useWorkbenchStore.getState().setTheme("qingmo");
  useWorkbenchStore.getState().setViewMode("grid");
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

function renderSettings(ui: ReactNode) {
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

function makeFile(content: string, name: string): File {
  const file = new File([content], name, { type: "application/json" });
  Object.defineProperty(file, "text", { value: async () => content, configurable: true });
  return file;
}

function hasRawTextContaining(fragment: string): boolean {
  return Array.from(document.querySelectorAll('[data-raw-text="true"]')).some((el) =>
    el.textContent?.includes(fragment),
  );
}

describe("GeneralSettings 与界面状态预览", () => {
  it("主题、默认视图与开关即时生效，托盘开关固定开启并提示，businessBackend 控制预览区显隐", async () => {
    const user = userEvent.setup();
    renderSettings(<GeneralSettings />);

    const wulanBtn = screen.getByRole("button", { name: "雾蓝" });
    await user.click(wulanBtn);
    expect(useWorkbenchStore.getState().theme).toBe("wulan");
    expect(wulanBtn).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "夜幕" }));
    expect(useWorkbenchStore.getState().theme).toBe("yemu");
    await user.click(screen.getByRole("button", { name: "青墨" }));
    expect(useWorkbenchStore.getState().theme).toBe("qingmo");

    await user.click(screen.getByRole("button", { name: "列表" }));
    expect(useWorkbenchStore.getState().viewMode).toBe("list");
    expect(screen.getByRole("button", { name: "列表" })).toHaveAttribute("aria-pressed", "true");

    const subSwitch = screen.getByRole("switch", { name: "显示子目录卡片" });
    const prevSub = useWorkbenchStore.getState().showSubfolders;
    await user.click(subSwitch);
    expect(useWorkbenchStore.getState().showSubfolders).toBe(!prevSub);

    const favSwitch = screen.getByRole("switch", { name: "收藏优先排序" });
    const prevFav = useWorkbenchStore.getState().favoriteFirst;
    await user.click(favSwitch);
    expect(useWorkbenchStore.getState().favoriteFirst).toBe(!prevFav);

    expect(screen.queryByRole("switch", { name: "关闭主窗口时隐藏到系统托盘" })).not.toBeInTheDocument();
    expect(screen.getByText("固定开启")).toBeInTheDocument();

    const loginSwitch = screen.getByRole("switch", { name: "开机自动启动工作台" });
    await user.click(loginSwitch);
    await waitFor(() => expect(gw.getSnapshot().settings.openAtLogin).toBe(true));

    expect(screen.getByText("界面状态预览")).toBeInTheDocument();
    await act(async () => {
      useWorkbenchStore.setState((s) => ({ capabilities: { ...s.capabilities, businessBackend: true } }));
    });
    expect(screen.queryByText("界面状态预览")).not.toBeInTheDocument();

    await act(async () => {
      useWorkbenchStore.setState((s) => ({ capabilities: { ...s.capabilities, businessBackend: false } }));
    });
    expect(screen.getByText("界面状态预览")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "切换端口占用提示" }));
    await waitFor(() => expect(gw.getSnapshot().portConflictPreview).toBe(true));
    await user.click(screen.getByRole("button", { name: "切换骨架加载预览" }));
    await waitFor(() => expect(gw.getSnapshot().previewLoading).toBe(true));

    assertStrictChinese(document.body);
  }, 10000);
});

describe("McpSettings", () => {
  it("端口范围校验、占用冲突与改用空闲端口", async () => {
    const user = userEvent.setup();
    renderSettings(<McpSettings />);

    const portInput = screen.getByLabelText("端口");
    await user.clear(portInput);
    await user.type(portInput, "80");
    await user.click(screen.getByRole("button", { name: "检查并应用" }));

    expect(await screen.findByText("端口需为 1024 到 65535 之间的整数。")).toBeInTheDocument();
    expect(portInput).toHaveAttribute("aria-invalid", "true");

    await act(async () => {
      await gw.previewScenario.setPortConflictPreview(true);
    });
    await user.clear(portInput);
    await user.type(portInput, "17865");
    await user.click(screen.getByRole("button", { name: "检查并应用" }));

    expect(await screen.findByText("端口 17865 已被其他程序占用")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "改用空闲端口" }));

    await waitFor(() => expect(gw.getSnapshot().settings.mcpPort).toBe(17881));
    expect(screen.queryByText("端口 17865 已被其他程序占用")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "改用空闲端口" })).not.toBeInTheDocument();
    expect(portInput).toHaveValue(17881);
    assertStrictChinese(document.body);
  }, 10000);

  it("服务开关切换、启动取消、测试连接与口令显示/重新生成/同步闭环", async () => {
    const user = userEvent.setup();
    renderSettings(<McpSettings />);

    const mcpSwitch = screen.getByRole("switch", { name: "启用本机 MCP 服务" });
    expect(mcpSwitch).toHaveAttribute("aria-checked", "true");

    await user.click(mcpSwitch);
    await waitFor(() => expect(gw.getSnapshot().settings.mcpEnabled).toBe(false));
    await waitFor(() => expect(mcpSwitch).toHaveAttribute("aria-checked", "false"));

    await user.click(screen.getByRole("button", { name: "测试连接" }));
    expect(
      await screen.findByText("本机 MCP 服务尚未开启，请先打开上方开关。", {}, { timeout: 3000 }),
    ).toBeInTheDocument();

    await user.click(mcpSwitch);
    expect(await screen.findByText("正在启动…")).toBeInTheDocument();
    await user.click(mcpSwitch);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 550));
    });
    expect(gw.getSnapshot().settings.mcpEnabled).toBe(false);

    await user.click(mcpSwitch);
    await waitFor(() => expect(gw.getSnapshot().settings.mcpEnabled).toBe(true), { timeout: 3000 });

    await user.click(screen.getByRole("button", { name: "测试连接" }));
    expect(
      await screen.findByText(
        "连接正常：本机服务已响应，已就绪 12 个工具与 1 个使用指南（模拟结果）",
        {},
        { timeout: 3000 },
      ),
    ).toBeInTheDocument();

    expect(document.body.textContent).not.toContain("wbk_");
    await user.click(screen.getByRole("button", { name: "显示口令" }));
    await waitFor(() => expect(hasRawTextContaining("wbk_")).toBe(true));
    assertStrictChinese(document.body);
    await user.click(screen.getByRole("button", { name: "隐藏口令" }));
    expect(document.body.textContent).not.toContain("wbk_");

    await user.click(screen.getByRole("button", { name: "重新生成口令" }));
    const confirmDialog = await screen.findByRole("dialog", { name: "重新生成访问口令" });
    await user.click(within(confirmDialog).getByRole("button", { name: "重新生成口令" }));

    await waitFor(() => expect(gw.getSnapshot().clients["trae-global"]).toBe("needs_sync"), {
      timeout: 3000,
    });
    await waitFor(
      () => expect(screen.queryByRole("dialog", { name: "重新生成访问口令" })).not.toBeInTheDocument(),
      { timeout: 3000 },
    );

    const syncBtn = await screen.findByRole("button", { name: "同步全部已配置客户端" });
    await user.click(syncBtn);
    await waitFor(
      () => {
        const clients = gw.getSnapshot().clients;
        expect(clients["trae-global"]).toBe("consistent");
        expect(clients["trae-project"]).toBe("consistent");
      },
      { timeout: 5000 },
    );
    assertStrictChinese(document.body);
  }, 15000);
});

describe("ClientsSettings", () => {
  it("命令行助手写入与测试连接、全局配置原文默认折叠脱敏与展开揭示", async () => {
    const user = userEvent.setup();
    renderSettings(<ClientsSettings />);

    const card3 = screen.getByRole("region", { name: "Codex 命令行 · 全局配置" });
    expect(within(card3).getByText("未配置")).toBeInTheDocument();
    await user.click(within(card3).getByRole("button", { name: /Codex 命令行 · 全局配置/ }));

    await user.click(within(card3).getByRole("button", { name: "测试连接" }));
    expect(
      await within(card3).findByText("尚未写入配置，请先执行一键写入", {}, { timeout: 3000 }),
    ).toBeInTheDocument();

    await user.click(within(card3).getByRole("button", { name: "一键写入配置" }));
    await waitFor(() => expect(within(card3).getByText("配置一致")).toBeInTheDocument(), {
      timeout: 3000,
    });

    await user.click(within(card3).getByRole("button", { name: "测试连接" }));
    expect(
      await within(card3).findByText("配置检测通过，模拟会话握手正常", {}, { timeout: 3000 }),
    ).toBeInTheDocument();

    const card1 = screen.getByRole("region", { name: "Trae 编辑器 · 全局配置" });
    expect(card1.querySelector("pre")).toBeNull();
    expect(card1.textContent).not.toContain("wbk_");
    expect(card1.textContent).not.toContain("mcpServers");

    await user.click(within(card1).getByRole("button", { name: "连接配置原文" }));
    const pre = card1.querySelector('pre[data-raw-text="true"]') as HTMLElement;
    expect(pre).not.toBeNull();
    expect(pre.textContent).toContain("mcpServers");
    expect(pre.textContent).not.toContain("wbk_");
    assertStrictChinese(document.body);

    await user.click(within(card1).getByRole("button", { name: "显示口令后预览" }));
    expect(pre.textContent).toContain("wbk_");
    assertStrictChinese(document.body);

    await user.click(screen.getByRole("button", { name: "标准输入输出方式（备选）" }));
    const bridgeInput = screen.getByLabelText("桥接程序路径");
    expect(
      screen.queryByText("路径包含空格时，复制出的客户端配置会自动加上引号；手动粘贴时请保留引号。"),
    ).not.toBeInTheDocument();
    fireEvent.change(bridgeInput, { target: { value: "D:\\工具 目录\\桥接.exe" } });
    expect(
      screen.getByText("路径包含空格时，复制出的客户端配置会自动加上引号；手动粘贴时请保留引号。"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "查看说明" }));
    expect(screen.getByText(/整体替换或合并粘贴的内容/)).toBeInTheDocument();
    assertStrictChinese(document.body);
  }, 15000);
});

describe("DataSettings", () => {
  it("导出默认不含环境变量并显示统计；立即备份生成中文大小记录", async () => {
    const user = userEvent.setup();
    renderSettings(<DataSettings />);

    await user.click(screen.getByRole("button", { name: "导出数据" }));
    const exportDialog = await screen.findByRole("dialog", { name: "导出数据" });
    const envCheckbox = within(exportDialog).getByRole("checkbox", { name: "同时导出普通环境变量" });
    expect(envCheckbox).not.toBeChecked();

    await user.click(within(exportDialog).getByRole("button", { name: "生成导出内容" }));
    const expectedFolders = gw.getSnapshot().folders.filter((f) => f.deletedAt === null).length;
    expect(await within(exportDialog).findByText(`${expectedFolders} 个`)).toBeInTheDocument();
    expect(within(exportDialog).getByText("否")).toBeInTheDocument();
    expect(within(exportDialog).getByRole("button", { name: "下载数据文件" })).toBeInTheDocument();
    assertStrictChinese(document.body);

    await user.click(within(exportDialog).getByRole("button", { name: "关闭" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "导出数据" })).not.toBeInTheDocument(),
    );

    const prevBackups = gw.getSnapshot().backups.length;
    await user.click(screen.getByRole("button", { name: "立即备份" }));
    await waitFor(() => expect(gw.getSnapshot().backups.length).toBe(prevBackups + 1), { timeout: 3000 });
    expect(gw.getSnapshot().backups[0].sizeLabel).toBe("约 2 兆");
    assertStrictChinese(document.body);
  }, 10000);

  it("损坏文件导入持久报错且不关弹窗，同一输入框重选合法文件后预览并导入带撤销提示", async () => {
    const user = userEvent.setup();
    renderSettings(<DataSettings />);

    const input = screen.getByLabelText("选择导入数据文件");
    fireEvent.change(input, { target: { files: [makeFile("{broken", "bad.json")] } });

    const importDialog = await screen.findByRole("dialog", { name: "导入数据" });
    expect(await within(importDialog).findByRole("alert")).toHaveTextContent(
      "文件内容无法识别：不是有效的数据文本，请确认文件未损坏。",
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    expect(screen.getByRole("dialog", { name: "导入数据" })).toBeInTheDocument();
    expect(within(importDialog).getByRole("alert")).toBeInTheDocument();
    assertStrictChinese(document.body);

    const payload = await gw.exportData(false);
    const goodText = JSON.stringify(payload);
    fireEvent.change(input, { target: { files: [makeFile(goodText, "ok.json")] } });

    expect(await within(importDialog).findByText(/将新增目录/)).toBeInTheDocument();
    expect(within(importDialog).queryByRole("alert")).not.toBeInTheDocument();
    expect(within(importDialog).getByRole("radio", { name: "合并导入（推荐）" })).toBeChecked();
    assertStrictChinese(document.body);

    await user.click(within(importDialog).getByRole("button", { name: "确认导入" }));
    await waitFor(
      () => expect(screen.queryByRole("dialog", { name: "导入数据" })).not.toBeInTheDocument(),
      { timeout: 3000 },
    );
    expect(
      useWorkbenchStore
        .getState()
        .toasts.some((t) => t.action?.label === "撤销本次导入" && t.action.kind === "undo"),
    ).toBe(true);
    assertStrictChinese(document.body);
  }, 10000);

  it("迁移目录空值校验、模拟进度完成后更新目录并提示", async () => {
    const user = userEvent.setup();
    renderSettings(<DataSettings />);

    await user.click(screen.getByRole("button", { name: "更改并迁移…" }));
    const dialog = await screen.findByRole("dialog", { name: "更改并迁移数据目录" });
    await user.click(within(dialog).getByRole("button", { name: "开始迁移" }));
    expect(within(dialog).getByText("请填写或选择新的数据目录。")).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText("新数据目录"), {
      target: { value: "D:\\迁移目标目录" },
    });
    await user.click(within(dialog).getByRole("button", { name: "开始迁移" }));
    expect(within(dialog).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");

    await waitFor(() => expect(gw.getSnapshot().settings.dataDir).toBe("D:\\迁移目标目录"), {
      timeout: 3000,
    });
    await waitFor(
      () =>
        expect(screen.queryByRole("dialog", { name: "更改并迁移数据目录" })).not.toBeInTheDocument(),
      { timeout: 3000 },
    );
    expect(useWorkbenchStore.getState().toasts.some((t) => t.message === "数据目录已更新（预览未读写磁盘）")).toBe(
      true,
    );
    assertStrictChinese(document.body);
  }, 10000);

  it("备份列表默认折叠为最近两份，可展开、恢复并自动生成安全备份，也可删除", async () => {
    const user = userEvent.setup();
    renderSettings(<DataSettings />);
    expect(screen.getByRole("heading", { name: "备份与恢复" })).toBeInTheDocument();
    expect(screen.getByText("共 1 份")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "立即备份" }));
    await waitFor(() => expect(gw.getSnapshot().backups.length).toBe(2), { timeout: 3000 });
    await user.click(screen.getByRole("button", { name: "立即备份" }));
    await waitFor(() => expect(gw.getSnapshot().backups.length).toBe(3), { timeout: 3000 });

    expect(screen.getAllByRole("button", { name: "恢复" })).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "显示全部 3 份备份" }));
    expect(screen.getAllByRole("button", { name: "恢复" })).toHaveLength(3);
    expect(screen.getAllByText("数据库备份").length).toBeGreaterThanOrEqual(3);

    // 恢复最旧的一份（种子备份）：有运行中的任务时先给出中文错误
    const rows = screen.getAllByRole("listitem");
    await user.click(within(rows[2]).getByRole("button", { name: "恢复" }));
    const confirm = await screen.findByRole("dialog", { name: "从备份恢复" });
    expect(within(confirm).getByText(/恢复前会自动保存当前数据为安全备份/)).toBeInTheDocument();
    await user.click(within(confirm).getByRole("button", { name: "恢复到此备份" }));
    expect(await within(confirm).findByRole("alert")).toHaveTextContent(
      "有任务正在运行，请先停止运行中的任务，再恢复备份。",
    );
    for (const run of gw.getSnapshot().runs.filter((r) => r.status === "running")) {
      await gw.stopRun(run.id);
    }
    await user.click(within(confirm).getByRole("button", { name: "恢复到此备份" }));
    await waitFor(
      () => expect(screen.queryByRole("dialog", { name: "从备份恢复" })).not.toBeInTheDocument(),
      { timeout: 3000 },
    );
    await waitFor(() => expect(gw.getSnapshot().backups.some((b) => b.kind === "pre-restore")).toBe(true), {
      timeout: 3000,
    });
    expect(screen.getByText("恢复前安全备份")).toBeInTheDocument();
    expect(useWorkbenchStore.getState().toasts.some((t) => t.message.includes("已恢复到所选备份"))).toBe(true);

    // 删除一份备份
    const before = gw.getSnapshot().backups.length;
    await user.click(screen.getAllByRole("button", { name: "删除" })[0]);
    const deleteConfirm = await screen.findByRole("dialog", { name: "删除备份文件" });
    expect(within(deleteConfirm).getByText(/删除后无法恢复/)).toBeInTheDocument();
    await user.click(within(deleteConfirm).getByRole("button", { name: "删除备份" }));
    await waitFor(() => expect(gw.getSnapshot().backups.length).toBe(before - 1), { timeout: 3000 });
    expect(useWorkbenchStore.getState().toasts.some((t) => t.message === "已删除备份文件")).toBe(true);
    assertStrictChinese(document.body);
  }, 15000);
});
