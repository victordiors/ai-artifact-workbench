import { useEffect, useState } from "react";
import { useGateway } from "../../api/gateway";
import { useWorkbenchStore } from "../../state/store";
import type { RunHistoryModalProps } from "../../types/component-props";
import type { RunHistoryItem } from "../../types/domain";
import { formatDateTime, formatDuration } from "../../utils/format";
import { Modal } from "./Modal";
import styles from "./RunHistoryModal.module.css";

function resultLabel(h: RunHistoryItem): { text: string; className: string } {
  switch (h.status) {
    case "running":
      return { text: "运行中", className: "badge badge-accent" };
    case "exited":
      return { text: `已退出（代码 ${h.exitCode ?? 0}）`, className: "badge" };
    case "failed":
      return { text: h.exitCode === null ? "启动失败" : `已退出（代码 ${h.exitCode}）`, className: "badge badge-danger" };
    case "stopped":
      return { text: "已停止", className: "badge" };
  }
}

export function RunHistoryModal({ itemId, onClose }: RunHistoryModalProps) {
  const gateway = useGateway();
  const runs = useWorkbenchStore((s) => s.runs);
  const item = useWorkbenchStore((s) => s.items.find((i) => i.id === itemId));
  const [history, setHistory] = useState<RunHistoryItem[] | null>(null);
  const [error, setError] = useState("");
  const [, setTick] = useState(0);

  useEffect(() => {
    let active = true;
    gateway.getRunHistory(itemId)
      .then((list) => { if (active) { setHistory(list); setError(""); } })
      .catch(() => { if (active) setError("读取运行历史失败，请稍后重试。"); });
    return () => { active = false; };
  }, [itemId, gateway, runs]);

  useEffect(() => {
    const timer = window.setInterval(() => setTick((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <Modal
      title={item ? `${item.name}的运行历史` : "运行历史"}
      onClose={onClose}
      width={680}
      footer={
        <>
          <span className={styles.footerHint}>按开始时间倒序排列，仅展示工作台内保留的记录</span>
          <button type="button" className="btn" onClick={onClose}>关闭</button>
        </>
      }
    >
      {error && <p className="field-error" role="alert">{error}</p>}
      {!error && history === null && <p className="field-hint">正在读取运行历史…</p>}
      {history !== null && history.length === 0 && (
        <div className={styles.emptyBox}>该产物还没有运行历史，启动一次后会显示在这里。</div>
      )}
      {history !== null && history.length > 0 && (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">时间</th>
                <th scope="col">方式</th>
                <th scope="col">时长</th>
                <th scope="col">退出结果</th>
                <th scope="col">操作</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h) => {
                const result = resultLabel(h);
                return (
                  <tr key={h.id}>
                    <td>{formatDateTime(h.startedAt)}</td>
                    <td>{h.mode === "in_app" ? "台内运行" : "独立窗口"}</td>
                    <td>{h.status === "running" ? `进行中 · ${formatDuration(Date.now() - h.startedAt)}` : formatDuration(h.durationMs)}</td>
                    <td><span className={result.className}>{result.text}</span></td>
                    <td>
                      {h.availableInPanel && h.sessionId ? (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            useWorkbenchStore.getState().focusRun(h.sessionId!);
                            onClose();
                          }}
                        >
                          在运行面板查看
                        </button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
