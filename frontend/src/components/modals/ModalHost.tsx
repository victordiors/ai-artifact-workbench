import { useWorkbenchStore } from "../../state/store";
import type { ModalEntry } from "../../types/domain";
import { Modal } from "./Modal";
import { ConfirmDialog } from "./ConfirmDialog";
import { TextFallbackModal } from "./TextFallbackModal";
import { ItemEditModal } from "./ItemEditModal";
import { FolderEditModal } from "./FolderEditModal";
import { IconPickerModal } from "./IconPicker";
import { DropImportModal } from "./DropImportModal";
import { RelocateModal } from "./RelocateModal";
import { MoveItemsModal } from "./MoveItemsModal";
import { BatchTagModal } from "./BatchTagModal";
import { RunHistoryModal } from "./RunHistoryModal";
import { SettingsModal } from "./SettingsModal";

function renderEntry(entry: ModalEntry, close: () => void) {
  switch (entry.type) {
    case "item-edit":
      return (
        <ItemEditModal
          key={entry.id}
          itemId={entry.itemId}
          initialKind={entry.initialKind}
          initialSubtype={entry.initialSubtype}
          initialFolderId={entry.initialFolderId}
          initialPath={entry.initialPath}
          onClose={close}
        />
      );
    case "folder-edit":
      return (
        <FolderEditModal
          key={entry.id}
          folderId={entry.folderId}
          parentId={entry.parentId}
          focusField={entry.focusField}
          onClose={close}
        />
      );
    case "icon-picker":
      return (
        <IconPickerModal
          key={entry.id}
          target={entry.target}
          targetId={entry.targetId}
          initialTab={entry.initialTab}
          onClose={close}
        />
      );
    case "drop-import":
      return (
        <DropImportModal
          key={entry.id}
          paths={entry.paths}
          folderId={entry.folderId}
          browserFallback={entry.browserFallback}
          onClose={close}
        />
      );
    case "relocate":
      return <RelocateModal key={entry.id} itemId={entry.itemId} onClose={close} />;
    case "move-items":
      return (
        <MoveItemsModal
          key={entry.id}
          itemIds={entry.itemIds}
          folderIds={entry.folderIds}
          onClose={close}
        />
      );
    case "batch-tag":
      return <BatchTagModal key={entry.id} itemIds={entry.itemIds} onClose={close} />;
    case "run-history":
      return <RunHistoryModal key={entry.id} itemId={entry.itemId} onClose={close} />;
    case "settings":
      return <SettingsModal key={entry.id} tab={entry.tab} onClose={close} />;
    case "confirm":
      return (
        <ConfirmDialog
          key={entry.id}
          title={entry.title}
          message={entry.message}
          confirmLabel={entry.confirmLabel}
          tone={entry.tone}
          onConfirm={entry.onConfirm}
          onClose={close}
        />
      );
    case "text-fallback":
      return <TextFallbackModal key={entry.id} title={entry.title} text={entry.text} onClose={close} />;
    case "trash-restore-result":
      return (
        <Modal
          key={entry.id}
          title={entry.title}
          onClose={close}
          width={560}
          footer={
            <button type="button" className="btn btn-primary" onClick={close}>
              知道了
            </button>
          }
        >
          <p style={{ margin: "0 0 10px", color: "var(--text-secondary)", fontSize: 13 }}>
            以下记录已恢复到可用位置，请留意改名或落根说明：
          </p>
          <ul style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 8, fontSize: 13, lineHeight: 1.55 }}>
            {entry.messages.map((msg, idx) => (
              <li key={`${idx}-${msg}`}>{msg}</li>
            ))}
          </ul>
        </Modal>
      );
    default:
      return null;
  }
}

export function ModalHost() {
  const modalStack = useWorkbenchStore((s) => s.modalStack);
  const closeModal = useWorkbenchStore((s) => s.closeModal);
  if (modalStack.length === 0) return null;
  return (
    <>
      {modalStack.map((entry) =>
        renderEntry(entry, () => {
          closeModal(entry.id);
        }),
      )}
    </>
  );
}
