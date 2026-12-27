import type { ItemDetail, ItemKind, ItemSubtype, RunMode, ShellType, Folder } from "../types/domain";
import type { ExportDataFile, ImportPreviewSummary } from "../types/gateway";
import { defaultColorForSubtype, defaultIconForSubtype } from "../utils/defaults";
import { inferSubtypeFromPath } from "../utils/path";
import { MASKED_VALUE, maskEnvRecord } from "../utils/mask";
import { normalizePageUrl } from "../utils/page-url";

const VALID_KINDS: ItemKind[] = ["file", "command"];
const VALID_MODES: RunMode[] = ["in_app", "external_window"];
const VALID_SHELLS: ShellType[] = ["cmd", "powershell"];
const VALID_SUBTYPES: ItemSubtype[] = [
  "exe", "doc", "sheet", "presentation", "pdf", "image", "archive", "shortcut", "other",
  "script_cmd", "script_ps", "script_other", "command",
];

export function sanitizeText(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value.slice(0, 2000) : fallback;
}

export function sanitizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === "string" && v.trim().length > 0).map((v) => v.trim().slice(0, 24)).slice(0, 20);
}

export function sanitizePageUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  try {
    return normalizePageUrl(value);
  } catch {
    return "";
  }
}

export function sanitizeEnv(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (/^(token|mcptoken|access_token)$/i.test(k)) continue;
    if (typeof k === "string" && typeof v === "string" && k.trim()) env[k.trim()] = v.slice(0, 500);
  }
  return env;
}

export function buildExportData(folders: Folder[], details: ItemDetail[], includeEnv: boolean): ExportDataFile {
  const activeFolders = folders.filter((f) => f.deletedAt === null);
  const activeItems = details.filter((d) => d.deletedAt === null);
  return {
    app: "ai-artifact-workbench",
    version: 1,
    exportedAt: Date.now(),
    folders: activeFolders.map((f) => ({ ...f })),
    items: activeItems.map((d) => {
      const { env, ...rest } = d;
      return {
        ...rest,
        ...(includeEnv ? { env: maskEnvRecord(env) } : {}),
      };
    }),
  };
}

export interface NormalizedImport {
  folders: Folder[];
  details: ItemDetail[];
  skipped: number;
  totalFolders: number;
  totalItems: number;
}

export function normalizeImportPayload(parsed: unknown): NormalizedImport {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("导入文件格式不正确：文件内容不是有效的数据对象，请选择由工作台导出的文件。");
  }
  const root = parsed as Record<string, unknown>;
  if (Number(root.version) !== 1 || !Array.isArray(root.folders) || !Array.isArray(root.items)) {
    throw new Error("导入文件缺少有效的版本号、目录数组或产物数组，请确认未手工删改文件结构。");
  }

  const now = Date.now();
  const folders: Folder[] = [];
  let skipped = 0;
  for (const raw of root.folders as unknown[]) {
    if (!raw || typeof raw !== "object") {
      skipped++;
      continue;
    }
    const f = raw as Record<string, unknown>;
    const name = sanitizeText(f.name).trim();
    if (!name) {
      skipped++;
      continue;
    }
    folders.push({
      id: sanitizeText(f.id, `import-folder-${folders.length}`) || `import-folder-${folders.length}`,
      parentId: typeof f.parentId === "string" ? f.parentId : null,
      name,
      icon: sanitizeText(f.icon, "folder") || "folder",
      iconColor: sanitizeText(f.iconColor, "#0B7268") || "#0B7268",
      linkedPath: sanitizeText(f.linkedPath),
      sortOrder: typeof f.sortOrder === "number" ? f.sortOrder : folders.length + 1,
      createdAt: typeof f.createdAt === "number" ? f.createdAt : now,
      updatedAt: now,
      deletedAt: null,
      deletionBatchId: null,
    });
  }

  const details: ItemDetail[] = [];
  for (const raw of root.items as unknown[]) {
    if (!raw || typeof raw !== "object") {
      skipped++;
      continue;
    }
    const it = raw as Record<string, unknown>;
    const name = sanitizeText(it.name).trim();
    if (!name) {
      skipped++;
      continue;
    }
    const filePath = sanitizeText(it.filePath);
    const kind: ItemKind = VALID_KINDS.includes(it.kind as ItemKind) ? (it.kind as ItemKind) : (it.command ? "command" : "file");
    const guessed = filePath ? inferSubtypeFromPath(filePath) : kind === "command" ? "command" : "other";
    const subtype: ItemSubtype = VALID_SUBTYPES.includes(it.subtype as ItemSubtype) ? (it.subtype as ItemSubtype) : guessed;
    const color = sanitizeText(it.iconColor, defaultColorForSubtype(subtype));
    details.push({
      id: sanitizeText(it.id, `import-item-${details.length}`) || `import-item-${details.length}`,
      numericId: typeof it.numericId === "number" ? it.numericId : 90000 + details.length,
      folderId: typeof it.folderId === "string" ? it.folderId : null,
      name,
      kind,
      subtype,
      filePath,
      workDir: sanitizeText(it.workDir),
      description: sanitizeText(it.description).slice(0, 120),
      pageUrl: sanitizePageUrl(it.pageUrl),
      tags: sanitizeStringArray(it.tags),
      favorite: Boolean(it.favorite),
      autoLaunch: Boolean(it.autoLaunch),
      autoDelaySec: typeof it.autoDelaySec === "number" && it.autoDelaySec >= 0 && it.autoDelaySec <= 300 ? Math.round(it.autoDelaySec) : 0,
      runMode: VALID_MODES.includes(it.runMode as RunMode) ? (it.runMode as RunMode) : "in_app",
      icon: sanitizeText(it.icon, defaultIconForSubtype(subtype)) || defaultIconForSubtype(subtype),
      iconColor: color,
      exists: it.exists !== false,
      isRunning: false,
      source: "import",
      sourceClientKey: "import",
      lastLaunchedAt: typeof it.lastLaunchedAt === "number" ? it.lastLaunchedAt : null,
      launchCount: typeof it.launchCount === "number" ? it.launchCount : 0,
      createdAt: typeof it.createdAt === "number" ? it.createdAt : now,
      updatedAt: now,
      deletedAt: null,
      deletionBatchId: null,
      sortOrder: typeof it.sortOrder === "number" ? it.sortOrder : details.length + 1,
      command: sanitizeText(it.command),
      shell: VALID_SHELLS.includes(it.shell as ShellType) ? (it.shell as ShellType) : "cmd",
      env: sanitizeEnv(it.env),
      launchArguments: sanitizeText(it.launchArguments),
      allowConcurrent: Boolean(it.allowConcurrent),
      keepWindowOpen: Boolean(it.keepWindowOpen),
    });
  }

  return {
    folders,
    details,
    skipped,
    totalFolders: (root.folders as unknown[]).length,
    totalItems: (root.items as unknown[]).length,
  };
}

export function computeImportPreview(current: NormalizedImport, incoming: NormalizedImport): ImportPreviewSummary {
  const currentFolderIds = new Set(current.folders.map((f) => f.id));
  const folderNames = new Set(current.folders.map((f) => `${f.parentId ?? ""}::${f.name.toLowerCase()}`));
  let addFolders = 0;
  for (const f of incoming.folders) {
    if (!currentFolderIds.has(f.id) && !folderNames.has(`${f.parentId ?? ""}::${f.name.toLowerCase()}`)) addFolders++;
  }

  let addItems = 0;
  let updateItems = 0;
  for (const item of incoming.details) {
    const matched = current.details.some((c) =>
      c.id === item.id ||
      (item.kind === "file" && item.filePath && c.kind === "file" && c.filePath.toLowerCase() === item.filePath.toLowerCase()),
    );
    if (matched) updateItems++;
    else addItems++;
  }

  return {
    addFolders,
    addItems,
    updateItems,
    skipped: incoming.skipped,
    totalFolders: incoming.totalFolders,
    totalItems: incoming.totalItems,
  };
}

export function mergeSensitiveEnv(previous: Record<string, string>, incoming: Record<string, string>): Record<string, string> {
  const merged = { ...previous };
  for (const [k, v] of Object.entries(incoming)) {
    if (v === MASKED_VALUE && previous[k] !== undefined) continue;
    merged[k] = v;
  }
  return merged;
}
