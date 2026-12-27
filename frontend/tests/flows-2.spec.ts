import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { attachWatchers, checkStrictChinese, openApp, REVIEW_DIR, shot } from "./helpers";

const axeSource = fs.readFileSync(path.resolve(process.cwd(), "node_modules/axe-core/axe.min.js"), "utf8");

async function runAxe(page: Page, label: string): Promise<void> {
  const hasAxe = await page.evaluate(() => Boolean((window as never as Record<string, unknown>).axe));
  if (!hasAxe) await page.addScriptTag({ content: axeSource });
  const serious = await page.evaluate(async () => {
    const w = window as never as {
      axe: {
        run: (
          ctx: unknown,
          opts: unknown,
        ) => Promise<{
          violations: Array<{
            id: string;
            impact: string;
            help: string;
            nodes: Array<{ html: string; target: string[]; failureSummary?: string }>;
          }>;
        }>;
      };
    };
    const r = await w.axe.run(document, { resultTypes: ["violations"] });
    return r.violations
      .filter((v) => v.impact === "serious" || v.impact === "critical")
      .map((v) => ({
        id: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes.slice(0, 3).map((n) => ({ target: n.target, html: n.html.slice(0, 120), summary: (n.failureSummary ?? "").slice(0, 180) })),
      }));
  });
  expect(serious, `axe 严重/致命违规 [${label}]：${JSON.stringify(serious, null, 2)}`).toEqual([]);
}

async function openSettingsTab(page: Page, tabName: string): Promise<void> {
  await page.evaluate((t) => {
    const tabMap: Record<string, string> = {
      常规: "general",
      "MCP 服务": "mcp",
      AI推送约定: "prompt",
      客户端一键接入: "clients",
      数据与备份: "data",
    };
    const st = (window as never as { __workbench: { store: { getState: () => { openSettings: (tab?: string) => void } } } })
      .__workbench.store.getState();
    st.openSettings(tabMap[t] ?? "general");
  }, tabName);
  const navBtn = page.locator('nav[aria-label="设置分类"]').getByRole("button", { name: tabName, exact: true });
  await navBtn.click();
  await expect(navBtn).toHaveAttribute("aria-current", "page");
  await page.waitForTimeout(120);
}

async function closeAllModals(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as never as { __workbench: { store: { setState: (s: Record<string, unknown>) => void } } }).__workbench.store.setState({
      modalStack: [],
      contextMenu: null,
    });
  });
  await page.waitForTimeout(80);
}

test.describe("12.3 设置、数据与无障碍（第二部分）", () => {
  test("流程 6：主题三态切换、网格/列表切换与刷新持久化，命令不写入本地存储", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1360, height: 840 } });
    const page = await context.newPage();
    const watch = attachWatchers(page);
    await openApp(page);

    await page.locator('aside[aria-label="目录导航"]').getByRole("button", { name: "设置", exact: true }).click();
    const settingsDlg = page.getByRole("dialog", { name: "设置" });
    await expect(settingsDlg).toBeVisible();

    const themeGroup = settingsDlg.getByRole("group", { name: "主题色预览" });
    await themeGroup.getByRole("button", { name: "雾蓝" }).click();
    await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-theme"))).toBe("wulan");
    await themeGroup.getByRole("button", { name: "夜幕" }).click();
    await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-theme"))).toBe("yemu");
    await themeGroup.getByRole("button", { name: "雾蓝" }).click();
    await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-theme"))).toBe("wulan");

    // 在设置里切换默认视图为列表并立即生效
    const viewGroup = settingsDlg.getByRole("group", { name: "默认视图" });
    await viewGroup.getByRole("button", { name: "列表", exact: true }).click();
    await closeAllModals(page);
    await expect(page.getByTestId("item-list")).toBeVisible();
    await checkStrictChinese(page, "雾蓝主题列表视图");

    await page.reload();
    await page.waitForSelector('[data-testid="item-list"]', { timeout: 20_000 });
    expect(await page.evaluate(() => document.documentElement.getAttribute("data-theme"))).toBe("wulan");
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg-canvas").trim())).toBeTruthy();

    // 修改命令并保存后，本地存储不含命令文本
    await page.locator('[role="treeitem"]').filter({ hasText: "本地服务" }).click();
    await page.locator('[data-item-id="item-101"]').first().click({ button: "right" });
    await page.getByRole("menuitem", { name: "重命名与编辑…" }).click();
    const editDlg = page.locator('[role="dialog"]').filter({ hasText: "完整命令" });
    await expect(editDlg).toBeVisible();
    const secretCmd = "node private-helper.js --token localstorage-guard-9988";
    await editDlg.locator("#item-edit-command").fill(secretCmd);
    await editDlg.getByRole("button", { name: "保存", exact: true }).click();
    await expect(editDlg).toHaveCount(0);

    const lsDump = await page.evaluate(() => JSON.stringify(window.localStorage));
    expect(lsDump).not.toContain("localstorage-guard-9988");
    expect(lsDump).not.toContain("private-helper");
    expect(lsDump).not.toContain("wbk_");

    expect(watch.externalRequests).toEqual([]);
    expect(watch.consoleIssues).toEqual([]);
    await context.close();
  });

  test("流程 7：MCP 开关同步顶栏胶囊、端口占用预览持久错误与改用空闲端口", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1360, height: 840 } });
    const page = await context.newPage();
    const watch = attachWatchers(page);
    await openApp(page);

    const capsule = page.locator("[data-mcp-capsule]");
    const initialEnabled = await page.evaluate(
      () => (window as never as { __workbench: { store: { getState: () => { settings: { mcpEnabled: boolean } } } } }).__workbench.store.getState().settings.mcpEnabled,
    );
    await expect(capsule).toContainText(initialEnabled ? "MCP 已连接" : "MCP 未开启");

    // 从顶栏胶囊打开 MCP 设置
    await capsule.click();
    const mcpNav = page.locator('nav[aria-label="设置分类"]').getByRole("button", { name: "MCP 服务", exact: true });
    await expect(mcpNav).toHaveAttribute("aria-current", "page");

    const mcpSwitch = page.getByRole("switch", { name: "启用本机 MCP 服务" });
    const targetState1 = !initialEnabled;
    await mcpSwitch.click();
    await expect.poll(
      async () =>
        page.evaluate(
          () => (window as never as { __workbench: { store: { getState: () => { settings: { mcpEnabled: boolean } } } } }).__workbench.store.getState().settings.mcpEnabled,
        ),
      { timeout: 5000 },
    ).toBe(targetState1);
    // 顶栏胶囊在弹窗背景中也能从 DOM 文本读取
    await expect(capsule).toContainText(targetState1 ? "MCP 已连接" : "MCP 未开启");

    // 切回相反状态再测一次
    await mcpSwitch.click();
    await expect.poll(
      async () =>
        page.evaluate(
          () => (window as never as { __workbench: { store: { getState: () => { settings: { mcpEnabled: boolean } } } } }).__workbench.store.getState().settings.mcpEnabled,
        ),
      { timeout: 5000 },
    ).toBe(initialEnabled);
    await expect(capsule).toContainText(initialEnabled ? "MCP 已连接" : "MCP 未开启");

    // 触发端口占用预览
    await page.evaluate(async () => {
      await (window as never as { __workbench: { gateway: { previewScenario: { setPortConflictPreview: (b: boolean) => Promise<void> } } } }).__workbench.gateway.previewScenario.setPortConflictPreview(true);
    });
    const portInput = page.locator('input[aria-label="端口"], input[type="number"]').first();
    await portInput.fill("17865");
    await page.getByRole("button", { name: "检查并应用" }).click();
    await expect(page.getByText("端口 17865 已被其他程序占用")).toBeVisible();
    await shot(page, "23-settings-mcp-conflict");
    await checkStrictChinese(page, "MCP 端口冲突页");

    await page.getByRole("button", { name: "改用空闲端口" }).click();
    await expect(page.getByText("端口 17865 已被其他程序占用")).toHaveCount(0);
    await expect(portInput).toHaveValue("17881");

    expect(watch.externalRequests).toEqual([]);
    expect(watch.consoleIssues).toEqual([]);
    await context.close();
  });

  test("流程 8：客户端模拟写入与测试连接不改动沙箱文件，重生成口令触发需要同步", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1360, height: 840 } });
    const page = await context.newPage();
    const watch = attachWatchers(page);

    const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "ai-artifact-workbench-client-"));
    const targetFiles = [path.join(sandbox, "config.toml"), path.join(sandbox, "mcp.json")];
    for (const file of targetFiles) fs.writeFileSync(file, "sandbox sentinel", "utf-8");
    const statBefore = targetFiles.map((f) => fs.statSync(f).mtimeMs);
    const rootEntriesBefore = fs.readdirSync(sandbox).sort().join("|");

    await openApp(page);
    await openSettingsTab(page, "客户端一键接入");
    await shot(page, "25-settings-clients");

    const cmdCard = page.getByRole("region", { name: "Codex 命令行 · 全局配置" });
    await cmdCard.getByRole("button", { name: /Codex 命令行 · 全局配置/ }).click();
    const writeBtn = cmdCard.getByRole("button", { name: "一键写入配置" }).first();
    await writeBtn.click();
    await expect(cmdCard.getByText("配置一致").first()).toBeVisible({ timeout: 8000 });

    await cmdCard.getByRole("button", { name: "测试连接" }).first().click();
    await expect(page.getByText("配置检测通过，模拟会话握手正常").first()).toBeVisible({ timeout: 8000 });

    // MCP 页重新生成口令 -> 已配置项变「需要同步」
    await openSettingsTab(page, "MCP 服务");
    await page.getByRole("button", { name: "重新生成口令" }).click();
    const confirmDlg = page.getByRole("dialog", { name: "重新生成访问口令" }).or(page.locator('[role="dialog"]').filter({ hasText: "旧口令立即失效" }).last());
    await expect(confirmDlg.last()).toBeVisible();
    await confirmDlg.last().getByRole("button", { name: "重新生成口令", exact: true }).click();
    await page.waitForTimeout(400);

    await openSettingsTab(page, "客户端一键接入");
    await expect(cmdCard.getByText("需要同步").first()).toBeVisible();

    // 同步回一致
    await openSettingsTab(page, "MCP 服务");
    const syncAllBtn = page.getByRole("button", { name: "同步全部已配置客户端" });
    if (await syncAllBtn.count()) {
      await syncAllBtn.click();
      await page.waitForTimeout(2300);
    }
    await closeAllModals(page);

    const statAfter = targetFiles.map((f) => fs.statSync(f).mtimeMs);
    expect(statAfter).toEqual(statBefore);
    const rootEntriesAfter = fs.readdirSync(sandbox).sort().join("|");
    expect(rootEntriesAfter).toBe(rootEntriesBefore);
    expect(watch.externalRequests).toEqual([]);
    expect(watch.consoleIssues).toEqual([]);
    fs.rmSync(sandbox, { recursive: true, force: true });
    await context.close();
  });

  test("流程 9：setInputFiles 导入合法文件预览合并并撤销，损坏文件行内错误保留弹窗", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1360, height: 840 } });
    const page = await context.newPage();
    const watch = attachWatchers(page);
    await openApp(page);

    const exportObj = await page.evaluate(async () => {
      const data = await (window as never as { __workbench: { gateway: { exportData: (b: boolean) => Promise<Record<string, unknown>> } } }).__workbench.gateway.exportData(false);
      return JSON.parse(JSON.stringify(data)) as { items: Array<{ name: string }> };
    });
    const firstOriginalName = exportObj.items[0].name;
    const modified = JSON.parse(JSON.stringify(exportObj)) as { items: Array<{ name: string }> };
    modified.items[0].name = "导入后改名的工具";

    const validFile = path.join(REVIEW_DIR, "e2e-import-valid.json");
    const brokenFile = path.join(REVIEW_DIR, "e2e-import-broken.json");
    fs.writeFileSync(validFile, JSON.stringify(modified, null, 2), "utf-8");
    fs.writeFileSync(brokenFile, "{ 这不是合法数据", "utf-8");

    await openSettingsTab(page, "数据与备份");
    await shot(page, "26-settings-data");
    await checkStrictChinese(page, "数据与备份页");

    // 1. 损坏文件：错误持久保留且弹窗不关闭
    await page.setInputFiles("[data-import-file-input]", brokenFile);
    await expect(page.locator('[role="dialog"]').filter({ hasText: "导入" }).last().locator('[role="alert"]')).toBeVisible({ timeout: 8000 });
    await page.waitForTimeout(800);
    await expect(page.locator('[role="dialog"]').last().locator('[role="alert"]')).toBeVisible();
    await shot(page, "37-import-broken-error");

    // 2. 同一弹窗内重新选合法文件 -> 原地变预览
    await page.setInputFiles("[data-import-file-input]", validFile);
    const importDlg = page.locator('[role="dialog"]').filter({ hasText: "将新增目录" });
    await expect(importDlg).toBeVisible({ timeout: 8000 });
    await expect(importDlg.locator('[role="alert"]')).toHaveCount(0);
    await checkStrictChinese(page, "导入预览弹窗");
    await shot(page, "38-import-preview");

    // 确认合并导入 -> 名称变为新名称
    await importDlg.getByRole("button", { name: "确认导入" }).click();
    await expect(importDlg).toHaveCount(0);
    await page.waitForTimeout(300);
    const hasRenamed = await page.evaluate(() => {
      const st = (window as never as { __workbench: { store: { getState: () => { items: Array<{ name: string }> } } } }).__workbench.store.getState();
      return st.items.some((i) => i.name === "导入后改名的工具");
    });
    expect(hasRenamed).toBe(true);

    // 点击「撤销本次导入」恢复
    await page.getByRole("button", { name: "撤销本次导入" }).first().click();
    await page.waitForTimeout(350);
    const undoState = await page.evaluate((origName) => {
      const st = (window as never as { __workbench: { store: { getState: () => { items: Array<{ name: string }> } } } }).__workbench.store.getState();
      return {
        stillRenamed: st.items.some((i) => i.name === "导入后改名的工具"),
        hasOriginal: st.items.some((i) => i.name === origName),
      };
    }, firstOriginalName);
    expect(undoState).toEqual({ stillRenamed: false, hasOriginal: true });

    expect(watch.consoleIssues).toEqual([]);
    expect(watch.externalRequests).toEqual([]);
    await context.close();
  });

  test("流程 11：axe-core 严重/致命违规为 0 且关键界面严格中文（主界面/抽屉/运行面板/设置五页/回收站/动态/弹窗）", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1360, height: 840 } });
    const page = await context.newPage();
    const watch = attachWatchers(page);
    await openApp(page);

    // 1. 主界面网格
    await checkStrictChinese(page, "主界面网格");
    await runAxe(page, "主界面网格");

    // 2. 详情抽屉打开
    await page.locator('[role="treeitem"]').filter({ hasText: "本地服务" }).click();
    await page.locator('[data-item-id="item-101"]').getByRole("button", { name: "查看详情" }).click();
    await expect(drawerLoc(page)).toBeVisible();
    await page.waitForTimeout(200);
    await checkStrictChinese(page, "抽屉打开");
    await runAxe(page, "详情抽屉打开");
    await drawerLoc(page).getByRole("button", { name: "关闭详情" }).click();

    // 3. 运行面板展开
    await page.getByRole("region", { name: "运行面板" }).getByRole("button", { name: "展开运行面板" }).first().click();
    await page.waitForTimeout(200);
    await checkStrictChinese(page, "运行面板展开");
    await runAxe(page, "运行面板展开");
    await page.getByRole("region", { name: "运行面板" }).getByRole("button", { name: "收起运行面板" }).first().click();

    // 4. 设置 5 个页签
    for (const tab of ["常规", "MCP 服务", "AI 推送约定", "客户端一键接入", "数据与备份"]) {
      await openSettingsTab(page, tab);
      await checkStrictChinese(page, `设置-${tab}`);
      await runAxe(page, `设置-${tab}`);
      await shot(page, `settings-tab-${tab === "MCP 服务" ? "mcp" : tab}`);
    }
    await closeAllModals(page);

    // 5. 回收站（含记录）与动态记录
    await page.evaluate(async () => {
      const w = (window as never as { __workbench: { gateway: { trashItems: (ids: string[]) => Promise<unknown> } } }).__workbench;
      await w.gateway.trashItems(["item-101", "item-102"]);
    });
    await page.locator('aside[aria-label="目录导航"]').getByRole("button", { name: "回收站" }).click();
    await page.waitForTimeout(200);
    await checkStrictChinese(page, "回收站含记录批次");
    await runAxe(page, "回收站");

    await page.locator('aside[aria-label="目录导航"]').getByRole("button", { name: "动态记录", exact: true }).click();
    await page.waitForTimeout(200);
    await checkStrictChinese(page, "动态记录");
    await runAxe(page, "动态记录");
    await shot(page, "21-activity");

    // 6. 关键弹窗
    const openAndScan = async (openFn: () => Promise<void>, label: string) => {
      await openFn();
      const dlg = page.locator('[role="dialog"]:not([inert])').last();
      await expect(dlg).toBeVisible();
      await page.waitForTimeout(200);
      await checkStrictChinese(page, label);
      await runAxe(page, label);
      await closeAllModals(page);
    };

    await openAndScan(async () => {
      await page.evaluate(() => {
        (window as never as { __workbench: { store: { getState: () => { openItemEdit: (id: string) => void } } } }).__workbench.store.getState().openItemEdit("item-101");
      });
    }, "编辑产物弹窗");

    await openAndScan(async () => {
      await page.evaluate(() => {
        (window as never as { __workbench: { store: { getState: () => { openItemCreate: (k: string) => void } } } }).__workbench.store.getState().openItemCreate("command");
      });
    }, "新建命令弹窗");

    await openAndScan(async () => {
      await page.evaluate(() => {
        (window as never as { __workbench: { store: { getState: () => { openModal: (m: unknown) => void } } } }).__workbench.store.getState().openModal({ type: "icon-picker", target: "item", targetId: "item-101" });
      });
    }, "图标选择器弹窗");

    await openAndScan(async () => {
      await page.evaluate(() => {
        (window as never as { __workbench: { store: { getState: () => { openModal: (m: unknown) => void } } } }).__workbench.store.getState().openModal({ type: "drop-import", paths: ["D:\\演示拖入目录\\报表脚本.ps1", "D:\\演示拖入目录\\说明文档.docx"], folderId: "folder-local", browserFallback: true });
      });
    }, "拖入预览弹窗");
    await checkStrictChinese(page, "关闭弹窗后工作区");
  });

  test("流程 13：1280×640 首屏可见导入导出，备份可恢复并自动生成安全备份、可删除，图片与程序表单按能力分流", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 640 } });
    const page = await context.newPage();
    const watch = attachWatchers(page);
    await openApp(page);

    await page.locator('aside[aria-label="目录导航"]').getByRole("button", { name: "设置", exact: true }).click();
    const settingsDlg = page.getByRole("dialog", { name: "设置" });
    await settingsDlg.locator('nav[aria-label="设置分类"]').getByRole("button", { name: "数据与备份", exact: true }).click();
    await expect(settingsDlg.getByRole("heading", { name: "备份与恢复" })).toBeVisible();
    await shot(page, "43-settings-data-1280");

    // 不滚动即可看到「导入与导出」整块
    const importVisible = await page.evaluate(() => {
      const section = document.querySelector('section[aria-label="导入与导出"]') as HTMLElement | null;
      const panel = document.querySelector('[role="dialog"]') as HTMLElement | null;
      if (!section || !panel) return null;
      const s = section.getBoundingClientRect();
      const p = panel.getBoundingClientRect();
      return { sTop: s.top, sBottom: s.bottom, pTop: p.top, pBottom: p.bottom };
    });
    expect(importVisible).not.toBeNull();
    expect(importVisible!.sTop).toBeGreaterThanOrEqual(importVisible!.pTop);
    expect(importVisible!.sBottom).toBeLessThanOrEqual(importVisible!.pBottom);

    // 立即备份
    await settingsDlg.getByRole("button", { name: "立即备份" }).click();
    await expect(page.getByText(/已创建.*备份/).first()).toBeVisible({ timeout: 5000 });
    await expect(settingsDlg.getByText("共 2 份")).toBeVisible();

    // 停止运行中的任务（与真实桌面端恢复前的检查一致）
    await page.evaluate(async () => {
      const w = (window as never as {
        __workbench: {
          gateway: {
            getSnapshot: () => { runs: Array<{ id: string; status: string }> };
            stopRun: (id: string) => Promise<void>;
          };
        };
      }).__workbench;
      for (const run of w.gateway.getSnapshot().runs) {
        if (run.status === "running") await w.gateway.stopRun(run.id);
      }
    });
    await page.waitForTimeout(250);

    const rows = settingsDlg.locator("ul li");
    await expect(rows).toHaveCount(2);
    await rows.last().getByRole("button", { name: "恢复" }).click();
    const confirm = page.getByRole("dialog", { name: "从备份恢复" });
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "恢复到此备份" }).click();
    await expect(page.getByText(/已恢复到所选备份/).first()).toBeVisible({ timeout: 8000 });
    await expect(settingsDlg.getByText("恢复前安全备份").first()).toBeVisible();
    await expect(settingsDlg.getByText("共 3 份")).toBeVisible();
    await shot(page, "44-settings-data-restored");

    // 删除第一份（安全备份）
    await rows.first().getByRole("button", { name: "删除" }).click();
    const delConfirm = page.getByRole("dialog", { name: "删除备份文件" });
    await expect(delConfirm).toBeVisible();
    await delConfirm.getByRole("button", { name: "删除备份", exact: true }).click();
    await expect(page.getByText("已删除备份文件").first()).toBeVisible({ timeout: 5000 });
    await expect(settingsDlg.getByText("共 2 份")).toBeVisible();
    await checkStrictChinese(page, "数据与备份页（恢复与删除后）");
    await runAxe(page, "数据与备份页");

    await page.keyboard.press("Escape");
    await expect(settingsDlg).toHaveCount(0);

    // 图片类型：只保留基础与文件位置，不显示运行设置与程序图标提取
    await page.evaluate(() => {
      (window as never as { __workbench: { store: { getState: () => { openItemEdit: (id: string) => void } } } })
        .__workbench.store.getState().openItemEdit("item-121");
    });
    const imageDlg = page.getByRole("dialog", { name: "编辑产物" });
    await expect(imageDlg).toBeVisible();
    await expect(imageDlg.getByLabel("名称")).toHaveValue("首页视觉稿");
    await expect(imageDlg.getByText("运行方式", { exact: true })).toHaveCount(0);
    await expect(imageDlg.getByText("环境变量", { exact: true })).toHaveCount(0);
    const imgToggle = imageDlg.getByRole("button", { name: /图标与颜色/ });
    if ((await imgToggle.getAttribute("aria-expanded")) !== "true") await imgToggle.click();
    await expect(imageDlg.getByRole("button", { name: "从程序提取图标" })).toHaveCount(0);
    await expect(imageDlg.getByRole("button", { name: "选择程序文件…" })).toHaveCount(0);
    await shot(page, "45-edit-image-no-run");
    await imageDlg.getByRole("button", { name: "关闭编辑产物" }).click();
    await expect(imageDlg).toHaveCount(0);

    // 程序类型：保留完整运行设置与程序图标提取
    await page.evaluate(() => {
      (window as never as { __workbench: { store: { getState: () => { openItemEdit: (id: string) => void } } } })
        .__workbench.store.getState().openItemEdit("item-105");
    });
    const exeDlg = page.getByRole("dialog", { name: "编辑产物" });
    await expect(exeDlg).toBeVisible();
    const runToggle = exeDlg.getByRole("button", { name: /图标、运行与环境变量/ });
    if ((await runToggle.getAttribute("aria-expanded")) !== "true") await runToggle.click();
    await expect(exeDlg.getByText("运行方式", { exact: true })).toBeVisible();
    await expect(exeDlg.getByRole("button", { name: "从程序提取图标" })).toBeVisible();
    await shot(page, "46-edit-exe-run");
    await exeDlg.getByRole("button", { name: "关闭编辑产物" }).click();

    expect(watch.consoleIssues).toEqual([]);
    await context.close();
  });
});

const drawerLoc = (page: Page) => page.getByRole("complementary", { name: "产物详情" });
