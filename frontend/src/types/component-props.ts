import type { ReactNode } from "react";
import type { ItemKind, ItemSubtype, SettingsTab } from "./domain";

export interface ItemEditModalProps {
  itemId?: string;
  initialKind?: ItemKind;
  initialSubtype?: ItemSubtype;
  initialFolderId?: string | null;
  initialPath?: string;
  onClose: () => void;
}

export interface FolderEditModalProps {
  folderId?: string;
  parentId?: string | null;
  focusField?: "linkedPath";
  onClose: () => void;
}

export interface IconPickerPanelProps {
  icon: string;
  color: string;
  initialTab?: "icon" | "color";
  onApply: (result: { icon: string; color: string }) => void;
  onCancel: () => void;
  embedded?: boolean;
  allowExtractProgramIcon?: boolean;
}

export interface IconPickerModalProps {
  target: "item" | "folder";
  targetId: string;
  initialTab?: "icon" | "color";
  onClose: () => void;
}

export interface DropImportModalProps {
  paths: string[];
  folderId: string | null;
  browserFallback?: boolean;
  onClose: () => void;
}

export interface RelocateModalProps {
  itemId: string;
  onClose: () => void;
}

export interface MoveItemsModalProps {
  itemIds: string[];
  folderIds?: string[];
  onClose: () => void;
}

export interface BatchTagModalProps {
  itemIds: string[];
  onClose: () => void;
}

export interface RunHistoryModalProps {
  itemId: string;
  onClose: () => void;
}

export interface SettingsModalProps {
  tab?: SettingsTab;
  onClose: () => void;
}

export interface PropertyRowProps {
  label: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}

export interface MenuItemModel {
  type: "item" | "separator" | "checkbox" | "radio";
  id: string;
  label: string;
  icon?: string;
  disabled?: boolean;
  disabledReason?: string;
  checked?: boolean;
  danger?: boolean;
  children?: MenuItemModel[];
  onSelect?: () => void | Promise<void>;
}

export interface ContextMenuTargetInfo {
  kind: "item" | "folder" | "workspace";
  targetId: string | null;
}
