import { describe, expect, it } from "vitest";
import { getTypeCapabilities, isRunnableItem, isRunnableType, matchesTypeGroup } from "./type-capabilities";

describe("类型能力表", () => {
  it("图片、文档、压缩包只保留文件位置与打开能力，不显示运行设置与历史", () => {
    const cases = [
      ["image", "D:\\图\\a.png"],
      ["doc", "D:\\文\\a.docx"],
      ["sheet", "D:\\表\\a.xlsx"],
      ["presentation", "D:\\演\\a.pptx"],
      ["pdf", "D:\\文\\a.pdf"],
      ["archive", "D:\\包\\a.zip"],
      ["other", "D:\\杂\\a.bin"],
    ] as const;
    for (const [subtype, filePath] of cases) {
      const caps = getTypeCapabilities("file", subtype, filePath);
      expect(caps.filePath).toBe(true);
      expect(caps.command).toBe(false);
      expect(caps.runSettings).toBe(false);
      expect(caps.runHistory).toBe(false);
      expect(caps.extractProgramIcon).toBe(false);
      expect(isRunnableItem({ kind: "file", subtype, filePath })).toBe(false);
    }
  });

  it("程序、快捷方式、脚本保留完整运行能力，仅程序与快捷方式可提取图标", () => {
    const exe = getTypeCapabilities("file", "exe", "D:\\工具\\a.exe");
    expect(exe).toMatchObject({
      group: "programs",
      filePath: true,
      runSettings: true,
      runHistory: true,
      extractProgramIcon: true,
      shell: false,
    });
    const lnk = getTypeCapabilities("file", "shortcut", "D:\\工具\\a.lnk");
    expect(lnk.runSettings).toBe(true);
    expect(lnk.extractProgramIcon).toBe(true);
    const ps = getTypeCapabilities("file", "script_ps", "D:\\脚本\\a.ps1");
    expect(ps).toMatchObject({
      group: "scripts",
      filePath: true,
      runSettings: true,
      extractProgramIcon: false,
      shell: false,
    });
    expect(isRunnableType("file", "script_cmd")).toBe(true);
    expect(isRunnableType("file", "image")).toBe(false);
  });

  it("安装包与网址快捷方式按普通文件只打开，不自动运行", () => {
    const msi = getTypeCapabilities("file", "exe", "D:\\安装\\setup.msi");
    expect(msi.runSettings).toBe(false);
    expect(msi.runHistory).toBe(false);
    expect(msi.extractProgramIcon).toBe(false);
    expect(msi.group).toBe("programs");
    expect(isRunnableItem({ kind: "file", subtype: "exe", filePath: "D:\\安装\\setup.msi" })).toBe(false);
    const url = getTypeCapabilities("file", "shortcut", "D:\\链接\\site.url");
    expect(url.runSettings).toBe(false);
    expect(url.extractProgramIcon).toBe(false);
  });

  it("启动命令没有文件路径但保留命令与运行能力，启动参数默认隐藏", () => {
    const cmd = getTypeCapabilities("command", "command", "");
    expect(cmd).toMatchObject({
      group: "commands",
      filePath: false,
      command: true,
      shell: true,
      workDir: true,
      runSettings: true,
      runHistory: true,
      launchArgs: false,
      extractProgramIcon: false,
    });
  });

  it("筛选分组覆盖图片、文档、压缩包、程序、脚本与命令", () => {
    expect(matchesTypeGroup("images", { kind: "file", subtype: "image", filePath: "D:\\a.png" })).toBe(true);
    expect(matchesTypeGroup("documents", { kind: "file", subtype: "pdf", filePath: "D:\\a.pdf" })).toBe(true);
    expect(matchesTypeGroup("documents", { kind: "file", subtype: "sheet", filePath: "D:\\a.xlsx" })).toBe(true);
    expect(matchesTypeGroup("archives", { kind: "file", subtype: "archive", filePath: "D:\\a.zip" })).toBe(true);
    expect(matchesTypeGroup("programs", { kind: "file", subtype: "exe", filePath: "D:\\a.exe" })).toBe(true);
    expect(matchesTypeGroup("programs", { kind: "file", subtype: "exe", filePath: "D:\\setup.msi" })).toBe(true);
    expect(matchesTypeGroup("scripts", { kind: "file", subtype: "script_cmd", filePath: "D:\\a.cmd" })).toBe(true);
    expect(matchesTypeGroup("commands", { kind: "command", subtype: "command" })).toBe(true);
    expect(matchesTypeGroup("all", { kind: "command", subtype: "command" })).toBe(true);
    expect(matchesTypeGroup("images", { kind: "command", subtype: "command" })).toBe(false);
  });
});
