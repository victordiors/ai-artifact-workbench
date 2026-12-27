import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

type Rgb = [number, number, number];

function parseColor(value: string): { rgb: Rgb; alpha: number } {
  const v = value.trim();
  if (v.startsWith("#")) {
    const hex = v.slice(1);
    return {
      rgb: [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)],
      alpha: 1,
    };
  }
  const m = v.match(/rgba?\(([^)]+)\)/);
  if (!m) throw new Error(`无法解析颜色 ${value}`);
  const parts = m[1].split(/[,\s/]+/).filter(Boolean).map(Number);
  return { rgb: [parts[0], parts[1], parts[2]], alpha: parts[3] ?? 1 };
}

function composite(fg: { rgb: Rgb; alpha: number }, bg: Rgb): Rgb {
  const a = fg.alpha;
  return [0, 1, 2].map((i) => fg.rgb[i] * a + bg[i] * (1 - a)) as Rgb;
}

function luminance(rgb: Rgb): number {
  const c = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

function contrast(fg: string, bg: string, bgBase?: string): number {
  const bgParsed = parseColor(bg);
  const bgRgb = bgParsed.alpha < 1 ? composite(bgParsed, parseColor(bgBase!).rgb) : bgParsed.rgb;
  const fgParsed = parseColor(fg);
  const fgRgb = fgParsed.alpha < 1 ? composite(fgParsed, bgRgb) : fgParsed.rgb;
  const l1 = luminance(fgRgb);
  const l2 = luminance(bgRgb);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const css = readFileSync(resolve(process.cwd(), "src/theme/tokens.css"), "utf8");

function themeVars(theme: string): Record<string, string> {
  const re = new RegExp(`\\[data-theme="${theme}"\\]\\s*\\{([^}]+)\\}`);
  const match = css.match(re);
  if (!match) throw new Error(`缺少主题 ${theme}`);
  const vars: Record<string, string> = {};
  for (const line of match[1].split(";")) {
    const idx = line.indexOf(":");
    if (idx > 0 && line.trim().startsWith("--")) {
      vars[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
  }
  return vars;
}

describe.each(["qingmo", "wulan", "yemu"])("主题令牌对比度：%s", (theme) => {
  it("正文、次文字、强调、警告、危险、侧栏与终端均达到 AA 4.5", () => {
    const v = themeVars(theme);
    const pairs: Array<[string, string, string?]> = [
      ["--text-primary", "--bg-canvas"],
      ["--text-primary", "--bg-elevated"],
      ["--text-secondary", "--bg-canvas"],
      ["--text-secondary", "--bg-elevated"],
      ["--accent-text", "--bg-elevated"],
      ["--accent-text", "--accent-soft", "--bg-elevated"],
      ["--on-accent-solid", "--accent-solid"],
      ["--on-accent-solid", "--accent-solid-hover"],
      ["--warning-text", "--warning-surface", "--bg-elevated"],
      ["--warning-text", "--bg-canvas"],
      ["--danger-text", "--bg-elevated"],
      ["--danger-text", "--danger-surface", "--bg-elevated"],
      ["--sidebar-muted", "--bg-sidebar"],
      ["--sidebar-text", "--bg-sidebar"],
      ["--terminal-text", "--terminal-bg"],
    ];
    for (const [fg, bg, base] of pairs) {
      const ratio = contrast(v[fg], v[bg], base ? v[base] : undefined);
      expect(ratio, `${theme} ${fg} on ${bg} 对比度为 ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast("#FFFFFF", v["--danger-solid"])).toBeGreaterThanOrEqual(4.5);
  });
});
