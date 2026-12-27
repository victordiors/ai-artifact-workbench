import { useRef, useState } from "react";
import { useGateway } from "../../api/gateway";
import { chooseDirectory } from "../../api/shell-bridge";
import { useWorkbenchStore } from "../../state/store";
import type { FolderEditModalProps } from "../../types/component-props";
import { canMoveFolder, collectDescendantIds } from "../../utils/folder-tree";
import { TypeVisual } from "../library/TypeVisual";
import { FolderTreePicker } from "../common/FolderTreePicker";
import { IconPickerPanel } from "./IconPicker";
import { Modal } from "./Modal";
import styles from "./FolderEditModal.module.css";

function pureChineseError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : "";
  const stripped = raw.replace(/PowerShell|CMD|MCP|AI/g, "");
  return raw && !/[A-Za-z]/.test(stripped) ? raw : fallback;
}

export function FolderEditModal(props: FolderEditModalProps) {
  const { folderId, parentId, focusField, onClose } = props;
  const gateway = useGateway();
  const real = useWorkbenchStore((s) => s.capabilities.businessBackend);
  const folders = useWorkbenchStore((s) => s.folders);
  const existing = folderId ? folders.find((f) => f.id === folderId) : undefined;
  const excludedIds = folderId ? new Set([folderId, ...collectDescendantIds(folders, folderId)]) : undefined;

  const [name, setName] = useState(existing?.name ?? "");
  const [selectedParentId, setSelectedParentId] = useState<string | null>(existing ? existing.parentId : parentId ?? null);
  const [linkedPath, setLinkedPath] = useState(existing?.linkedPath ?? "");
  const [icon, setIcon] = useState(existing?.icon ?? "folder");
  const [iconColor, setIconColor] = useState(existing?.iconColor ?? "#0B7268");
  const [iconOpen, setIconOpen] = useState(false);
  const [nameError, setNameError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [dirNote, setDirNote] = useState("");
  const [busy, setBusy] = useState(false);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const linkedInputRef = useRef<HTMLInputElement | null>(null);

  if (folderId && !existing) {
    return (
      <Modal title="编辑目录" onClose={onClose} width={560} footer={<><span /><button type="button" className="btn" onClick={onClose}>关闭</button></>}>
        <p className="field-error">未找到该目录，可能已被移入回收站。</p>
      </Modal>
    );
  }

  const dirty = JSON.stringify({ name, parentId: selectedParentId, linkedPath, icon, iconColor }) !==
    JSON.stringify({ name: existing?.name ?? "", parentId: existing ? existing.parentId : parentId ?? null, linkedPath: existing?.linkedPath ?? "", icon: existing?.icon ?? "folder", iconColor: existing?.iconColor ?? "#0B7268" });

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

  const browseLinkedDir = async () => {
    const dir = await chooseDirectory();
    if (dir) {
      setLinkedPath(dir);
      setDirNote("");
    } else if (!real) {
      const msg = "当前预览环境无法弹出系统目录框，请直接在输入框填写目录路径";
      setDirNote(msg);
      useWorkbenchStore.getState().pushToast({ message: msg, tone: "info" });
    }
  };

  const submit = async () => {
    if (busy) return;
    if (!name.trim()) {
      setNameError("请填写目录名称");
      setSubmitError("");
      nameInputRef.current?.focus();
      return;
    }
    setNameError("");
    const targetParent = selectedParentId || null;
    if (folderId && !canMoveFolder(folders, folderId, targetParent)) {
      setSubmitError("不能移动到自身或下级目录中。");
      return;
    }
    setBusy(true);
    setSubmitError("");
    try {
      if (folderId && existing) {
        const updated = await gateway.updateFolder(folderId, { name: name.trim(), linkedPath: linkedPath.trim(), icon, iconColor });
        if (targetParent !== existing.parentId) {
          await gateway.moveFolder(folderId, targetParent);
        }
        useWorkbenchStore.getState().pushToast({ message: `已保存目录「${updated.name}」的修改`, tone: "success" });
      } else {
        const created = await gateway.createFolder({ name: name.trim(), parentId: targetParent, linkedPath: linkedPath.trim(), icon, iconColor });
        useWorkbenchStore.getState().pushToast({ message: `已新建目录「${created.name}」`, tone: "success" });
      }
      onClose();
    } catch (err) {
      setSubmitError(pureChineseError(err, "保存目录未能完成，请检查目录名称与上级目录后重试。"));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={folderId ? "编辑目录" : "新建目录"}
      onClose={guardedClose}
      width={560}
      maxHeight="calc(100vh - 80px)"
      initialFocusSelector={focusField === "linkedPath" ? "#folder-edit-linked-path" : "#folder-edit-name"}
      footer={
        <>
          <span className={styles.footerHint}>目录只管理归类关系，不会改动电脑上的文件夹</span>
          <div className={styles.footerActions}>
            <button type="button" className="btn" onClick={guardedClose} disabled={busy}>取消</button>
            <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={busy}>
              {busy ? "正在保存…" : folderId ? "保存" : "创建"}
            </button>
          </div>
        </>
      }
    >
      <div className={styles.formStack}>
        <div className={styles.fieldGroup}>
          <label htmlFor="folder-edit-name" className="field-label">目录名称</label>
          <input
            id="folder-edit-name"
            ref={nameInputRef}
            className="field-input"
            value={name}
            placeholder="请输入目录名称"
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? "folder-name-error" : undefined}
            onChange={(e) => { setName(e.target.value); if (nameError) setNameError(""); }}
          />
          {nameError && <p id="folder-name-error" className="field-error" role="alert">{nameError}</p>}
        </div>
        <div className={styles.fieldGroup}>
          <label htmlFor="folder-edit-parent" className="field-label">上级目录</label>
          <FolderTreePicker
            id="folder-edit-parent"
            folders={folders}
            value={selectedParentId}
            excludeIds={excludedIds}
            onChange={setSelectedParentId}
          />
        </div>
        <div className={styles.fieldGroup}>
          <label htmlFor="folder-edit-linked-path" className="field-label">关联项目目录</label>
          <div className={styles.inlineRow}>
            <input
              id="folder-edit-linked-path"
              ref={linkedInputRef}
              className="field-input raw-text"
              data-raw-text="true"
              value={linkedPath}
              placeholder="可选，填写关联项目的目录路径"
              onChange={(e) => setLinkedPath(e.target.value)}
            />
            <button type="button" className="btn" title="浏览选择关联项目目录" onClick={() => void browseLinkedDir()}>浏览…</button>
          </div>
          {dirNote && <p className="field-hint" role="status">{dirNote}</p>}
        </div>
        <div className={styles.fieldGroup}>
          <div className={styles.iconBox}>
            <TypeVisual icon={icon} color={iconColor} boxSize={44} iconSize={22} />
            <div className={styles.iconBoxText}>
              <span className={styles.iconTitle}>目录图标与颜色</span>
              <span className="field-hint" style={{ margin: 0 }}>选择适合这个目录的图标和底色</span>
            </div>
            <button type="button" className="btn btn-sm" aria-expanded={iconOpen} onClick={() => setIconOpen(!iconOpen)}>
              {iconOpen ? "收起图标选择" : "更换图标与颜色"}
            </button>
          </div>
          {iconOpen && (
            <div className={styles.iconPanel}>
              <IconPickerPanel
                embedded
                icon={icon}
                color={iconColor}
                onApply={(r) => { setIcon(r.icon); setIconColor(r.color); }}
                onCancel={() => setIconOpen(false)}
              />
            </div>
          )}
        </div>
        {submitError && <p className="field-error" role="alert">{submitError}</p>}
      </div>
    </Modal>
  );
}
