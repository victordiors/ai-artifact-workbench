import { useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import type { Folder } from "../../types/domain";
import { getActiveGateway, useWorkbenchStore } from "../../state/store";
import { selectFlatTree, type FlatFolderNode } from "../../state/selectors";
import { canMoveFolder, getActiveFolders } from "../../utils/folder-tree";
import { getActiveInternalDrag, readFolderDrag, readItemsDrag, setActiveInternalDrag } from "../../utils/dnd";
import { AppIcon } from "../icons/AppIcon";
import { FolderTreeNode } from "./FolderTreeNode";
import styles from "./SidebarTree.module.css";

function countSiblings(flat: FlatFolderNode[], index: number): { pos: number; total: number } {
  const target = flat[index].folder;
  const siblings = flat.filter((n) => n.folder.parentId === target.parentId);
  return { pos: siblings.findIndex((n) => n.folder.id === target.id) + 1, total: siblings.length };
}

export function SidebarTree() {
  const sidebarCollapsed = useWorkbenchStore((s) => s.sidebarCollapsed);
  const folders = useWorkbenchStore((s) => s.folders);
  const items = useWorkbenchStore((s) => s.items);
  const route = useWorkbenchStore((s) => s.route);
  const expandedFolderIds = useWorkbenchStore((s) => s.expandedFolderIds);

  const treeRef = useRef<HTMLDivElement | null>(null);
  const [rovingId, setRovingId] = useState<string | null>("folder-trade");
  const [dropOverId, setDropOverId] = useState<string | null>(null);

  const flatNodes = useMemo(() => selectFlatTree(folders, expandedFolderIds, items), [folders, expandedFolderIds, items]);
  const activeFolders = useMemo(() => getActiveFolders(folders), [folders]);
  const deletedCount = useMemo(
    () => items.filter((i) => i.deletedAt !== null).length + folders.filter((f) => f.deletedAt !== null).length,
    [items, folders],
  );
  const recentCount = useMemo(
    () => items.filter((i) => i.deletedAt === null && i.lastLaunchedAt !== null).length,
    [items],
  );

  const currentFolderId = route.page === "library" && route.mode === "folder" ? route.folderId : null;
  const effectiveRovingId = useMemo(() => {
    if (rovingId && flatNodes.some((n) => n.folder.id === rovingId)) return rovingId;
    if (currentFolderId && flatNodes.some((n) => n.folder.id === currentFolderId)) return currentFolderId;
    return flatNodes[0]?.folder.id ?? null;
  }, [rovingId, flatNodes, currentFolderId]);

  const focusNodeById = (id: string) => {
    setRovingId(id);
    const el = treeRef.current?.querySelector<HTMLElement>(`[role="treeitem"][data-tree-id="${CSS.escape(id)}"]`);
    el?.focus();
  };

  const handleTreeKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]');
    if (!target) return;
    const currentId = target.getAttribute("data-tree-id");
    const idx = flatNodes.findIndex((n) => n.folder.id === currentId);
    if (idx < 0) return;
    const node = flatNodes[idx];
    const store = useWorkbenchStore.getState();

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        if (idx < flatNodes.length - 1) focusNodeById(flatNodes[idx + 1].folder.id);
        break;
      case "ArrowUp":
        e.preventDefault();
        if (idx > 0) focusNodeById(flatNodes[idx - 1].folder.id);
        break;
      case "ArrowRight":
        e.preventDefault();
        if (node.hasChildren && !expandedFolderIds.includes(node.folder.id)) {
          store.setFolderExpanded(node.folder.id, true);
        } else if (node.hasChildren && idx < flatNodes.length - 1) {
          focusNodeById(flatNodes[idx + 1].folder.id);
        }
        break;
      case "ArrowLeft":
        e.preventDefault();
        if (node.hasChildren && expandedFolderIds.includes(node.folder.id)) {
          store.setFolderExpanded(node.folder.id, false);
        } else if (node.folder.parentId) {
          focusNodeById(node.folder.parentId);
        }
        break;
      case "Home":
        e.preventDefault();
        if (flatNodes[0]) focusNodeById(flatNodes[0].folder.id);
        break;
      case "End":
        e.preventDefault();
        if (flatNodes.length > 0) focusNodeById(flatNodes[flatNodes.length - 1].folder.id);
        break;
      case "Enter":
        e.preventDefault();
        store.openFolder(node.folder.id);
        break;
      default:
        if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
          e.preventDefault();
          const rect = target.getBoundingClientRect();
          store.openContextMenu({ kind: "folder", targetId: node.folder.id, x: rect.left + 80, y: rect.top + rect.height });
        }
    }
  };

  const canDropOnFolder = (_e: DragEvent, target: Folder): boolean => {
    const drag = getActiveInternalDrag();
    if (!drag) return true;
    if (drag.folderId) return canMoveFolder(folders, drag.folderId, target.id) && drag.folderId !== target.id;
    return true;
  };

  const handleDropOnFolder = (e: DragEvent, target: Folder) => {
    const gw = getActiveGateway();
    const store = useWorkbenchStore.getState();
    const folderDragId = readFolderDrag(e.dataTransfer) || getActiveInternalDrag()?.folderId;
    const itemIds = readItemsDrag(e.dataTransfer);
    setActiveInternalDrag(null);

    if (folderDragId) {
      if (!canMoveFolder(folders, folderDragId, target.id)) {
        store.pushToast({ message: "不能移动到自身或下级目录中。", tone: "warning" });
        return;
      }
      gw.moveFolder(folderDragId, target.id)
        .then(() => store.pushToast({ message: `已将目录移动到「${target.name}」`, tone: "success", action: { label: "撤销", kind: "undo" } }))
        .catch((err: unknown) => {
          store.pushToast({ message: err instanceof Error ? err.message : "移动目录失败", tone: "danger" });
        });
      return;
    }
    if (itemIds.length > 0) void store.moveItems(itemIds, target.id);
  };

  if (sidebarCollapsed) {
    const railFolders = activeFolders.filter((f) => f.parentId === null).slice(0, 4);
    return (
      <aside className={styles.sidebar} aria-label="目录导航">
        <div className={styles.rail}>
          <button
            type="button"
            className={`${styles.railBtn} ${styles.railTooltip} ${route.page === "library" && route.mode === "all" ? styles.railBtnActive : ""}`}
            data-tip="全部产物"
            title="全部产物"
            aria-label="全部产物"
            onClick={() => useWorkbenchStore.getState().goAll()}
          >
            <AppIcon name="layout-grid" size={18} />
          </button>
          <button
            type="button"
            className={`${styles.railBtn} ${styles.railTooltip} ${route.page === "library" && route.mode === "recent" ? styles.railBtnActive : ""}`}
            data-tip="最近使用"
            title="最近使用"
            aria-label="最近使用"
            onClick={() => useWorkbenchStore.getState().goRecent()}
          >
            <AppIcon name="clock" size={18} />
          </button>
          <button
            type="button"
            className={`${styles.railBtn} ${styles.railTooltip} ${route.page === "activity" ? styles.railBtnActive : ""}`}
            data-tip="动态记录"
            title="动态记录"
            aria-label="动态记录"
            onClick={() => useWorkbenchStore.getState().goActivity()}
          >
            <AppIcon name="list" size={18} />
          </button>

          <div className={styles.railDivider} />
          {railFolders.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`${styles.railBtn} ${styles.railTooltip} ${currentFolderId === f.id ? styles.railBtnActive : ""}`}
              data-tip={f.name}
              title={f.name}
              aria-label={`打开目录 ${f.name}`}
              onClick={() => useWorkbenchStore.getState().openFolder(f.id)}
            >
              <AppIcon name={f.icon || "folder"} size={18} color={f.iconColor} />
            </button>
          ))}

          <div className={styles.railBottom}>
            <button
              type="button"
              className={`${styles.railBtn} ${styles.railTooltip} ${route.page === "trash" ? styles.railBtnActive : ""}`}
              data-tip="回收站"
              title="回收站"
              aria-label="回收站"
              onClick={() => useWorkbenchStore.getState().goTrash()}
            >
              <AppIcon name="trash" size={18} />
              {deletedCount > 0 && <span className={styles.railBadgeDot} aria-hidden="true" />}
            </button>
            <button
              type="button"
              className={`${styles.railBtn} ${styles.railTooltip}`}
              data-tip="设置"
              title="设置"
              aria-label="设置"
              onClick={() => useWorkbenchStore.getState().openSettings()}
            >
              <AppIcon name="settings" size={18} />
            </button>
          </div>
        </div>
      </aside>
    );
  }

  const smartActive = (key: "all" | "recent" | "activity") => {
    if (key === "activity") return route.page === "activity";
    return route.page === "library" && route.mode === key;
  };

  return (
    <aside className={styles.sidebar} aria-label="目录导航">
      <div className={styles.smartList}>
        <button type="button" className={`${styles.smartItem} ${smartActive("all") ? styles.smartItemActive : ""}`} onClick={() => useWorkbenchStore.getState().goAll()}>
          <AppIcon name="layout-grid" size={16} />
          <span className={styles.smartLabel}>全部产物</span>
        </button>
        <button type="button" className={`${styles.smartItem} ${smartActive("recent") ? styles.smartItemActive : ""}`} onClick={() => useWorkbenchStore.getState().goRecent()}>
          <AppIcon name="clock" size={16} />
          <span className={styles.smartLabel}>最近使用</span>
          {recentCount > 0 && <span className={styles.smartCount}>{Math.min(recentCount, 50)}</span>}
        </button>
        <button type="button" className={`${styles.smartItem} ${smartActive("activity") ? styles.smartItemActive : ""}`} onClick={() => useWorkbenchStore.getState().goActivity()}>
          <AppIcon name="list" size={16} />
          <span className={styles.smartLabel}>动态记录</span>
        </button>
      </div>

      <div className={styles.treeSectionHeader}>
        <span className={styles.treeSectionTitle}>目录</span>
        <button
          type="button"
          className={styles.addFolderBtn}
          aria-label="新建目录"
          title="新建目录"
          onClick={() =>
            useWorkbenchStore.getState().openModal({
              type: "folder-edit",
              parentId: currentFolderId,
            })
          }
        >
          <AppIcon name="plus" size={14} />
        </button>
      </div>

      <div className={styles.treeScroller}>
        <div ref={treeRef} role="tree" aria-label="目录树" onKeyDown={handleTreeKeyDown}>
          {flatNodes.map((node, idx) => {
            const { pos, total } = countSiblings(flatNodes, idx);
            return (
              <FolderTreeNode
                key={node.folder.id}
                node={node}
                expanded={expandedFolderIds.includes(node.folder.id)}
                isCurrent={currentFolderId === node.folder.id}
                isRovingTabStop={effectiveRovingId === node.folder.id}
                posInSet={pos}
                setSize={total}
                dropOver={dropOverId === node.folder.id}
                onFocusChange={setRovingId}
                onDropOverCheck={canDropOnFolder}
                onSetDropOver={setDropOverId}
                onDropFolder={handleDropOnFolder}
              />
            );
          })}
        </div>
      </div>

      <div className={styles.bottomBar}>
        <button type="button" className={`${styles.smartItem} ${route.page === "trash" ? styles.smartItemActive : ""}`} onClick={() => useWorkbenchStore.getState().goTrash()}>
          <AppIcon name="trash" size={16} />
          <span className={styles.smartLabel}>回收站</span>
          {deletedCount > 0 && <span className={styles.countPill}>{deletedCount}</span>}
        </button>
        <button type="button" className={styles.smartItem} onClick={() => useWorkbenchStore.getState().openSettings()}>
          <AppIcon name="settings" size={16} />
          <span className={styles.smartLabel}>设置</span>
        </button>
      </div>
    </aside>
  );
}
