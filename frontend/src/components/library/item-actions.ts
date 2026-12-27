import type { KeyboardEvent } from "react";
import type { ItemSummary } from "../../types/domain";
import { useWorkbenchStore } from "../../state/store";

export function activateItem(item: ItemSummary, commandMatchIds: string[], trigger?: HTMLElement | null): void {
  const store = useWorkbenchStore.getState();
  if (store.selectedIds.length > 1) {
    store.pushToast({ message: "批量状态下请通过右键菜单选择操作", tone: "info" });
    return;
  }
  if (commandMatchIds.includes(item.id)) {
    void store.openDrawer(item.id, { expandCommand: true, triggerElement: trigger ?? undefined });
  } else {
    void store.launchItem(item.id);
  }
}

export function openItemDetail(item: ItemSummary, trigger?: HTMLElement | null): void {
  void useWorkbenchStore.getState().openDrawer(item.id, { expandCommand: false, triggerElement: trigger ?? undefined });
}

export function handleItemActivationKey(
  e: KeyboardEvent<HTMLElement>,
  item: ItemSummary,
  commandMatchIds: string[],
  trigger?: HTMLElement | null,
): boolean {
  const store = useWorkbenchStore.getState();
  if (e.key === "Enter") {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return true;
    e.preventDefault();
    e.stopPropagation();
    if (e.altKey) openItemDetail(item, trigger ?? e.currentTarget);
    else activateItem(item, commandMatchIds, trigger ?? e.currentTarget);
    return true;
  }
  if (e.key === "F2") {
    e.preventDefault();
    e.stopPropagation();
    store.openItemEdit(item.id);
    return true;
  }
  if (e.key === " ") {
    e.preventDefault();
    e.stopPropagation();
    store.toggleSelected(item.id);
    return true;
  }
  return false;
}
