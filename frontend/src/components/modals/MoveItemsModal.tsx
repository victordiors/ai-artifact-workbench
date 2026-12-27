import { useState } from "react";
import { useGateway } from "../../api/gateway";
import { useWorkbenchStore } from "../../state/store";
import type { MoveItemsModalProps } from "../../types/component-props";
import { FolderTreePicker } from "../common/FolderTreePicker";
import { Modal } from "./Modal";
import styles from "./MoveItemsModal.module.css";

export function MoveItemsModal({ itemIds, folderIds = [], onClose }: MoveItemsModalProps) {
  const gateway = useGateway();
  const folders = useWorkbenchStore((s) => s.folders);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [error, setError] = useState("");
  const [createError, setCreateError] = useState("");
  const [busy, setBusy] = useState(false);

  const createAndSelect = async () => {
    if (!newName.trim()) {
      setCreateError("请填写新目录名称");
      return;
    }
    try {
      const created = await gateway.createFolder({ name: newName.trim(), parentId: targetId });
      setNewName("");
      setCreateError("");
      setTargetId(created.id);
      useWorkbenchStore.getState().pushToast({ message: `已新建目录「${created.name}」`, tone: "success" });
    } catch (err) {
      const raw = err instanceof Error ? err.message : "";
      setCreateError(raw && !/[A-Za-z]/.test(raw) ? raw : "新建目录未能完成，请换一个名称。");
    }
  };

  const confirm = async () => {
    if (busy) return;
    if (itemIds.length === 0 && folderIds.length === 0) {
      setError("没有需要移动的内容。");
      return;
    }
    setBusy(true);
    setError("");
    const store = useWorkbenchStore.getState();
    if (itemIds.length > 0) {
      const ok = await store.moveItems(itemIds, targetId);
      if (!ok) {
        setError("未能移动所选记录，请确认目标目录与原目录不同。");
        setBusy(false);
        return;
      }
    }
    if (folderIds.length > 0) {
      try {
        for (const fid of folderIds) {
          await gateway.moveFolder(fid, targetId);
        }
      } catch (err) {
        const raw = err instanceof Error ? err.message : "";
        setError(raw && !/[A-Za-z]/.test(raw) ? raw : "移动目录失败，不能移动到自身或下级目录中。");
        setBusy(false);
        return;
      }
      store.pushToast({ message: "已移动目录", tone: "success", action: { label: "撤销", kind: "undo" } });
    }
    await store.refreshDrawer();
    onClose();
  };

  return (
    <Modal
      title="移动到目录"
      onClose={onClose}
      width={500}
      footer={
        <>
          <span className={styles.footerHint}>仅调整工作台内的归属目录</span>
          <div className={styles.footerActions}>
            <button type="button" className="btn" onClick={onClose} disabled={busy}>取消</button>
            <button type="button" className="btn btn-primary" onClick={() => void confirm()} disabled={busy}>{busy ? "正在移动…" : "确认"}</button>
          </div>
        </>
      }
    >
      <div className={styles.stack}>
        <div className={styles.fieldGroup}>
          <label htmlFor="move-target-folder" className="field-label">目标目录</label>
          <FolderTreePicker
            id="move-target-folder"
            folders={folders}
            value={targetId}
            onChange={(folderId) => {
              setTargetId(folderId);
              setError("");
            }}
          />
        </div>
        <div className={styles.fieldGroup}>
          <label htmlFor="move-new-folder" className="field-label">内联新建目录</label>
          <div className={styles.createRow}>
            <input
              id="move-new-folder"
              className="field-input"
              placeholder="输入新目录名称"
              value={newName}
              onChange={(e) => { setNewName(e.target.value); if (createError) setCreateError(""); }}
            />
            <button type="button" className="btn btn-sm" onClick={() => void createAndSelect()}>创建并选中</button>
          </div>
          {createError && <p className="field-error" role="alert">{createError}</p>}
        </div>
        {error && <p className="field-error" role="alert">{error}</p>}
      </div>
    </Modal>
  );
}
