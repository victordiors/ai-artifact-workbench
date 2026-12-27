import { useMemo } from "react";
import { useWorkbenchStore } from "../../state/store";
import { selectVisibleItems } from "../../state/selectors";
import { getActiveFolders } from "../../utils/folder-tree";
import { FolderCards } from "./FolderCards";
import { ItemGrid } from "./ItemGrid";
import { ItemList } from "./ItemList";
import { EmptyState, type EmptyVariant } from "./EmptyState";
import styles from "./LibraryView.module.css";

export function LibraryView() {
  const folders = useWorkbenchStore((s) => s.folders);
  const items = useWorkbenchStore((s) => s.items);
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
  const viewMode = useWorkbenchStore((s) => s.viewMode);
  const initialLoading = useWorkbenchStore((s) => s.initialLoading);
  const previewLoading = useWorkbenchStore((s) => s.previewLoading);
  const bulkMode = useWorkbenchStore((s) => s.bulkMode);

  const visible = useMemo(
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
      }),
    [folders, items, route, filters, searchQuery, searchActive, searchScope, searchResultIds, commandMatchIds, sortBy, sortDir, favoriteFirst, showSubfolders],
  );

  const activeFolders = useMemo(() => getActiveFolders(folders), [folders]);
  const loading = initialLoading || previewLoading;
  const showFolderPath = searchActive || route.page !== "library" || route.mode !== "folder";
  const currentFolderId = route.page === "library" && route.mode === "folder" ? route.folderId : null;
  const isRecent = route.page === "library" && route.mode === "recent";

  const emptyVariant: EmptyVariant =
    visible.activeFilterCount > 0 || searchActive ? "no-results" : isRecent ? "recent-empty" : "empty-folder";

  return (
    <div className={styles.view}>
      <div id="library-scroll" className={styles.scrollArea} data-testid="library-scroll">
        <div className={styles.innerPad} style={{ paddingBottom: bulkMode ? 88 : 24 }}>
          {loading ? (
            <div role="region" aria-busy="true" aria-label="正在加载产物列表">
              {viewMode === "grid" ? (
                <div className={styles.skeletonGrid}>
                  {Array.from({ length: 8 }).map((_, idx) => (
                    <div key={idx} className={styles.skeletonCard} />
                  ))}
                </div>
              ) : (
                <div>
                  {Array.from({ length: 10 }).map((_, idx) => (
                    <div key={idx} className={styles.skeletonRow} />
                  ))}
                </div>
              )}
            </div>
          ) : visible.items.length === 0 ? (
            visible.subfolders.length === 0 ? (
              <EmptyState variant={emptyVariant} folderId={currentFolderId} />
            ) : (
              <>
                <FolderCards folders={visible.subfolders} allFolders={activeFolders} />
                <div className={styles.quietHint}>当前目录暂无直接产物，可进入上方子目录查看。</div>
              </>
            )
          ) : (
            <>
              {visible.subfolders.length > 0 && <FolderCards folders={visible.subfolders} allFolders={activeFolders} />}
              {viewMode === "grid" ? (
                <ItemGrid
                  items={visible.items}
                  folders={folders}
                  commandMatchIds={commandMatchIds}
                  showFolderPath={showFolderPath}
                  scrollElementId="library-scroll"
                />
              ) : (
                <ItemList
                  items={visible.items}
                  folders={folders}
                  commandMatchIds={commandMatchIds}
                  showFolderPath={showFolderPath}
                  scrollElementId="library-scroll"
                />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
