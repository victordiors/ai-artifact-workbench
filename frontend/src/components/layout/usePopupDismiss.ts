import { useEffect, type RefObject } from "react";
import { useWorkbenchStore } from "../../state/store";

export function usePopupDismiss(
  open: boolean,
  onClose: () => void,
  refs: Array<RefObject<HTMLElement | null>>,
): void {
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      const inside = refs.some((r) => r.current?.contains(target));
      if (!inside) onClose();
    };
    const handleWindowChange = () => onClose();
    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("resize", handleWindowChange);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("resize", handleWindowChange);
    };
  }, [open, onClose, refs]);

  useEffect(() => {
    if (!open) return;
    if (useWorkbenchStore.getState().modalStack.length > 0) onClose();
  }, [open, onClose]);
}
