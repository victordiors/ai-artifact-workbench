import type { Folder } from "../types/domain";

export function getActiveFolders(folders: Folder[]): Folder[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  return folders.filter((f) => {
    if (f.deletedAt !== null) return false;
    let parentId = f.parentId;
    const seen = new Set<string>([f.id]);
    while (parentId) {
      if (seen.has(parentId)) return false;
      seen.add(parentId);
      const parent = byId.get(parentId);
      if (!parent || parent.deletedAt !== null) return false;
      parentId = parent.parentId;
    }
    return true;
  });
}

export function collectDescendantIds(folders: Folder[], id: string): string[] {
  const result: string[] = [];
  const queue = [id];
  const seen = new Set<string>([id]);
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const child of folders) {
      if (child.parentId === current && !seen.has(child.id)) {
        seen.add(child.id);
        result.push(child.id);
        queue.push(child.id);
      }
    }
  }
  return result;
}

export function canMoveFolder(folders: Folder[], id: string, newParentId: string | null): boolean {
  if (!newParentId) return id !== null;
  if (id === newParentId) return false;
  return !collectDescendantIds(folders, id).includes(newParentId);
}

export function getFolderPath(folders: Folder[], id: string | null): Folder[] {
  if (!id) return [];
  const byId = new Map(folders.map((f) => [f.id, f]));
  const chain: Folder[] = [];
  const seen = new Set<string>();
  let current = byId.get(id);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    chain.unshift(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return chain;
}
