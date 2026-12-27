import { useState } from "react";
import { Modal } from "./Modal";

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  tone?: "danger" | "normal";
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}

export function ConfirmDialog({ title, message, confirmLabel, tone = "normal", onConfirm, onClose }: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onConfirm();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作未能完成，请检查后重试。");
      setBusy(false);
    }
  };

  return (
    <Modal
      title={title}
      onClose={onClose}
      width={440}
      initialFocusSelector="[data-confirm-cancel]"
      footer={
        <>
          <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
            {busy ? "正在处理，请稍候…" : "请确认操作对象无误"}
          </span>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn" data-confirm-cancel onClick={onClose} disabled={busy}>
              取消
            </button>
            <button
              type="button"
              className={tone === "danger" ? "btn btn-danger" : "btn btn-primary"}
              data-confirm-ok
              onClick={() => void submit()}
              disabled={busy}
            >
              {confirmLabel}
            </button>
          </div>
        </>
      }
    >
      <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.65, color: "var(--text-primary)" }}>{message}</p>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </Modal>
  );
}
