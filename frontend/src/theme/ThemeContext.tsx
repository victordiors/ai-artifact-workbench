import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import { THEME_LABELS } from "../utils/labels";
import type { ThemeName } from "../types/domain";
import { useWorkbenchStore } from "../state/store";

interface ThemeContextValue {
  theme: ThemeName;
  setTheme: (theme: ThemeName) => void;
  themeOptions: Array<{ value: ThemeName; label: string }>;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const theme = useWorkbenchStore((s) => s.theme);
  const setThemeAction = useWorkbenchStore((s) => s.setTheme);
  const reducedTransparency = useWorkbenchStore((s) => s.reducedTransparency);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme === "yemu" ? "dark" : "light";
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.reducedTransparency = reducedTransparency ? "true" : "false";
  }, [reducedTransparency]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      setTheme: setThemeAction,
      themeOptions: (Object.keys(THEME_LABELS) as ThemeName[]).map((value) => ({
        value,
        label: THEME_LABELS[value],
      })),
    }),
    [theme, setThemeAction],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("主题上下文尚未初始化");
  return ctx;
}
