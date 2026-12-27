import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import type { MenuItemModel } from "../../types/component-props";
import { useWorkbenchStore } from "../../state/store";
import { AppIcon } from "../icons/AppIcon";
import {
  buildFolderMenuModel,
  buildItemMenuModel,
  buildWorkspaceMenuModel,
} from "./context-menu-model";
import styles from "./ContextMenu.module.css";

function isFocusableEntry(item: MenuItemModel): boolean {
  return item.type !== "separator" && !item.disabled;
}

function firstEnabledIndex(items: MenuItemModel[]): number {
  return items.findIndex(isFocusableEntry);
}

function lastEnabledIndex(items: MenuItemModel[]): number {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (isFocusableEntry(items[i])) return i;
  }
  return -1;
}

interface MenuPanelProps {
  items: MenuItemModel[];
  isRoot?: boolean;
  x?: number;
  y?: number;
  anchorEl?: HTMLElement | null;
  autoFocusChild?: boolean;
  outerRef?: { current: HTMLUListElement | null };
  onCloseSelf?: () => void;
  onCloseAll: () => void;
}

function MenuPanel({
  items,
  isRoot = false,
  x = 8,
  y = 8,
  anchorEl = null,
  autoFocusChild = false,
  outerRef,
  onCloseSelf,
  onCloseAll,
}: MenuPanelProps) {
  const ulRef = useRef<HTMLUListElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [focusIndex, setFocusIndex] = useState(() => firstEnabledIndex(items));
  const [openChildId, setOpenChildId] = useState<string | null>(null);
  const [focusChildOnOpen, setFocusChildOnOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  const setUlNode = (node: HTMLUListElement | null) => {
    ulRef.current = node;
    if (outerRef) outerRef.current = node;
  };

  useEffect(() => {
    if (isRoot) {
      ulRef.current?.focus({ preventScroll: true });
    } else if (autoFocusChild) {
      const idx = firstEnabledIndex(items);
      if (idx >= 0) {
        setFocusIndex(idx);
        itemRefs.current[idx]?.focus();
      }
    }
    // 仅在面板挂载时决定初始焦点，后续条目状态刷新不抢占焦点。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    const el = ulRef.current;
    if (!el) return;
    const normalCount = items.filter((i) => i.type !== "separator").length;
    const sepCount = items.length - normalCount;
    const width = el.offsetWidth || 228;
    const height = el.offsetHeight || normalCount * 32 + sepCount * 9 + 12;
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;

    if (isRoot) {
      setPos({
        left: Math.max(8, Math.min(x, Math.max(8, vw - width - 8))),
        top: Math.max(8, Math.min(y, Math.max(8, vh - height - 8))),
      });
      return;
    }

    const rect = anchorEl?.getBoundingClientRect();
    const anchorLeft = rect ? rect.left : 0;
    const anchorRight = rect ? rect.right : 0;
    const anchorTop = rect ? rect.top : 8;
    let left = anchorRight + 2;
    if (anchorRight > 0 && left + width > vw - 8) left = anchorLeft - width - 2;
    left = Math.max(8, Math.min(left, Math.max(8, vw - width - 8)));
    const top = Math.max(8, Math.min(anchorTop - 5, Math.max(8, vh - height - 8)));
    setPos({ left, top });
  }, [isRoot, x, y, anchorEl, items.length]);

  const focusAt = (idx: number) => {
    if (idx < 0) return;
    setFocusIndex(idx);
    itemRefs.current[idx]?.focus();
  };

  const moveFocus = (fromIndex: number, delta: number) => {
    const len = items.length;
    if (len === 0) return;
    if (fromIndex < 0) {
      focusAt(delta > 0 ? firstEnabledIndex(items) : lastEnabledIndex(items));
      return;
    }
    let next = fromIndex;
    for (let step = 0; step < len; step += 1) {
      next = (next + delta + len) % len;
      if (isFocusableEntry(items[next])) {
        focusAt(next);
        return;
      }
    }
  };

  const closeChild = (restoreFocus: boolean) => {
    const parentIndex = items.findIndex((m) => m.id === openChildId);
    setOpenChildId(null);
    if (restoreFocus && parentIndex >= 0) focusAt(parentIndex);
  };

  const runLeaf = async (item: MenuItemModel) => {
    if (!isFocusableEntry(item)) return;
    const store = useWorkbenchStore.getState();
    if (item.type !== "checkbox") store.closeContextMenu();
    try {
      await item.onSelect?.();
    } catch {
      useWorkbenchStore.getState().pushToast({ message: "操作未完成，请稍后重试", tone: "danger" });
    }
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLUListElement>) => {
    const target = e.target as HTMLElement;
    const currentIndex = itemRefs.current.indexOf(target as HTMLButtonElement);
    if (target !== ulRef.current && currentIndex === -1) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      moveFocus(currentIndex, 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      moveFocus(currentIndex, -1);
    } else if (e.key === "Home") {
      e.preventDefault();
      e.stopPropagation();
      focusAt(firstEnabledIndex(items));
    } else if (e.key === "End") {
      e.preventDefault();
      e.stopPropagation();
      focusAt(lastEnabledIndex(items));
    } else if (e.key === "ArrowRight") {
      if (currentIndex >= 0 && items[currentIndex].children?.length) {
        e.preventDefault();
        e.stopPropagation();
        setOpenChildId(items[currentIndex].id);
        setFocusChildOnOpen(true);
      }
    } else if (e.key === "ArrowLeft") {
      if (!isRoot) {
        e.preventDefault();
        e.stopPropagation();
        if (openChildId) closeChild(true);
        else onCloseSelf?.();
      }
    } else if (e.key === "Enter" || e.key === " ") {
      if (currentIndex >= 0) {
        e.preventDefault();
        e.stopPropagation();
        const item = items[currentIndex];
        if (item.children?.length) {
          setOpenChildId(item.id);
          setFocusChildOnOpen(true);
        } else {
          void runLeaf(item);
        }
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (openChildId) closeChild(true);
      else if (!isRoot) onCloseSelf?.();
      else onCloseAll();
    }
  };

  return (
    <ul
      ref={setUlNode}
      role="menu"
      tabIndex={-1}
      className={`floating-surface ${styles.menu} ${isRoot ? "" : styles.submenu}`}
      style={
        isRoot
          ? { position: "fixed", left: pos?.left ?? 8, top: pos?.top ?? 8, zIndex: 120 }
          : { position: "fixed", left: pos?.left ?? 8, top: pos?.top ?? 8, zIndex: 121 }
      }
      onKeyDown={handleKeyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((m, idx) => {
        if (m.type === "separator") {
          return <li key={m.id} role="separator" className={styles.separator} />;
        }
        const hasChildren = Boolean(m.children?.length);
        const isChildOpen = hasChildren && openChildId === m.id;
        const role =
          m.type === "checkbox"
            ? "menuitemcheckbox"
            : m.type === "radio"
              ? "menuitemradio"
              : "menuitem";
        const showMark = m.type === "checkbox" || m.type === "radio";

        return (
          <li key={m.id} role="none" className={styles.itemWrap}>
            <button
              ref={(node) => {
                itemRefs.current[idx] = node;
              }}
              type="button"
              role={role}
              aria-label={m.label}
              aria-checked={showMark ? Boolean(m.checked) : undefined}
              aria-haspopup={hasChildren ? "menu" : undefined}
              aria-expanded={hasChildren ? isChildOpen : undefined}
              aria-disabled={m.disabled ? true : undefined}
              disabled={Boolean(m.disabled)}
              title={m.disabled ? m.disabledReason : undefined}
              tabIndex={idx === focusIndex ? 0 : -1}
              className={`${styles.itemButton} ${m.danger ? styles.danger : ""} ${isChildOpen ? styles.openItem : ""}`}
              onClick={() => {
                if (hasChildren) {
                  setOpenChildId(isChildOpen ? null : m.id);
                  setFocusChildOnOpen(false);
                } else {
                  void runLeaf(m);
                }
              }}
            >
              <span className={styles.iconSlot} aria-hidden="true">
                {showMark ? (
                  m.checked ? <AppIcon name={m.type === "radio" ? "circle-check" : "check"} size={13} /> : null
                ) : m.icon ? (
                  <AppIcon name={m.icon} size={14} />
                ) : null}
              </span>
              <span className={styles.textColumn}>
                <span className={styles.itemLabel}>{m.label}</span>
                {m.disabled && m.disabledReason && <span className={styles.reason}>{m.disabledReason}</span>}
              </span>
              {hasChildren && (
                <span className={styles.chevron} aria-hidden="true">
                  <AppIcon name="chevron-right" size={13} />
                </span>
              )}
            </button>
            {isChildOpen && m.children && (
              <MenuPanel
                items={m.children}
                isRoot={false}
                anchorEl={itemRefs.current[idx]}
                autoFocusChild={focusChildOnOpen}
                onCloseSelf={() => closeChild(true)}
                onCloseAll={onCloseAll}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function ContextMenu() {
  const contextMenu = useWorkbenchStore((s) => s.contextMenu);
  const items = useWorkbenchStore((s) => s.items);
  const folders = useWorkbenchStore((s) => s.folders);
  const viewMode = useWorkbenchStore((s) => s.viewMode);
  const outerRef = useRef<HTMLUListElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  const kind = contextMenu?.kind;
  const targetId = contextMenu?.targetId;
  const item = kind === "item" && targetId ? items.find((i) => i.id === targetId && i.deletedAt === null) ?? null : null;
  const folder =
    kind === "folder" && targetId ? folders.find((f) => f.id === targetId && f.deletedAt === null) ?? null : null;
  const isOpen = Boolean(
    contextMenu && (kind === "workspace" || (kind === "item" && item) || (kind === "folder" && folder)),
  );

  const model = useMemo<MenuItemModel[]>(() => {
    if (kind === "item" && item) return buildItemMenuModel(item);
    if (kind === "folder" && folder) return buildFolderMenuModel(folder);
    if (kind === "workspace") return buildWorkspaceMenuModel();
    return [];
    // viewMode 变化时需刷新工作区单选状态。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, item, folder, viewMode]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      const trigger = triggerRef.current;
      triggerRef.current = null;
      const st = useWorkbenchStore.getState();
      if (!st.contextMenu && st.modalStack.length === 0 && trigger && trigger.isConnected) {
        trigger.focus();
      }
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const closeMenu = () => useWorkbenchStore.getState().closeContextMenu();
    const onOutsidePress = (e: Event) => {
      const target = e.target;
      if (outerRef.current && target instanceof Node && outerRef.current.contains(target)) return;
      closeMenu();
    };

    window.addEventListener("pointerdown", onOutsidePress, true);
    window.addEventListener("mousedown", onOutsidePress, true);
    window.addEventListener("resize", closeMenu);
    window.addEventListener("blur", closeMenu);
    window.addEventListener("scroll", closeMenu, true);

    return () => {
      window.removeEventListener("pointerdown", onOutsidePress, true);
      window.removeEventListener("mousedown", onOutsidePress, true);
      window.removeEventListener("resize", closeMenu);
      window.removeEventListener("blur", closeMenu);
      window.removeEventListener("scroll", closeMenu, true);
    };
  }, [isOpen]);

  if (!contextMenu || !isOpen) return null;

  return createPortal(
    <MenuPanel
      items={model}
      isRoot
      x={contextMenu.x}
      y={contextMenu.y}
      outerRef={outerRef}
      onCloseAll={() => useWorkbenchStore.getState().closeContextMenu()}
    />,
    document.body,
  );
}
