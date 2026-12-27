import type { DragEvent, MouseEvent } from "react";
import type { Folder } from "../../types/domain";
import type { FlatFolderNode } from "../../state/selectors";
import { useWorkbenchStore } from "../../state/store";
import { hasInternalDrag, writeFolderDrag } from "../../utils/dnd";
import { AppIcon } from "../icons/AppIcon";
import styles from "./SidebarTree.module.css";

interface FolderTreeNodeProps {
  node: FlatFolderNode;
  expanded: boolean;
  isCurrent: boolean;
  isRovingTabStop: boolean;
  posInSet: number;
  setSize: number;
  dropOver: boolean;
  onFocusChange: (id: string) => void;
  onDropOverCheck: (e: DragEvent, folder: Folder) => boolean;
  onSetDropOver: (id: string | null) => void;
  onDropFolder: (e: DragEvent, folder: Folder) => void;
}

export function FolderTreeNode({
  node,
  expanded,
  isCurrent,
  isRovingTabStop,
  posInSet,
  setSize,
  dropOver,
  onFocusChange,
  onDropOverCheck,
  onSetDropOver,
  onDropFolder,
}: FolderTreeNodeProps) {
  const { folder, depth, hasChildren, directCount } = node;
  const store = useWorkbenchStore.getState();

  const openMenu = (x: number, y: number) => {
    store.closeContextMenu();
    store.openContextMenu({ kind: "folder", targetId: folder.id, x, y });
  };

  const handleContextMenu = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onFocusChange(folder.id);
    openMenu(e.clientX, e.clientY);
  };

  const handleDragStart = (e: DragEvent) => {
    e.stopPropagation();
    writeFolderDrag(e.dataTransfer, folder.id);
  };

  return (
    <div
      role="treeitem"
      id={`folder-drop-${folder.id}`}
      data-folder-id={folder.id}
      data-tree-id={folder.id}
      data-file-drop-target
      aria-level={depth + 1}
      aria-setsize={setSize}
      aria-posinset={posInSet}
      aria-expanded={hasChildren ? expanded : undefined}
      aria-selected={isCurrent}
      tabIndex={isRovingTabStop ? 0 : -1}
      draggable
      className={`${styles.treeNode} ${isCurrent ? styles.treeNodeCurrent : ""} ${dropOver ? styles.treeNodeDropOver : ""}`}
      style={{ paddingLeft: `${6 + depth * 14}px` }}
      title={folder.name}
      onFocus={() => onFocusChange(folder.id)}
      onClick={() => store.openFolder(folder.id)}
      onDoubleClick={() => {
        if (hasChildren) store.toggleFolderExpanded(folder.id);
      }}
      onContextMenu={handleContextMenu}
      onDragStart={handleDragStart}
      onDragEnd={() => onSetDropOver(null)}
      onDragOver={(e) => {
        if (hasInternalDrag(e.dataTransfer.types)) {
          e.preventDefault();
          e.stopPropagation();
          const ok = onDropOverCheck(e, folder);
          e.dataTransfer.dropEffect = ok ? "move" : "none";
          onSetDropOver(ok ? folder.id : null);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onSetDropOver(null);
      }}
      onDrop={(e) => {
        if (hasInternalDrag(e.dataTransfer.types)) {
          e.preventDefault();
          e.stopPropagation();
          onSetDropOver(null);
          onDropFolder(e, folder);
        }
      }}
    >
      {hasChildren ? (
        <button
          type="button"
          tabIndex={-1}
          className={styles.chevronBtn}
          aria-label={expanded ? `收起目录 ${folder.name}` : `展开目录 ${folder.name}`}
          title={expanded ? "收起目录" : "展开目录"}
          onClick={(e) => {
            e.stopPropagation();
            store.toggleFolderExpanded(folder.id);
          }}
        >
          <span className={`${styles.chevronIcon} ${expanded ? styles.chevronExpanded : ""}`}>
            <AppIcon name="chevron-right" size={13} />
          </span>
        </button>
      ) : (
        <span className={styles.chevronBtn} aria-hidden="true" />
      )}

      <span className={styles.nodeIcon} aria-hidden="true">
        <AppIcon name={folder.icon || "folder"} size={16} color={folder.iconColor || undefined} />
      </span>

      <span className={styles.nodeName} translate="no">{folder.name}</span>

      {folder.linkedPath && (
        <span role="img" className={styles.linkedBadge} title="已关联项目目录" aria-label="已关联项目目录">
          <AppIcon name="link" size={11} />
        </span>
      )}

      <span className={styles.nodeCount} title={`当前目录直接包含 ${directCount} 个产物`}>
        {directCount > 0 ? directCount : ""}
      </span>

      <span className={styles.nodeHoverActions}>
        <button
          type="button"
          tabIndex={-1}
          className={styles.treeMiniBtn}
          aria-label={`在 ${folder.name} 下新建子目录`}
          title="添加子目录"
          onClick={(e) => {
            e.stopPropagation();
            store.openModal({ type: "folder-edit", parentId: folder.id });
          }}
        >
          <AppIcon name="folder-plus" size={13} />
        </button>
        <button
          type="button"
          tabIndex={-1}
          className={styles.treeMiniBtn}
          aria-label={`${folder.name} 更多操作`}
          title="更多操作"
          onClick={(e) => {
            e.stopPropagation();
            const rect = e.currentTarget.getBoundingClientRect();
            openMenu(rect.left, rect.bottom + 4);
          }}
        >
          <AppIcon name="more" size={14} />
        </button>
      </span>
    </div>
  );
}
