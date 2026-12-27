import type {
  ActivityAction,
  ItemSubtype,
  ItemSummary,
  RunMode,
  SourceClientKey,
  SourceKey,
  StatusFilter,
  ThemeName,
  TypeGroupFilter,
} from "../types/domain";
import { isRunnableItem } from "./type-capabilities";

export const SUBTYPE_LABELS: Record<ItemSubtype, string> = {
  exe: "可执行程序",
  doc: "文字文档",
  sheet: "表格文档",
  presentation: "演示文稿",
  pdf: "PDF 文档",
  image: "图片",
  archive: "压缩包",
  shortcut: "快捷方式",
  other: "其他文件",
  script_cmd: "脚本（CMD）",
  script_ps: "脚本（PowerShell）",
  script_other: "脚本",
  command: "启动命令",
};

export const SUBTYPE_OPTIONS = Object.entries(SUBTYPE_LABELS).map(([value, label]) => ({
  value: value as ItemSubtype,
  label,
}));

export const RUN_MODE_LABELS: Record<RunMode, string> = {
  in_app: "在工作台内运行",
  external_window: "在独立窗口运行",
};

export const SOURCE_LABELS: Record<SourceKey, string> = {
  manual: "手动",
  dragdrop: "拖入",
  import: "导入",
  mcp: "智能体",
};

export const SOURCE_CLIENT_LABELS: Record<SourceClientKey, string> = {
  manual: "我（手动操作）",
  dragdrop: "拖入登记",
  import: "数据导入",
  trae: "智能编辑器推送",
  codex: "代码助手推送",
  other_ai: "智能助手推送",
};

export const ACTOR_SHORT_LABELS: Record<SourceClientKey, string> = {
  manual: "我",
  dragdrop: "我",
  import: "我",
  trae: "智能编辑器",
  codex: "代码助手",
  other_ai: "智能助手",
};

export const ACTION_LABELS: Record<ActivityAction, string> = {
  push: "推送",
  edit: "修改",
  move: "移动",
  launch: "启动",
  stop: "停止",
  restore: "恢复",
  remove: "移除",
  import: "导入",
  backup: "备份",
  config: "配置变更",
  purge: "移除",
};

export const THEME_LABELS: Record<ThemeName, string> = {
  qingmo: "青墨",
  wulan: "雾蓝",
  yemu: "夜幕",
};

export const TYPE_GROUP_LABELS: Record<TypeGroupFilter, string> = {
  all: "全部",
  images: "图片",
  documents: "文档",
  archives: "压缩包与其他",
  programs: "程序与快捷方式",
  scripts: "脚本",
  commands: "启动命令",
};

export const TYPE_GROUP_KEYS: TypeGroupFilter[] = [
  "all",
  "images",
  "documents",
  "archives",
  "programs",
  "scripts",
  "commands",
];

export const STATUS_LABELS: Record<StatusFilter, string> = {
  all: "全部状态",
  running: "运行中",
  missing: "路径失效",
  favorite: "收藏",
  auto: "自动启动",
};

export const SORT_LABELS: Record<string, string> = {
  custom: "自定义顺序",
  name: "名称",
  type: "类型",
  createdAt: "加入日期",
  lastLaunched: "最近启动",
  launchCount: "启动次数",
};

export function getItemTypeLabel(item: Pick<ItemSummary, "kind" | "subtype">): string {
  if (item.kind === "command") return "启动命令";
  return SUBTYPE_LABELS[item.subtype] ?? "其他文件";
}

export function isScriptSubtype(subtype: ItemSubtype): boolean {
  return subtype === "script_cmd" || subtype === "script_ps" || subtype === "script_other";
}

export function isRunnableSummary(item: Pick<ItemSummary, "kind" | "subtype" | "filePath">): boolean {
  return isRunnableItem(item);
}
