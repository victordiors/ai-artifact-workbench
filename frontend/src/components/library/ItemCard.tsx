import { memo, useRef, type DragEvent, type KeyboardEvent, type MouseEvent } from "react";
import type { Folder, ItemSummary } from "../../types/domain";
import { useWorkbenchStore } from "../../state/store";
import { getItemTypeLabel } from "../../utils/labels";
import { getFolderChainLabel } from "../../utils/folder-label";
import { formatRelativeTime } from "../../utils/format";
import { writeItemsDrag, setActiveInternalDrag } from "../../utils/dnd";
import { AppIcon } from "../icons/AppIcon";
import { TypeVisual } from "./TypeVisual";
import { StatusBadge } from "./StatusBadge";
import { handleItemActivationKey, openItemDetail } from "./item-actions";
import { useLanguage } from "../../i18n";
import styles from "./ItemCard.module.css";

interface ItemCardProps {
  item: ItemSummary;
  selected: boolean;
  tabStop: boolean;
  showFolderPath: boolean;
  commandMatch: boolean;
  folders: Folder[];
  visibleIds: string[];
  onFocusItem?: (id: string) => void;
}

export const ItemCard = memo(function ItemCard({
  item,
  selected,
  tabStop,
  showFolderPath,
  commandMatch,
  folders,
  visibleIds,
  onFocusItem,
}: ItemCardProps) {
  useLanguage();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const store = useWorkbenchStore.getState();

  const folderLabel = getFolderChainLabel(folders, item.folderId, "根级目录");
  const auxText = showFolderPath ? folderLabel : item.description || getItemTypeLabel(item);
  const bottomMeta = commandMatch
    ? folderLabel
    : item.tags[0] || (item.lastLaunchedAt ? formatRelativeTime(item.lastLaunchedAt) : "尚未运行");

  const handleClick = (e: MouseEvent<HTMLDivElement>) => {
    store.clickItem(item.id, { ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey }, visibleIds);
  };

  const handleDoubleClick = () => {
    if (commandMatch) void store.openDrawer(item.id, { expandCommand: true, triggerElement: cardRef.current });
    else void store.launchItem(item.id);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    handleItemActivationKey(e, item, commandMatch ? [item.id] : [], cardRef.current);
  };

  const handleContextMenu = (e: MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const state = useWorkbenchStore.getState();
    if (!state.selectedIds.includes(item.id)) state.selectSingle(item.id);
    state.openContextMenu({ kind: "item", targetId: item.id, x: e.clientX, y: e.clientY });
  };

  const handleDragStart = (e: DragEvent<HTMLDivElement>) => {
    const state = useWorkbenchStore.getState();
    const ids = state.selectedIds.includes(item.id) && state.selectedIds.length > 1 ? state.selectedIds : [item.id];
    writeItemsDrag(e.dataTransfer, ids);
  };

  const handleDragEnd = () => {
    setActiveInternalDrag(null);
  };

  return (
    <div
      ref={cardRef}
      role="listitem"
      tabIndex={tabStop ? 0 : -1}
      draggable
      data-item-id={item.id}
      data-testid="item-card"
      className={`${styles.card} ${selected ? styles.cardSelected : ""} ${!item.exists ? styles.cardMissing : ""}`}
      onFocus={() => onFocusItem?.(item.id)}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      onKeyDown={handleKeyDown}
      onContextMenu={handleContextMenu}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <div className={styles.topRow}>
        <TypeVisual icon={item.icon} color={item.iconColor} subtype={item.subtype} boxSize={44} iconSize={22} rounded="12px" />
        <div className={styles.topRight}>
          <StatusBadge exists={item.exists} isRunning={item.isRunning} />
        </div>
      </div>

      <div className={styles.name}>
        <span translate="no" title={item.name}>{item.name}</span>
        {selected && <span className="sr-only">（已选择）</span>}
      </div>

      <div className={styles.auxLine}>
        {commandMatch ? (
          <span className={`badge badge-warning ${styles.cmdBadge}`}>命中命令内容</span>
        ) : (
          <span
            className={styles.auxText}
            title={auxText}
            translate={showFolderPath || item.description ? "no" : undefined}
          >
            {auxText}
          </span>
        )}
      </div>

      <div className={styles.spacer} />

      <div className={styles.bottomRow}>
        <div className={styles.bottomLeft}>
          {item.autoLaunch && (
            <span role="img" title="已开启自动运行" aria-label="自动运行">
              <AppIcon name="zap" size={13} color="var(--accent-text)" />
            </span>
          )}
          <span
            className={styles.auxText}
            title={bottomMeta}
            translate={commandMatch || item.tags[0] ? "no" : undefined}
          >
            {bottomMeta}
          </span>
        </div>
        <div className={styles.bottomActions}>
          <button
            type="button"
            className={`icon-btn ${styles.starBtn} ${item.favorite ? styles.starBtnActive : ""}`}
            aria-label={item.favorite ? "取消收藏" : "收藏"}
            title={item.favorite ? "取消收藏" : "收藏"}
            aria-pressed={item.favorite}
            onClick={(e) => {
              e.stopPropagation();
              void store.toggleFavorite([item.id]);
            }}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <AppIcon name="star" size={15} filled={item.favorite} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="查看详情"
            title="查看详情"
            onClick={(e) => {
              e.stopPropagation();
              openItemDetail(item, e.currentTarget);
            }}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <AppIcon name="eye" size={15} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="更多操作"
            title="更多操作"
            onClick={(e) => {
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              store.openContextMenu({ kind: "item", targetId: item.id, x: rect.left, y: rect.bottom + 4 });
            }}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <AppIcon name="more" size={15} />
          </button>
        </div>
      </div>
    </div>
  );
});
