import { useSyncExternalStore } from "react";
import type { Language } from "../types/domain";
import { loadPreferences } from "../state/preferences";
import { EN_DICT } from "./en";
import { EN_PATTERNS } from "./en-patterns";

const APP_TITLES: Record<Language, string> = {
  en: "AI Artifact Workbench",
  zh: "AI 产物工作台",
};

let current: Language = loadPreferences().language;
const listeners = new Set<() => void>();
const dict = new Map<string, string>(Object.entries(EN_DICT));
const cache = new Map<string, string>();

function applyWindowLanguage(lang: Language) {
  if (typeof document !== "undefined") {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    document.title = APP_TITLES[lang];
  }
  // 桌面壳内同步原生窗口标题；浏览器预览没有 WebView2 桥接，直接跳过。
  const hasWailsWebview =
    typeof window !== "undefined" &&
    Boolean(
      (window as unknown as { chrome?: { webview?: { postMessage?: unknown } } }).chrome?.webview?.postMessage,
    );
  if (hasWailsWebview) {
    void import("@wailsio/runtime")
      .then((runtime) => runtime.Window?.Get?.("main")?.SetTitle?.(APP_TITLES[lang]))
      .catch(() => undefined);
  }
}

applyWindowLanguage(current);

export function getLanguage(): Language {
  return current;
}

export function setLanguage(lang: Language) {
  const next: Language = lang === "zh" ? "zh" : "en";
  applyWindowLanguage(next);
  if (current === next) return;
  current = next;
  cache.clear();
  listeners.forEach((listener) => listener());
}

export function subscribeLanguage(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLanguage(): Language {
  return useSyncExternalStore(subscribeLanguage, getLanguage, getLanguage);
}

function lookup(core: string): string | undefined {
  const direct = dict.get(core);
  if (direct !== undefined) return direct;
  for (const [pattern, replacement] of EN_PATTERNS) {
    const match = pattern.exec(core);
    if (!match) continue;
    if (typeof replacement === "function") return replacement(translate, ...match.slice(1));
    return core.replace(pattern, replacement);
  }
  return undefined;
}

/** 把界面中文文案翻译为当前语言；中文模式原样返回，英文模式查词典与动态规则。 */
export function translate(text: string): string {
  if (current === "zh" || !text) return text;
  if (!/[\u4e00-\u9fff]/.test(text)) return text;
  const cached = cache.get(text);
  if (cached !== undefined) return cached;
  let result = text;
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  if (match) {
    const [, lead, core, trail] = match;
    if (core) {
      const found = lookup(core);
      if (found !== undefined) result = `${lead}${found}${trail}`;
    }
  }
  cache.set(text, result);
  return result;
}
