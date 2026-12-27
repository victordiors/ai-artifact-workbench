import { useCallback, useEffect, useState, type DragEvent } from "react";
import { useGateway } from "../../api/gateway";
import { chooseFiles, isNativeShell } from "../../api/shell-bridge";
import { registerFieldDropHandler, useWorkbenchStore } from "../../state/store";
import type { RelocateModalProps } from "../../types/component-props";
import { Modal } from "./Modal";
import styles from "./RelocateModal.module.css";

export function RelocateModal({ itemId, onClose }: RelocateModalProps) {
  const gateway = useGateway();
  const item = useWorkbenchStore((s) => s.items.find((i) => i.id === itemId));
  const [newPath, setNewPath] = useState("");
  const [error, setError] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const [busy, setBusy] = useState(false);

  const applyDroppedPath = useCallback((p: string) => {
    setNewPath(p);
    setError("");
  }, []);

  useEffect(() => {
    const off = registerFieldDropHandler("relocate-drop-zone", applyDroppedPath);
    useWorkbenchStore.getState().setPendingDropTarget("relocate-drop-zone");
    return () => {
      off();
      if (useWorkbenchStore.getState().pendingDropTarget === "relocate-drop-zone") {
        useWorkbenchStore.getState().setPendingDropTarget(null);
      }
    };
  }, [applyDroppedPath]);

  const guardedClose = () => {
    if (busy) return;
    if (!newPath) {
      onClose();
      return;
    }
    useWorkbenchStore.getState().openConfirm({
      title: "放弃未保存的修改？",
      message: "当前表单中有尚未保存的内容，关闭后将丢失这些修改。",
      confirmLabel: "放弃修改",
      tone: "danger",
      onConfirm: () => onClose(),
    });
  };

  const browse = async () => {
    const paths = await chooseFiles();
    if (paths[0]) applyDroppedPath(paths[0]);
  };

  const submit = async () => {
    if (busy) return;
    if (!newPath.trim()) {
      setError("请填写或选择新的文件路径。");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await gateway.relocateItem(itemId, newPath.trim());
      const store = useWorkbenchStore.getState();
      await store.refreshDrawer();
      store.pushToast({
        message: "已更新文件路径，记录已恢复正常使用",
        tone: "success",
        action: { label: "撤销", kind: "undo" },
      });
      onClose();
    } catch (err) {
      const raw = err instanceof Error ? err.message : "";
      setError(raw && !/[A-Za-z]/.test(raw.replace(/CMD|MCP|AI|PowerShell/g, "")) ? raw : "重新定位未能完成，请检查新路径是否正确。");
      setBusy(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    if (e.dataTransfer.types.includes("Files") || e.dataTransfer.files.length > 0) {
      setDragActive(false);
      if (isNativeShell()) return;
      e.preventDefault();
      e.stopPropagation();
      const file = e.dataTransfer.files[0];
      if (file) applyDroppedPath(`D:\\演示拖入目录\\${file.name}`);
    }
  };

  if (!item) {
    return (
      <Modal title="重新定位文件" onClose={onClose} width={560} footer={<><span /><button type="button" className="btn" onClick={onClose}>关闭</button></>}>
        <p className="field-error">未找到该产物记录，可能已被移入回收站。</p>
      </Modal>
    );
  }

  return (
    <Modal
      title="重新定位文件"
      onClose={guardedClose}
      width={560}
      initialFocusSelector="#relocate-new-path"
      footer={
        <>
          <span className={styles.footerHint}>只更新记录中的路径，不会移动或修改原文件</span>
          <div className={styles.footerActions}>
            <button type="button" className="btn" onClick={guardedClose} disabled={busy}>取消</button>
            <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={busy}>{busy ? "正在确认…" : "确认"}</button>
          </div>
        </>
      }
    >
      <div className={styles.stack}>
        <div className={styles.oldBox}>
          <span>「<span translate="no">{item.name}</span>」当前记录的原路径</span>
          <span className={`raw-text ${styles.oldPath}`} data-raw-text="true">{item.filePath || "未记录原路径"}</span>
          <p className="field-hint">文件位置变动后，重新指定正确的文件位置即可恢复正常打开与运行。</p>
        </div>
        <div className={styles.fieldGroup}>
          <label htmlFor="relocate-new-path" className="field-label">新文件路径</label>
          <div className={styles.inlineRow}>
            <input
              id="relocate-new-path"
              className="field-input raw-text"
              data-raw-text="true"
              value={newPath}
              placeholder="请输入新的文件完整路径"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "relocate-error" : undefined}
              onChange={(e) => { setNewPath(e.target.value); if (error) setError(""); }}
            />
            <button type="button" className="btn" title="浏览选择新文件" onClick={() => void browse()}>浏览…</button>
          </div>
          {error && <p id="relocate-error" className="field-error" role="alert">{error}</p>}
        </div>
        <div
          id="relocate-drop-zone"
          data-file-drop-target="true"
          className={`${styles.dropZone} ${dragActive ? styles.dropZoneActive : ""}`}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("Files")) {
              e.preventDefault();
              setDragActive(true);
            }
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
        >
          将文件拖到此处，仅填入上方新路径输入框
        </div>
      </div>
    </Modal>
  );
}
