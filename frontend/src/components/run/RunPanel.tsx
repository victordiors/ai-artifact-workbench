import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { RunSession } from "../../types/domain";
import { getActiveGateway, useWorkbenchStore } from "../../state/store";
import { copyText } from "../../utils/clipboard";
import { AppIcon } from "../icons/AppIcon";
import { Switch } from "../common/Switch";
import { RunDuration } from "./RunDuration";
import { RunInput } from "./RunInput";
import { RunTaskList } from "./RunTaskList";
import { TerminalOutput } from "./TerminalOutput";
import styles from "./RunPanel.module.css";

export function RunPanel() {
  const runPanelExpanded = useWorkbenchStore((s) => s.runPanelExpanded);
  const runPanelHeight = useWorkbenchStore((s) => s.runPanelHeight);
  const runs = useWorkbenchStore((s) => s.runs);
  const activeRunId = useWorkbenchStore((s) => s.activeRunId);

  const [autoScroll, setAutoScroll] = useState(true);
  const [dirOverride, setDirOverride] = useState<{ runId: string; path: string } | null>(null);
  const linesRef = useRef<string[]>([]);
  const dragRef = useRef<{ startY: number; startHeight: number } | null>(null);

  const handleLinesChange = useCallback((next: string[]) => {
    linesRef.current = next;
  }, []);

  const activeRun = runs.find((r) => r.id === activeRunId);
  const runningList = runs.filter((r) => r.status === "running");
  const failedRun = runs.find((r) => r.status === "failed");
  const maxHeight = typeof window !== "undefined" ? Math.floor(window.innerHeight * 0.65) : 520;

  const summaryText = runningList.length
    ? `正在运行 ${runningList.length} 个任务：${runningList.slice(0, 2).map((r) => r.itemName).join("、")}${runningList.length > 2 ? "等" : ""}`
    : "当前没有正在运行的任务";

  const onSeparatorDown = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragRef.current = { startY: e.clientY, startHeight: runPanelHeight };
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // 某些测试环境不支持指针捕获，忽略即可。
    }
  };

  const onSeparatorMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    useWorkbenchStore.getState().setRunPanelHeight(dragRef.current.startHeight + (dragRef.current.startY - e.clientY));
  };

  const onSeparatorUp = (e: PointerEvent<HTMLDivElement>) => {
    dragRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // 忽略未捕获指针的释放异常。
    }
  };

  const onSeparatorKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const store = useWorkbenchStore.getState();
    if (e.key === "ArrowUp") store.setRunPanelHeight(runPanelHeight + 12);
    else if (e.key === "ArrowDown") store.setRunPanelHeight(runPanelHeight - 12);
    else if (e.key === "Home") store.setRunPanelHeight(200);
    else if (e.key === "End") store.setRunPanelHeight(maxHeight);
    else return;
    e.preventDefault();
  };

  const handleCopy = async () => {
    const store = useWorkbenchStore.getState();
    if (!activeRun) {
      store.pushToast({ message: "请先选择一条运行记录", tone: "warning" });
      return;
    }
    const content = linesRef.current.join("\n");
    const ok = await copyText(content);
    if (ok) store.pushToast({ message: "已复制运行输出", tone: "success" });
    else store.openModal({ type: "text-fallback", title: "复制运行输出", text: content });
  };

  const handleOpenDir = async () => {
    const store = useWorkbenchStore.getState();
    if (!activeRun) {
      store.pushToast({ message: "请先选择一条运行记录", tone: "warning" });
      return;
    }
    const real = store.capabilities.businessBackend;
    try {
      const path = await getActiveGateway().openRunDirectory(activeRun.id);
      setDirOverride({ runId: activeRun.id, path });
      if (real) {
        store.pushToast({ message: "已打开运行目录。", tone: "success" });
      } else {
        store.pushToast({ message: "已模拟打开运行目录（预览未调用系统资源管理器）", tone: "info" });
      }
    } catch (err) {
      store.pushToast({
        message: err instanceof Error && err.message ? err.message : "打开运行目录失败，请稍后重试",
        tone: "danger",
      });
    }
  };

  if (!runPanelExpanded) {
    return (
      <section aria-label="运行面板" className={styles.panel} style={{ height: "36px" }}>
        <div className={styles.collapsedBar}>
          <div className={styles.collapsedLeft}>
            <button
              type="button"
              className="icon-btn"
              aria-label="展开运行面板"
              title="展开运行面板"
              aria-expanded={runPanelExpanded}
              onClick={() => useWorkbenchStore.getState().setRunPanelExpanded(true)}
            >
              <AppIcon name="chevron-up" size={16} />
            </button>
            <button type="button" className={styles.summaryBtn} onClick={() => useWorkbenchStore.getState().setRunPanelExpanded(true)}>
              <AppIcon name="play" size={14} className={styles.playIcon} />
              <span>{summaryText}</span>
            </button>
          </div>
          {failedRun && (
            <button
              type="button"
              className={styles.failedHint}
              data-testid="failed-run-hint"
              title="查看异常退出的任务"
              onClick={() => useWorkbenchStore.getState().focusRun(failedRun.id)}
            >
              <AppIcon name="circle-alert" size={14} />
              <span>最近有任务异常退出</span>
            </button>
          )}
        </div>
      </section>
    );
  }

  const dirText = activeRun ? (dirOverride?.runId === activeRun.id ? dirOverride.path : activeRun.workDir) : "";

  return (
    <section aria-label="运行面板" className={styles.panel} style={{ height: `${runPanelHeight}px` }}>
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="调整运行面板高度"
        aria-valuenow={runPanelHeight}
        aria-valuemin={200}
        aria-valuemax={maxHeight}
        tabIndex={0}
        className={styles.separator}
        onPointerDown={onSeparatorDown}
        onPointerMove={onSeparatorMove}
        onPointerUp={onSeparatorUp}
        onPointerCancel={onSeparatorUp}
        onKeyDown={onSeparatorKeyDown}
      />
      <header className={styles.toolbar}>
        <div className={styles.toolbarLeft}>
          <AppIcon name="move" size={14} className={styles.handleIcon} />
          <button
            type="button"
            className="icon-btn"
            aria-label="收起运行面板"
            title="收起运行面板"
            aria-expanded={runPanelExpanded}
            onClick={() => useWorkbenchStore.getState().setRunPanelExpanded(false)}
          >
            <AppIcon name="chevron-down" size={16} />
          </button>
          <span className={styles.runName}>{activeRun ? activeRun.itemName : "未选择运行任务"}</span>
          {activeRun && renderStatusBadge(activeRun)}
          {activeRun && (
            <span className={styles.runMeta}>
              {`进程号 ${activeRun.pid} · ${activeRun.status === "running" ? "已运行 " : "时长 "}`}
              <RunDuration startedAt={activeRun.startedAt} endedAt={activeRun.endedAt} />
            </span>
          )}
        </div>
        <div className={styles.toolbarRight}>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={!activeRun}
            title={activeRun ? "清空当前会话输出" : "请先选择一条运行记录"}
            onClick={() => activeRun && getActiveGateway().clearRunOutput(activeRun.id)}
          >
            清屏
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleCopy()}>
            复制输出
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleOpenDir()}>
            打开运行目录
          </button>
          <span className={styles.switchWrap}>
            <Switch size="sm" checked={autoScroll} onChange={setAutoScroll} label="自动滚动" />
            <span>自动滚动</span>
          </span>
          {activeRun?.status === "running" && (
            <button
              type="button"
              className="btn btn-danger-outline btn-sm"
              onClick={() => void useWorkbenchStore.getState().stopRun(activeRun.id)}
            >
              停止
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm"
            disabled={!activeRun}
            onClick={() => activeRun && void useWorkbenchStore.getState().rerunRun(activeRun.id)}
          >
            重跑
          </button>
        </div>
      </header>
      <div className={styles.body}>
        <RunTaskList />
        <div className={styles.terminalCol}>
          <TerminalOutput runId={activeRun?.id ?? null} autoScroll={autoScroll} onLinesChange={handleLinesChange} />
          <div className={styles.workDirBar}>
            <span>工作目录</span>
            {dirText ? (
              <span data-raw-text="true" className={`raw-text ${styles.workDirPath}`}>{dirText}</span>
            ) : (
              <span>未指定</span>
            )}
          </div>
          <RunInput run={activeRun} />
        </div>
      </div>
    </section>
  );
}

function renderStatusBadge(run: RunSession) {
  if (run.status === "running") return <span className="badge badge-accent">运行中</span>;
  if (run.status === "exited") return <span className="badge">{`已退出（代码 ${run.exitCode ?? 0}）`}</span>;
  if (run.status === "failed") return <span className="badge badge-danger">{`已退出（代码 ${run.exitCode ?? 1}）`}</span>;
  return <span className="badge">已停止</span>;
}
