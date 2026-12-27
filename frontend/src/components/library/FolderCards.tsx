import { useState, type DragEvent, type KeyboardEvent, type MouseEvent } from "react";
import type { Folder } from "../../types/domain";
import { getActiveGateway, useWorkbenchStore } from "../../state/store";
import { canMoveFolder } from "../../utils/folder-tree";
import { getActiveInternalDrag, hasInternalDrag, readFolderDrag, readItemsDrag, setActiveInternalDrag } from "../../utils/dnd";
import { AppIcon } from "../icons/AppIcon";
import { TypeVisual } from "./TypeVisual";

interface FolderCardsProps {
  folders: Folder[];
  allFolders: Folder[];
}

export function FolderCards({ folders, allFolders }: FolderCardsProps) {
  const items = useWorkbenchStore((s) => s.items);
  const [dropOverId, setDropOverId] = useState<string | null>(null);

  const handleDrop = (e: DragEvent, target: Folder) => {
    e.preventDefault();
    e.stopPropagation();
    setDropOverId(null);
    const gw = getActiveGateway();
    const store = useWorkbenchStore.getState();
    const folderDragId = readFolderDrag(e.dataTransfer) || getActiveInternalDrag()?.folderId;
    const itemIds = readItemsDrag(e.dataTransfer);
    setActiveInternalDrag(null);

    if (folderDragId) {
      if (!canMoveFolder(allFolders, folderDragId, target.id)) {
        store.pushToast({ message: "不能移动到自身或下级目录中。", tone: "warning" });
        return;
      }
      void gw
        .moveFolder(folderDragId, target.id)
        .then(() =>
          store.pushToast({ message: `已将目录移动到「${target.name}」`, tone: "success", action: { label: "撤销", kind: "undo" } }),
        )
        .catch((err: unknown) => {
          store.pushToast({ message: err instanceof Error ? err.message : "移动目录失败", tone: "danger" });
        });
      return;
    }
    if (itemIds.length > 0) void store.moveItems(itemIds, target.id);
  };

  return (
    <section aria-label="子目录" style={{ marginBottom: 16 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text-secondary)", marginBottom: 8 }}>子目录</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(196px, 1fr))", gap: 10 }}>
        {folders.map((folder) => {
          const directItems = items.filter((i) => i.deletedAt === null && i.folderId === folder.id).length;
          const isOver = dropOverId === folder.id;
          return (
            <article
              key={folder.id}
              tabIndex={0}
              aria-label={`目录 ${folder.name}`}
              id={`folder-card-drop-${folder.id}`}
              data-folder-id={folder.id}
              data-folder-card-id={folder.id}
              data-file-drop-target
              className={`surface-card ${isOver ? "file-drop-target-active" : ""}`}
              style={{
                height: 58,
                padding: "9px 12px",
                display: "flex",
                alignItems: "center",
                gap: 10,
                cursor: "pointer",
                boxShadow: isOver ? "0 0 0 1.5px var(--accent-text)" : undefined,
                borderColor: isOver ? "var(--accent-text)" : undefined,
              }}
              onClick={() => useWorkbenchStore.getState().openFolder(folder.id)}
              onKeyDown={(e: KeyboardEvent<HTMLElement>) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.stopPropagation();
                  useWorkbenchStore.getState().openFolder(folder.id);
                }
                if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
                  e.preventDefault();
                  const rect = e.currentTarget.getBoundingClientRect();
                  useWorkbenchStore.getState().openContextMenu({ kind: "folder", targetId: folder.id, x: rect.left + 60, y: rect.bottom });
                }
              }}
              onContextMenu={(e: MouseEvent<HTMLElement>) => {
                e.preventDefault();
                e.stopPropagation();
                useWorkbenchStore.getState().openContextMenu({ kind: "folder", targetId: folder.id, x: e.clientX, y: e.clientY });
              }}
              onDragOver={(e) => {
                if (hasInternalDrag(e.dataTransfer.types)) {
                  e.preventDefault();
                  e.stopPropagation();
                  const drag = getActiveInternalDrag();
                  const ok = drag?.folderId ? canMoveFolder(allFolders, drag.folderId, folder.id) : true;
                  e.dataTransfer.dropEffect = ok ? "move" : "none";
                  setDropOverId(ok ? folder.id : null);
                }
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropOverId(null);
              }}
              onDrop={(e) => {
                if (hasInternalDrag(e.dataTransfer.types)) handleDrop(e, folder);
              }}
            >
              <TypeVisual icon={folder.icon || "folder"} color={folder.iconColor} subtype="other" boxSize={34} iconSize={19} rounded="9px" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: "var(--text-primary)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} translate="no">
                  {folder.name}
                </div>
                <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>直接包含 {directItems} 项</div>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label={`${folder.name} 更多操作`}
                title="更多操作"
                onClick={(e) => {
                  e.stopPropagation();
                  const rect = e.currentTarget.getBoundingClientRect();
                  useWorkbenchStore.getState().openContextMenu({ kind: "folder", targetId: folder.id, x: rect.left, y: rect.bottom + 4 });
                }}
              >
                <AppIcon name="more" size={15} />
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
