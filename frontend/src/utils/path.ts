import type { ItemSubtype } from "../types/domain";

export function normalizeWindowsPath(input: string): string {
  const trimmed = input.trim().replace(/\//g, "\\");
  if (!trimmed) return "";
  const isUnc = trimmed.startsWith("\\\\");
  let body = isUnc ? trimmed.slice(2) : trimmed;
  body = body.replace(/\\+/g, "\\");
  let result = isUnc ? `\\\\${body}` : body;
  const rootLike = /^[A-Za-z]:\\$/.test(result) || /^\\\\[^\\]+\\[^\\]+$/.test(result);
  if (!rootLike) result = result.replace(/\\+$/, "");
  return result;
}

export function pathKey(input: string): string {
  return normalizeWindowsPath(input).toLowerCase();
}

export function getBaseName(input: string): string {
  const normalized = normalizeWindowsPath(input);
  if (!normalized) return "";
  const idx = normalized.lastIndexOf("\\");
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

export function stripExtension(name: string): string {
  const idx = name.lastIndexOf(".");
  if (idx <= 0) return name;
  return name.slice(0, idx);
}

export function getParentPath(input: string): string {
  const normalized = normalizeWindowsPath(input);
  if (/^[A-Za-z]:\\$/.test(normalized)) return normalized;
  const idx = normalized.lastIndexOf("\\");
  if (idx < 0) return "";
  if (idx === 2 && /^[A-Za-z]:/.test(normalized)) return normalized.slice(0, 3);
  return normalized.slice(0, idx);
}

export function joinWindowsPath(dir: string, relative: string): string {
  const d = normalizeWindowsPath(dir);
  const r = relative.replace(/\//g, "\\").replace(/^\\+/, "");
  if (!d) return r;
  return normalizeWindowsPath(`${d}\\${r}`);
}

export function inferSubtypeFromPath(input: string): ItemSubtype {
  const name = getBaseName(input).toLowerCase();
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".")) : "";
  switch (ext) {
    case ".exe":
    case ".msi":
      return "exe";
    case ".doc":
    case ".docx":
    case ".txt":
    case ".md":
      return "doc";
    case ".xls":
    case ".xlsx":
    case ".csv":
      return "sheet";
    case ".ppt":
    case ".pptx":
      return "presentation";
    case ".pdf":
      return "pdf";
    case ".png":
    case ".jpg":
    case ".jpeg":
    case ".webp":
    case ".gif":
    case ".bmp":
    case ".svg":
      return "image";
    case ".zip":
    case ".7z":
    case ".rar":
      return "archive";
    case ".lnk":
    case ".url":
      return "shortcut";
    case ".ps1":
      return "script_ps";
    case ".cmd":
    case ".bat":
      return "script_cmd";
    case ".py":
    case ".js":
    case ".vbs":
    case ".ts":
    case ".mjs":
      return "script_other";
    default:
      return "other";
  }
}
