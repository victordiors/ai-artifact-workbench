import { useMemo, useRef, useState } from "react";
import { useGateway } from "../../api/gateway";
import { useWorkbenchStore } from "../../state/store";
import type { DropImportModalProps } from "../../types/component-props";
import type { ItemSubtype, RunMode } from "../../types/domain";
import { RUN_MODE_LABELS, SUBTYPE_LABELS } from "../../utils/labels";
import { getFolderPath } from "../../utils/folder-tree";
import { getParentPath, inferSubtypeFromPath, pathKey } from "../../utils/path";
import { defaultItemNameForPath, makeUniqueName } from "../../utils/naming";
import { getTypeCapabilities } from "../../utils/type-capabilities";
import { AppIcon } from "../icons/AppIcon";
import { FolderTreePicker } from "../common/FolderTreePicker";
import { TypeVisual } from "../library/TypeVisual";
import { Modal } from "./Modal";
import styles from "./DropImportModal.module.css";

interface ImportRow {
  id: string;
  path: string;
  name: string;
  subtype: ItemSubtype;
  kind: "file";
  runMode: RunMode;
  checked: boolean;
}

function buildRows(paths: string[]): ImportRow[] {
  const seen = new Set<string>();
  const rows: ImportRow[] = [];
  const usedNames: string[] = [];
  for (const raw of paths) {
    const p = raw.trim();
    if (!p) continue;
    const key = pathKey(p);
    if (seen.has(key)) continue;
    seen.add(key);
    const subtype = inferSubtypeFromPath(p);
    const name = makeUniqueName(defaultItemNameForPath(p, subtype), usedNames);
    usedNames.push(name);
    rows.push({
      id: `row-${rows.length + 1}`,
      path: p,
      name,
      subtype,
      kind: "file",
      runMode: "in_app",
      checked: true,
    });
  }
  return rows;
}

export function DropImportModal(props: DropImportModalProps) {
  const { paths, folderId, browserFallback, onClose } = props;
  const gateway = useGateway();
  const folders = useWorkbenchStore((s) => s.folders);
  const items = useWorkbenchStore((s) => s.items);
  const real = useWorkbenchStore((s) => s.capabilities.businessBackend);
  const [rows, setRows] = useState<ImportRow[]>(() => buildRows(paths));
  const [targetFolderId, setTargetFolderId] = useState<string | null>(folderId);
  const [moveToFolder, setMoveToFolder] = useState(false);
  const [openFirst, setOpenFirst] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const nameRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const pathRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const existingKeys = useMemo(
    () => new Set(items.filter((i) => i.deletedAt === null && i.kind === "file" && i.filePath).map((i) => pathKey(i.filePath))),
    [items],
  );
  const targetFolderName = targetFolderId
    ? getFolderPath(folders, targetFolderId).map((f) => f.name).join(" / ") || "所选目录"
    : "根级目录";
  const checkedCount = rows.filter((r) => r.checked).length;
  const duplicateCount = rows.filter((r) => existingKeys.has(pathKey(r.path))).length;
  const hasSpacePath = rows.some((r) => r.path.includes(" "));

  const updateRow = (id: string, patch: Partial<ImportRow>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    if (error) setError("");
  };

  const join = async () => {
    if (busy) return;
    const selected = rows.filter((r) => r.checked);
    if (selected.length === 0) {
      setError("请至少勾选一项文件");
      return;
    }
    for (const [index, row] of rows.entries()) {
      if (!row.checked) continue;
      if (!row.name.trim()) {
        setError(`请填写第 ${index + 1} 个文件的名称`);
        nameRefs.current[row.id]?.focus();
        return;
      }
      if (!row.path.trim()) {
        setError(`请填写第 ${index + 1} 个文件的路径`);
        pathRefs.current[row.id]?.focus();
        return;
      }
    }
    setError("");
    setBusy(true);
    let created = 0;
    let updated = 0;
    let firstItemId: string | null = null;
    try {
      for (const row of selected) {
        const cleanPath = row.path.trim();
        const caps = getTypeCapabilities("file", row.subtype, cleanPath);
        const res = await gateway.createItem(
          {
            name: row.name.trim(),
            kind: "file",
            subtype: row.subtype,
            folderId: targetFolderId,
            filePath: cleanPath,
            ...(caps.workDir ? { workDir: getParentPath(cleanPath) } : {}),
            ...(caps.runSettings ? { runMode: row.runMode } : {}),
            source: "dragdrop",
            sourceClientKey: "dragdrop",
          },
          { moveToFolder },
        );
        if (!firstItemId) firstItemId = res.item.id;
        if (res.outcome === "created") created += 1;
        else updated += 1;
      }
      const store = useWorkbenchStore.getState();
      onClose();
      store.pushToast({
        message: `已加入 ${created} 项，更新 ${updated} 项已有记录（未移动原文件）`,
        tone: "success",
        action: { label: "撤销", kind: "undo" },
      });
      if (openFirst && firstItemId) await store.openDrawer(firstItemId);
      else await store.refreshDrawer();
    } catch {
      setError("部分文件未能加入工作台，请检查目录与文件路径后重试。");
      setBusy(false);
    }
  };

  return (
    <Modal
      title="拖入文件预览"
      onClose={onClose}
      width={860}
      maxHeight="calc(100vh - 64px)"
      footer={
        <>
          <div className={styles.footerLeft}>
            {error ? <span className="field-error" role="alert">{error}</span> : <span className="field-hint">只会登记文件路径，不会移动或复制原文件</span>}
          </div>
          <div className={styles.footerActions}>
            <button type="button" className="btn" onClick={onClose} disabled={busy}>取消</button>
            <button type="button" className="btn btn-primary" onClick={() => void join()} disabled={busy}>
              {busy ? "正在加入…" : `加入工作台（${checkedCount} 项）`}
            </button>
          </div>
        </>
      }
    >
      <div className={styles.stack}>
        {browserFallback && !real && (
          <div className={styles.summaryBar} role="status">
            <AppIcon name="info" size={16} />
            <span>浏览器预览无法读取完整磁盘路径，以下为可修改的演示路径</span>
          </div>
        )}
        <div className={styles.summaryBar}>
          <div>
            <div className={styles.summaryText}>{`共识别 ${rows.length} 个文件，默认加入「${targetFolderName}」`}</div>
            {duplicateCount > 0 && <p className="field-hint">其中 {duplicateCount} 项已存在于工作台，确认后将更新原记录</p>}
          </div>
          <div className={styles.targetBox}>
            <label htmlFor="drop-target-folder">目标目录</label>
            <FolderTreePicker
              id="drop-target-folder"
              folders={folders}
              value={targetFolderId}
              onChange={setTargetFolderId}
              className={styles.targetPicker}
            />
          </div>
        </div>
        {rows.length === 0 ? (
          <p className="field-hint">没有可导入的文件路径，请关闭后重新拖入文件。</p>
        ) : (
          <div className={styles.list}>
            <div className={styles.listHead}>
              <span>选择</span>
              <span>名称与路径</span>
              <span>类型与运行方式</span>
              <span>状态</span>
            </div>
            {rows.map((row, index) => {
              const duplicate = existingKeys.has(pathKey(row.path));
              const runnable = getTypeCapabilities("file", row.subtype, row.path).runSettings;
              return (
                <div key={row.id} className={styles.row}>
                  <div className={styles.checkCell}>
                    <input type="checkbox" aria-label={`选择第 ${index + 1} 个文件`} checked={row.checked} onChange={(e) => updateRow(row.id, { checked: e.target.checked })} />
                  </div>
                  <div className={styles.mainCell}>
                    <TypeVisual subtype={row.subtype} boxSize={34} iconSize={18} />
                    <div className={styles.namePath}>
                      <input
                        ref={(el) => { nameRefs.current[row.id] = el; }}
                        className="field-input"
                        aria-label={`第 ${index + 1} 个文件名称`}
                        value={row.name}
                        onChange={(e) => updateRow(row.id, { name: e.target.value })}
                      />
                      <input
                        ref={(el) => { pathRefs.current[row.id] = el; }}
                        className="field-input raw-text"
                        data-raw-text="true"
                        aria-label={`第 ${index + 1} 个文件路径`}
                        value={row.path}
                        onChange={(e) => updateRow(row.id, { path: e.target.value, subtype: inferSubtypeFromPath(e.target.value) })}
                      />
                    </div>
                  </div>
                  <div className={styles.typeCell}>
                    <span className="badge">{SUBTYPE_LABELS[row.subtype]}</span>
                    {runnable && (
                      <select className="field-select" aria-label={`第 ${index + 1} 个文件运行方式`} value={row.runMode} onChange={(e) => updateRow(row.id, { runMode: e.target.value as RunMode })}>
                        <option value="in_app">{RUN_MODE_LABELS.in_app}</option>
                        <option value="external_window">{RUN_MODE_LABELS.external_window}</option>
                      </select>
                    )}
                  </div>
                  <div className={styles.statusCell}>
                    <span className={duplicate ? "badge badge-warning" : "badge badge-accent"}>{duplicate ? "已存在，将更新" : "可添加"}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {hasSpacePath && <p className={styles.spaceNote}>路径中的空格不影响登记；后续在命令或启动参数中引用该路径时，请给路径加上引号。</p>}
        <div className={styles.options}>
          <label className={styles.optionLabel}>
            <input type="checkbox" checked={moveToFolder} onChange={(e) => setMoveToFolder(e.target.checked)} />
            将已存在的记录移到本次选择的目录
          </label>
          <label className={styles.optionLabel}>
            <input type="checkbox" checked={openFirst} onChange={(e) => setOpenFirst(e.target.checked)} />
            添加后打开第一个产物的详情
          </label>
        </div>
      </div>
    </Modal>
  );
}
