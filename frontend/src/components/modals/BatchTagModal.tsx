import { useRef, useState } from "react";
import { useGateway } from "../../api/gateway";
import { useWorkbenchStore } from "../../state/store";
import { selectAvailableTags } from "../../state/selectors";
import type { BatchTagModalProps } from "../../types/component-props";
import { TagEditor } from "../detail/TagEditor";
import { Modal } from "./Modal";
import styles from "./BatchTagModal.module.css";

export function BatchTagModal({ itemIds, onClose }: BatchTagModalProps) {
  const gateway = useGateway();
  const items = useWorkbenchStore((s) => s.items);
  const [mode, setMode] = useState<"add" | "remove">("add");
  const [tags, setTags] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const tagWrapRef = useRef<HTMLDivElement | null>(null);
  const availableTags = selectAvailableTags(items);
  const dirty = mode !== "add" || tags.length > 0;

  const guardedClose = () => {
    if (busy) return;
    if (!dirty) {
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

  const toggleTag = (tag: string) => {
    setError("");
    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const submit = async () => {
    if (busy) return;
    if (tags.length === 0) {
      setError("请先输入或选用至少一个标签。");
      tagWrapRef.current?.querySelector("input")?.focus();
      return;
    }
    setBusy(true);
    setError("");
    try {
      await gateway.batchSetTags(itemIds, tags, mode);
      const store = useWorkbenchStore.getState();
      store.pushToast({
        message: `已为 ${itemIds.length} 项产物更新标签`,
        tone: "success",
        action: { label: "撤销", kind: "undo" },
      });
      void store.refreshDrawer();
      onClose();
    } catch (err) {
      const raw = err instanceof Error ? err.message : "";
      setError(raw && !/[A-Za-z]/.test(raw) ? raw : "更新标签未能完成，请检查标签内容。");
      setBusy(false);
    }
  };

  return (
    <Modal
      title="批量修改标签"
      onClose={guardedClose}
      width={520}
      footer={
        <>
          <span className={styles.footerHint}>{`已选择 ${itemIds.length} 项产物`}</span>
          <div className={styles.footerActions}>
            <button type="button" className="btn" onClick={guardedClose} disabled={busy}>取消</button>
            <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={busy}>{busy ? "正在处理…" : "确认"}</button>
          </div>
        </>
      }
    >
      <div className={styles.stack}>
        <div className={styles.radioGroup} role="radiogroup" aria-label="标签处理方式">
          <label className={styles.radioLabel}>
            <input type="radio" name="batch-tag-mode" value="add" checked={mode === "add"} onChange={() => setMode("add")} />
            添加标签
          </label>
          <label className={styles.radioLabel}>
            <input type="radio" name="batch-tag-mode" value="remove" checked={mode === "remove"} onChange={() => setMode("remove")} />
            移除标签
          </label>
        </div>
        <div ref={tagWrapRef}>
          <TagEditor tags={tags} onChange={(next) => { setTags(next); if (error) setError(""); }} label="标签" placeholder="输入标签后按回车添加" />
        </div>
        {availableTags.length > 0 && (
          <div className={styles.suggestWrap}>
            <span className="field-label" style={{ marginBottom: 0 }}>现有标签（点击选用或取消）</span>
            <div className={styles.chipRow}>
              {availableTags.map((tag) => (
                <button key={tag} type="button" className={styles.tagChip} aria-pressed={tags.includes(tag)} translate="no" onClick={() => toggleTag(tag)}>
                  {tag}
                </button>
              ))}
            </div>
          </div>
        )}
        {error && <p className="field-error" role="alert">{error}</p>}
      </div>
    </Modal>
  );
}
