import { useCallback, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { SortBy, SortDir } from "../../types/domain";
import { useWorkbenchStore } from "../../state/store";
import { SORT_LABELS } from "../../utils/labels";
import { AppIcon } from "../icons/AppIcon";
import { Switch } from "../common/Switch";
import { SearchBox } from "./SearchBox";
import { usePopupDismiss } from "./usePopupDismiss";
import styles from "./TopBar.module.css";

const SORT_KEYS: SortBy[] = ["custom", "name", "type", "createdAt", "lastLaunched", "launchCount"];

function handleMenuArrowKeys(e: KeyboardEvent<HTMLDivElement>) {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  e.preventDefault();
  const menu = e.currentTarget;
  const items = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"]'));
  if (items.length === 0) return;
  const current = items.indexOf(document.activeElement as HTMLElement);
  const next = e.key === "ArrowDown" ? (current + 1) % items.length : (current <= 0 ? items.length - 1 : current - 1);
  items[next].focus();
}

export function TopBar() {
  const sidebarCollapsed = useWorkbenchStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useWorkbenchStore((s) => s.toggleSidebar);
  const includeCommand = useWorkbenchStore((s) => s.includeCommand);
  const setIncludeCommand = useWorkbenchStore((s) => s.setIncludeCommand);
  const viewMode = useWorkbenchStore((s) => s.viewMode);
  const setViewMode = useWorkbenchStore((s) => s.setViewMode);
  const sortBy = useWorkbenchStore((s) => s.sortBy);
  const sortDir = useWorkbenchStore((s) => s.sortDir);
  const mcpEnabled = useWorkbenchStore((s) => s.settings.mcpEnabled);
  const route = useWorkbenchStore((s) => s.route);

  const [sortOpen, setSortOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const sortWrapRef = useRef<HTMLDivElement | null>(null);
  const newWrapRef = useRef<HTMLDivElement | null>(null);
  const sortBtnRef = useRef<HTMLButtonElement | null>(null);
  const newBtnRef = useRef<HTMLButtonElement | null>(null);

  const sortRefs = useMemo(() => [sortWrapRef], []);
  const newRefs = useMemo(() => [newWrapRef], []);
  const closeSort = useCallback(() => setSortOpen(false), []);
  const closeNew = useCallback(() => setNewOpen(false), []);
  usePopupDismiss(sortOpen, closeSort, sortRefs);
  usePopupDismiss(newOpen, closeNew, newRefs);

  const currentFolderId = route.page === "library" && route.mode === "folder" ? route.folderId : null;

  return (
    <header className={styles.topbar} data-testid="topbar">
      <div className={`${styles.brandCell} ${sidebarCollapsed ? styles.brandCellCollapsed : ""}`}>
        {sidebarCollapsed ? (
          <button
            type="button"
            className={`${styles.brandExpandBtn} ${styles.brandMark}`}
            aria-label="展开目录栏"
            title="展开目录栏"
            onClick={toggleSidebar}
          >
            <AppIcon name="layers" size={17} />
          </button>
        ) : (
          <>
            <div className={styles.brandLeft}>
              <span className={styles.brandMark} aria-hidden="true">
                <AppIcon name="layers" size={17} />
              </span>
              <span className={styles.brandName}>AI 产物工作台</span>
            </div>
            <button
              type="button"
              className={`icon-btn ${styles.collapseBtn}`}
              aria-label="收起目录栏"
              title="收起目录栏"
              onClick={toggleSidebar}
            >
              <AppIcon name="panel-left-close" size={16} />
            </button>
          </>
        )}
      </div>

      <div className={styles.searchCell}>
        <SearchBox />
        <div className={styles.cmdSwitchWrap}>
          <Switch checked={includeCommand} onChange={setIncludeCommand} label="包含命令内容" size="sm" />
          <span className={styles.cmdSwitchLabel}>包含命令内容</span>
        </div>
      </div>

      <div className={styles.actionsCell}>
        <div className={styles.segmented} role="group" aria-label="视图切换">
          <button
            type="button"
            className={`icon-btn ${styles.viewBtn} ${viewMode === "grid" ? styles.viewBtnActive : ""}`}
            aria-label="卡片视图"
            title="卡片视图"
            aria-pressed={viewMode === "grid"}
            onClick={() => setViewMode("grid")}
          >
            <AppIcon name="grid" size={15} />
          </button>
          <button
            type="button"
            className={`icon-btn ${styles.viewBtn} ${viewMode === "list" ? styles.viewBtnActive : ""}`}
            aria-label="列表视图"
            title="列表视图"
            aria-pressed={viewMode === "list"}
            onClick={() => setViewMode("list")}
          >
            <AppIcon name="list" size={15} />
          </button>
        </div>

        <div ref={sortWrapRef} className={styles.menuAnchor}>
          <button
            ref={sortBtnRef}
            type="button"
            className={`btn ${styles.sortBtn}`}
            aria-label={`排序：${SORT_LABELS[sortBy]}`}
            title={`排序方式：${SORT_LABELS[sortBy]}`}
            aria-haspopup="menu"
            aria-expanded={sortOpen}
            onClick={() => setSortOpen((v) => !v)}
          >
            <AppIcon name="arrow-up-down" size={14} />
            <span className={styles.sortLabel}>排序：{SORT_LABELS[sortBy]}</span>
            <AppIcon name="chevron-down" size={12} />
          </button>
          {sortOpen && (
            <div
              className={styles.menu}
              role="menu"
              aria-label="排序选项"
              onKeyDown={(e) => {
                handleMenuArrowKeys(e);
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  setSortOpen(false);
                  sortBtnRef.current?.focus();
                }
              }}
            >
              {SORT_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  role="menuitemradio"
                  aria-checked={sortBy === key}
                  className={`${styles.menuItem} ${sortBy === key ? styles.menuItemActive : ""}`}
                  onClick={() => {
                    useWorkbenchStore.getState().setSort(key);
                  }}
                >
                  <span className={styles.menuCheck}>{sortBy === key && <AppIcon name="check" size={13} />}</span>
                  <span>{SORT_LABELS[key]}</span>
                </button>
              ))}
              <div className="divider" role="separator" style={{ margin: "4px 0" }} />
              {(["asc", "desc"] as SortDir[]).map((dir) => (
                <button
                  key={dir}
                  type="button"
                  role="menuitemradio"
                  aria-checked={sortDir === dir}
                  className={`${styles.menuItem} ${sortDir === dir ? styles.menuItemActive : ""}`}
                  onClick={() => {
                    useWorkbenchStore.getState().setSort(sortBy, dir);
                  }}
                >
                  <span className={styles.menuCheck}>{sortDir === dir && <AppIcon name="check" size={13} />}</span>
                  <span>{dir === "asc" ? "升序排列" : "降序排列"}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div ref={newWrapRef} className={styles.menuAnchor}>
          <button
            ref={newBtnRef}
            type="button"
            className="btn btn-primary"
            aria-label="新建"
            title="新建目录或产物"
            aria-haspopup="menu"
            aria-expanded={newOpen}
            onClick={() => setNewOpen((v) => !v)}
          >
            <AppIcon name="plus" size={15} />
            <span>新建</span>
          </button>
          {newOpen && (
            <div
              className={`${styles.menu} ${styles.newMenu}`}
              role="menu"
              aria-label="新建菜单"
              onKeyDown={(e) => {
                handleMenuArrowKeys(e);
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  setNewOpen(false);
                  newBtnRef.current?.focus();
                }
              }}
            >
              <button
                type="button"
                role="menuitem"
                className={styles.menuItem}
                onClick={() => {
                  setNewOpen(false);
                  useWorkbenchStore.getState().openModal({ type: "folder-edit", parentId: currentFolderId });
                }}
              >
                <AppIcon name="folder-plus" size={15} />
                <span>新建目录</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className={styles.menuItem}
                onClick={() => {
                  setNewOpen(false);
                  useWorkbenchStore.getState().openItemCreate("file");
                }}
              >
                <AppIcon name="file" size={15} />
                <span>手动添加文件</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className={styles.menuItem}
                onClick={() => {
                  setNewOpen(false);
                  useWorkbenchStore.getState().openItemCreate("command");
                }}
              >
                <AppIcon name="terminal" size={15} />
                <span>手动添加命令</span>
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          data-mcp-capsule="true"
          className={`${styles.mcpCapsule} ${mcpEnabled ? styles.mcpCapsuleOn : ""}`}
          aria-label={mcpEnabled ? "MCP 已连接" : "MCP 未开启"}
          title="查看本机 MCP 服务与连接设置"
          onClick={() => useWorkbenchStore.getState().openSettings("mcp")}
        >
          <span className={`${styles.statusDot} ${mcpEnabled ? styles.statusDotOn : ""}`} aria-hidden="true" />
          <span>{mcpEnabled ? "MCP 已连接" : "MCP 未开启"}</span>
        </button>
      </div>
    </header>
  );
}
