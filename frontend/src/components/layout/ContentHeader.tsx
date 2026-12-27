import { useCallback, useMemo, useRef, useState } from "react";
import type { StatusFilter } from "../../types/domain";
import { useWorkbenchStore } from "../../state/store";
import { selectAvailableTags, selectBreadcrumbs } from "../../state/selectors";
import { STATUS_LABELS, TYPE_GROUP_KEYS, TYPE_GROUP_LABELS } from "../../utils/labels";
import { AppIcon } from "../icons/AppIcon";
import { Switch } from "../common/Switch";
import { usePopupDismiss } from "./usePopupDismiss";
import styles from "./ContentHeader.module.css";

const STATUS_KEYS: StatusFilter[] = ["all", "running", "missing", "favorite", "auto"];

export function ContentHeader() {
  const route = useWorkbenchStore((s) => s.route);
  const history = useWorkbenchStore((s) => s.history);
  const historyIndex = useWorkbenchStore((s) => s.historyIndex);
  const folders = useWorkbenchStore((s) => s.folders);
  const items = useWorkbenchStore((s) => s.items);
  const filters = useWorkbenchStore((s) => s.filters);
  const favoriteFirst = useWorkbenchStore((s) => s.favoriteFirst);
  const bulkMode = useWorkbenchStore((s) => s.bulkMode);
  const searchActive = useWorkbenchStore((s) => s.searchActive);
  const searchQuery = useWorkbenchStore((s) => s.searchQuery);
  const searchScope = useWorkbenchStore((s) => s.searchScope);
  const searchResultIds = useWorkbenchStore((s) => s.searchResultIds);

  const [crumbMenuOpen, setCrumbMenuOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);

  const crumbRef = useRef<HTMLDivElement | null>(null);
  const filterRef = useRef<HTMLDivElement | null>(null);
  const crumbRefs = useMemo(() => [crumbRef], []);
  const filterRefs = useMemo(() => [filterRef], []);
  const closeCrumb = useCallback(() => setCrumbMenuOpen(false), []);
  const closeFilter = useCallback(() => setFilterOpen(false), []);
  usePopupDismiss(crumbMenuOpen, closeCrumb, crumbRefs);
  usePopupDismiss(filterOpen, closeFilter, filterRefs);

  const store = useWorkbenchStore.getState();
  const breadcrumbs = useMemo(() => selectBreadcrumbs(folders, route), [folders, route]);
  const availableTags = useMemo(() => selectAvailableTags(items), [items]);

  const activeFilterCount =
    (filters.typeGroup !== "all" ? 1 : 0) + (filters.status !== "all" ? 1 : 0) + filters.tags.length;

  const tagCheckboxes = (
    <div className={styles.checkList}>
      {availableTags.length === 0 ? (
        <span className={styles.searchMeta} style={{ padding: "4px 6px" }}>暂无标签</span>
      ) : (
        availableTags.map((tag) => (
          <label key={tag} className={styles.checkRow}>
            <input type="checkbox" checked={filters.tags.includes(tag)} onChange={() => store.toggleTagFilter(tag)} />
            <span translate="no">{tag}</span>
          </label>
        ))
      )}
    </div>
  );

  const renderCrumbs = () => {
    if (route.page !== "library") return null;
    if (route.mode === "recent") {
      return (
        <nav className={styles.breadcrumbs} aria-label="当前位置">
          <button type="button" className={styles.crumbBtn} onClick={() => store.goAll()}>全部产物</button>
          <span className={styles.crumbSep} aria-hidden="true">/</span>
          <span className={styles.crumbCurrent} aria-current="page">最近使用</span>
        </nav>
      );
    }

    type Crumb = { key: string; name: string; folderId: string | null };
    const allCrumbs: Crumb[] = [{ key: "root", name: "全部产物", folderId: null }];
    if (route.mode === "folder") {
      for (const f of breadcrumbs) allCrumbs.push({ key: f.id, name: f.name, folderId: f.id });
    }

    if (allCrumbs.length === 1) {
      return (
        <nav className={styles.breadcrumbs} aria-label="当前位置">
          <span className={styles.crumbCurrent} aria-current="page">全部产物</span>
        </nav>
      );
    }

    const renderItem = (c: Crumb, isLast: boolean) => (
      <span key={c.key} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
        {isLast ? (
          <span className={styles.crumbCurrent} aria-current="page" translate={c.folderId ? "no" : undefined}>{c.name}</span>
        ) : (
          <button type="button" className={styles.crumbBtn} onClick={() => store.openFolder(c.folderId)} translate={c.folderId ? "no" : undefined}>
            {c.name}
          </button>
        )}
        {!isLast && <span className={styles.crumbSep} aria-hidden="true">/</span>}
      </span>
    );

    if (allCrumbs.length > 4) {
      const head = allCrumbs[0];
      const tail = allCrumbs.slice(-2);
      const middle = allCrumbs.slice(1, -2);
      return (
        <nav className={styles.breadcrumbs} aria-label="当前位置">
          {renderItem(head, false)}
          <div ref={crumbRef} className={styles.anchor}>
            <button
              type="button"
              className={styles.crumbBtn}
              aria-label="展开中间目录层级"
              aria-expanded={crumbMenuOpen}
              onClick={() => setCrumbMenuOpen((v) => !v)}
            >
              …
            </button>
            {crumbMenuOpen && (
              <div className={styles.crumbsMenu} role="menu" aria-label="中间目录层级">
                {middle.map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    role="menuitem"
                    className={styles.menuBtnItem}
                    onClick={() => {
                      setCrumbMenuOpen(false);
                      store.openFolder(c.folderId);
                    }}
                  >
                    <AppIcon name="folder" size={14} />
                    <span translate="no">{c.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <span className={styles.crumbSep} aria-hidden="true">/</span>
          {tail.map((c, i) => renderItem(c, i === tail.length - 1))}
        </nav>
      );
    }

    return (
      <nav className={styles.breadcrumbs} aria-label="当前位置">
        {allCrumbs.map((c, i) => renderItem(c, i === allCrumbs.length - 1))}
      </nav>
    );
  };

  return (
    <div className={styles.header} data-testid="content-header">
      <div className={styles.leftGroup}>
        <div className={styles.navBtns}>
          <button
            type="button"
            className="icon-btn"
            aria-label="后退"
            title="后退"
            disabled={historyIndex <= 0}
            onClick={() => store.goBack()}
          >
            <AppIcon name="arrow-left" size={15} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="前进"
            title="前进"
            disabled={historyIndex >= history.length - 1}
            onClick={() => store.goForward()}
          >
            <AppIcon name="arrow-right" size={15} />
          </button>
        </div>

        {searchActive ? (
          <div className={styles.searchTitleWrap}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => store.exitSearch()}>
              <AppIcon name="arrow-left" size={13} />
              <span>返回</span>
            </button>
            <h1 className={styles.searchTitle} title="当前搜索关键词">
              搜索：<span data-raw-text="true">{searchQuery}</span>
            </h1>
            <span className="badge badge-accent">{searchScope === "current" ? "当前位置，含下级" : "全部目录"}</span>
            <span className={styles.searchMeta}>{(searchResultIds ?? []).length} 项结果</span>
            <button type="button" className={styles.textBtn} onClick={() => store.exitSearch()}>
              退出搜索
            </button>
          </div>
        ) : (
          renderCrumbs()
        )}
      </div>

      <div className={styles.rightGroup}>
        <div ref={filterRef} className={styles.anchor}>
          <button
            type="button"
            className={`btn ${styles.filterChipBtn}`}
            aria-haspopup="true"
            aria-expanded={filterOpen}
            onClick={() => setFilterOpen((v) => !v)}
          >
            <AppIcon name="filter" size={13} />
            <span>{activeFilterCount > 0 ? `筛选 ${activeFilterCount}` : "筛选"}</span>
            <AppIcon name="chevron-down" size={12} />
          </button>
          {filterOpen && (
            <div
              className={styles.popover}
              role="dialog"
              aria-label="筛选条件"
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  setFilterOpen(false);
                }
              }}
            >
              <div className={styles.popTitle}>类型</div>
              <div className={styles.typeSeg}>
                {TYPE_GROUP_KEYS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    className={`${styles.typeBtn} ${filters.typeGroup === key ? styles.typeBtnActive : ""}`}
                    aria-pressed={filters.typeGroup === key}
                    onClick={() => store.setTypeGroupFilter(key)}
                  >
                    {TYPE_GROUP_LABELS[key]}
                  </button>
                ))}
              </div>
              <div>
                <label
                  htmlFor="compact-status-filter"
                  className={styles.popTitle}
                  style={{ display: "block", marginBottom: 4 }}
                >
                  状态
                </label>
                <select
                  id="compact-status-filter"
                  className="field-select"
                  value={filters.status}
                  onChange={(e) => store.setStatusFilter(e.target.value as StatusFilter)}
                >
                  {STATUS_KEYS.map((k) => (
                    <option key={k} value={k}>{STATUS_LABELS[k]}</option>
                  ))}
                </select>
              </div>
              <div>
                <div className={styles.popTitle} style={{ marginBottom: 4 }}>标签</div>
                {tagCheckboxes}
              </div>
              <div className={styles.favToggle}>
                <Switch checked={favoriteFirst} onChange={(v) => store.setFavoriteFirst(v)} label="收藏优先排序" size="sm" />
                <span>收藏优先排序</span>
              </div>
              {activeFilterCount > 0 && (
                <button type="button" className="btn btn-sm" onClick={() => store.clearFilters()}>
                  清除全部筛选
                </button>
              )}
            </div>
          )}
        </div>

        {activeFilterCount > 0 && (
          <button type="button" className={styles.clearBtn} onClick={() => store.clearFilters()}>
            清除筛选
          </button>
        )}

        <button
          type="button"
          className={`btn btn-sm ${bulkMode ? "badge-accent" : ""}`}
          aria-pressed={bulkMode}
          onClick={() => store.setBulkMode(!bulkMode)}
        >
          <AppIcon name="check-circle" size={13} />
          <span>{bulkMode ? "完成批量" : "批量选择"}</span>
        </button>
      </div>
    </div>
  );
}
