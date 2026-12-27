import { useEffect, useState } from "react";
import { useWorkbenchStore } from "../../state/store";
import { AppIcon } from "../icons/AppIcon";
import type { ToastAction, ToastItem } from "../../types/domain";
import styles from "./ToastRegion.module.css";

function ToastCard({ toast }: { toast: ToastItem }) {
  const dismissToast = useWorkbenchStore((s) => s.dismissToast);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (toast.persistent) return;
    if (paused) return;
    const duration = toast.durationMs ?? (toast.action ? 5500 : 4000);
    const elapsed = Date.now() - toast.createdAt;
    const remaining = Math.max(800, duration - elapsed);
    const t = window.setTimeout(() => dismissToast(toast.id), remaining);
    return () => window.clearTimeout(t);
  }, [toast, paused, dismissToast]);

  const runAction = (action: ToastAction) => {
    const s = useWorkbenchStore.getState();
    dismissToast(toast.id);
    if (action.kind === "undo") void s.undo();
    else if (action.kind === "focus-run" && action.runId) s.focusRun(action.runId);
    else if (action.kind === "open-settings-mcp") s.openSettings("mcp");
    else if (action.kind === "rerun-run" && action.runId) void s.rerunRun(action.runId);
  };

  const icon =
    toast.tone === "danger" ? "circle-x" : toast.tone === "warning" ? "circle-alert" : toast.tone === "success" ? "check-circle" : "info";
  const iconClass =
    toast.tone === "danger" ? styles.iconDanger : toast.tone === "warning" ? styles.iconWarning : toast.tone === "success" ? styles.iconSuccess : styles.iconInfo;

  return (
    <div
      className={`${styles.card} ${toast.tone === "danger" ? styles.cardDanger : ""}`}
      role={toast.tone === "danger" && toast.persistent ? "alert" : "status"}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <span className={`${styles.iconWrap} ${iconClass}`}>
        <AppIcon name={icon} size={16} />
      </span>
      <div className={styles.body}>
        <p className={styles.message}>{toast.message}</p>
        {(toast.action || toast.secondaryAction) && (
          <div className={styles.actions}>
            {toast.action && (
              <button type="button" className={styles.actionBtn} onClick={() => runAction(toast.action!)}>
                {toast.action.label}
              </button>
            )}
            {toast.secondaryAction && (
              <button type="button" className={styles.secondaryBtn} onClick={() => runAction(toast.secondaryAction!)}>
                {toast.secondaryAction.label}
              </button>
            )}
          </div>
        )}
      </div>
      <button type="button" className={`icon-btn ${styles.closeBtn}`} aria-label="关闭提示" onClick={() => dismissToast(toast.id)}>
        <AppIcon name="x" size={14} />
      </button>
    </div>
  );
}

export function ToastRegion() {
  const toasts = useWorkbenchStore((s) => s.toasts);
  if (toasts.length === 0) return null;
  return (
    <div className={styles.region} role="region" aria-live="polite" aria-label="操作提示" data-toast-region="true">
      {toasts.map((t) => (
        <ToastCard key={t.id} toast={t} />
      ))}
    </div>
  );
}
