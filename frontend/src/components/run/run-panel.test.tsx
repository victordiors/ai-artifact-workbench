import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { createMockGateway, type MockGateway } from "../../mock/mock-gateway";
import { bindGateway, useWorkbenchStore } from "../../state/store";
import { GatewayProvider } from "../../api/gateway";
import { ThemeProvider } from "../../theme/ThemeContext";
import { assertStrictChinese } from "../../test/chinese-text";
import { RunPanel } from "./RunPanel";
import { TerminalOutput } from "./TerminalOutput";

let gw: MockGateway;
let unbind: () => void;

function renderWithProviders(ui: ReactNode) {
  return render(
    <GatewayProvider value={gw}>
      <ThemeProvider>{ui}</ThemeProvider>
    </GatewayProvider>,
  );
}

function assertAttrsChinese(root: ParentNode) {
  const els = root.querySelectorAll("[aria-label], [title], [placeholder]");
  els.forEach((el) => {
    for (const attr of ["aria-label", "title", "placeholder"]) {
      const val = el.getAttribute(attr);
      if (!val) continue;
      const cleaned = val.replace(/PowerShell|CMD|MCP|AI/g, "");
      expect(cleaned, `${attr}=${val}`).not.toMatch(/[A-Za-z]/);
    }
  });
}

function getTaskItem(name: string): HTMLElement {
  const list = screen.getByLabelText("运行任务列表");
  const btn = within(list)
    .getAllByRole("button")
    .find((b) => b.hasAttribute("aria-pressed") && b.textContent?.includes(name));
  if (!btn) throw new Error(`未找到任务项 ${name}`);
  return btn;
}

describe("RunPanel 底部运行面板", () => {
  beforeEach(() => {
    gw = createMockGateway();
    unbind = bindGateway(gw);
    useWorkbenchStore.getState().setInitialLoading(false);
    useWorkbenchStore.setState({
      runPanelExpanded: false,
      runPanelHeight: 240,
      activeRunId: "run-seed-live",
      modalStack: [],
      toasts: [],
    });
  });

  afterEach(async () => {
    cleanup();
    unbind();
    await gw.dispose();
    vi.useRealTimers();
  });

  it("收起态显示运行摘要与异常退出提示，点击异常提示展开并定位失败会话", () => {
    renderWithProviders(<RunPanel />);
    const panel = screen.getByLabelText("运行面板");
    expect(screen.getByText("正在运行 1 个任务：前端预览服务")).toBeInTheDocument();
    const hint = screen.getByTestId("failed-run-hint");
    expect(hint).toHaveTextContent("最近有任务异常退出");

    assertStrictChinese(panel);
    assertAttrsChinese(panel);

    fireEvent.click(hint);
    expect(useWorkbenchStore.getState().runPanelExpanded).toBe(true);
    expect(useWorkbenchStore.getState().activeRunId).toBe("run-seed-fail");
  });

  it("无运行中任务时收起态显示空运行摘要", () => {
    useWorkbenchStore.setState({
      runs: useWorkbenchStore.getState().runs.map((r) => (r.status === "running" ? { ...r, status: "stopped" as const } : r)),
    });
    renderWithProviders(<RunPanel />);
    expect(screen.getByText("当前没有正在运行的任务")).toBeInTheDocument();
  });

  it("展开态显示 3 条会话与对应状态徽标，切换会话更新输入框占位与可用操作", async () => {
    useWorkbenchStore.getState().setRunPanelExpanded(true);
    renderWithProviders(<RunPanel />);

    expect(getTaskItem("前端预览服务")).toHaveTextContent("运行中");
    expect(getTaskItem("报表汇总脚本")).toHaveTextContent("已退出（代码 0）");
    expect(getTaskItem("配置文件校验任务")).toHaveTextContent("已退出（代码 1）");
    expect(screen.getByText(/进程号 48210/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText("输入内容后按回车发送")).toBeEnabled();

    fireEvent.click(getTaskItem("报表汇总脚本"));
    expect(useWorkbenchStore.getState().activeRunId).toBe("run-seed-ok");
    expect(screen.getAllByText("已退出（代码 0）").some((el) => el.classList.contains("badge"))).toBe(true);

    fireEvent.click(getTaskItem("配置文件校验任务"));
    expect(useWorkbenchStore.getState().activeRunId).toBe("run-seed-fail");
    expect(screen.getAllByText("已退出（代码 1）").some((el) => el.classList.contains("badge") && el.classList.contains("badge-danger"))).toBe(true);
    expect(screen.getByRole("button", { name: "重跑" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "停止" })).toBeNull();
    const endedInput = screen.getByPlaceholderText("任务已结束，可点击重跑再次运行");
    expect(endedInput).toBeDisabled();

    await act(async () => {
      await useWorkbenchStore.getState().launchItem("item-103");
    });
    const noInput = await screen.findByPlaceholderText("该进程不支持交互输入");
    expect(noInput).toBeDisabled();
    expect(screen.getByRole("button", { name: "停止" })).toBeEnabled();

    assertStrictChinese(screen.getByLabelText("运行面板"));
    assertAttrsChinese(screen.getByLabelText("运行面板"));
  });

  it("输入法组词期间回车不发送输入，组词结束后回车发送并清空草稿、终端显示回显", async () => {
    useWorkbenchStore.getState().setRunPanelExpanded(true);
    renderWithProviders(<RunPanel />);

    const input = screen.getByPlaceholderText("输入内容后按回车发送") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "hello-check-1" } });

    fireEvent.keyDown(input, { key: "Enter", isComposing: true, keyCode: 229 });
    expect(input.value).toBe("hello-check-1");
    expect(screen.getByTestId("terminal-output").textContent).not.toContain("hello-check-1");

    fireEvent.keyDown(input, { key: "Enter", isComposing: false, keyCode: 229 });
    expect(input.value).toBe("hello-check-1");

    fireEvent.keyDown(input, { key: "Enter", isComposing: false, keyCode: 13 });
    await waitFor(() => expect(input.value).toBe(""), { timeout: 2000 });
    await waitFor(
      () => expect(screen.getByTestId("terminal-output").textContent).toContain("> hello-check-1"),
      { timeout: 3000 },
    );

    assertStrictChinese(screen.getByLabelText("运行面板"));
  });

  it("终端将 ANSI 颜色映射为安全片段，把 img 标签文本原样显示且不生成 img 元素并剥离控制序列", async () => {
    vi.spyOn(gw, "onRunOutput").mockImplementation((_id, cb) => {
      cb(["\u001b[31m红字\u001b[0m", "<img src=x onerror=alert(1)>", "\u001b]8;;https://bad.example\u0007普通链接\u001b]8;;\u0007"]);
      return () => {};
    });
    useWorkbenchStore.getState().setRunPanelExpanded(true);
    renderWithProviders(<RunPanel />);

    const term = screen.getByTestId("terminal-output");
    await waitFor(() => expect(term.textContent).toContain("<img src=x onerror=alert(1)>"));

    expect(term.querySelector("img")).toBeNull();
    expect(term.textContent).not.toContain("bad.example");
    expect(term.textContent).toContain("普通链接");
    const redSpan = Array.from(term.querySelectorAll("span")).find((s) => s.textContent === "红字");
    expect(redSpan).toBeDefined();
    expect(redSpan!.style.color).not.toBe("");

    assertStrictChinese(screen.getByLabelText("运行面板"));
  });

  it("停止运行后状态变为已停止，计时结束徽标与列表文案同步更新", async () => {
    useWorkbenchStore.getState().setRunPanelExpanded(true);
    renderWithProviders(<RunPanel />);

    fireEvent.click(screen.getByRole("button", { name: "停止" }));
    await waitFor(() => {
      expect(useWorkbenchStore.getState().runs.find((r) => r.id === "run-seed-live")?.status).toBe("stopped");
    });
    await waitFor(() => expect(screen.queryByRole("button", { name: "停止" })).toBeNull());
    expect(screen.getAllByText("已停止").length).toBeGreaterThanOrEqual(2);
  });

  it("分隔条支持键盘调整高度，清屏、打开运行目录与清理已结束工作正常", async () => {
    useWorkbenchStore.getState().setRunPanelExpanded(true);
    renderWithProviders(<RunPanel />);

    const sep = screen.getByRole("separator", { name: "调整运行面板高度" });
    fireEvent.keyDown(sep, { key: "ArrowUp" });
    expect(useWorkbenchStore.getState().runPanelHeight).toBe(252);
    fireEvent.keyDown(sep, { key: "ArrowDown" });
    expect(useWorkbenchStore.getState().runPanelHeight).toBe(240);
    fireEvent.keyDown(sep, { key: "Home" });
    expect(useWorkbenchStore.getState().runPanelHeight).toBe(200);
    fireEvent.keyDown(sep, { key: "ArrowUp" });
    fireEvent.keyDown(sep, { key: "ArrowUp" });
    expect(useWorkbenchStore.getState().runPanelHeight).toBe(224);

    fireEvent.click(screen.getByRole("button", { name: "打开运行目录" }));
    await waitFor(() =>
      expect(useWorkbenchStore.getState().toasts.some((t) => t.message === "已模拟打开运行目录（预览未调用系统资源管理器）")).toBe(true),
    );

    fireEvent.click(screen.getByRole("button", { name: "清屏" }));
    await screen.findByText("暂无输出内容");

    fireEvent.click(screen.getByRole("button", { name: "清理已结束" }));
    expect(useWorkbenchStore.getState().runs.every((r) => r.status === "running")).toBe(true);
    expect(useWorkbenchStore.getState().toasts.some((t) => t.message === "已清理已结束的任务记录")).toBe(true);

    assertStrictChinese(document.body);
    assertAttrsChinese(document.body);
  });

  it("自动滚动关闭且有新输出时浮出回到底部按钮", async () => {
    let emit: ((lines: string[]) => void) | null = null;
    vi.spyOn(gw, "onRunOutput").mockImplementation((_id, cb) => {
      emit = cb;
      cb(["第一行"]);
      return () => {};
    });
    renderWithProviders(<TerminalOutput runId="run-x" autoScroll={false} />);

    await screen.findByText("第一行");
    act(() => {
      emit!(["第一行", "第二行"]);
    });
    await screen.findByText("第二行");

    const jump = await screen.findByRole("button", { name: "有新输出 · 回到底部" });
    fireEvent.click(jump);
    expect(screen.queryByRole("button", { name: "有新输出 · 回到底部" })).toBeNull();
    assertStrictChinese(document.body);
  });
});
