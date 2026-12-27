import type { ItemKind, ItemSubtype, TypeGroupFilter } from "../types/domain";
import { getBaseName, inferSubtypeFromPath } from "./path";

export interface TypeCapabilities {
  /** 用于筛选与文案分组的类型组。 */
  group: Exclude<TypeGroupFilter, "all">;
  /** 是否有文件路径（浏览/拖入/打开所在目录/复制路径）。 */
  filePath: boolean;
  /** 是否有完整命令内容与终端类型单选。 */
  command: boolean;
  /** 是否显示终端类型单选（仅启动命令）。 */
  shell: boolean;
  /** 是否有工作目录。 */
  workDir: boolean;
  /** 是否可运行，拥有运行方式/并发/自动运行/延迟/环境变量/运行历史。 */
  runSettings: boolean;
  /** 是否显示启动参数（命令默认不显示，历史值可保留）。 */
  launchArgs: boolean;
  /** 是否支持页面地址。 */
  pageUrl: boolean;
  /** 是否显示运行历史入口。 */
  runHistory: boolean;
  /** 是否显示“从程序提取图标”。 */
  extractProgramIcon: boolean;
  /** 是否允许上传图片作为图标。 */
  uploadImageIcon: boolean;
}

const OPEN_ONLY: Omit<TypeCapabilities, "group"> = {
  filePath: true,
  command: false,
  shell: false,
  workDir: false,
  runSettings: false,
  launchArgs: false,
  pageUrl: false,
  runHistory: false,
  extractProgramIcon: false,
  uploadImageIcon: true,
};

const RUNNABLE_FILE: Omit<TypeCapabilities, "group"> = {
  filePath: true,
  command: false,
  shell: false,
  workDir: true,
  runSettings: true,
  launchArgs: true,
  pageUrl: true,
  runHistory: true,
  extractProgramIcon: false,
  uploadImageIcon: true,
};

export function getFileExtension(filePath: string): string {
  const base = getBaseName(filePath).toLowerCase();
  const idx = base.lastIndexOf(".");
  return idx > 0 ? base.slice(idx) : "";
}

/**
 * 按“产物类型 + 后缀”给出界面能力表。所有表单、抽屉、菜单与筛选都以此为准，
 * 避免图片/文档出现运行设置，或启动命令出现文件字段。
 */
export function getTypeCapabilities(kind: ItemKind, subtype: ItemSubtype, filePath = ""): TypeCapabilities {
  if (kind === "command") {
    return {
      group: "commands",
      filePath: false,
      command: true,
      shell: true,
      workDir: true,
      runSettings: true,
      launchArgs: false,
      pageUrl: true,
      runHistory: true,
      extractProgramIcon: false,
      uploadImageIcon: true,
    };
  }

  const effectiveSubtype: ItemSubtype = filePath.trim() ? inferSubtypeFromPath(filePath) : subtype;
  const ext = getFileExtension(filePath);

  // 安装包与网址快捷方式按普通文件处理：只打开，不提供自动运行与环境变量。
  if (ext === ".msi" || ext === ".url") {
    return { group: "programs", ...OPEN_ONLY };
  }

  switch (effectiveSubtype) {
    case "exe":
    case "shortcut":
      return { group: "programs", ...RUNNABLE_FILE, extractProgramIcon: true };
    case "script_cmd":
    case "script_ps":
    case "script_other":
      return { group: "scripts", ...RUNNABLE_FILE };
    case "image":
      return { group: "images", ...OPEN_ONLY };
    case "doc":
    case "sheet":
    case "presentation":
    case "pdf":
      return { group: "documents", ...OPEN_ONLY };
    case "archive":
    case "other":
    default:
      return { group: "archives", ...OPEN_ONLY };
  }
}

/** 是否属于可运行类型（运行/停止/自动运行/运行历史）。 */
export function isRunnableItem(item: { kind: ItemKind; subtype: ItemSubtype; filePath?: string }): boolean {
  return getTypeCapabilities(item.kind, item.subtype, item.filePath ?? "").runSettings;
}

/** 兼容旧调用：只按 kind/subtype 判断（无路径时无法识别 .msi/.url 特例）。 */
export function isRunnableType(kind: ItemKind, subtype: ItemSubtype): boolean {
  return getTypeCapabilities(kind, subtype, "").runSettings;
}

/** 判断文件是否位于脚本解释器的“自动决定终端类型”场景。 */
export function autoShellForSubtype(subtype: ItemSubtype): "cmd" | "powershell" {
  return subtype === "script_ps" ? "powershell" : "cmd";
}

/** 供筛选使用的类型组映射。 */
export function matchesTypeGroup(
  filter: TypeGroupFilter,
  item: { kind: ItemKind; subtype: ItemSubtype; filePath?: string },
): boolean {
  if (filter === "all") return true;
  return getTypeCapabilities(item.kind, item.subtype, item.filePath ?? "").group === filter;
}
