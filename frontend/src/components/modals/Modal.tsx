import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AppIcon } from "../icons/AppIcon";
import styles from "./Modal.module.css";

const stackIds: string[] = [];
const stackListeners = new Set<() => void>();
let uidCounter = 0;

function notifyStack() {
  stackListeners.forEach((fn) => fn());
}

const FOCUSABLE =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

export interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  maxHeight?: string;
  initialFocusSelector?: string;
  closeOnBackdrop?: boolean;
  className?: string;
  bodyClassName?: string;
  subtitle?: ReactNode;
}

export function Modal({
  title,
  onClose,
  children,
  footer,
  width = 520,
  maxHeight,
  initialFocusSelector,
  closeOnBackdrop = true,
  className,
  bodyClassName,
  subtitle,
}: ModalProps) {
  const titleId = useId();
  const [uid] = useState(() => `modal-dom-${++uidCounter}`);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const isTopRef = useRef(true);
  const [stackState, setStackState] = useState({ index: 0, isTop: true });

  onCloseRef.current = onClose;

  useEffect(() => {
    const sync = () => {
      const idx = stackIds.indexOf(uid);
      const safeIdx = Math.max(0, idx);
      const top = idx === stackIds.length - 1;
      isTopRef.current = top;
      setStackState({ index: safeIdx, isTop: top });
    };

    if (!stackIds.includes(uid)) stackIds.push(uid);
    if (overlayRef.current) overlayRef.current.inert = false;

    triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const appShell = document.getElementById("app-shell-root") as (HTMLElement & { inert?: boolean }) | null;
    if (appShell) {
      appShell.inert = true;
      appShell.setAttribute("inert", "");
    }

    stackListeners.add(sync);
    sync();

    const focusTimer = window.setTimeout(() => {
      if (!isTopRef.current || !panelRef.current) return;
      const preferred = initialFocusSelector ? panelRef.current.querySelector<HTMLElement>(initialFocusSelector) : null;
      const target = preferred ?? panelRef.current.querySelector<HTMLElement>(FOCUSABLE);
      target?.focus();
    }, 0);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isTopRef.current) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key === "Tab" && panelRef.current) {
        const focusables = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
          (el) => el.offsetParent !== null || el.getClientRects().length > 0 || el === document.activeElement,
        );
        const visible = focusables.length > 0 ? focusables : Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
        if (visible.length === 0) return;
        const first = visible[0];
        const last = visible[visible.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey && (active === first || !panelRef.current.contains(active))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (active === last || !panelRef.current.contains(active))) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", handleKeyDown, true);
      stackListeners.delete(sync);
      const idx = stackIds.indexOf(uid);
      if (idx >= 0) stackIds.splice(idx, 1);
      if (stackIds.length === 0 && appShell) {
        appShell.inert = false;
        appShell.removeAttribute("inert");
      }
      notifyStack();
      const trigger = triggerRef.current;
      window.setTimeout(() => {
        if (trigger && trigger.isConnected) trigger.focus();
        else if (stackIds.length === 0) document.getElementById("main-content")?.focus();
      }, 0);
    };
  }, [uid, initialFocusSelector]);

  useEffect(() => {
    if (overlayRef.current) overlayRef.current.inert = !stackState.isTop;
  }, [stackState.isTop]);

  return createPortal(
    <div
      ref={overlayRef}
      data-modal-overlay="true"
      className={styles.overlay}
      style={{ zIndex: 100 + stackState.index * 4, background: stackState.isTop ? undefined : "transparent" }}
      onMouseDown={(e) => {
        if (e.target === overlayRef.current && stackState.isTop && closeOnBackdrop) onCloseRef.current();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal={stackState.isTop ? "true" : undefined}
        aria-labelledby={titleId}
        className={`${styles.panel} ${className ?? ""}`}
        style={{
          maxWidth: `min(${width}px, calc(100vw - 40px))`,
          maxHeight: maxHeight ?? "calc(100vh - 56px)",
        }}
      >
        <div className={styles.header}>
          <div className={styles.titleWrap}>
            <h2 id={titleId} className={styles.title} tabIndex={-1}>
              {title}
            </h2>
            {subtitle && <div className={styles.subtitle}>{subtitle}</div>}
          </div>
          <button type="button" className="icon-btn" aria-label={`关闭${title}`} onClick={() => onCloseRef.current()}>
            <AppIcon name="x" size={17} />
          </button>
        </div>
        <div className={`${styles.body} ${bodyClassName ?? ""}`}>{children}</div>
        {footer && <div className={styles.footer}>{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
