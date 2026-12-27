import type {
  FiltersState,
  Folder,
  ItemSummary,
  RouteState,
  SearchScope,
  SortBy,
  SortDir,
  TrashGroup,
  TrashEntrySummary,
} from "../types/domain";
import { getActiveFolders, getFolderPath } from "../utils/folder-tree";
import { SOURCE_CLIENT_LABELS } from "../utils/labels";
import { matchesTypeGroup } from "../utils/type-capabilities";

export interface FlatFolderNode {
  folder: Folder;
  depth: number;
  hasChildren: boolean;
  directCount: number;
}

export function selectDirectCounts(items: ItemSummary[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const item of items) {
    if (item.deletedAt !== null) continue;
    if (item.folderId === null) continue;
    map.set(item.folderId, (map.get(item.folderId) ?? 0) + 1);
  }
  return map;
}

export function selectFlatTree(folders: Folder[], expandedIds: string[], items: ItemSummary[]): FlatFolderNode[] {
  const active = getActiveFolders(folders);
  const activeIds = new Set(active.map((f) => f.id));
  const children = new Map<string | null, Folder[]>();
  for (const f of active) {
    const key = f.parentId && activeIds.has(f.parentId) ? f.parentId : null;
    const list = children.get(key) ?? [];
    list.push(f);
    children.set(key, list);
  }
  for (const list of children.values()) list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "zh-CN"));
  const expanded = new Set(expandedIds);
  const counts = selectDirectCounts(items);
  const out: FlatFolderNode[] = [];
  const walk = (parentKey: string | null, depth: number) => {
    for (const folder of children.get(parentKey) ?? []) {
      const kids = children.get(folder.id) ?? [];
      out.push({ folder, depth, hasChildren: kids.length > 0, directCount: counts.get(folder.id) ?? 0 });
      if (expanded.has(folder.id) && kids.length > 0) walk(folder.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

export function selectBreadcrumbs(folders: Folder[], route: RouteState): Folder[] {
  if (route.page !== "library" || route.mode !== "folder") return [];
  return getFolderPath(folders, route.folderId).filter((f) => f.deletedAt === null);
}

export function selectAvailableTags(items: ItemSummary[]): string[] {
  const set = new Set<string>();
  for (const i of items) {
    if (i.deletedAt !== null) continue;
    for (const t of i.tags) set.add(t);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, "zh-CN"));
}

export interface VisibleItemsInput {
  folders: Folder[];
  items: ItemSummary[];
  route: RouteState;
  filters: FiltersState;
  searchQuery: string;
  searchActive: boolean;
  searchScope: SearchScope;
  searchResultIds: string[] | null;
  commandMatchIds: string[];
  sortBy: SortBy;
  sortDir: SortDir;
  favoriteFirst: boolean;
  showSubfolders?: boolean;
}

export function selectVisibleItems(input: VisibleItemsInput): {
  items: ItemSummary[];
  subfolders: Folder[];
  commandMatchIds: string[];
  activeFilterCount: number;
} {
  const activeFolders = getActiveFolders(input.folders);
  const activeFolderIds = new Set(activeFolders.map((f) => f.id));
  const activeItems = input.items.filter((i) => i.deletedAt === null && (i.folderId === null || activeFolderIds.has(i.folderId)));

  let base: ItemSummary[];
  const inSearch = Boolean(input.searchQuery.trim()) && input.searchActive && input.searchResultIds !== null;
  const folderRouteIdEarly = input.route.page === "library" && input.route.mode === "folder" ? input.route.folderId : undefined;
  if (inSearch) {
    const idSet = new Set(input.searchResultIds ?? []);
    base = activeItems.filter((i) => idSet.has(i.id));
  } else if (folderRouteIdEarly !== undefined) {
    base = activeItems.filter((i) => i.folderId === folderRouteIdEarly);
  } else if (input.route.page === "library" && input.route.mode === "recent") {
    base = activeItems
      .filter((i) => i.lastLaunchedAt !== null)
      .sort((a, b) => (b.lastLaunchedAt ?? 0) - (a.lastLaunchedAt ?? 0))
      .slice(0, 50);
  } else {
    base = activeItems;
  }

  const { typeGroup, status, tags } = input.filters;
  const filtered = base.filter((item) => {
    if (!matchesTypeGroup(typeGroup, item)) return false;
    if (status === "running" && !item.isRunning) return false;
    if (status === "missing" && item.exists) return false;
    if (status === "favorite" && !item.favorite) return false;
    if (status === "auto" && !item.autoLaunch) return false;
    if (tags.length > 0 && !tags.every((t) => item.tags.includes(t))) return false;
    return true;
  });

  const dirFactor = input.sortDir === "asc" ? 1 : -1;
  const sortFn = (a: ItemSummary, b: ItemSummary): number => {
    if (input.favoriteFirst && a.favorite !== b.favorite) return a.favorite ? -1 : 1;
    let cmp = 0;
    switch (input.sortBy) {
      case "name":
        cmp = a.name.localeCompare(b.name, "zh-CN");
        break;
      case "type":
        cmp = a.subtype.localeCompare(b.subtype);
        if (cmp === 0) cmp = a.name.localeCompare(b.name, "zh-CN");
        break;
      case "createdAt":
        cmp = a.createdAt - b.createdAt;
        if (cmp === 0) return a.name.localeCompare(b.name, "zh-CN");
        break;
      case "lastLaunched":
        cmp = (a.lastLaunchedAt ?? 0) - (b.lastLaunchedAt ?? 0);
        if (cmp === 0) cmp = a.name.localeCompare(b.name, "zh-CN");
        break;
      case "launchCount":
        cmp = a.launchCount - b.launchCount;
        if (cmp === 0) cmp = a.name.localeCompare(b.name, "zh-CN");
        break;
      default:
        cmp = a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "zh-CN");
    }
    if (inSearch && input.sortBy === "custom") {
      const af = input.commandMatchIds.includes(a.id) ? 1 : 0;
      const bf = input.commandMatchIds.includes(b.id) ? 1 : 0;
      if (af !== bf) return af - bf;
    }
    if (cmp !== 0) return cmp * dirFactor;
    return a.sortOrder - b.sortOrder;
  };

  const sorted = [...filtered];
  if (input.sortBy !== "custom" || input.favoriteFirst || inSearch) sorted.sort(sortFn);

  const folderRouteId = input.route.page === "library" && input.route.mode === "folder" ? input.route.folderId : undefined;
  const subfolders =
    folderRouteId !== undefined && !inSearch && input.showSubfolders !== false
      ? activeFolders.filter((f) => folderRouteId === f.parentId).sort((a, b) => a.sortOrder - b.sortOrder)
      : [];

  let activeFilterCount = 0;
  if (typeGroup !== "all") activeFilterCount++;
  if (status !== "all") activeFilterCount++;
  activeFilterCount += tags.length;

  return { items: sorted, subfolders, commandMatchIds: input.commandMatchIds, activeFilterCount };
}

function pathLabelForFolder(folders: Folder[], id: string | null): string {
  if (!id) return "根级目录";
  const chain = getFolderPath(folders, id);
  if (chain.length === 0) return "原目录（已不存在）";
  return chain.map((f) => f.name).join(" / ");
}

export function selectTrashGroups(folders: Folder[], items: ItemSummary[]): TrashGroup[] {
  const deletedFolders = folders.filter((f) => f.deletedAt !== null);
  const deletedItems = items.filter((i) => i.deletedAt !== null);
  const groups = new Map<string, { folders: Folder[]; items: ItemSummary[] }>();

  for (const f of deletedFolders) {
    const key = f.deletionBatchId || f.id;
    const g = groups.get(key) ?? { folders: [], items: [] };
    g.folders.push(f);
    groups.set(key, g);
  }
  for (const i of deletedItems) {
    const key = i.deletionBatchId || i.id;
    const g = groups.get(key) ?? { folders: [], items: [] };
    g.items.push(i);
    groups.set(key, g);
  }

  const folderById = new Map(folders.map((f) => [f.id, f]));
  const result: TrashGroup[] = [];

  for (const [batchId, group] of groups.entries()) {
    const folderIds = new Set(group.folders.map((f) => f.id));
    const rootFolder = group.folders.find((f) => {
      const orig = f.originalParentId !== undefined ? f.originalParentId : f.parentId;
      return !orig || !folderIds.has(orig);
    });
    group.folders.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
    group.items.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));

    const entries: TrashEntrySummary[] = [];
    for (const f of group.folders) {
      const origParent = f.originalParentId !== undefined ? f.originalParentId : f.parentId;
      entries.push({
        kind: "folder",
        id: f.id,
        name: f.name,
        pathLabel: f.originalPathSnapshot || pathLabelForFolder(folders, origParent),
        isFolder: true,
        childCount: 0,
      });
    }
    for (const i of group.items) {
      const origFolder = i.originalFolderId !== undefined ? i.originalFolderId : i.folderId;
      entries.push({
        kind: "item",
        id: i.id,
        name: i.name,
        pathLabel: i.originalFolderPathSnapshot || pathLabelForFolder(folders, origFolder),
        isFolder: false,
        childCount: 0,
      });
    }

    const originalLocation = rootFolder
      ? pathLabelForFolder(folders, rootFolder.originalParentId !== undefined ? rootFolder.originalParentId : rootFolder.parentId)
      : group.items[0]?.originalFolderPathSnapshot || pathLabelForFolder(folders, group.items[0]?.folderId ?? null);

    const clientKey = group.items[0]?.sourceClientKey ?? "manual";
    const deletedAt = Math.max(...group.folders.map((f) => f.deletedAt ?? 0), ...group.items.map((i) => i.deletedAt ?? 0));
    const childCount = rootFolder && group.folders.length === 1 ? entries.length - 1 : entries.length;

    result.push({
      batchId,
      primaryName: rootFolder ? rootFolder.name : group.items.length === 1 ? group.items[0].name : `${entries.length} 项记录`,
      deletedAt,
      originalLocation,
      sourceLabel: SOURCE_CLIENT_LABELS[clientKey],
      totalCount: entries.length,
      childItemCount: childCount,
      allIds: [...group.folders.map((f) => f.id), ...group.items.map((i) => i.id)],
      entries,
    });
  }

  result.sort((a, b) => b.deletedAt - a.deletedAt);
  void folderById;
  return result;
}
