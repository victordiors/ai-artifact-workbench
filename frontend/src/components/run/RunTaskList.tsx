import { getActiveGateway, useWorkbenchStore } from "../../state/store";
import type { RunSession } from "../../types/domain";
import { AppIcon } from "../icons/AppIcon";
import { RunDuration } from "./RunDuration";
import styles from "./RunTaskList.module.css";

export function RunTaskList() {
  const runs = useWorkbenchStore((s) => s.runs);
  const activeRunId = useWorkbenchStore((s) => s.activeRunId);

  const handleClearFinished = () => {
    getActiveGateway().clearFinishedRuns();
    const state = useWorkbenchStore.getState();
    if (!state.runs.some((r) => r.id === state.activeRunId)) {
      state.setActiveRun(state.runs[0]?.id ?? null);
    }
    state.pushToast({ message: "已清理已结束的任务记录", tone: "info" });
  };

  return (
    <aside className={styles.sidebar} aria-label="运行任务列表">
      <div className={styles.toolbar}>
        <span className={styles.heading}>任务列表</span>
        <button type="button" className="btn btn-ghost btn-sm" title="清理已结束的任务记录" onClick={handleClearFinished}>
          清理已结束
        </button>
      </div>
      <div className={styles.list}>
        {runs.length === 0 ? (
          <div className={styles.empty}>暂无运行任务</div>
        ) : (
          runs.map((run) => (
            <RunTaskRow
              key={run.id}
              run={run}
              active={run.id === activeRunId}
              onSelect={() => useWorkbenchStore.getState().setActiveRun(run.id)}
            />
          ))
        )}
      </div>
    </aside>
  );
}

function RunTaskRow({ run, active, onSelect }: { run: RunSession; active: boolean; onSelect: () => void }) {
  const icon =
    run.status === "running" ? (
      <AppIcon name="play" size={12} className={styles.iconRun} />
    ) : run.status === "failed" ? (
      <AppIcon name="circle-x" size={13} className={styles.iconFail} />
    ) : run.status === "stopped" ? (
      <AppIcon name="stop-circle" size={13} className={styles.iconMuted} />
    ) : (
      <AppIcon name="check-circle" size={13} className={styles.iconMuted} />
    );

  return (
    <button
      type="button"
      className={`${styles.item} ${active ? styles.itemActive : ""}`}
      aria-pressed={active}
      onClick={onSelect}
    >
      <span className={styles.rowTop}>
        <span className={styles.name} translate="no">{run.itemName}</span>
        {icon}
      </span>
      <span className={`${styles.rowBottom} ${run.status === "failed" ? styles.metaFail : ""}`}>
        {run.status === "running" ? (
          <>
            {run.mode === "external_window" ? "独立窗口 · " : ""}运行中 ·{" "}
            <RunDuration startedAt={run.startedAt} endedAt={run.endedAt} />
          </>
        ) : run.status === "exited" ? (
          `已退出（代码 ${run.exitCode ?? 0}）`
        ) : run.status === "failed" ? (
          `已退出（代码 ${run.exitCode ?? 1}）`
        ) : (
          "已停止"
        )}
      </span>
    </button>
  );
}
