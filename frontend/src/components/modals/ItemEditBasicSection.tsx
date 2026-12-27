import { useEffect, useState, type DragEvent, type RefObject } from "react";
import { chooseDirectory, chooseFiles, isNativeShell } from "../../api/shell-bridge";
import { registerFieldDropHandler, useWorkbenchStore } from "../../state/store";
import type { Folder, ItemKind, ItemSubtype, RunMode, ShellType } from "../../types/domain";
import { getParentPath } from "../../utils/path";
import { isMachineLikeName, suggestReadableName } from "../../utils/naming";
import { getTypeCapabilities } from "../../utils/type-capabilities";
import { TagEditor } from "../detail/TagEditor";
import { FolderTreePicker } from "../common/FolderTreePicker";
import styles from "./ItemEditModal.module.css";

export interface EnvRow {
  key: string;
  value: string;
}

export interface ItemFormState {
  name: string;
  kind: ItemKind;
  subtype: ItemSubtype;
  filePath: string;
  command: string;
  shell: ShellType;
  folderId: string | null;
  workDir: string;
  description: string;
  pageUrl: string;
  tags: string[];
  icon: string;
  iconColor: string;
  runMode: RunMode;
  launchArguments: string;
  keepWindowOpen: boolean;
  allowConcurrent: boolean;
  autoLaunch: boolean;
  delayText: string;
  envRows: EnvRow[];
}

export interface ItemFormErrors {
  name?: string;
  filePath?: string;
  command?: string;
  pageUrl?: string;
  delay?: string;
  submit?: string;
}

interface Props {
  form: ItemFormState;
  errors: ItemFormErrors;
  folders: Folder[];
  nameInputRef: RefObject<HTMLInputElement>;
  filePathInputRef: RefObject<HTMLInputElement>;
  commandInputRef: RefObject<HTMLTextAreaElement>;
  onChange: (patch: Partial<ItemFormState>) => void;
  onPathChange: (path: string) => void;
  onNameManualChange: (name: string) => void;
}

export function ItemEditBasicSection(props: Props) {
  const { form, errors, folders, nameInputRef, filePathInputRef, commandInputRef, onChange, onPathChange, onNameManualChange } = props;
  const real = useWorkbenchStore((s) => s.capabilities.businessBackend);
  const [dragActive, setDragActive] = useState(false);
  const [workDirNote, setWorkDirNote] = useState("");
  const caps = getTypeCapabilities(form.kind, form.subtype, form.filePath);
  const suggested = caps.filePath && isMachineLikeName(form.name) && form.filePath.trim() !== "";
  const suggestedName = suggested ? suggestReadableName(form.filePath, form.subtype) : "";
  const workDirHintId = "item-workdir-hint";

  useEffect(() => {
    if (form.kind !== "file") return;
    const off = registerFieldDropHandler("item-file-drop-zone", onPathChange);
    useWorkbenchStore.getState().setPendingDropTarget("item-file-drop-zone");
    return () => {
      off();
      if (useWorkbenchStore.getState().pendingDropTarget === "item-file-drop-zone") {
        useWorkbenchStore.getState().setPendingDropTarget(null);
      }
    };
  }, [form.kind, onPathChange]);

  const browseFile = async () => {
    const paths = await chooseFiles();
    if (paths[0]) onPathChange(paths[0]);
  };

  const browseWorkDir = async () => {
    const dir = await chooseDirectory();
    if (dir) {
      onChange({ workDir: dir });
      setWorkDirNote("");
    } else if (!real) {
      const msg = "当前预览环境无法弹出系统目录框，请直接在输入框填写目录路径";
      setWorkDirNote(msg);
      useWorkbenchStore.getState().pushToast({ message: msg, tone: "info" });
    }
  };

  const applyFileDir = () => {
    const parent = getParentPath(form.filePath);
    if (parent) {
      onChange({ workDir: parent });
      setWorkDirNote("");
    } else {
      setWorkDirNote("请先填写文件路径，再使用文件所在目录。");
    }
  };

  const applyLinkedDir = () => {
    const linked = folders.find((f) => f.id === form.folderId)?.linkedPath ?? "";
    if (linked) {
      onChange({ workDir: linked });
      setWorkDirNote("");
    } else {
      setWorkDirNote("当前归属目录未关联项目目录，请换一个目录或直接填写。");
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    if (e.dataTransfer.types.includes("Files") || e.dataTransfer.files.length > 0) {
      setDragActive(false);
      if (isNativeShell()) return;
      e.preventDefault();
      e.stopPropagation();
      const file = e.dataTransfer.files[0];
      if (file) onPathChange(`D:\\演示拖入目录\\${file.name}`);
    }
  };

  return (
    <>
      <div className={styles.fieldGroup}>
        <label htmlFor="item-edit-name" className="field-label">名称</label>
        <input
          id="item-edit-name"
          ref={nameInputRef}
          className="field-input"
          value={form.name}
          placeholder="请输入便于查找的名称"
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? "item-name-error" : suggested ? "item-name-suggestion" : undefined}
          onChange={(e) => onNameManualChange(e.target.value)}
        />
        {errors.name && <p id="item-name-error" className="field-error" role="alert">{errors.name}</p>}
        {!errors.name && suggested && (
          <div id="item-name-suggestion" className={styles.nameSuggestionRow}>
            <span className={styles.warnText}>名称像自动生成的编号，建议改成更容易识别的名称</span>
            <button
              type="button"
              className={styles.chipBtn}
              onClick={() => onNameManualChange(suggestedName)}
            >
              {`使用建议名称「${suggestedName}」`}
            </button>
          </div>
        )}
      </div>
      {caps.filePath && (
        <div className={styles.fieldGroup}>
          <label htmlFor="item-edit-path" className="field-label">文件路径</label>
          <div className={styles.inlineRow}>
            <input
              id="item-edit-path"
              ref={filePathInputRef}
              className="field-input raw-text"
              data-raw-text="true"
              value={form.filePath}
              placeholder="请输入文件完整路径，或拖入文件"
              aria-invalid={errors.filePath ? true : undefined}
              aria-describedby={errors.filePath ? "item-path-error" : undefined}
              onChange={(e) => onPathChange(e.target.value)}
            />
            <button type="button" className="btn" title="浏览选择文件" onClick={() => void browseFile()}>浏览…</button>
          </div>
          {errors.filePath && <p id="item-path-error" className="field-error" role="alert">{errors.filePath}</p>}
          <div
            id="item-file-drop-zone"
            data-file-drop-target="true"
            className={`${styles.dropZone} ${dragActive ? styles.dropZoneActive : ""}`}
            title="将文件拖到此处自动填入路径"
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes("Files")) {
                e.preventDefault();
                setDragActive(true);
              }
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
          >
            把文件拖到此处自动填入路径，仅登记位置，不会移动原文件
          </div>
        </div>
      )}
      {caps.command && (
        <>
          <div className={styles.fieldGroup}>
            <label htmlFor="item-edit-command" className="field-label">完整命令</label>
            <textarea
              id="item-edit-command"
              ref={commandInputRef}
              className="field-textarea raw-text"
              data-raw-text="true"
              rows={3}
              value={form.command}
              aria-invalid={errors.command ? true : undefined}
              aria-describedby={errors.command ? "item-command-error" : "item-command-hint"}
              onChange={(e) => onChange({ command: e.target.value })}
            />
            {errors.command && <p id="item-command-error" className="field-error" role="alert">{errors.command}</p>}
            <p id="item-command-hint" className="field-hint">仅保存在这条记录中，卡片与列表不会显示。</p>
          </div>
          {caps.shell && (
            <div className={styles.fieldGroup}>
              <span className="field-label">终端类型</span>
              <div className={styles.radioGroup} role="radiogroup" aria-label="终端类型">
                <label className={styles.radioLabel}>
                  <input type="radio" name="item-shell" value="cmd" checked={form.shell === "cmd"} onChange={() => onChange({ shell: "cmd" })} />
                  CMD（默认）
                </label>
                <label className={styles.radioLabel}>
                  <input type="radio" name="item-shell" value="powershell" checked={form.shell === "powershell"} onChange={() => onChange({ shell: "powershell" })} />
                  PowerShell
                </label>
              </div>
            </div>
          )}
        </>
      )}
      <div className={styles.fieldGroup}>
        <label htmlFor="item-edit-folder" className="field-label">归属目录</label>
        <FolderTreePicker
          id="item-edit-folder"
          folders={folders}
          value={form.folderId}
          onChange={(folderId) => onChange({ folderId })}
        />
      </div>
      {caps.workDir && (
        <div className={styles.fieldGroup}>
          <label htmlFor="item-edit-workdir" className="field-label">工作目录</label>
          <div className={styles.inlineRow}>
            <input
              id="item-edit-workdir"
              className="field-input raw-text"
              data-raw-text="true"
              value={form.workDir}
              placeholder={caps.command ? "可留空，默认使用当前用户目录" : "可留空，默认使用文件所在目录"}
              aria-describedby={workDirHintId}
              onChange={(e) => onChange({ workDir: e.target.value })}
            />
            <button type="button" className="btn" title="浏览选择工作目录" onClick={() => void browseWorkDir()}>浏览…</button>
          </div>
          {!caps.command && (
            <div className={styles.chipRow}>
              <button type="button" className={styles.chipBtn} onClick={applyFileDir}>使用文件所在目录</button>
              <button type="button" className={styles.chipBtn} onClick={applyLinkedDir}>使用关联项目目录</button>
            </div>
          )}
          <p id={workDirHintId} className="field-hint">
            {caps.command ? "留空时使用当前用户目录。" : "留空时依次使用关联项目目录、文件所在目录。"}
          </p>
          {workDirNote && <p className="field-hint" role="status">{workDirNote}</p>}
        </div>
      )}
      <div className={styles.fieldGroup}>
        <div className={styles.labelRow}>
          <label htmlFor="item-edit-desc" className="field-label" style={{ marginBottom: 0 }}>说明</label>
          <span className="field-hint" style={{ margin: 0 }}>{`${form.description.length} / 120`}</span>
        </div>
        <input id="item-edit-desc" className="field-input" maxLength={120} value={form.description} placeholder="补充一句用途说明，方便区分同名工具" onChange={(e) => onChange({ description: e.target.value.slice(0, 120) })} />
      </div>
      <TagEditor tags={form.tags} onChange={(tags) => onChange({ tags })} label="标签" placeholder="输入标签后按回车添加" />
    </>
  );
}
