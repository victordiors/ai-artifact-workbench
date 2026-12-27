import { useWorkbenchStore } from "../../state/store";
import { AppIcon } from "../icons/AppIcon";
import styles from "./EmptyState.module.css";

export type EmptyVariant = "empty-folder" | "no-results" | "recent-empty";

export function EmptyState({ variant, folderId }: { variant: EmptyVariant; folderId?: string | null }) {
  const store = useWorkbenchStore.getState();
  const activeFilterCount = useWorkbenchStore((s) => {
    const f = s.filters;
    return (f.typeGroup !== "all" ? 1 : 0) + (f.status !== "all" ? 1 : 0) + f.tags.length;
  });
  const searchActive = useWorkbenchStore((s) => s.searchActive);
  const searchQuery = useWorkbenchStore((s) => s.searchQuery);
  const searchScope = useWorkbenchStore((s) => s.searchScope);
  const includeCommand = useWorkbenchStore((s) => s.includeCommand);
  const hasCommandItems = useWorkbenchStore((s) => s.items.some((i) => i.deletedAt === null && i.kind === "command"));

  if (variant === "no-results") {
    const hasQuery = searchActive && Boolean(searchQuery.trim());
    const canExpandScope = hasQuery && searchScope === "current";
    const canIncludeCommand = hasQuery && !includeCommand && hasCommandItems;
    const hintText =
      canExpandScope && activeFilterCount > 0
        ? "试试换一个关键词，或把搜索范围扩大到全部目录，或减少筛选条件。"
        : canExpandScope
          ? "试试换一个关键词，或把搜索范围扩大到全部目录。"
          : activeFilterCount > 0
            ? "试试换一个关键词，或减少筛选条件。"
            : "试试换一个关键词。";
    return (
      <div className={styles.wrap} role="status">
        <div className={styles.art} aria-hidden="true">
          <AppIcon name="search" size={36} />
        </div>
        <h2 className={styles.title}>没有找到匹配的产物</h2>
        <p className={styles.desc}>
          {hintText}
          {canIncludeCommand ? "如果命令里可能包含关键词，也可以开启包含命令内容。" : ""}
        </p>
        <div className={styles.actions}>
          {canExpandScope ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                store.setSearchScope("all");
                void store.runSearch(searchQuery, "all");
              }}
            >
              搜索全部目录
            </button>
          ) : hasQuery ? (
            <button type="button" className="btn btn-primary" onClick={() => store.exitSearch()}>
              清除搜索词
            </button>
          ) : activeFilterCount > 0 ? (
            <button type="button" className="btn btn-primary" onClick={() => store.clearFilters()}>
              清除筛选
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                store.clearFilters();
                store.goAll();
              }}
            >
              返回全部产物
            </button>
          )}
          {canExpandScope && (
            <button type="button" className="btn" onClick={() => store.exitSearch()}>
              清除搜索词
            </button>
          )}
          {activeFilterCount > 0 && (canExpandScope || hasQuery) && (
            <button type="button" className="btn" onClick={() => store.clearFilters()}>
              清除筛选
            </button>
          )}
          {canIncludeCommand && (
            <button type="button" className="btn" onClick={() => store.setIncludeCommand(true)}>
              包含命令内容再搜索
            </button>
          )}
        </div>
      </div>
    );
  }

  if (variant === "recent-empty") {
    return (
      <div className={styles.wrap} role="status">
        <div className={styles.art} aria-hidden="true">
          <AppIcon name="clock" size={36} />
        </div>
        <h2 className={styles.title}>还没有最近使用记录</h2>
        <p className={styles.desc}>还没有启动记录，双击任意产物试试。常用产物运行后会出现在这里。</p>
        <div className={styles.actions}>
          <button type="button" className="btn btn-primary" onClick={() => store.goAll()}>
            去全部产物看看
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.wrap} role="status">
      <div className={styles.art} aria-hidden="true">
        <svg width="40" height="40" viewBox="0 0 40 40" fill="none" aria-hidden="true">
          <rect x="5" y="11" width="30" height="23" rx="5" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="2" />
          <path d="M5 16h30" stroke="currentColor" strokeWidth="2" />
          <path d="M15 24.5h10M20 19.5v10" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      </div>
      <h2 className={styles.title}>这里还没有产物</h2>
      <p className={styles.desc}>把文件或脚本直接拖进来，或者手动添加一个常用命令。只会登记路径，不会移动原文件。</p>
      <div className={styles.actions}>
        <button type="button" className="btn btn-primary" onClick={() => store.openItemCreate("file", folderId ?? undefined)}>
          <AppIcon name="file" size={15} />
          <span>添加文件</span>
        </button>
        <button type="button" className="btn" onClick={() => store.openItemCreate("command", folderId ?? undefined)}>
          <AppIcon name="terminal" size={15} />
          <span>添加命令</span>
        </button>
      </div>
    </div>
  );
}
