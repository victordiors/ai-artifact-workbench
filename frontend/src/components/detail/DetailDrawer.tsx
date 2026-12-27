import { useEffect, useRef } from "react";
import { useWorkbenchStore } from "../../state/store";
import { DrawerActions, DrawerHeader } from "./DetailDrawerHeader";
import { DetailBasicFields } from "./DetailBasicFields";
import { AdvancedSection, InfoSection } from "./DetailExtraSections";
import { getTypeCapabilities } from "../../utils/type-capabilities";
import styles from "./DetailDrawer.module.css";

export function DetailDrawer() {
  const drawerOpen = useWorkbenchStore((s) => s.drawerOpen);
  const drawerDetail = useWorkbenchStore((s) => s.drawerDetail);
  const drawerLoading = useWorkbenchStore((s) => s.drawerLoading);
  const item = useWorkbenchStore((s) =>
    s.drawerItemId ? s.items.find((i) => i.id === s.drawerItemId && i.deletedAt === null) ?? null : null,
  );

  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const prevOpenRef = useRef(false);

  useEffect(() => {
    if (drawerOpen && !prevOpenRef.current) {
      closeButtonRef.current?.focus();
    }
    prevOpenRef.current = drawerOpen;
  }, [drawerOpen]);

  // 点击详情面板之外的区域时自动收起；面板内、弹窗与菜单浮层内的点击不触发收起。
  useEffect(() => {
    if (!drawerOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (typeof e.button === "number" && e.button !== 0) return;
      const target = e.target;
      if (!(target instanceof Element)) return;
      if (
        target.closest(
          '[data-drawer="true"], [data-modal-overlay="true"], [data-toast-region="true"], [role="dialog"], [role="menu"], [role="listbox"]',
        )
      ) {
        return;
      }
      useWorkbenchStore.getState().closeDrawer({ restoreFocus: false });
    };
    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => document.removeEventListener("pointerdown", handlePointerDown, true);
  }, [drawerOpen]);

  if (!drawerOpen || !item) return null;

  const detail = drawerDetail && drawerDetail.id === item.id ? drawerDetail : null;
  const store = useWorkbenchStore.getState();
  const caps = getTypeCapabilities(item.kind, item.subtype, item.filePath);

  return (
    <aside
      aria-label="产物详情"
      role="complementary"
      data-drawer="true"
      className={styles.drawer}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          useWorkbenchStore.getState().closeDrawer();
        }
      }}
    >
      <DrawerHeader item={item} closeButtonRef={closeButtonRef} />
      <DrawerActions item={item} />
      <div className={styles.body}>
        {!detail && drawerLoading && (
          <p className={styles.loadingHint} role="status">
            正在读取完整详情…
          </p>
        )}
        <DetailBasicFields item={item} detail={detail} />
        {caps.runSettings && <AdvancedSection item={item} detail={detail} />}
        <InfoSection item={item} />
      </div>
      <footer className={styles.footer}>
        <button type="button" className="btn" onClick={() => store.openItemEdit(item.id)}>
          重命名与编辑…
        </button>
        {caps.runHistory && (
          <button type="button" className="btn" onClick={() => store.openModal({ type: "run-history", itemId: item.id })}>
            查看历史运行
          </button>
        )}
        <button type="button" className="btn btn-danger-outline" onClick={() => void store.trashItems([item.id])}>
          移入回收站
        </button>
      </footer>
    </aside>
  );
}
