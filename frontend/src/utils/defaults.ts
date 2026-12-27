import type { ItemSubtype, RunProfile } from "../types/domain";

export function defaultIconForSubtype(subtype: ItemSubtype): string {
  switch (subtype) {
    case "exe":
      return "app-window";
    case "doc":
      return "file-text";
    case "sheet":
      return "file-sheet";
    case "presentation":
      return "monitor";
    case "pdf":
      return "book-open";
    case "image":
      return "image";
    case "archive":
      return "file-archive";
    case "shortcut":
      return "link";
    case "script_cmd":
    case "script_ps":
    case "script_other":
      return "file-code";
    case "command":
      return "terminal";
    default:
      return "package";
  }
}

export function defaultColorForSubtype(subtype: ItemSubtype): string {
  switch (subtype) {
    case "exe":
      return "#0F8A7E";
    case "doc":
      return "#2563EB";
    case "sheet":
      return "#15803D";
    case "presentation":
      return "#D97706";
    case "pdf":
      return "#DC2626";
    case "image":
      return "#C2410C";
    case "archive":
      return "#7C5B45";
    case "shortcut":
      return "#4F46E5";
    case "script_cmd":
      return "#475569";
    case "script_ps":
      return "#0E7490";
    case "script_other":
      return "#B45309";
    case "command":
      return "#0B7268";
    default:
      return "#64748B";
  }
}

export function defaultProfileForInput(kind: string, subtype: ItemSubtype, name: string): RunProfile {
  if (kind === "file") return "quick-success";
  if (/服务|预览|常驻|消费|面板/.test(name) && subtype === "command") return "long-service";
  return "quick-success";
}
