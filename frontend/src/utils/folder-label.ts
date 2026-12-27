import type { Folder } from "../types/domain";
import { translate } from "../i18n";
import { getFolderPath } from "./folder-tree";

export function getFolderChainLabel(folders: Folder[], folderId: string | null, fallback = "根级目录"): string {
  if (!folderId) return translate(fallback);
  const chain = getFolderPath(folders, folderId).filter((f) => f.deletedAt === null);
  if (chain.length === 0) return translate(fallback);
  return chain.map((f) => f.name).join(" / ");
}
