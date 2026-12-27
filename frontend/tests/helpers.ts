import { expect, type Page } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const REVIEW_DIR = path.join(os.tmpdir(), "ai-artifact-workbench-review");
fs.mkdirSync(REVIEW_DIR, { recursive: true });

export function shotPath(name: string): string {
  return path.join(REVIEW_DIR, name.endsWith(".png") ? name : `${name}.png`);
}

export async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: shotPath(name), fullPage: false });
}

export interface RuntimeWatch {
  consoleIssues: string[];
  externalRequests: string[];
}

export function attachWatchers(page: Page): RuntimeWatch {
  const watch: RuntimeWatch = { consoleIssues: [], externalRequests: [] };
  page.on("pageerror", (err) => watch.consoleIssues.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    const type = msg.type();
    if (type === "error" || type === "warning") {
      const text = msg.text();
      if (text.includes("favicon")) return;
      watch.consoleIssues.push(`${type}: ${text}`);
    }
  });
  page.on("request", (req) => {
    const u = req.url();
    if (!u.startsWith("http://127.0.0.1:9250") && !u.startsWith("data:") && !u.startsWith("blob:")) {
      watch.externalRequests.push(u);
    }
  });
  return watch;
}

export async function openApp(page: Page, options?: { language?: "zh" | "en" | "default" }): Promise<void> {
  const language = options?.language ?? "zh";
  if (language !== "default") {
    await page.addInitScript((lang) => {
      try {
        const key = "workbench.prefs.v1";
        const raw = window.localStorage.getItem(key);
        let parsed: Record<string, unknown> = {};
        if (raw) {
          try {
            const candidate = JSON.parse(raw) as Record<string, unknown>;
            if (candidate.version === 1) parsed = candidate;
          } catch {
            parsed = {};
          }
        }
        window.localStorage.setItem(
          key,
          JSON.stringify({
            version: 1,
            theme: "qingmo",
            viewMode: "grid",
            sidebarCollapsed: false,
            sortBy: "custom",
            sortDir: "asc",
            showSubfolders: true,
            favoriteFirst: false,
            reducedTransparency: false,
            ...parsed,
            language: lang,
          }),
        );
      } catch {
        // 忽略受限环境下的本地存储异常
      }
    }, language);
  }
  await page.goto("http://127.0.0.1:9250/");
  await page.waitForSelector('[data-testid="item-card"]', { timeout: 20_000 });
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await expect(page.locator('[data-mcp-capsule]')).toBeVisible();
}

export async function checkStrictChinese(page: Page, label = ""): Promise<void> {
  const violations = await page.evaluate(() => {
    const pattern = /PowerShell|CMD|MCP|AI|PDF|Trae|Codex/g;
    const out: string[] = [];
    const isSkipped = (start: Node | null): boolean => {
      let cur: Node | null = start;
      while (cur) {
        if (cur.nodeType === 1) {
          const el = cur as Element;
          const tag = el.tagName;
          if (tag === "SCRIPT" || tag === "STYLE") return true;
          if (el.getAttribute("data-raw-text") === "true") return true;
        }
        cur = cur.parentNode;
      }
      return false;
    };

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    let node: Node | null;
    while ((node = walker.nextNode())) {
      const text = node.nodeValue ?? "";
      if (!text.trim()) continue;
      if (isSkipped(node.parentNode)) continue;
      if (/[A-Za-z]/.test(text.replace(pattern, ""))) out.push(`文本: ${text.trim().slice(0, 70)}`);
    }

    const attrs = ["aria-label", "title", "placeholder"];
    for (const el of Array.from(document.querySelectorAll("body *"))) {
      if (isSkipped(el)) continue;
      if (el.closest("[inert]")) continue;
      if (el.closest('[aria-hidden="true"]')) continue;
      for (const a of attrs) {
        const v = el.getAttribute(a);
        if (!v) continue;
        if (/[A-Za-z]/.test(v.replace(pattern, ""))) out.push(`属性${a}: ${v.slice(0, 70)}`);
      }
    }
    return out;
  });
  expect(violations, `${label} 出现非白名单英文内容`).toEqual([]);
}
