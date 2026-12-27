import type { Language, SortBy, SortDir, ThemeName, ViewMode } from "../types/domain";

export interface StoredPreferences {
  version: 1;
  theme: ThemeName;
  viewMode: ViewMode;
  sidebarCollapsed: boolean;
  sortBy: SortBy;
  sortDir: SortDir;
  showSubfolders: boolean;
  favoriteFirst: boolean;
  reducedTransparency: boolean;
  language: Language;
}

const STORAGE_KEY = "workbench.prefs.v1";

const DEFAULTS: StoredPreferences = {
  version: 1,
  theme: "qingmo",
  viewMode: "grid",
  sidebarCollapsed: false,
  sortBy: "custom",
  sortDir: "asc",
  showSubfolders: true,
  favoriteFirst: false,
  reducedTransparency: false,
  language: "en",
};

const VALID_THEMES: ThemeName[] = ["qingmo", "wulan", "yemu"];
const VALID_VIEWS: ViewMode[] = ["grid", "list"];
const VALID_SORTS: SortBy[] = ["custom", "name", "type", "createdAt", "lastLaunched", "launchCount"];
const VALID_DIRS: SortDir[] = ["asc", "desc"];
const VALID_LANGUAGES: Language[] = ["en", "zh"];

export function loadPreferences(): StoredPreferences {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return { ...DEFAULTS };
    const p = parsed as Record<string, unknown>;
    if (p.version !== 1) return { ...DEFAULTS };
    return {
      version: 1,
      theme: VALID_THEMES.includes(p.theme as ThemeName) ? (p.theme as ThemeName) : DEFAULTS.theme,
      viewMode: VALID_VIEWS.includes(p.viewMode as ViewMode) ? (p.viewMode as ViewMode) : DEFAULTS.viewMode,
      sidebarCollapsed: typeof p.sidebarCollapsed === "boolean" ? p.sidebarCollapsed : DEFAULTS.sidebarCollapsed,
      sortBy: VALID_SORTS.includes(p.sortBy as SortBy) ? (p.sortBy as SortBy) : DEFAULTS.sortBy,
      sortDir: VALID_DIRS.includes(p.sortDir as SortDir) ? (p.sortDir as SortDir) : DEFAULTS.sortDir,
      showSubfolders: typeof p.showSubfolders === "boolean" ? p.showSubfolders : DEFAULTS.showSubfolders,
      favoriteFirst: typeof p.favoriteFirst === "boolean" ? p.favoriteFirst : DEFAULTS.favoriteFirst,
      reducedTransparency: typeof p.reducedTransparency === "boolean" ? p.reducedTransparency : DEFAULTS.reducedTransparency,
      language: VALID_LANGUAGES.includes(p.language as Language) ? (p.language as Language) : DEFAULTS.language,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function savePreferences(patch: Partial<Omit<StoredPreferences, "version">>): void {
  try {
    const next: StoredPreferences = { ...loadPreferences(), ...patch, version: 1 };
    const clean: StoredPreferences = {
      version: 1,
      theme: next.theme,
      viewMode: next.viewMode,
      sidebarCollapsed: next.sidebarCollapsed,
      sortBy: next.sortBy,
      sortDir: next.sortDir,
      showSubfolders: next.showSubfolders,
      favoriteFirst: next.favoriteFirst,
      reducedTransparency: next.reducedTransparency,
      language: next.language,
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // 隐私模式或存储受限时静默降级为内存偏好。
  }
}
