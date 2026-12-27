import { useMemo } from "react";
import { useWorkbenchStore } from "../../state/store";
import { selectVisibleItems } from "../../state/selectors";
import { AppIcon } from "../icons/AppIcon";
import styles from "./BatchActionBar.module.css";

export function BatchActionBar() {
  const bulkMode = useWorkbenchStore((s) => s.bulkMode);
  const selectedIds = useWorkbenchStore((s) => s.selectedIds);
  const items = useWorkbenchStore((s) => s.items);
  const folders = useWorkbenchStore((s) => s.folders);
  const route = useWorkbenchStore((s) => s.route);
  const filters = useWorkbenchStore((s) => s.filters);
  const searchQuery = useWorkbenchStore((s) => s.searchQuery);
  const searchActive = useWorkbenchStore((s) => s.searchActive);
  const searchScope = useWorkbenchStore((s) => s.searchScope);
  const searchResultIds = useWorkbenchStore((s) => s.searchResultIds);
  const commandMatchIds = useWorkbenchStore((s) => s.commandMatchIds);
  const sortBy = useWorkbenchStore((s) => s.sortBy);
  const sortDir = useWorkbenchStore((s) => s.sortDir);
  const favoriteFirst = useWorkbenchStore((s) => s.favoriteFirst);
  const showSubfolders = useWorkbenchStore((s) => s.showSubfolders);
  const drawerOpen = useWorkbenchStore((s) => s.drawerOpen);

  const visibleIds = useMemo(
    () =>
      selectVisibleItems({
        folders,
        items,
        route,
        filters,
        searchQuery,
        searchActive,
        searchScope,
        searchResultIds,
        commandMatchIds,
        sortBy,
        sortDir,
        favoriteFirst,
        showSubfolders,
      }).items.map((i) => i.id),
    [folders, items, route, filters, searchQuery, searchActive, searchScope, searchResultIds, commandMatchIds, sortBy, sortDir, favoriteFirst, showSubfolders],
  );

  if (!bulkMode || drawerOpen) return null;

  const store = useWorkbenchStore.getState();
  const hasSelection = selectedIds.length > 0;
  const selectedItems = items.filter((i) => selectedIds.includes(i.id));
  const allFav = hasSelection && selectedItems.every((i) => i.favorite);

  return (
    <div className={styles.bar} role="region" aria-label="批量操作">
      <span className={styles.count}>已选择 {selectedIds.length} 项</span>
      {!hasSelection && <span className={styles.hint}>请点击产物进行选择</span>}
      <div className={styles.sep} />
      <button type="button" className="btn btn-sm btn-ghost" onClick={() => store.setSelectedIds(visibleIds)}>
        全选当前结果
      </button>
      <button
        type="button"
        className="btn btn-sm"
        disabled={!hasSelection}
        onClick={() => store.openModal({ type: "move-items", itemIds: selectedIds })}
      >
        移动到目录…
      </button>
      <button
        type="button"
        className="btn btn-sm"
        disabled={!hasSelection}
        onClick={() => store.openModal({ type: "batch-tag", itemIds: selectedIds })}
      >
        添加标签…
      </button>
      <button
        type="button"
        className="btn btn-sm"
        disabled={!hasSelection}
        onClick={() => {
          void store.toggleFavorite(selectedIds, !allFav);
          store.setBulkMode(false);
        }}
      >
        {allFav ? "取消收藏" : "加入收藏"}
      </button>
      <div className={styles.sep} />
      <button
        type="button"
        className="btn btn-sm btn-danger-outline"
        disabled={!hasSelection}
        onClick={() => void store.trashItems(selectedIds)}
      >
        <AppIcon name="trash" size={13} />
        <span>移入回收站</span>
      </button>
    </div>
  );
}
