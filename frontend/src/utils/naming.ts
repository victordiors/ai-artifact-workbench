import { translate } from "../i18n";
import type { ItemSubtype } from "../types/domain";
import { getBaseName, getParentPath, stripExtension } from "./path";

const GENERIC_PARENT_NAMES = new Set([
  "desktop",
  "桌面",
  "downloads",
  "下载",
  "documents",
  "文档",
  "pictures",
  "图片",
  "music",
  "音乐",
  "videos",
  "视频",
  "onedrive",
  "users",
  "用户",
]);

const READABLE_TYPE_NAMES: Record<ItemSubtype, string> = {
  exe: "程序",
  doc: "文字文档",
  sheet: "表格文档",
  presentation: "演示文稿",
  pdf: "PDF 文档",
  image: "图片",
  archive: "压缩包",
  shortcut: "快捷方式",
  other: "文件",
  script_cmd: "脚本",
  script_ps: "脚本",
  script_other: "脚本",
  command: "命令",
};

/**
 * 判断名称是否像机器生成的编号：哈希、UUID、纯时间戳、长数字或长随机串。
 * 这类名称直接作为标题会严重影响可读性。
 */
export function isMachineLikeName(input: string): boolean {
  const base = stripExtension(input.trim()).trim();
  if (!base) return false;
  if (/^[a-f0-9]{16,}(?:[_-]\d+)?$/i.test(base)) return true;
  if (/^\d{10,}$/.test(base)) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(base)) return true;
  if (/^(?:img|dsc|pxl|photo|image|screenshot|微信图片|屏幕截图)[_-]?\d{8,}$/i.test(base)) return true;
  if (base.length >= 18 && /^[A-Za-z0-9]+$/.test(base) && /[A-Za-z]/.test(base) && /\d/.test(base)) return true;
  return false;
}

function isGenericParent(parent: string): boolean {
  const key = parent.trim().toLowerCase();
  if (!key || /^[a-z]:$/.test(key)) return true;
  return GENERIC_PARENT_NAMES.has(key);
}

/** 为文件生成可读的默认名称：优先“所在文件夹 · 类型”，通用目录则用“类型 · 日期”。 */
export function suggestReadableName(filePath: string, subtype: ItemSubtype, now = new Date()): string {
  const typeName = translate(READABLE_TYPE_NAMES[subtype] ?? "文件");
  const parent = getBaseName(getParentPath(filePath)).trim();
  if (parent && !isGenericParent(parent)) {
    return `${parent} · ${typeName}`;
  }
  return `${typeName} · ${translate(`${now.getMonth() + 1}月${now.getDate()}日`)}`;
}

/**
 * 为文件生成默认登记名称：文件名本身可读时沿用文件名（去掉后缀），
 * 只有文件名像机器生成的编号时才改用“父目录 · 类型”或“类型 · 日期”。
 */
export function defaultItemNameForPath(filePath: string, subtype: ItemSubtype, now = new Date()): string {
  const base = stripExtension(getBaseName(filePath.trim())).trim();
  if (base && !isMachineLikeName(base)) return base;
  return suggestReadableName(filePath, subtype, now);
}

/** 在同一批导入里避免建议名称重复，重复时追加（2）（3）。 */
export function makeUniqueName(name: string, existing: Iterable<string>): string {
  const taken = new Set(Array.from(existing, (item) => item.trim().toLowerCase()));
  const base = name.trim();
  if (!taken.has(base.toLowerCase())) return base;
  for (let i = 2; i < 1000; i += 1) {
    const candidate = `${base}（${i}）`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `${base}（副本）`;
}
