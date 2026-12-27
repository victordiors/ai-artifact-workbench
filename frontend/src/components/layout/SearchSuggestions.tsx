import { useMemo } from "react";
import type { ItemSubtype, ItemSummary, SearchScope } from "../../types/domain";
import { useWorkbenchStore } from "../../state/store";
import { getActiveFolders, collectDescendantIds } from "../../utils/folder-tree";
import { getFolderChainLabel } from "../../utils/folder-label";
import { getItemTypeLabel } from "../../utils/labels";
import { AppIcon } from "../icons/AppIcon";
import { TypeVisual } from "../library/TypeVisual";
import styles from "./SearchBox.module.css";

export interface SuggestionItem {
  key: string;
  domId: string;
  group: string;
  icon?: string;
  iconColor?: string;
  subtype?: ItemSubtype;
  title: string;
  sub?: string;
  rightLabel?: string;
  cmdHit?: boolean;
  running?: boolean;
  exists?: boolean;
  action: () => void;
}

export interface SuggestionGroup {
  label: string;
  showClearRecent?: boolean;
  items: SuggestionItem[];
}

interface BuildArgs {
  query: string;
  scope: SearchScope;
  currentFolderId: string | null;
  folders: ReturnType<typeof useWorkbenchStore.getState>["folders"];
  items: ItemSummary[];
  searchActive: boolean;
  searchResultIds: string[] | null;
  searchQuery: string;
  commandMatchIds: string[];
  recentSearches: string[];
  inputEl: HTMLElement | null;
  onClose: () => void;
  onPickQuery: (text: string) => void;
  onClearRecent: () => void;
}

export function buildSuggestionGroups(args: BuildArgs): SuggestionGroup[] {
  const store = useWorkbenchStore.getState();
  const activeFolders = getActiveFolders(args.folders);
  const activeFolderIds = new Set(activeFolders.map((f) => f.id));
  const q = args.query.trim().toLowerCase();

  const scopeAllowed = (folderId: string | null): boolean => {
    if (args.scope === "all" || args.currentFolderId === null) return true;
    if (folderId === args.currentFolderId) return true;
    if (folderId === null) return false;
    return collectDescendantIds(activeFolders, args.currentFolderId).includes(folderId);
  };

  if (q) {
    const trimmed = args.query.trim();
    const serverReady = args.searchActive && args.searchQuery.trim().toLowerCase() === q;
    let matched: ItemSummary[];
    if (serverReady && args.searchResultIds) {
      const byId = new Map(args.items.map((i) => [i.id, i]));
      matched = args.searchResultIds.map((id) => byId.get(id)).filter((i): i is ItemSummary => Boolean(i && i.deletedAt === null));
    } else {
      matched = args.items.filter(
        (i) =>
          i.deletedAt === null &&
          (i.folderId === null || activeFolderIds.has(i.folderId)) &&
          scopeAllowed(i.folderId) &&
          (i.name.toLowerCase().includes(q) || i.description.toLowerCase().includes(q) || i.tags.some((t) => t.toLowerCase().includes(q))),
      );
    }

    const items: SuggestionItem[] = matched.slice(0, 30).map((item, idx) => {
      const cmdHit = serverReady && args.commandMatchIds.includes(item.id);
      return {
        key: `res-${item.id}`,
        domId: `search-opt-${idx}-${item.id}`,
        group: `搜索结果（${matched.length} 项）`,
        icon: item.icon,
        iconColor: item.iconColor,
        subtype: item.subtype,
        title: item.name,
        sub: getFolderChainLabel(args.folders, item.folderId, "根级目录"),
        rightLabel: getItemTypeLabel(item),
        cmdHit,
        running: item.isRunning,
        exists: item.exists,
        action: () => {
          args.onClose();
          if (cmdHit) {
            store.commitRecentSearch(trimmed);
            void store.openDrawer(item.id, { expandCommand: true, triggerElement: args.inputEl });
          } else {
            store.commitRecentSearch(trimmed);
            void store.launchItem(item.id);
          }
        },
      };
    });

    return [{ label: `搜索结果（${matched.length} 项）`, items }];
  }

  const groups: SuggestionGroup[] = [];
  const recent: SuggestionItem[] = args.recentSearches.slice(0, 5).map((text, idx) => ({
    key: `recent-${idx}-${text}`,
    domId: `search-opt-recent-${idx}`,
    group: "最近搜索",
    icon: "history",
    title: text,
    sub: "最近搜索",
    action: () => {
      args.onClose();
      args.onPickQuery(text);
    },
  }));
  if (recent.length > 0) groups.push({ label: "最近搜索", showClearRecent: true, items: recent });

  const commonActions: Array<{ label: string; icon: string; run: () => void }> = [
    { label: "新建文件", icon: "file", run: () => store.openItemCreate("file") },
    { label: "新建启动命令", icon: "terminal", run: () => store.openItemCreate("command") },
    {
      label: "新建目录",
      icon: "folder-plus",
      run: () => {
        const r = useWorkbenchStore.getState().route;
        store.openModal({ type: "folder-edit", parentId: r.page === "library" && r.mode === "folder" ? r.folderId : null });
      },
    },
    { label: "打开回收站", icon: "trash", run: () => store.goTrash() },
    { label: "MCP 设置", icon: "plug", run: () => store.openSettings("mcp") },
  ];
  groups.push({
    label: "常用操作",
    items: commonActions.map((c, idx) => ({
      key: `common-${idx}`,
      domId: `search-opt-common-${idx}`,
      group: "常用操作",
      icon: c.icon,
      title: c.label,
      action: () => {
        args.onClose();
        c.run();
      },
    })),
  });

  const favs = args.items
    .filter((i) => i.deletedAt === null && i.favorite)
    .sort((a, b) => b.launchCount - a.launchCount)
    .slice(0, 5);
  if (favs.length > 0) {
    groups.push({
      label: "收藏常用",
      items: favs.map((item, idx) => ({
        key: `fav-${item.id}`,
        domId: `search-opt-fav-${idx}`,
        group: "收藏常用",
        icon: item.icon,
        iconColor: item.iconColor,
        subtype: item.subtype,
        title: item.name,
        sub: getItemTypeLabel(item),
        action: () => {
          args.onClose();
          void store.launchItem(item.id);
        },
      })),
    });
  }
  return groups;
}

interface Props {
  groups: SuggestionGroup[];
  flatItems: SuggestionItem[];
  activeIndex: number;
  onActiveIndexChange: (idx: number) => void;
  onClearRecent: () => void;
  onScopeChange: (scope: SearchScope) => void;
  scope: SearchScope;
  showScope: boolean;
  hasQuery?: boolean;
  listboxId: string;
  widthPx: number;
}

export function SearchSuggestions({
  groups,
  flatItems,
  activeIndex,
  onActiveIndexChange,
  onClearRecent,
  onScopeChange,
  scope,
  showScope,
  hasQuery = false,
  listboxId,
  widthPx,
}: Props) {
  const flatIndexByKey = useMemo(() => {
    const map = new Map<string, number>();
    flatItems.forEach((it, idx) => map.set(it.key, idx));
    return map;
  }, [flatItems]);

  return (
    <div
      className={`${styles.suggestions} floating-surface`}
      style={{ width: `${widthPx}px` }}
      onMouseDown={(e) => e.preventDefault()}
    >
      {showScope && (
        <div className={styles.scopeBar}>
          <div className={styles.scopeTitle}>搜索范围</div>
          <div className={styles.scopeGroup} role="radiogroup" aria-label="搜索范围">
            <button
              type="button"
              role="radio"
              aria-checked={scope === "current"}
              className={`${styles.scopeRadio} ${scope === "current" ? styles.scopeRadioActive : ""}`}
              onClick={() => onScopeChange("current")}
            >
              当前位置（含下级目录）
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={scope === "all"}
              className={`${styles.scopeRadio} ${scope === "all" ? styles.scopeRadioActive : ""}`}
              onClick={() => onScopeChange("all")}
            >
              全部目录
            </button>
          </div>
        </div>
      )}
      <div className={styles.suggestionsScroll}>
        <ul role="listbox" id={listboxId} aria-label="搜索建议" style={{ margin: 0, padding: 0, listStyle: "none" }}>
          {groups.map((group) => (
            <li key={group.label} role="presentation" style={{ listStyle: "none" }}>
              <div className={styles.groupHeader} role="presentation">
                <span>{group.label}</span>
                {group.showClearRecent && (
                  <button type="button" className={styles.tinyLinkBtn} onClick={onClearRecent} tabIndex={-1}>
                    清除
                  </button>
                )}
              </div>
              <ul role="presentation" style={{ margin: 0, padding: 0, listStyle: "none" }}>
                {group.items.map((item) => {
                  const idx = flatIndexByKey.get(item.key) ?? -1;
                  const isActive = idx === activeIndex;
                  return (
                    <li
                      key={item.key}
                      id={item.domId}
                      role="option"
                      aria-selected={isActive}
                      data-active={isActive ? "true" : "false"}
                      className={styles.optionRow}
                      onMouseEnter={() => onActiveIndexChange(idx)}
                      onClick={item.action}
                    >
                      {item.icon ? (
                        <TypeVisual
                          icon={item.icon}
                          color={item.iconColor}
                          subtype={item.subtype}
                          boxSize={32}
                          iconSize={17}
                          rounded="8px"
                        />
                      ) : (
                        <span style={{ width: 32, textAlign: "center" }}>
                          <AppIcon name="search" size={16} />
                        </span>
                      )}
                      <div className={styles.optionText}>
                        <div className={styles.optionTitleLine}>
                          <span className={styles.optionTitle} data-raw-text={item.group === "最近搜索" ? "true" : undefined} translate="no">
                            {item.title}
                          </span>
                          {item.cmdHit && <span className="badge badge-warning cmdHitBadge">命中命令内容</span>}
                        </div>
                        <div className={styles.optionSub} translate={item.cmdHit ? undefined : "no"}>
                          {item.cmdHit ? `核对后运行${item.sub ? ` · ${item.sub}` : ""}` : item.sub ?? ""}
                        </div>
                      </div>
                      <div className={styles.optionMeta}>
                        {item.rightLabel && <span>{item.rightLabel}</span>}
                        {item.exists === false && <span className="badge badge-warning">路径失效</span>}
                        {item.exists !== false && item.running && <span className="badge badge-accent">运行中</span>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
          {flatItems.length === 0 && (
            <li className={styles.noMatchCompact} role="presentation">
              {hasQuery ? "没有匹配项，按回车查看空结果" : "没有可显示的建议"}
            </li>
          )}
        </ul>
      </div>
      <div className={styles.footerHint}>上下方向键选择，回车打开；命中命令的条目仅展开详情核对</div>
    </div>
  );
}
