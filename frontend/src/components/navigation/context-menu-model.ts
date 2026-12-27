import type { MenuItemModel } from "../../types/component-props";
import type { Folder, ItemDetail, ItemSummary, ModalInput, RunMode, ToastTone } from "../../types/domain";
import type { FolderInput } from "../../types/gateway";
import { getActiveGateway, useWorkbenchStore } from "../../state/store";
import { collectDescendantIds, getActiveFolders } from "../../utils/folder-tree";
import { getTypeCapabilities } from "../../utils/type-capabilities";
import { copyText } from "../../utils/clipboard";

export interface MenuActionOverrides {
  onOpenRelocate?: (id: string) => void;
  onLaunch?: (id: string, runMode?: RunMode) => unknown;
  onOpenDrawer?: (id: string, options?: { expandCommand?: boolean }) => unknown;
  onEditItem?: (id: string) => void;
  onOpenModal?: (input: ModalInput) => unknown;
  onToggleFavorite?: (ids: string[]) => unknown;
  onTrashItems?: (ids: string[]) => unknown;
  onTrashFolder?: (folderId: string, parentId?: string | null) => unknown;
  onCopyText?: (text: string) => Promise<boolean>;
  onGetItemDetail?: (id: string) => Promise<ItemDetail>;
  onToast?: (message: string, tone?: ToastTone) => void;
  onUpdateFolder?: (id: string, patch: Partial<FolderInput>) => unknown;
  onReorderFolder?: (id: string, direction: "up" | "down") => unknown;
  onCreateItem?: (kind: "file" | "command", folderId?: string | null) => void;
  onSetViewMode?: (mode: "grid" | "list") => void;
}

export interface MenuBuildContext extends MenuActionOverrides {}
export interface ItemMenuOptions extends MenuActionOverrides {}
export interface FolderMenuOptions extends MenuActionOverrides {}
export interface WorkspaceMenuOptions extends MenuActionOverrides {}

const INVALID_REASON = "文件路径已失效，请先重新定位";

function sep(id: string): MenuItemModel {
  return { type: "separator", id, label: "" };
}

function makeHelpers(opts: MenuActionOverrides) {
  const store = () => useWorkbenchStore.getState();
  const toast = (message: string, tone: ToastTone = "info") => {
    if (opts.onToast) opts.onToast(message, tone);
    else store().pushToast({ message, tone });
  };
  const openModal = (input: ModalInput) => {
    if (opts.onOpenModal) opts.onOpenModal(input);
    else store().openModal(input);
  };
  const copy = (text: string) => (opts.onCopyText ? opts.onCopyText(text) : copyText(text));
  const launch = (id: string, mode?: RunMode) => async () => {
    if (opts.onLaunch) await opts.onLaunch(id, mode);
    else await store().launchItem(id, mode);
  };
  const openDrawer = (id: string, expandCommand: boolean) => () => {
    if (opts.onOpenDrawer) opts.onOpenDrawer(id, { expandCommand });
    else void store().openDrawer(id, { expandCommand });
  };
  const editItem = (id: string) => () => {
    if (opts.onEditItem) opts.onEditItem(id);
    else store().openItemEdit(id);
  };
  const trashItems = (id: string) => () => {
    if (opts.onTrashItems) opts.onTrashItems([id]);
    else void store().trashItems([id]);
  };
  const showRelocate = (id: string) => () => {
    if (opts.onOpenRelocate) opts.onOpenRelocate(id);
    else openModal({ type: "relocate", itemId: id });
  };
  const copyPathAction = (path: string) => async () => {
    const ok = await copy(path);
    if (ok) toast("已复制路径", "success");
    else openModal({ type: "text-fallback", title: "手动复制路径", text: path });
  };
  const copyCommandAction = (id: string) => async () => {
    const detail = opts.onGetItemDetail
      ? await opts.onGetItemDetail(id)
      : await getActiveGateway().getItemDetail(id);
    const ok = await copy(detail.command);
    if (ok) toast("已复制命令", "success");
    else openModal({ type: "text-fallback", title: "手动复制命令", text: detail.command });
  };
  const real = () => store().capabilities.businessBackend;
  const systemAction = (run: () => Promise<unknown>, previewMessage: string, failFallback: string) => async () => {
    if (!real()) {
      toast(previewMessage, "info");
      return;
    }
    try {
      await run();
    } catch (err) {
      toast(err instanceof Error && err.message ? err.message : failFallback, "danger");
    }
  };
  const openPropsAction = (itemId: string) =>
    systemAction(
      () => getActiveGateway().openItemProperties(itemId),
      "预览阶段未打开系统属性窗口，未访问磁盘",
      "打开系统属性失败，请稍后重试",
    );
  const openDirAction = (itemId: string) =>
    systemAction(
      () => getActiveGateway().openItemLocation(itemId),
      "预览阶段未打开资源管理器，原文件位置未做任何改动",
      "打开文件所在位置失败，请稍后重试",
    );
  const openExternalAction = (itemId: string) =>
    systemAction(
      () => getActiveGateway().openItemExternal(itemId),
      "预览阶段未调用系统编辑器，原文件未做任何改动",
      "用默认程序打开失败，请稍后重试",
    );
  const openLinkedFolderAction = (folderId: string) =>
    systemAction(
      () => getActiveGateway().openFolderLinked(folderId),
      "预览阶段未打开关联目录，未访问磁盘",
      "打开关联目录失败，请稍后重试",
    );

  return {
    store,
    toast,
    openModal,
    launch,
    openDrawer,
    editItem,
    trashItems,
    showRelocate,
    copyPathAction,
    copyCommandAction,
    openPropsAction,
    openDirAction,
    openExternalAction,
    openLinkedFolderAction,
  };
}

export function buildItemMenuModel(item: ItemSummary, opts: ItemMenuOptions = {}): MenuItemModel[] {
  const h = makeHelpers(opts);
  const caps = getTypeCapabilities(item.kind, item.subtype, item.filePath);
  const hasFile = caps.filePath && Boolean(item.filePath);
  const isScript = caps.group === "scripts";
  const missing = !item.exists ? { disabled: true, disabledReason: INVALID_REASON } : {};

  const relocatePrefix: MenuItemModel[] = item.exists
    ? []
    : [
        {
          type: "item",
          id: "relocate",
          label: "路径失效 · 重新定位文件…",
          icon: "circle-alert",
          danger: false,
          onSelect: h.showRelocate(item.id),
        },
        sep("sep-relocate"),
      ];

  const favoriteItem: MenuItemModel = {
    type: "checkbox",
    id: "favorite",
    label: "收藏",
    icon: "star",
    checked: item.favorite,
    onSelect: () => {
      if (opts.onToggleFavorite) opts.onToggleFavorite([item.id]);
      else void h.store().toggleFavorite([item.id]);
    },
  };
  const tagsItem: MenuItemModel = {
    type: "item",
    id: "batch-tags",
    label: "标签…",
    icon: "tag",
    onSelect: () => h.openModal({ type: "batch-tag", itemIds: [item.id] }),
  };
  const moveItem: MenuItemModel = {
    type: "item",
    id: "move-items",
    label: "移动到目录…",
    icon: "folder-input",
    onSelect: () => h.openModal({ type: "move-items", itemIds: [item.id] }),
  };
  const detailItem: MenuItemModel = {
    type: "item",
    id: "view-detail",
    label: "查看详情",
    icon: "info",
    onSelect: h.openDrawer(item.id, caps.command),
  };
  const editItem: MenuItemModel = {
    type: "item",
    id: "edit-item",
    label: "重命名与编辑…",
    icon: "edit",
    onSelect: h.editItem(item.id),
  };
  const historyItem: MenuItemModel = {
    type: "item",
    id: "run-history",
    label: "查看历史运行",
    icon: "history",
    onSelect: () => h.openModal({ type: "run-history", itemId: item.id }),
  };
  const trashItem: MenuItemModel = {
    type: "item",
    id: "trash-item",
    label: "移入回收站",
    icon: "trash",
    danger: true,
    onSelect: h.trashItems(item.id),
  };
  const copyPathItem: MenuItemModel = {
    type: "item",
    id: "copy-path",
    label: "复制路径",
    icon: "copy",
    onSelect: h.copyPathAction(item.filePath),
  };
  const explorerPropsItem: MenuItemModel = {
    type: "item",
    id: "explorer-props",
    label: "在资源管理器中查看属性",
    icon: "info",
    ...missing,
    onSelect: h.openPropsAction(item.id),
  };

  if (caps.runSettings) {
    const list: MenuItemModel[] = [
      ...relocatePrefix,
      {
        type: "item",
        id: "run-in-app",
        label: "在工作台内运行",
        icon: "play",
        ...missing,
        onSelect: h.launch(item.id, "in_app"),
      },
      {
        type: "item",
        id: "run-external",
        label: "打开独立窗口",
        icon: "app-window",
        ...missing,
        onSelect: h.launch(item.id, "external_window"),
      },
      sep("sep-after-run"),
    ];
    if (caps.command) {
      list.push({
        type: "item",
        id: "copy-command",
        label: "复制命令",
        icon: "terminal",
        onSelect: h.copyCommandAction(item.id),
      });
    }
    if (hasFile) {
      list.push(copyPathItem, {
        type: "item",
        id: "open-dir",
        label: "打开所在目录",
        icon: "folder-open",
        ...missing,
        onSelect: h.openDirAction(item.id),
      });
    }
    list.push(detailItem, editItem, historyItem, sep("sep-after-history"), favoriteItem, tagsItem, moveItem);
    if (hasFile) {
      list.push(
        sep("sep-script-file"),
        {
          type: "item",
          id: "edit-default-app",
          label: isScript ? "用默认程序编辑" : "用默认程序打开",
          icon: "edit",
          ...missing,
          onSelect: h.openExternalAction(item.id),
        },
        explorerPropsItem,
      );
    }
    list.push(sep("sep-before-trash"), trashItem);
    return list;
  }

  const list: MenuItemModel[] = [
    ...relocatePrefix,
    {
      type: "item",
      id: "open",
      label: "打开",
      icon: "folder-open",
      ...missing,
      onSelect: h.launch(item.id),
    },
    {
      type: "item",
      id: "open-dir",
      label: "打开所在目录",
      icon: "folder-open",
      ...missing,
      onSelect: h.openDirAction(item.id),
    },
  ];
  if (hasFile) list.push(copyPathItem);
  list.push(detailItem, editItem, sep("sep-after-edit"), favoriteItem, tagsItem, moveItem, sep("sep-before-props"), explorerPropsItem, sep("sep-before-trash"), trashItem);
  return list;
}

export function buildFolderMenuModel(folder: Folder, opts: FolderMenuOptions = {}): MenuItemModel[] {
  const h = makeHelpers(opts);
  const createItem = (kind: "file" | "command") => () => {
    if (opts.onCreateItem) opts.onCreateItem(kind, folder.id);
    else h.store().openItemCreate(kind, folder.id);
  };
  const linkedItems: MenuItemModel[] = folder.linkedPath
    ? [
        {
          type: "item",
          id: "unlink-folder",
          label: "取消关联项目目录",
          icon: "link",
          onSelect: async () => {
            if (opts.onUpdateFolder) await opts.onUpdateFolder(folder.id, { linkedPath: "" });
            else await getActiveGateway().updateFolder(folder.id, { linkedPath: "" });
            h.toast("已取消关联项目目录（未改动磁盘目录）", "success");
          },
        },
        {
          type: "item",
          id: "open-linked-folder",
          label: "打开关联目录",
          icon: "folder-open",
          onSelect: h.openLinkedFolderAction(folder.id),
        },
      ]
    : [];

  const trashFolder = () => {
    const s = h.store();
    const activeDescendants = collectDescendantIds(getActiveFolders(s.folders), folder.id);
    const allIds = new Set([folder.id, ...activeDescendants]);
    const count = s.items.filter((i) => i.deletedAt === null && i.folderId && allIds.has(i.folderId)).length;
    const execute = () => {
      if (opts.onTrashFolder) void opts.onTrashFolder(folder.id, folder.parentId);
      else void s.trashFolder(folder.id, folder.parentId);
    };
    if (count >= 5) {
      h.store().openConfirm({
        title: "将目录移入回收站",
        message: `将把该目录及其中的 ${count} 个产物记录一起移入回收站，不会删除电脑上的文件。`,
        confirmLabel: "移入回收站",
        tone: "normal",
        onConfirm: execute,
      });
    } else {
      execute();
    }
  };

  return [
    {
      type: "item",
      id: "new-subfolder",
      label: "新建子目录",
      icon: "folder-plus",
      onSelect: () => h.openModal({ type: "folder-edit", parentId: folder.id }),
    },
    {
      type: "item",
      id: "add-to-folder",
      label: "在此目录下添加产物",
      icon: "folder-plus",
      children: [
        { type: "item", id: "add-file", label: "添加文件", icon: "file", onSelect: createItem("file") },
        { type: "item", id: "add-command", label: "添加命令", icon: "terminal", onSelect: createItem("command") },
      ],
    },
    sep("sep-folder-edit"),
    {
      type: "item",
      id: "rename-folder",
      label: "重命名目录",
      icon: "edit",
      onSelect: () => h.openModal({ type: "folder-edit", folderId: folder.id }),
    },
    {
      type: "item",
      id: "link-folder",
      label: "关联项目目录…",
      icon: "link",
      onSelect: () => h.openModal({ type: "folder-edit", folderId: folder.id, focusField: "linkedPath" }),
    },
    ...linkedItems,
    {
      type: "item",
      id: "folder-icon",
      label: "更换目录图标",
      icon: "palette",
      onSelect: () => h.openModal({ type: "icon-picker", target: "folder", targetId: folder.id, initialTab: "icon" }),
    },
    {
      type: "item",
      id: "folder-color",
      label: "更换目录颜色",
      icon: "palette",
      onSelect: () => h.openModal({ type: "icon-picker", target: "folder", targetId: folder.id, initialTab: "color" }),
    },
    sep("sep-folder-order"),
    {
      type: "item",
      id: "folder-up",
      label: "上移",
      icon: "arrow-up",
      onSelect: async () => {
        if (opts.onReorderFolder) await opts.onReorderFolder(folder.id, "up");
        else await getActiveGateway().reorderFolder(folder.id, "up");
      },
    },
    {
      type: "item",
      id: "folder-down",
      label: "下移",
      icon: "arrow-down",
      onSelect: async () => {
        if (opts.onReorderFolder) await opts.onReorderFolder(folder.id, "down");
        else await getActiveGateway().reorderFolder(folder.id, "down");
      },
    },
    sep("sep-folder-trash"),
    {
      type: "item",
      id: "trash-folder",
      label: "移入回收站",
      icon: "trash",
      danger: true,
      onSelect: trashFolder,
    },
  ];
}

export function buildWorkspaceMenuModel(opts: WorkspaceMenuOptions = {}): MenuItemModel[] {
  const h = makeHelpers(opts);
  const viewMode = h.store().viewMode;
  const setView = (mode: "grid" | "list") => () => {
    if (opts.onSetViewMode) opts.onSetViewMode(mode);
    else h.store().setViewMode(mode);
  };
  const createItem = (kind: "file" | "command") => () => {
    if (opts.onCreateItem) opts.onCreateItem(kind);
    else h.store().openItemCreate(kind);
  };
  const route = h.store().route;
  const currentFolderId = route.page === "library" && route.mode === "folder" ? route.folderId : null;

  return [
    { type: "item", id: "create-file", label: "手动添加文件", icon: "file", onSelect: createItem("file") },
    { type: "item", id: "create-command", label: "手动添加命令", icon: "terminal", onSelect: createItem("command") },
    {
      type: "item",
      id: "create-folder",
      label: "新建目录",
      icon: "folder-plus",
      onSelect: () => h.openModal({ type: "folder-edit", parentId: currentFolderId }),
    },
    sep("sep-workspace-view"),
    {
      type: "radio",
      id: "view-grid",
      label: "切换为卡片视图",
      icon: "layout-grid",
      checked: viewMode === "grid",
      onSelect: setView("grid"),
    },
    {
      type: "radio",
      id: "view-list",
      label: "切换为列表视图",
      icon: "list",
      checked: viewMode === "list",
      onSelect: setView("list"),
    },
    sep("sep-workspace-select"),
    {
      type: "item",
      id: "select-all",
      label: "全选当前结果",
      icon: "check",
      onSelect: () => {
        const s = h.store();
        const folderFilter = s.route.page === "library" && s.route.mode === "folder" ? s.route.folderId : undefined;
        const ids = s.items
          .filter((i) => i.deletedAt === null && (folderFilter === undefined || i.folderId === folderFilter))
          .map((i) => i.id);
        s.setSelectedIds(ids);
      },
    },
  ];
}
