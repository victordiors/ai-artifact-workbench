import { useEffect, useMemo, useRef, useState } from "react";
import type { TrashGroup } from "../types/domain";
import { getActiveGateway, useWorkbenchStore } from "../state/store";
import { selectTrashGroups } from "../state/selectors";
import { formatTime } from "../utils/format";
import { AppIcon } from "../components/icons/AppIcon";
import styles from "./TrashView.module.css";

export function TrashView() {
  const folders = useWorkbenchStore((s) => s.folders);
  const items = useWorkbenchStore((s) => s.items);
  const groups = useMemo(() => selectTrashGroups(folders, items), [folders, items]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const availableIds = useMemo(() => new Set(groups.flatMap((g) => g.allIds)), [groups]);
  const selectedIds = useMemo(() => Array.from(selected).filter((id) => availableIds.has(id)), [selected, availableIds]);
  const hasRecords = groups.length > 0;

  const updateSelection = (ids: string[], next: boolean) => {
    setSelected((prev) => {
      const copy = new Set(prev);
      for (const id of ids) {
        if (next) copy.add(id);
        else copy.delete(id);
      }
      return copy;
    });
  };

  const restoreIds = async (ids: string[]) => {
    if (ids.length === 0) return;
    const res = await getActiveGateway().restoreTrashEntries(ids);
    setSelected(new Set());
    const store = useWorkbenchStore.getState();
    if (res.restoredCount === 0) {
      store.pushToast({ message: "没有可恢复的记录", tone: "info" });
      return;
    }
    store.pushToast({ message: `已恢复 ${res.restoredCount} 项记录`, tone: "success" });
    if (res.messages.length > 0) {
      store.openModal({ type: "trash-restore-result", title: "恢复结果说明", messages: res.messages });
    }
  };

  const confirmPurge = (ids: string[], message: string) => {
    const n = ids.length;
    if (n === 0) return;
    useWorkbenchStore.getState().openConfirm({
      title: "彻底移除记录",
      message,
      confirmLabel: `彻底移除 ${n} 条记录`,
      tone: "danger",
      onConfirm: async () => {
        await getActiveGateway().purgeTrashEntries(ids);
        setSelected(new Set());
        useWorkbenchStore.getState().pushToast({ message: `已彻底移除 ${n} 条工作台记录`, tone: "info" });
      },
    });
  };

  const confirmClearAll = () => {
    useWorkbenchStore.getState().openConfirm({
      title: "清空回收站",
      message: "将彻底移除回收站中的全部记录，电脑上的原文件不会被删除。清空后无法撤销，是否继续？",
      confirmLabel: "清空回收站",
      tone: "danger",
      onConfirm: async () => {
        await getActiveGateway().clearTrash();
        setSelected(new Set());
        useWorkbenchStore.getState().pushToast({ message: "已清空回收站记录", tone: "info" });
      },
    });
  };

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.title}>回收站</h1>
        <div className={styles.actions}>
          {hasRecords && (
            <>
              <button type="button" className="btn" disabled={selectedIds.length === 0} onClick={() => void restoreIds(selectedIds)}>
                {`恢复所选（${selectedIds.length}）`}
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void restoreIds(groups.flatMap((g) => g.allIds))}>
                全部恢复
              </button>
              {selectedIds.length > 0 && (
                <button
                  type="button"
                  className="btn btn-danger-outline"
                  onClick={() =>
                    confirmPurge(
                      selectedIds,
                      `将从工作台彻底移除选中的 ${selectedIds.length} 条记录，电脑上的原文件不会被删除。移除后无法撤销，是否继续？`,
                    )
                  }
                >
                  彻底移除所选
                </button>
              )}
            </>
          )}
          <button type="button" className="btn btn-danger-outline" disabled={!hasRecords} onClick={confirmClearAll}>
            清空回收站
          </button>
        </div>
      </div>

      <div className={styles.banner}>
        <AppIcon name="shield" size={18} />
        <span>这里仅管理工作台记录。恢复或彻底移除都不会删除、移动你电脑上的原文件。</span>
      </div>

      {!hasRecords ? (
        <div className={`surface-card ${styles.emptyCard}`}>
          <svg width="64" height="64" viewBox="0 0 64 64" fill="none" aria-hidden="true">
            <path d="M18 20h28l-2 32H20l-2-32Z" stroke="var(--text-secondary)" strokeWidth="2" strokeLinejoin="round" />
            <path d="M14 20h36M26 20v-5h12v5M27 28v16M37 28v16" stroke="var(--text-secondary)" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <h2 className={styles.emptyTitle}>回收站是空的</h2>
          <p className={styles.emptyDesc}>移入回收站的记录只影响工作台，不影响原文件。</p>
        </div>
      ) : (
        <div className={styles.groups}>
          {groups.map((group) => (
            <GroupCard
              key={group.batchId}
              group={group}
              selected={selected}
              expanded={!collapsed[group.batchId]}
              onToggleExpand={() => setCollapsed((prev) => ({ ...prev, [group.batchId]: !prev[group.batchId] }))}
              onSelectEntry={(id, next) => updateSelection([id], next)}
              onSelectGroup={(next) => updateSelection(group.allIds, next)}
              onRestore={() => void restoreIds(group.allIds)}
              onPurge={() =>
                confirmPurge(
                  group.allIds,
                  `将把整批 ${group.totalCount} 条记录从工作台彻底移除，电脑上的原文件不会被删除。移除后无法撤销，是否继续？`,
                )
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}

function GroupCard({
  group,
  selected,
  expanded,
  onToggleExpand,
  onSelectEntry,
  onSelectGroup,
  onRestore,
  onPurge,
}: {
  group: TrashGroup;
  selected: Set<string>;
  expanded: boolean;
  onToggleExpand: () => void;
  onSelectEntry: (id: string, next: boolean) => void;
  onSelectGroup: (next: boolean) => void;
  onRestore: () => void;
  onPurge: () => void;
}) {
  const chosen = group.allIds.filter((id) => selected.has(id)).length;
  const rawLoc = /[A-Za-z]/.test(group.originalLocation) ? "true" : undefined;
  return (
    <section className={`surface-card ${styles.card}`}>
      <div className={styles.cardHead}>
        <TriCheckbox
          checked={group.allIds.length > 0 && chosen === group.allIds.length}
          indeterminate={chosen > 0 && chosen < group.allIds.length}
          label={`选择批次 ${group.primaryName}`}
          onChange={onSelectGroup}
        />
        <div className={styles.groupInfo}>
          <div className={styles.groupTitleLine}>
            <span className={styles.groupName}>{group.primaryName}</span>
            <span className="badge">{`含下级共 ${group.childItemCount} 项`}</span>
          </div>
          <div className={styles.groupMeta}>
            <span>{`删除时间：${formatTime(group.deletedAt)}`}</span>
            <span data-raw-text={rawLoc}>{`原位置：${group.originalLocation}`}</span>
            <span>{`来源：${group.sourceLabel}`}</span>
          </div>
        </div>
        <div className={styles.cardActions}>
          <button type="button" className="btn btn-sm" onClick={onRestore}>恢复整批</button>
          <button type="button" className="btn btn-danger-outline btn-sm" onClick={onPurge}>彻底移除整批</button>
          <button type="button" className="btn btn-ghost btn-sm" aria-expanded={expanded} onClick={onToggleExpand}>
            <AppIcon name={expanded ? "chevron-down" : "chevron-right"} size={14} />
            {expanded ? "收起清单" : "展开清单"}
          </button>
        </div>
      </div>
      {expanded && (
        <ul className={styles.entryList}>
          {group.entries.map((entry) => (
            <li key={`${entry.kind}-${entry.id}`} className={styles.entryRow}>
              <input type="checkbox" checked={selected.has(entry.id)} aria-label={`选择 ${entry.name}`} onChange={(e) => onSelectEntry(entry.id, e.target.checked)} />
              <span className="badge">{entry.isFolder ? "目录" : "产物"}</span>
              <span className={styles.entryName} translate="no">{entry.name}</span>
              <span className={styles.entryPath} data-raw-text={/[A-Za-z]/.test(entry.pathLabel) ? "true" : undefined}>{`原位置：${entry.pathLabel}`}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function TriCheckbox({ checked, indeterminate, label, onChange }: { checked: boolean; indeterminate: boolean; label: string; onChange: (next: boolean) => void }) {
  const ref = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return <input ref={ref} type="checkbox" checked={checked} aria-label={label} onChange={(e) => onChange(e.target.checked)} />;
}
