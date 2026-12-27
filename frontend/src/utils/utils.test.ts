import { describe, expect, it } from "vitest";
import type { Folder } from "../types/domain";
import { getBaseName, inferSubtypeFromPath, normalizeWindowsPath, pathKey, stripExtension } from "./path";
import { canMoveFolder, collectDescendantIds, getFolderPath } from "./folder-tree";
import { isSensitiveKey, maskEnvRecord, maskValue } from "./mask";
import { parseAnsi } from "./ansi";
import { formatDate, formatDuration, formatTime } from "./format";
import { loadPreferences, savePreferences } from "../state/preferences";
import { normalizePageUrl } from "./page-url";
import { installZoomGuards } from "./zoom-guard";

function folder(id: string, parentId: string | null, name = id): Folder {
  const now = 1700000000000;
  return {
    id,
    parentId,
    name,
    icon: "folder",
    iconColor: "#0B7268",
    linkedPath: "",
    sortOrder: 1,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    deletionBatchId: null,
  };
}

describe("路径纯函数", () => {
  it("规范化分隔符并生成不区分大小写的比较键", () => {
    expect(normalizeWindowsPath("D:/项目//工具/client.exe")).toBe("D:\\项目\\工具\\client.exe");
    expect(pathKey("D:\\项目\\工具\\")).toBe(pathKey("d:\\项目\\工具"));
    expect(pathKey("C:\\")).toBe("c:\\");
  });

  it("提取文件名、去扩展名并推断中文子类型", () => {
    expect(getBaseName("D:\\工具\\日报.ps1")).toBe("日报.ps1");
    expect(stripExtension("日报.ps1")).toBe("日报");
    expect(stripExtension(".gitignore")).toBe(".gitignore");
    expect(inferSubtypeFromPath("D:\\a\\x.xlsx")).toBe("sheet");
    expect(inferSubtypeFromPath("D:\\a\\x.ps1")).toBe("script_ps");
    expect(inferSubtypeFromPath("D:\\a\\x.bat")).toBe("script_cmd");
    expect(inferSubtypeFromPath("D:\\a\\x.pdf")).toBe("pdf");
    expect(inferSubtypeFromPath("D:\\a\\x.exe")).toBe("exe");
  });
});

describe("目录树防环", () => {
  const folders = [folder("a", null, "甲"), folder("b", "a", "乙"), folder("c", "b", "丙"), folder("d", null, "丁")];

  it("拒绝移动到自身或后代目录", () => {
    expect(canMoveFolder(folders, "a", "a")).toBe(false);
    expect(canMoveFolder(folders, "a", "c")).toBe(false);
    expect(canMoveFolder(folders, "b", "d")).toBe(true);
  });

  it("收集后代并返回根到当前的路径", () => {
    expect(collectDescendantIds(folders, "a").sort()).toEqual(["b", "c"]);
    expect(getFolderPath(folders, "c").map((f) => f.name)).toEqual(["甲", "乙", "丙"]);
  });
});

describe("环境变量脱敏", () => {
  it("识别敏感键并遮蔽非空值", () => {
    expect(isSensitiveKey("API_TOKEN")).toBe(true);
    expect(isSensitiveKey("DB_PASSWORD")).toBe(true);
    expect(isSensitiveKey("AUTH_KEY")).toBe(true);
    expect(isSensitiveKey("CLIENT_SECRET")).toBe(true);
    expect(isSensitiveKey("PORT")).toBe(false);
    expect(maskValue("API_TOKEN", "secret-value")).toBe("••••••");
    expect(maskValue("API_TOKEN", "")).toBe("");
    expect(maskValue("PORT", "5173")).toBe("5173");
    expect(maskEnvRecord({ API_TOKEN: "abc", PORT: "8080" })).toEqual({ API_TOKEN: "••••••", PORT: "8080" });
  });
});

describe("终端输出安全解析", () => {
  it("映射颜色码、剥离控制序列并保留 HTML 样文本为纯文本", () => {
    const segments = parseAnsi("\u001b[32m就绪\u001b[0m <img src=x onerror=alert(1)> \u001b]8;;https://evil.example\u0007链接\u001b]8;;\u0007");
    expect(segments.some((s) => s.text.includes("就绪") && s.color)).toBe(true);
    const joined = segments.map((s) => s.text).join("");
    expect(joined).toContain("<img src=x onerror=alert(1)>");
    expect(joined).toContain("链接");
    expect(joined).not.toContain("https://evil.example");
    expect(joined).not.toContain("\u001b");
    expect(joined).not.toContain("\u0007");
  });
});

describe("页面地址规范化", () => {
  it("空值保持为空，自动补全协议并拒绝非法地址", () => {
    expect(normalizePageUrl("")).toBe("");
    expect(normalizePageUrl("   ")).toBe("");
    expect(normalizePageUrl(" 127.0.0.1:5173 ")).toBe("http://127.0.0.1:5173");
    expect(normalizePageUrl("HTTPS://Example.com/App?tab=1")).toBe("https://Example.com/App?tab=1");
    expect(() => normalizePageUrl("ftp://example.com/a")).toThrow("仅支持普通网页链接");
    expect(() => normalizePageUrl("http://exa mple.com")).toThrow("页面地址格式不正确");
    expect(() => normalizePageUrl(`http://a.com/${"x".repeat(2048)}`)).toThrow("2048");
  });
});

describe("页面缩放禁用", () => {
  it("拦截 Ctrl 滚轮、Ctrl 加减/0 与手势缩放，普通滚轮不受影响", () => {
    const dispose = installZoomGuards(document);
    try {
      const zoomWheel = new WheelEvent("wheel", { ctrlKey: true, cancelable: true, deltaY: -100 });
      document.dispatchEvent(zoomWheel);
      expect(zoomWheel.defaultPrevented).toBe(true);

      const altWheel = new WheelEvent("wheel", { altKey: true, cancelable: true, deltaY: 100 });
      document.dispatchEvent(altWheel);
      expect(altWheel.defaultPrevented).toBe(true);

      const normalWheel = new WheelEvent("wheel", { cancelable: true, deltaY: 100 });
      document.dispatchEvent(normalWheel);
      expect(normalWheel.defaultPrevented).toBe(false);

      const zoomKey = new KeyboardEvent("keydown", { key: "=", code: "Equal", ctrlKey: true, cancelable: true });
      document.dispatchEvent(zoomKey);
      expect(zoomKey.defaultPrevented).toBe(true);

      const resetKey = new KeyboardEvent("keydown", { key: "0", code: "Digit0", ctrlKey: true, cancelable: true });
      document.dispatchEvent(resetKey);
      expect(resetKey.defaultPrevented).toBe(true);

      const plainKey = new KeyboardEvent("keydown", { key: "=", code: "Equal", cancelable: true });
      document.dispatchEvent(plainKey);
      expect(plainKey.defaultPrevented).toBe(false);

      const gesture = new Event("gesturestart", { cancelable: true });
      document.dispatchEvent(gesture);
      expect(gesture.defaultPrevented).toBe(true);
    } finally {
      dispose();
    }
    const afterDispose = new WheelEvent("wheel", { ctrlKey: true, cancelable: true, deltaY: -100 });
    document.dispatchEvent(afterDispose);
    expect(afterDispose.defaultPrevented).toBe(false);
  });
});

describe("格式化与外观偏好", () => {
  it("时间与时长使用中文单位", () => {
    const text = formatTime(Date.now()) + formatDuration(125000) + formatDuration(65000);
    const withoutAllowed = text.replace(/PowerShell|CMD|MCP|AI/g, "");
    expect(withoutAllowed).not.toMatch(/[A-Za-z]/);
  });

  it("加入日期按年月日补零输出", () => {
    const ts = new Date(2026, 0, 5, 9, 8).getTime();
    expect(formatDate(ts)).toBe("2026-01-05");
  });

  it("本地存储只保留带版本白名单字段", () => {
    window.localStorage.clear();
    savePreferences({ theme: "yemu", viewMode: "list" });
    window.localStorage.setItem(
      "workbench.prefs.v1",
      JSON.stringify({ ...loadPreferences(), command: "secret", token: "abc", version: 1 }),
    );
    savePreferences({ sortBy: "name" });
    const raw = window.localStorage.getItem("workbench.prefs.v1")!;
    expect(raw).not.toContain("secret");
    expect(loadPreferences().theme).toBe("yemu");
    expect(loadPreferences().viewMode).toBe("list");
    expect(JSON.parse(window.localStorage.getItem("workbench.prefs.v1")!)).not.toHaveProperty("command");
  });
});
