export const DRAG_ITEMS_MIME = "application/x-workbench-items";
export const DRAG_FOLDER_MIME = "application/x-workbench-folder";

interface ActiveInternalDrag {
  itemIds: string[];
  folderId: string | null;
}

let activeInternalDrag: ActiveInternalDrag | null = null;

export function setActiveInternalDrag(drag: ActiveInternalDrag | null): void {
  activeInternalDrag = drag;
}

export function getActiveInternalDrag(): ActiveInternalDrag | null {
  return activeInternalDrag;
}

export function writeItemsDrag(dt: DataTransfer, itemIds: string[]): void {
  dt.setData(DRAG_ITEMS_MIME, JSON.stringify(itemIds));
  dt.setData("text/plain", itemIds.join(","));
  dt.effectAllowed = "move";
  setActiveInternalDrag({ itemIds, folderId: null });
}

export function readItemsDrag(dt: DataTransfer): string[] {
  try {
    const raw = dt.getData(DRAG_ITEMS_MIME);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === "string");
  } catch {
    return [];
  }
}

export function writeFolderDrag(dt: DataTransfer, folderId: string): void {
  dt.setData(DRAG_FOLDER_MIME, folderId);
  dt.effectAllowed = "move";
  setActiveInternalDrag({ itemIds: [], folderId });
}

export function readFolderDrag(dt: DataTransfer): string {
  return dt.getData(DRAG_FOLDER_MIME) || "";
}

export function hasInternalDrag(types: readonly string[] | DOMStringList): boolean {
  const list = Array.from(types as ArrayLike<string>);
  return list.includes(DRAG_ITEMS_MIME) || list.includes(DRAG_FOLDER_MIME);
}

export function hasExternalFiles(types: readonly string[] | DOMStringList): boolean {
  return Array.from(types as ArrayLike<string>).includes("Files");
}
