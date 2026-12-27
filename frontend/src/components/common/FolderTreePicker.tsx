import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { Folder } from "../../types/domain";
import { getActiveFolders, getFolderPath } from "../../utils/folder-tree";
import { AppIcon } from "../icons/AppIcon";
import styles from "./FolderTreePicker.module.css";

export interface FolderTreePickerProps {
  id?: string;
  folders: Folder[];
  value: string | null;
  onChange: (folderId: string | null) => void;
  ariaLabel?: string;
  excludeIds?: Set<string>;
  className?: string;
  disabled?: boolean;
  rootLabel?: string;
}

interface TreeData {
  active: Folder[];
  byParent: Map<string | null, Folder[]>;
  pathLabel: (id: string) => string;
}

function buildTree(folders: Folder[], excludeIds?: Set<string>): TreeData {
  const active = getActiveFolders(folders).filter((f) => !excludeIds?.has(f.id));
  const activeIds = new Set(active.map((f) => f.id));
  const byParent = new Map<string | null, Folder[]>();
  for (const f of active) {
    const key = f.parentId && activeIds.has(f.parentId) ? f.parentId : null;
    const list = byParent.get(key) ?? [];
    list.push(f);
    byParent.set(key, list);
  }
  for (const list of byParent.values()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "zh-CN"));
  }
  const pathLabel = (id: string) =>
    getFolderPath(folders, id)
      .filter((f) => !excludeIds?.has(f.id))
      .map((f) => f.name)
      .join(" / ");
  return { active, byParent, pathLabel };
}

/**
 * 树形目录选择器：根级目录固定在最上方，默认只显示第一层目录，
 * 有子目录的节点点击箭头后才逐级展开，支持搜索时临时展开匹配路径。
 */
export function FolderTreePicker({
  id,
  folders,
  value,
  onChange,
  ariaLabel,
  excludeIds,
  className,
  disabled = false,
  rootLabel = "根级目录",
}: FolderTreePickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [dropUp, setDropUp] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const tree = useMemo(() => buildTree(folders, excludeIds), [folders, excludeIds]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (open) {
      searchRef.current?.focus();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // 在 window 捕获阶段拦截 Esc，优先关闭目录弹层而不关闭外层弹窗。
    const onWindowKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      setQuery("");
      setExpanded(new Set());
      setCollapsed(new Set());
      triggerRef.current?.focus();
    };
    window.addEventListener("keydown", onWindowKeyDown, true);
    return () => window.removeEventListener("keydown", onWindowKeyDown, true);
  }, [open]);

  const selectedLabel = value ? tree.pathLabel(value) || rootLabel : rootLabel;
  const q = query.trim().toLowerCase();

  const { visibleIds, autoExpanded } = useMemo(() => {
    if (!q) {
      return { visibleIds: new Set(tree.active.map((f) => f.id)), autoExpanded: new Set<string>() };
    }
    const matches = tree.active.filter(
      (f) => f.name.toLowerCase().includes(q) || tree.pathLabel(f.id).toLowerCase().includes(q),
    );
    const visible = new Set<string>();
    const auto = new Set<string>();
    for (const match of matches) {
      visible.add(match.id);
      let parentId = match.parentId;
      const seen = new Set<string>([match.id]);
      while (parentId && !seen.has(parentId)) {
        seen.add(parentId);
        visible.add(parentId);
        auto.add(parentId);
        parentId = folders.find((f) => f.id === parentId)?.parentId ?? null;
      }
    }
    return { visibleIds: visible, autoExpanded: auto };
  }, [q, tree, folders]);

  const effectiveExpanded = useMemo(() => {
    const next = new Set(expanded);
    for (const idValue of autoExpanded) next.add(idValue);
    for (const idValue of collapsed) next.delete(idValue);
    return next;
  }, [expanded, autoExpanded, collapsed]);

  const openPicker = () => {
    if (disabled) return;
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      setDropUp(spaceBelow < 280 && spaceAbove > spaceBelow);
    }
    setQuery("");
    setExpanded(new Set());
    setCollapsed(new Set());
    setOpen(true);
  };

  const closePicker = (restoreFocus = true) => {
    setOpen(false);
    setQuery("");
    setExpanded(new Set());
    setCollapsed(new Set());
    if (restoreFocus) triggerRef.current?.focus();
  };

  const selectFolder = (folderId: string | null) => {
    onChange(folderId);
    closePicker();
  };

  const toggleExpand = (folderId: string) => {
    const currentlyOpen = effectiveExpanded.has(folderId);
    setExpanded((prev) => {
      const next = new Set(prev);
      if (currentlyOpen) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (currentlyOpen) next.add(folderId);
      else next.delete(folderId);
      return next;
    });
  };

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" && !open) {
      event.preventDefault();
      openPicker();
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      closePicker();
    }
  };

  const renderNode = (folder: Folder, depth: number) => {
    if (!visibleIds.has(folder.id)) return null;
    const children = (tree.byParent.get(folder.id) ?? []).filter((c) => visibleIds.has(c.id));
    const hasChildren = children.length > 0;
    const isExpanded = effectiveExpanded.has(folder.id);
    const selected = value === folder.id;
    return (
      <div key={folder.id} role="none" className={styles.nodeGroup}>
        <div
          role="treeitem"
          aria-level={depth + 1}
          aria-expanded={hasChildren ? isExpanded : undefined}
          aria-selected={selected}
          className={`${styles.row} ${selected ? styles.rowSelected : ""}`}
          style={{ paddingLeft: 6 + depth * 16 }}
        >
          {hasChildren ? (
            <button
              type="button"
              className={styles.toggleBtn}
              aria-label={`${isExpanded ? "收起" : "展开"}「${folder.name}」`}
              title={isExpanded ? "收起子目录" : "展开子目录"}
              onClick={(event) => {
                event.stopPropagation();
                toggleExpand(folder.id);
              }}
            >
              <AppIcon name={isExpanded ? "chevron-down" : "chevron-right"} size={13} />
            </button>
          ) : (
            <span className={styles.togglePlaceholder} aria-hidden="true" />
          )}
          <button
            type="button"
            className={styles.nodeBtn}
            title={tree.pathLabel(folder.id) || folder.name}
            translate="no"
            onClick={() => selectFolder(folder.id)}
          >
            <AppIcon name="folder" size={14} />
            <span className={styles.nodeName}>{folder.name}</span>
            {selected && <AppIcon name="check" size={13} />}
          </button>
        </div>
        {hasChildren && isExpanded && (
          <div role="group">{children.map((child) => renderNode(child, depth + 1))}</div>
        )}
      </div>
    );
  };

  const topLevel = tree.byParent.get(null) ?? [];
  const hasMatches = q ? visibleIds.size > 0 : true;

  return (
    <div ref={wrapperRef} className={`${styles.wrapper} ${className ?? ""}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className={`field-select ${styles.trigger}`}
        aria-haspopup="tree"
        aria-expanded={open}
        aria-label={ariaLabel ? `${ariaLabel}：${selectedLabel}` : undefined}
        disabled={disabled}
        onClick={() => {
          if (open) closePicker();
          else openPicker();
        }}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className={styles.triggerText} translate={value ? "no" : undefined}>{selectedLabel}</span>
        <AppIcon name="chevron-down" size={13} />
      </button>
      {open && (
        <div
          className={`${styles.popover} ${dropUp ? styles.popoverUp : ""}`}
          role="tree"
          aria-label="目录选项"
        >
          <div className={styles.searchBox}>
            <input
              ref={searchRef}
              className={`field-input ${styles.searchInput}`}
              placeholder="搜索目录"
              aria-label="搜索目录"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setCollapsed(new Set());
              }}
            />
          </div>
          <div className={styles.treeScroll}>
            <div
              role="treeitem"
              aria-level={1}
              aria-selected={value === null}
              className={`${styles.row} ${value === null ? styles.rowSelected : ""}`}
              style={{ paddingLeft: 6 }}
            >
              <span className={styles.togglePlaceholder} aria-hidden="true" />
              <button type="button" className={styles.nodeBtn} onClick={() => selectFolder(null)}>
                <AppIcon name="home" size={14} />
                <span className={styles.nodeName}>{rootLabel}</span>
                {value === null && <AppIcon name="check" size={13} />}
              </button>
            </div>
            {hasMatches ? (
              topLevel.map((folder) => renderNode(folder, 0))
            ) : (
              <p className={styles.emptyHint}>没有找到匹配的目录</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
