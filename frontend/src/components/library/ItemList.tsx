import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { Folder, ItemSummary } from "../../types/domain";
import { useWorkbenchStore } from "../../state/store";
import { getItemTypeLabel, isRunnableSummary, SOURCE_LABELS } from "../../utils/labels";
import { formatDate } from "../../utils/format";
import { getFolderChainLabel } from "../../utils/folder-label";
import { writeItemsDrag, setActiveInternalDrag } from "../../utils/dnd";
import { AppIcon } from "../icons/AppIcon";
import { TypeVisual } from "./TypeVisual";
import { StatusBadge } from "./StatusBadge";
import { handleItemActivationKey, openItemDetail } from "./item-actions";
import styles from "./ItemList.module.css";

interface ItemListProps {
  items: ItemSummary[];
  folders: Folder[];
  commandMatchIds: string[];
  showFolderPath: boolean;
  scrollElementId?: string;
}

const ROW_HEIGHT = 44;

export function ItemList({ items, folders, commandMatchIds, showFolderPath, scrollElementId = "library-scroll" }: ItemListProps) {
  const selectedIds = useWorkbenchStore((s) => s.selectedIds);
  const sortBy = useWorkbenchStore((s) => s.sortBy);
  const sortDir = useWorkbenchStore((s) => s.sortDir);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const cmdSet = useMemo(() => new Set(commandMatchIds), [commandMatchIds]);
  const visibleIds = useMemo(() => items.map((i) => i.id), [items]);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const [tabStopId, setTabStopId] = useState<string | null>(items[0]?.id ?? null);
  const [scrollMargin, setScrollMargin] = useState(36);
  const virtualized = items.length > 50;

  useEffect(() => {
    if (!items.some((i) => i.id === tabStopId)) setTabStopId(items[0]?.id ?? null);
  }, [items, tabStopId]);

  useEffect(() => {
    const measure = () => {
      const el = rootRef.current;
      const scrollEl = document.getElementById(scrollElementId);
      if (!el || !scrollEl) return;
      const headerOffset = 36;
      const top = el.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top + scrollEl.scrollTop;
      setScrollMargin(Math.max(0, Math.round(top)) + headerOffset);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (rootRef.current) ro.observe(rootRef.current);
    return () => ro.disconnect();
  }, [scrollElementId, items.length]);

  const virtualizer = useVirtualizer({
    count: virtualized ? items.length : 0,
    getScrollElement: () => document.getElementById(scrollElementId),
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
    scrollMargin,
    enabled: virtualized,
  });

  const focusRowAtIndex = (index: number) => {
    const clamped = Math.max(0, Math.min(items.length - 1, index));
    const target = items[clamped];
    if (!target) return;
    setTabStopId(target.id);
    const existing = rootRef.current?.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(target.id)}"]`);
    if (existing) {
      existing.focus();
      return;
    }
    virtualizer.scrollToIndex(clamped, { align: "auto" });
    window.setTimeout(() => {
      rootRef.current?.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(target.id)}"]`)?.focus();
    }, 30);
  };

  const handleGridKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[role="row"][data-item-id]');
    if (!row) return;
    const idx = items.findIndex((i) => i.id === row.getAttribute("data-item-id"));
    if (idx < 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      focusRowAtIndex(idx + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      focusRowAtIndex(idx - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      focusRowAtIndex(0);
    } else if (e.key === "End") {
      e.preventDefault();
      focusRowAtIndex(items.length - 1);
    }
  };

  const sortArrow = (key: "name" | "type" | "createdAt") => {
    if (sortBy !== key) return null;
    return <AppIcon name={sortDir === "asc" ? "arrow-up" : "arrow-down"} size={12} />;
  };

  const toggleSort = (key: "name" | "type" | "createdAt") => {
    const nextDir = sortBy === key ? (sortDir === "asc" ? "desc" : "asc") : key === "createdAt" ? "desc" : "asc";
    useWorkbenchStore.getState().setSort(key, nextDir);
  };

  const renderRow = (item: ItemSummary, idx: number, style?: React.CSSProperties) => {
    const selected = selectedSet.has(item.id);
    const commandMatch = cmdSet.has(item.id);
    const runnable = isRunnableSummary(item);
    const aux = showFolderPath ? getFolderChainLabel(folders, item.folderId, "根级目录") : item.description || item.tags.join("、") || "—";
    return (
      <div
        key={item.id}
        role="row"
        aria-selected={selected}
        tabIndex={tabStopId === item.id || (!tabStopId && idx === 0) ? 0 : -1}
        data-item-id={item.id}
        data-testid="item-row"
        draggable
        style={style}
        className={`${styles.row} ${selected ? styles.rowSelected : ""} ${!virtualized && idx === items.length - 1 ? styles.rowLast : ""}`}
        onFocus={() => setTabStopId(item.id)}
        onClick={(e: MouseEvent<HTMLDivElement>) => {
          useWorkbenchStore.getState().clickItem(item.id, { ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey }, visibleIds);
        }}
        onDoubleClick={() => {
          if (commandMatch) void useWorkbenchStore.getState().openDrawer(item.id, { expandCommand: true });
          else void useWorkbenchStore.getState().launchItem(item.id);
        }}
        onKeyDown={(e: KeyboardEvent<HTMLDivElement>) => {
          handleItemActivationKey(e, item, commandMatch ? [item.id] : [], e.currentTarget);
        }}
        onContextMenu={(e: MouseEvent<HTMLDivElement>) => {
          e.preventDefault();
          e.stopPropagation();
          const st = useWorkbenchStore.getState();
          if (!st.selectedIds.includes(item.id)) st.selectSingle(item.id);
          st.openContextMenu({ kind: "item", targetId: item.id, x: e.clientX, y: e.clientY });
        }}
        onDragStart={(e) => {
          const st = useWorkbenchStore.getState();
          const ids = st.selectedIds.includes(item.id) && st.selectedIds.length > 1 ? st.selectedIds : [item.id];
          writeItemsDrag(e.dataTransfer, ids);
        }}
        onDragEnd={() => setActiveInternalDrag(null)}
      >
        <div role="gridcell" className={`${styles.cell} ${styles.nameCell}`}>
          <TypeVisual icon={item.icon} color={item.iconColor} subtype={item.subtype} boxSize={28} iconSize={15} rounded="7px" bare={false} />
          <span className={styles.rowText} title={item.name} translate="no">{item.name}</span>
          {item.autoLaunch && (
            <span role="img" title="自动运行" aria-label="自动运行">
              <AppIcon name="zap" size={12} color="var(--accent-text)" />
            </span>
          )}
        </div>
        <div role="gridcell" className={`${styles.cell} ${styles.muted}`}>
          <span className={styles.rowText} title={getItemTypeLabel(item)}>{getItemTypeLabel(item)}</span>
        </div>
        <div role="gridcell" className={`${styles.cell} ${styles.muted}`}>
          <span className={styles.rowText}>{formatDate(item.createdAt)}</span>
        </div>
        <div role="gridcell" className={`${styles.cell} ${styles.muted}`} title={aux}>
          {commandMatch ? (
            <span className="badge badge-warning">命中命令内容</span>
          ) : (
            <span
              className={styles.rowText}
              translate={showFolderPath || item.description || item.tags.length ? "no" : undefined}
            >
              {aux}
            </span>
          )}
        </div>
        <div role="gridcell" className={styles.cell}>
          <StatusBadge exists={item.exists} isRunning={item.isRunning} />
        </div>
        <div role="gridcell" className={`${styles.cell} ${styles.muted}`}>
          <span className={styles.rowText}>{SOURCE_LABELS[item.source]}</span>
        </div>
        <div role="gridcell" className={`${styles.cell} ${styles.actionsCell}`}>
          <button
            type="button"
            className={`${styles.rowActionBtn} ${styles.runBtn}`}
            onClick={(e) => {
              e.stopPropagation();
              if (commandMatch) void useWorkbenchStore.getState().openDrawer(item.id, { expandCommand: true });
              else void useWorkbenchStore.getState().launchItem(item.id);
            }}
          >
            {commandMatch ? "核对" : runnable ? "运行" : "打开"}
          </button>
          <button
            type="button"
            className={styles.rowActionBtn}
            onClick={(e) => {
              e.stopPropagation();
              openItemDetail(item, e.currentTarget);
            }}
          >
            详情
          </button>
          <button
            type="button"
            className={styles.rowActionBtn}
            onClick={(e) => {
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              useWorkbenchStore.getState().openContextMenu({ kind: "item", targetId: item.id, x: rect.left, y: rect.bottom + 4 });
            }}
          >
            更多
          </button>
        </div>
      </div>
    );
  };

  return (
    <div ref={rootRef} role="grid" aria-label="产物列表" aria-multiselectable="true" data-testid="item-list" className={styles.grid} onKeyDown={handleGridKeyDown}>
      <div role="rowgroup">
        <div role="row" className={styles.headerRow}>
          <div role="columnheader" aria-sort={sortBy === "name" ? (sortDir === "asc" ? "ascending" : "descending") : "none"} className={`${styles.headerCell} ${styles.headerCorner}`}>
            <button type="button" className={styles.sortBtn} onClick={() => toggleSort("name")}>
              名称{sortArrow("name")}
            </button>
          </div>
          <div role="columnheader" aria-sort={sortBy === "type" ? (sortDir === "asc" ? "ascending" : "descending") : "none"} className={styles.headerCell}>
            <button type="button" className={styles.sortBtn} onClick={() => toggleSort("type")}>
              类型{sortArrow("type")}
            </button>
          </div>
          <div role="columnheader" aria-sort={sortBy === "createdAt" ? (sortDir === "asc" ? "ascending" : "descending") : "none"} className={styles.headerCell}>
            <button type="button" className={styles.sortBtn} onClick={() => toggleSort("createdAt")}>
              加入日期{sortArrow("createdAt")}
            </button>
          </div>
          <div role="columnheader" className={styles.headerCell}>说明或标签</div>
          <div role="columnheader" className={styles.headerCell}>状态</div>
          <div role="columnheader" className={styles.headerCell}>来源</div>
          <div role="columnheader" className={styles.headerCell}>操作</div>
        </div>
      </div>
      <div role="rowgroup" style={virtualized ? { position: "relative", height: `${virtualizer.getTotalSize()}px` } : undefined}>
        {virtualized
          ? virtualizer.getVirtualItems().map((vRow) => {
              const idx = vRow.index;
              return renderRow(items[idx], idx, {
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                transform: `translateY(${vRow.start - virtualizer.options.scrollMargin}px)`,
              });
            })
          : items.map((item, idx) => renderRow(item, idx))}
      </div>
    </div>
  );
}
