import { expect, test, type Page } from "@playwright/test";
import { attachWatchers, checkStrictChinese, openApp, shot } from "./helpers";

const drawerSel = 'aside[aria-label="产物详情"]';

async function clearToasts(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as never as { __workbench: { store: { setState: (s: Record<string, unknown>) => void } } }).__workbench.store.setState({
      toasts: [],
    });
  });
}

async function openItemDrawerClean(page: Page, itemId: string, expandCommand = false): Promise<void> {
  await page.evaluate(
    ([id, exp]) => {
      const st = (window as never as {
        __workbench: {
          store: {
            getState: () => { openDrawer: (id: string, opts?: { expandCommand?: boolean }) => Promise<void> };
            setState: (s: Record<string, unknown>) => void;
          };
        };
      }).__workbench.store.getState();
      st.openFolder(null);
      void st.openDrawer(id, { expandCommand: exp });
    },
    [itemId, expandCommand] as const,
  );
  await expect(page.locator(drawerSel)).toBeVisible();
  await page.waitForTimeout(260);
}

async function setTheme(page: Page, theme: "qingmo" | "wulan" | "yemu"): Promise<void> {
  await page.evaluate((t) => {
    const st = (window as never as { __workbench: { store: { getState: () => { setTheme: (t: string) => void } } } }).__workbench.store.getState();
    st.setTheme(t);
  }, theme);
  await page.waitForTimeout(120);
}

test.describe("12.4 视觉、尺寸、响应式与媒体偏好实测", () => {
  test("四尺寸无页面级横向溢出、顶栏/侧栏/抽屉几何精确且顶栏控件互不重叠", async ({ browser }) => {
    for (const [width, height] of [
      [1360, 840],
      [1080, 680],
      [1280, 800],
      [1680, 1050],
    ]) {
      const context = await browser.newContext({ viewport: { width, height } });
      const page = await context.newPage();
      const watch = attachWatchers(page);
      await openApp(page);
      await clearToasts(page);

      // 首页与全目录几何
      const base = await page.evaluate(() => {
        const topbar = document.querySelector('[data-testid="topbar"]')!.getBoundingClientRect();
        const sidebar = document.querySelector('aside[aria-label="目录导航"]')!.getBoundingClientRect();
        const grid = document.querySelector('[data-testid="item-grid"]')!.getBoundingClientRect();
        return {
          docScrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          topbarH: topbar.height,
          sidebarW: sidebar.width,
          gridW: grid.width,
          gridLeft: grid.left,
        };
      });
      expect(base.docScrollWidth, `尺寸 ${width} 无页面级横向溢出`).toBeLessThanOrEqual(base.innerWidth);
      expect(Math.round(base.topbarH)).toBe(52);
      expect(Math.round(base.sidebarW)).toBe(248);
      await shot(page, `size-home-${width}x${height}`);

      // 展开运行面板并打开抽屉测量
      await page.getByRole("region", { name: "运行面板" }).getByRole("button", { name: "展开运行面板" }).first().click();
      await page.waitForTimeout(120);
      await page.locator('[data-item-id="item-101"]').getByRole("button", { name: "查看详情" }).click();
      await expect(page.locator(drawerSel)).toBeVisible();
      await page.waitForTimeout(200);

      const openMeasure = await page.evaluate(() => {
        const drawer = document.querySelector('aside[aria-label="产物详情"]')!.getBoundingClientRect();
        const runPanel = document.querySelector('section[aria-label="运行面板"]')!.getBoundingClientRect();
        const grid = document.querySelector('[data-testid="item-grid"]')!.getBoundingClientRect();
        const input = document.querySelector('input[aria-label="运行输入"]') as HTMLInputElement | null;
        let inputCovered = false;
        if (input) {
          const r = input.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          inputCovered = !hit?.closest('section[aria-label="运行面板"]');
        }
        return { drawerBottom: drawer.bottom, runPanelTop: runPanel.top, gridW: grid.width, gridLeft: grid.left, inputCovered, docScrollWidth: document.documentElement.scrollWidth };
      });
      expect(openMeasure.gridW, "开关抽屉不改变中间网格宽度").toBeCloseTo(base.gridW, 1);
      expect(openMeasure.gridLeft).toBeCloseTo(base.gridLeft, 1);
      expect(openMeasure.drawerBottom, `尺寸 ${width}x${height} 抽屉底边不越过运行面板顶边`).toBeLessThanOrEqual(openMeasure.runPanelTop + 1);
      expect(openMeasure.inputCovered, "终端输入框不被抽屉遮挡").toBe(false);
      expect(openMeasure.docScrollWidth).toBeLessThanOrEqual(width);
      await clearToasts(page);
      await shot(page, `size-drawer-run-open-${width}x${height}`);

      await page.locator(drawerSel).getByRole("button", { name: "关闭详情" }).click();
      await expect(page.locator(drawerSel)).toHaveCount(0);

      // 顶栏控件两两不相交
      const overlaps = await page.evaluate(() => {
        const topbar = document.querySelector('[data-testid="topbar"]')!;
        const els = Array.from(topbar.querySelectorAll<HTMLElement>("button, input, select")).filter((el) => {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return cs.display !== "none" && cs.visibility !== "hidden" && r.width > 0 && r.height > 0;
        });
        const found: string[] = [];
        for (let i = 0; i < els.length; i += 1) {
          const a = els[i].getBoundingClientRect();
          for (let j = i + 1; j < els.length; j += 1) {
            const b = els[j].getBoundingClientRect();
            // 排除父子包含关系（如 label 包裹）
            if (els[i].contains(els[j]) || els[j].contains(els[i])) continue;
            const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (ix > 0.5 && iy > 0.5) found.push(`${els[i].getAttribute("aria-label") || els[i].textContent} <-> ${els[j].getAttribute("aria-label") || els[j].textContent} (${ix.toFixed(1)},${iy.toFixed(1)})`);
          }
        }
        return found;
      });
      expect(overlaps, `尺寸 ${width} 顶栏可见控件不重叠`).toEqual([]);
      expect(watch.consoleIssues).toEqual([]);
      await context.close();
    }
  });

  test("侧栏收起 64px、抽屉属性行精确左对齐透明背景、运行面板拖高", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1360, height: 840 } });
    const page = await context.newPage();
    await openApp(page);

    // 侧栏收起
    await page.getByRole("button", { name: "收起目录栏" }).click();
    await page.waitForTimeout(120);
    const sidebarCollapsed = await page.locator('aside[aria-label="目录导航"]').evaluate((el) => el.getBoundingClientRect().width);
    expect(Math.round(sidebarCollapsed)).toBe(64);
    await clearToasts(page);
    await shot(page, "05-sidebar-collapsed-64");
    await page.getByRole("button", { name: "展开目录栏" }).first().click();
    await page.waitForTimeout(120);
    const sidebarExpanded = await page.locator('aside[aria-label="目录导航"]').evaluate((el) => el.getBoundingClientRect().width);
    expect(Math.round(sidebarExpanded)).toBe(248);

    // 运行面板拖高（键盘与拖拽均测）
    const runPanel = page.getByRole("region", { name: "运行面板" });
    await runPanel.getByRole("button", { name: "展开运行面板" }).first().click();
    await page.waitForTimeout(120);
    const hBefore = await runPanel.evaluate((el) => el.getBoundingClientRect().height);
    const sep = page.getByRole("separator", { name: "调整运行面板高度" });
    const sepBox = (await sep.boundingBox())!;
    await page.mouse.move(sepBox.x + sepBox.width / 2, sepBox.y + sepBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(sepBox.x + sepBox.width / 2, sepBox.y - 70, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(120);
    const hAfter = await runPanel.evaluate((el) => el.getBoundingClientRect().height);
    expect(hAfter).toBeGreaterThan(hBefore + 40);
    await clearToasts(page);
    await shot(page, "06-run-panel-dragged");

    // 抽屉属性行对齐与透明背景
    await page.locator('aside[aria-label="目录导航"] [role="treeitem"]').filter({ hasText: "本地服务" }).click();
    await page.locator('[data-item-id="item-101"]').getByRole("button", { name: "查看详情" }).click();
    await expect(page.locator(drawerSel)).toBeVisible();
    const advBtn = page.locator(drawerSel).getByRole("button", { name: /高级运行设置/ });
    if ((await advBtn.getAttribute("aria-expanded")) === "false") await advBtn.click();
    const recBtn = page.locator(drawerSel).getByRole("button", { name: /记录信息/ });
    if ((await recBtn.getAttribute("aria-expanded")) === "false") await recBtn.click();
    await page.waitForTimeout(150);

    const propMetrics = await page.evaluate(() => {
      const labels = Array.from(document.querySelectorAll<HTMLElement>("[data-property-label]")).filter((el) => el.offsetParent !== null);
      const values = Array.from(document.querySelectorAll<HTMLElement>("[data-property-value]")).filter((el) => el.offsetParent !== null);
      const row = labels[0]?.parentElement;
      const gridCols = row ? getComputedStyle(row).gridTemplateColumns : "";
      const columnGap = row ? getComputedStyle(row).columnGap : "";
      return {
        columnGap,
        count: labels.length,
        valueCount: values.length,
        labelLefts: [...new Set(labels.map((el) => Math.round(el.getBoundingClientRect().left)))],
        valueLefts: [...new Set(values.map((el) => Math.round(el.getBoundingClientRect().left)))],
        labelBgs: [...new Set(labels.map((el) => getComputedStyle(el).backgroundColor))],
        valueBgs: [...new Set(values.map((el) => getComputedStyle(el).backgroundColor))],
        labelAligns: [...new Set(labels.map((el) => getComputedStyle(el).textAlign))],
        valueAligns: [...new Set(values.map((el) => getComputedStyle(el).textAlign))],
        gridCols,
      };
    });
    expect(propMetrics.count).toBeGreaterThanOrEqual(7);
    expect(propMetrics.valueCount).toBe(propMetrics.count);
    expect(propMetrics.labelLefts).toHaveLength(1);
    expect(propMetrics.valueLefts).toHaveLength(1);
    expect(propMetrics.labelBgs).toEqual(["rgba(0, 0, 0, 0)"]);
    expect(propMetrics.valueBgs).toEqual(["rgba(0, 0, 0, 0)"]);
    expect(propMetrics.labelAligns).toEqual(["left"]);
    expect(propMetrics.valueAligns).toEqual(["left"]);
    const cols = propMetrics.gridCols.split(" ").map((x) => Math.round(parseFloat(x)));
    expect(cols[0]).toBe(88);
    expect(propMetrics.columnGap).toBe("12px");
    expect(cols[1]).toBeGreaterThan(180);
    await context.close();
  });

  test("核心场景截图：搜索命中、右键边缘翻转与子菜单、千条虚拟、命令与环境变量遮罩、路径失效重定位", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1360, height: 840 } });
    const page = await context.newPage();
    const watch = attachWatchers(page);
    await openApp(page);

    // 首页纯净图
    await clearToasts(page);
    await checkStrictChinese(page, "纯净首页");
    await shot(page, "01-home-1360");

    // 搜索结果含命令命中徽标
    const cmdToken = await page.evaluate(async () => {
      const w = (window as never as { __workbench: { gateway: { getItemDetail: (id: string) => Promise<{ command: string }> } } }).__workbench;
      const d = await w.gateway.getItemDetail("item-101");
      const words = d.command.split(/[\s\-/.]+/).filter((s) => s.length >= 4 && !s.includes("local"));
      return words[0] || "npm";
    });
    await page.getByRole("switch", { name: "包含命令内容" }).click();
    const searchInput = page.getByRole("combobox", { name: "搜索产物" });
    await searchInput.fill(cmdToken);
    await page.waitForTimeout(400);
    await clearToasts(page);
    await shot(page, "09a-search-suggestions-cmd-hit");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    // 确保按回车没有启动运行（抽屉打开核对命令或搜索结果含命中命令徽标）
    await page.keyboard.press("Escape");
    await searchInput.fill(cmdToken);
    await page.waitForTimeout(350);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Escape");
    await page.evaluate(() => {
      const st = (window as never as { __workbench: { store: { getState: () => { setCommandSearchEnabled?: (v: boolean) => void; runSearch: (q: string) => Promise<void>; setSearchIncludeCommand: (v: boolean) => Promise<void> | void } } } }).__workbench.store.getState();
      if (st.setSearchIncludeCommand) st.setSearchIncludeCommand(true);
    });
    await page.evaluate(async (q) => {
      const st = (window as never as { __workbench: { store: { getState: () => { setSearchQuery: (q: string) => void; runSearch: (q: string) => Promise<void>; closeDrawer: () => void } } } }).__workbench.store.getState();
      st.closeDrawer();
      st.setSearchQuery(q);
      await st.runSearch(q);
    }, cmdToken);
    await page.waitForTimeout(350);
    await clearToasts(page);
    await shot(page, "09b-search-results-cmd-badge");

    // 清空搜索
    await page.evaluate(() => {
      const st = (window as never as { __workbench: { store: { getState: () => { clearSearch: () => void; exitSearch: () => void } } } }).__workbench.store.getState();
      if (st.exitSearch) st.exitSearch();
      else if (st.clearSearch) st.clearSearch();
    });
    await page.waitForTimeout(200);

    // 右键菜单在右下边缘自动翻转 + 目录右键子菜单展开
    await page.locator('aside[aria-label="目录导航"] [role="treeitem"]').filter({ hasText: "本地服务" }).click();
    const lastCard = page.locator('[data-testid="item-card"]').last();
    const lb = (await lastCard.boundingBox())!;
    await page.mouse.click(lb.x + lb.width - 6, Math.min(830, lb.y + lb.height - 4), { button: "right" });
    await expect(page.getByRole("menu").first()).toBeVisible();
    await page.waitForTimeout(100);
    const menuBox = (await page.getByRole("menu").first().boundingBox())!;
    expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(1360);
    expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(840);
    await shot(page, "10a-context-menu-edge-flip");
    await page.keyboard.press("Escape");

    await page.locator('aside[aria-label="目录导航"] [role="treeitem"]').filter({ hasText: "本地服务" }).click({ button: "right" });
    const subParent = page.getByRole("menuitem", { name: "在此目录下添加产物" });
    await subParent.click();
    await expect(page.getByRole("menuitem", { name: "添加文件" })).toBeVisible();
    await page.waitForTimeout(150);
    await shot(page, "10b-folder-menu-submenu");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");

    // 路径失效详情与重定位弹窗
    const missingId = await page.evaluate(() => {
      const st = (window as never as { __workbench: { store: { getState: () => { items: Array<{ id: string; exists: boolean; deletedAt: number | null }> } } } }).__workbench.store.getState();
      return (st.items.find((i) => !i.exists && i.deletedAt === null) ?? st.items[0]).id;
    });
    await openItemDrawerClean(page, missingId);
    await clearToasts(page);
    await shot(page, "13-drawer-missing");
    const relocateBtn = page.locator(drawerSel).getByRole("button", { name: "重新定位" });
    if (await relocateBtn.count()) {
      await relocateBtn.click();
      const relDlg = page.locator('[role="dialog"]').filter({ hasText: "重新定位" });
      await expect(relDlg).toBeVisible();
      await clearToasts(page);
      await checkStrictChinese(page, "重新定位弹窗");
      await shot(page, "13b-relocate-modal");
      await relDlg.getByRole("button", { name: "取消" }).click().catch(() => page.keyboard.press("Escape"));
      await page.keyboard.press("Escape");
    }

    // 命令收起、展开与环境变量遮罩/切条目恢复遮罩
    await openItemDrawerClean(page, "item-101", false);
    await clearToasts(page);
    const cmdDom = await page.locator(drawerSel).innerHTML();
    const realCmd = await page.evaluate(async () => (await (window as never as { __workbench: { gateway: { getItemDetail: (id: string) => Promise<{ command: string }> } } }).__workbench.gateway.getItemDetail("item-101")).command);
    expect(cmdDom).not.toContain(realCmd);
    await shot(page, "11a-drawer-command-collapsed");

    await page.locator(drawerSel).getByRole("button", { name: "显示命令" }).click();
    await expect(page.locator(drawerSel)).toContainText(realCmd.slice(0, Math.min(8, realCmd.length)));
    await clearToasts(page);
    await shot(page, "11b-drawer-command-expanded");

    // 找一个带敏感环境变量的条目测遮罩与切条目复原
    const sensitiveItemId = await page.evaluate(async () => {
      const w = (window as never as {
        __workbench: {
          gateway: { getItemDetail: (id: string) => Promise<{ id: string; envVars: Array<{ key: string; sensitive: boolean }> }> };
          store: { getState: () => { items: Array<{ id: string }> } };
        };
      }).__workbench;
      for (const s of w.store.getState().items.slice(0, 30)) {
        const d = await w.gateway.getItemDetail(s.id);
        if (d.envVars?.some((e) => e.sensitive)) return d.id;
      }
      return "";
    });
    if (sensitiveItemId) {
      await openItemDrawerClean(page, sensitiveItemId, false);
      const envValText = await page.evaluate(async (id) => {
        const d = await (window as never as { __workbench: { gateway: { getItemDetail: (id: string) => Promise<{ envVars: Array<{ key: string; value: string; sensitive: boolean }> }> } } }).__workbench.gateway.getItemDetail(id);
        return d.envVars.find((e) => e.sensitive)!.value;
      }, sensitiveItemId);
      expect(await page.locator(drawerSel).innerHTML()).not.toContain(envValText);
      await clearToasts(page);
      await shot(page, "11c-drawer-env-masked");
      // 揭示后再切到另一项应重新遮罩
      const revealBtn = page.locator(drawerSel).getByRole("button", { name: /临时显示|显示/ }).last();
      if (await revealBtn.count()) await revealBtn.click().catch(() => undefined);
      await openItemDrawerClean(page, "item-101", false);
      if (sensitiveItemId !== "item-101") {
        await openItemDrawerClean(page, sensitiveItemId, false);
        expect(await page.locator(drawerSel).innerHTML()).not.toContain(envValText);
      }
    }

    // 千条虚拟网格与虚拟列表
    await page.locator(drawerSel).getByRole("button", { name: "关闭详情" }).click().catch(() => undefined);
    await page.evaluate(async () => {
      await (window as never as { __workbench: { gateway: { previewScenario: { loadStressItems: (n: number) => Promise<void> } } } }).__workbench.gateway.previewScenario.loadStressItems(1000);
    });
    await page.getByRole("button", { name: "全部产物", exact: true }).first().click().catch(() => undefined);
    await page.evaluate(() => (window as never as { __workbench: { store: { getState: () => { goAll: () => void } } } }).__workbench.store.getState().goAll());
    await page.waitForTimeout(400);
    await clearToasts(page);
    const visibleCardCount = await page.locator('[data-testid="item-card"]').count();
    expect(visibleCardCount).toBeLessThan(60); // 只渲染视口附近的卡片
    await shot(page, "07a-virtual-grid-1000");
    await page.locator('[data-testid="topbar"]').getByRole("button", { name: "列表视图" }).click();
    await page.waitForTimeout(300);
    await clearToasts(page);
    await shot(page, "07b-virtual-list-1000");

    expect(watch.externalRequests).toEqual([]);
    expect(watch.consoleIssues).toEqual([]);
    await context.close();
  });

  test("运行面板状态、图标选择、拖入预览、编辑校验、回收站确认与空态、动态、三主题、骨架与无结果截图", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1360, height: 840 } });
    const page = await context.newPage();
    const watch = attachWatchers(page);
    await openApp(page);

    // 运行面板失败任务与独立窗口/不可输入态
    await page.getByRole("region", { name: "运行面板" }).getByRole("button", { name: "展开运行面板" }).first().click();
    await page.waitForTimeout(200);
    await page.locator('aside[aria-label="运行任务列表"]').getByText("配置文件校验任务").first().click();
    await page.waitForTimeout(200);
    await clearToasts(page);
    await shot(page, "14b-run-panel-exit-1");
    const runInput = page.getByRole("textbox", { name: "运行输入" });
    if (await runInput.count()) {
      await expect(runInput).toBeDisabled();
    }
    await page.getByRole("region", { name: "运行面板" }).getByRole("button", { name: "收起运行面板" }).first().click();

    // 图标选择器
    await page.evaluate(() => {
      (window as never as { __workbench: { store: { getState: () => { openModal: (m: unknown) => void } } } }).__workbench.store.getState().openModal({ type: "icon-picker", target: "item", targetId: "item-101" });
    });
    await expect(page.locator('[role="dialog"]').last()).toBeVisible();
    await page.waitForTimeout(200);
    await clearToasts(page);
    await checkStrictChinese(page, "图标选择器");
    await shot(page, "15-icon-picker");
    await page.keyboard.press("Escape");
    await page.evaluate(() => (window as never as { __workbench: { store: { setState: (s: Record<string, unknown>) => void } } }).__workbench.store.setState({ modalStack: [] }));

    // 拖入预览（含已存在与新增混合、浏览器回退提示）
    await page.evaluate(async () => {
      const gw = (window as never as { __workbench: { gateway: { getItemDetail: (id: string) => Promise<{ filePath: string }> }; store: { getState: () => { openModal: (m: unknown) => void; setState: (s: Record<string, unknown>) => void } } } }).__workbench;
      let existPath = "";
      for (const id of ["item-104", "item-105", "item-106", "item-107"]) {
        const d = await gw.gateway.getItemDetail(id);
        if (d.filePath) { existPath = d.filePath; break; }
      }
      gw.store.setState({ modalStack: [] });
      gw.store.getState().openModal({ type: "drop-import", paths: [existPath || "D:\\项目\\示例\\备份脚本.ps1", "D:\\项目\\示例\\新增台账汇总表.xlsx", "D:\\项目\\示例\\界面原型说明.pdf"], folderId: "folder-local", browserFallback: false });
    });
    await page.waitForTimeout(250);
    await clearToasts(page);
    await shot(page, "17-drop-import");

    // 新建弹窗空名称保存后的行内错误态 + 展开运行与环境变量区
    await page.evaluate(() => {
      const store = (window as never as { __workbench: { store: { setState: (s: Record<string, unknown>) => void; getState: () => { openModal: (m: unknown) => void } } } }).__workbench.store;
      store.setState({ modalStack: [] });
      store.getState().openModal({ type: "item-edit", initialKind: "file", initialPath: "D:\\工具\\示例工具.exe", folderId: "folder-local" });
    });
    await page.waitForTimeout(200);
    const editDlg = page.locator('[role="dialog"]').last();
    const runToggle = editDlg.getByRole("button", { name: /图标、运行与环境变量/ });
    if ((await runToggle.getAttribute("aria-expanded")) !== "true") await runToggle.click();
    await editDlg.getByLabel("名称").fill("");
    const saveBtn = editDlg.getByRole("button", { name: "添加", exact: true });
    await saveBtn.click();
    await page.waitForTimeout(150);
    await clearToasts(page);
    await checkStrictChinese(page, "新建校验错误态");
    await shot(page, "16b-item-edit-validation");
    await page.evaluate(() => (window as never as { __workbench: { store: { setState: (s: Record<string, unknown>) => void } } }).__workbench.store.setState({ modalStack: [] }));

    // 回收站二次确认（含安全文案）与空态
    await page.evaluate(async () => {
      const gw = (window as never as { __workbench: { gateway: { trashItems: (ids: string[]) => Promise<unknown> } } }).__workbench;
      await gw.gateway.trashItems(["item-102", "item-103"]);
    });
    await page.locator('aside[aria-label="目录导航"]').getByRole("button", { name: "回收站" }).click();
    await page.waitForTimeout(250);
    await page.getByRole("button", { name: "清空回收站" }).first().click();
    await page.waitForTimeout(150);
    await clearToasts(page);
    await expect(page.locator('[role="dialog"]').last()).toContainText("电脑上的原文件不会被删除");
    await shot(page, "19-trash-clear-confirm");
    await page.locator('[role="dialog"]').last().getByRole("button", { name: /取消/ }).click();
    await page.evaluate(() => (window as never as { __workbench: { store: { setState: (s: Record<string, unknown>) => void } } }).__workbench.store.setState({ modalStack: [] }));

    // 彻底清空到空态：通过 gateway 恢复或清除（直接还原为回收站空态）
    await page.evaluate(async () => {
      const w = (window as never as { __workbench: { gateway: Record<string, (...args: unknown[]) => Promise<unknown>>; store: { getState: () => { items: Array<{ id: string; deletedAt: number | null }>; refreshAll?: () => Promise<void> }; refresh: () => Promise<void> } } }).__workbench;
      const trashed = w.store.getState().items.filter((i) => i.deletedAt !== null).map((i) => i.id);
      if (w.gateway.emptyTrash) await w.gateway.emptyTrash();
      else if (w.gateway.purgeItems) await w.gateway.purgeItems(trashed);
      if (w.store.refresh) await w.store.refresh();
      else window.location.reload();
    });
    await page.waitForTimeout(600);
    if (!(await page.getByRole("heading", { name: "回收站" }).count())) {
      await page.locator('aside[aria-label="目录导航"]').getByRole("button", { name: "回收站" }).click();
      await page.waitForTimeout(300);
    }
    await clearToasts(page);
    await shot(page, "20-trash-empty");

    // 动态记录
    await page.locator('aside[aria-label="目录导航"]').getByRole("button", { name: "动态记录", exact: true }).click();
    await page.waitForTimeout(300);
    await clearToasts(page);
    await shot(page, "21-activity-clean");

    // 三套主题首页
    await page.evaluate(() => (window as never as { __workbench: { store: { getState: () => { goAll: () => void } } } }).__workbench.store.getState().goAll());
    await page.waitForTimeout(200);
    for (const [t, name] of [
      ["qingmo", "青墨"],
      ["wulan", "雾蓝"],
      ["yemu", "夜幕"],
    ] as const) {
      await setTheme(page, t);
      await clearToasts(page);
      await shot(page, `theme-home-${t}-${name}`);
    }
    await setTheme(page, "qingmo");

    // 骨架加载态与无结果空态
    await page.evaluate(async () => {
      await (window as never as { __workbench: { gateway: { previewScenario: { setLoadingPreview: (b: boolean) => Promise<void> } } } }).__workbench.gateway.previewScenario.setLoadingPreview(true);
    });
    await page.waitForTimeout(200);
    await shot(page, "22a-skeleton-loading");
    await page.evaluate(async () => {
      await (window as never as { __workbench: { gateway: { previewScenario: { setLoadingPreview: (b: boolean) => Promise<void> } } } }).__workbench.gateway.previewScenario.setLoadingPreview(false);
    });

    await page.getByRole("combobox", { name: "搜索产物" }).fill("不存在的测试关键词甲乙丙丁");
    await page.evaluate(async () => {
      const st = (window as never as { __workbench: { store: { getState: () => { setSearchQuery: (q: string) => void; runSearch: (q: string) => Promise<void> } } } }).__workbench.store.getState();
      st.setSearchQuery("不存在的测试关键词甲乙丙丁");
      await st.runSearch("不存在的测试关键词甲乙丙丁");
    });
    await page.waitForTimeout(300);
    await page.mouse.click(1230, 740);
    await page.waitForTimeout(200);
    await clearToasts(page);
    await checkStrictChinese(page, "无结果空态");
    await shot(page, "22b-no-results-empty");

    expect(watch.externalRequests).toEqual([]);
    expect(watch.consoleIssues).toEqual([]);
    await context.close();
  });

  test("减弱动态效果与降低透明度媒体查询生效，列表窄宽横向滚动不撑破页面", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1024, height: 680 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    await openApp(page);

    // reducedMotion: reduce
    await page.getByRole("button", { name: "新建", exact: true }).click();
    const animInfo = await page.evaluate(() => {
      const menu = document.querySelector('[role="menu"]') as HTMLElement;
      const btn = document.querySelector('[data-testid="topbar"] button') as HTMLElement;
      const mcs = getComputedStyle(menu);
      const bcs = getComputedStyle(btn);
      return { menuAnim: mcs.animationName, menuTrans: mcs.transitionDuration, btnTrans: bcs.transitionDuration };
    });
    expect(animInfo.menuAnim).toBe("none");
    expect(animInfo.menuTrans === "0s" || animInfo.menuTrans.split(",").every((s) => s.trim() === "0s")).toBe(true);
    expect(animInfo.btnTrans.split(",").every((s) => s.trim() === "0s")).toBe(true);
    await shot(page, "40-reduced-motion");
    await page.keyboard.press("Escape");

    // reducedTransparency：优先原生媒体查询（Safari/未来内核），并在 Chromium/WebView2 内核上提供设置内显式开关与根属性规则
    await page.emulateMedia({ reducedTransparency: "reduce" });
    const nativeSupported = await page.evaluate(() => matchMedia("(prefers-reduced-transparency: reduce)").matches);
    if (!nativeSupported) {
      // 通过常规设置真实开关启用降低透明效果
      await page.locator('aside[aria-label="目录导航"]').getByRole("button", { name: "设置", exact: true }).click();
      const dlg = page.getByRole("dialog", { name: "设置" });
      await expect(dlg).toBeVisible();
      await dlg.getByRole("switch", { name: "减少浮层透明效果" }).click();
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset.reducedTransparency)).toBe("true");
      await page.evaluate(() => (window as never as { __workbench: { store: { setState: (s: Record<string, unknown>) => void } } }).__workbench.store.setState({ modalStack: [] }));
      await page.waitForTimeout(100);
    }
    await page.locator('[data-item-id="item-101"]').first().click({ button: "right" });
    await expect(page.getByRole("menu").first()).toBeVisible();
    const transInfo = await page.evaluate(() => {
      const menus = Array.from(document.querySelectorAll<HTMLElement>('[role="menu"]')).filter((el) => el.getBoundingClientRect().width > 0);
      const menu = menus[0];
      const cs = getComputedStyle(menu);
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = cs.backgroundColor;
      ctx.fillRect(0, 0, 1, 1);
      const alpha = ctx.getImageData(0, 0, 1, 1).data[3];
      return { bg: cs.backgroundColor, alpha, backdrop: cs.backdropFilter, cls: menu.className };
    });
    expect(transInfo.alpha, `不透明背景实测：${JSON.stringify(transInfo)}`).toBe(255);
    expect(transInfo.backdrop === "none" || transInfo.backdrop === "").toBe(true);
    await shot(page, "41-reduced-transparency");
    await page.keyboard.press("Escape");

    // 窄宽列表横向滚动仅在中间内容区，不撑破 document
    await page.locator('[data-testid="topbar"]').getByRole("button", { name: "列表视图" }).click();
    await page.waitForTimeout(250);
    const listWidths = await page.evaluate(() => {
      const scroll = document.getElementById("library-scroll")!;
      return { docSW: document.documentElement.scrollWidth, innerW: window.innerWidth, scrollCW: scroll.clientWidth, scrollSW: scroll.scrollWidth };
    });
    expect(listWidths.docSW).toBeLessThanOrEqual(listWidths.innerW);
    expect(listWidths.scrollSW).toBeGreaterThan(listWidths.scrollCW);
    await shot(page, "42-narrow-list-horizontal-scroll");

    await context.close();
  });

  test("窄屏紧凑筛选弹层内状态下拉框与标签上下排布且不超出弹层边界", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1080, height: 720 } });
    const page = await context.newPage();
    await openApp(page);

    await page.getByRole("button", { name: "筛选", exact: true }).click();
    const popover = page.getByRole("dialog", { name: "筛选条件" });
    await expect(popover).toBeVisible();

    const layout = await page.evaluate(() => {
      const pop = document.querySelector('[role="dialog"][aria-label="筛选条件"]') as HTMLElement;
      const label = document.querySelector('label[for="compact-status-filter"]') as HTMLElement;
      const select = document.getElementById("compact-status-filter") as HTMLElement;
      const rect = (el: HTMLElement) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
      };
      return { pop: rect(pop), label: rect(label), select: rect(select) };
    });

    expect(layout.select.left).toBeGreaterThanOrEqual(layout.pop.left);
    expect(layout.select.right).toBeLessThanOrEqual(layout.pop.right);
    expect(layout.label.bottom).toBeLessThanOrEqual(layout.select.top + 1);
    expect(Math.abs(layout.label.left - layout.select.left)).toBeLessThanOrEqual(1);
    await context.close();
  });

  test("详情抽屉页面地址：已配置显示完整地址与打开复制入口，未配置显示未配置，编辑弹窗可配置并保存", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1360, height: 840 } });
    const page = await context.newPage();
    const watch = attachWatchers(page);
    await openApp(page);

    await openItemDrawerClean(page, "item-101", false);
    const drawer = page.locator(drawerSel);
    await expect(drawer.getByText("页面地址", { exact: true })).toBeVisible();
    await expect(drawer.locator('button[data-raw-text="true"]').filter({ hasText: "http://127.0.0.1:5173" })).toBeVisible();
    await expect(drawer.getByRole("button", { name: "打开页面" })).toHaveCount(2);
    await expect(drawer.getByRole("button", { name: "复制地址" })).toBeVisible();
    await clearToasts(page);
    await drawer.getByRole("button", { name: "打开页面" }).first().click();
    await expect(page.getByText(/预览环境未真实打开浏览器/)).toBeVisible();
    await clearToasts(page);
    await checkStrictChinese(page, "页面地址详情抽屉");
    await shot(page, "14a-drawer-page-url");

    await openItemDrawerClean(page, "item-102", false);
    await expect(page.locator(drawerSel).getByText("未配置", { exact: true })).toBeVisible();
    await expect(page.locator(drawerSel).getByRole("button", { name: "打开页面" })).toHaveCount(0);

    await page.locator(drawerSel).getByRole("button", { name: "编辑产物" }).click();
    const dialog = page.getByRole("dialog", { name: "编辑产物" });
    await expect(dialog).toBeVisible();
    const urlInput = dialog.getByLabel("页面地址（可选）");
    await expect(urlInput).toHaveValue("");
    await urlInput.fill("127.0.0.1:8080/status");
    await checkStrictChinese(page, "页面地址编辑弹窗");
    await clearToasts(page);
    await dialog.getByRole("button", { name: "保存", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      page.locator(drawerSel).locator('button[data-raw-text="true"]').filter({ hasText: "http://127.0.0.1:8080/status" }),
    ).toBeVisible();
    await expect(page.locator(drawerSel).getByRole("button", { name: "打开页面" })).toHaveCount(2);
    await checkStrictChinese(page, "页面地址保存后详情抽屉");
    await shot(page, "14b-drawer-page-url-edited");

    expect(watch.externalRequests).toEqual([]);
    expect(watch.consoleIssues).toEqual([]);
    await context.close();
  });

  test("加入日期排序与列表日期列、树形目录默认折叠可展开", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1360, height: 840 } });
    const page = await context.newPage();
    const watch = attachWatchers(page);
    await openApp(page);

    // 列表视图显示加入日期列，默认显示为年月日
    await page.locator('[data-testid="topbar"]').getByRole("button", { name: "列表视图" }).click();
    await expect(page.getByRole("columnheader", { name: /加入日期/ })).toBeVisible();
    const firstRowDate = await page.locator('[data-testid="item-row"]').first().locator('[role="gridcell"]').nth(2).innerText();
    expect(firstRowDate.trim()).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // 右上角排序菜单新增加入日期，选择后最新加入排在最前
    await page.locator('[data-testid="topbar"]').getByRole("button", { name: /^排序：/ }).click();
    await page.getByRole("menuitemradio", { name: "加入日期", exact: true }).click();
    await expect(page.locator('[data-testid="topbar"]').getByRole("button", { name: "排序：加入日期" })).toBeVisible();
    await expect.poll(async () => {
      const expectedId = await page.evaluate(() => {
        const st = (window as never as { __workbench: { store: { getState: () => { items: Array<{ id: string; deletedAt: number | null; createdAt: number; name: string }>; folders: Array<{ id: string; deletedAt: number | null }> } } } }).__workbench.store.getState();
        const activeFolders = new Set(st.folders.filter((f) => f.deletedAt === null).map((f) => f.id));
        const active = st.items.filter((i) => i.deletedAt === null);
        void activeFolders;
        return [...active].sort((a, b) => b.createdAt - a.createdAt || a.name.localeCompare(b.name, "zh-CN"))[0]?.id ?? "";
      });
      const actualId = await page.locator('[data-testid="item-row"]').first().getAttribute("data-item-id");
      return actualId === expectedId;
    }).toBe(true);
    await clearToasts(page);
    await shot(page, "15a-list-added-date-sort");

    // 详情抽屉的所属目录：根级目录在最上方，子目录默认折叠，点击箭头才展开
    await openItemDrawerClean(page, "item-101", false);
    const folderTrigger = page.locator(drawerSel).getByLabel("所属目录");
    await expect(folderTrigger).toContainText("电商业务 / 本地服务");
    await folderTrigger.click();
    const folderPopup = page.locator(drawerSel).getByRole("tree", { name: "目录选项" });
    await expect(folderPopup).toBeVisible();
    await expect(folderPopup.getByRole("button", { name: "根级目录" })).toBeVisible();
    await expect(folderPopup.getByRole("button", { name: "本地服务", exact: true })).toHaveCount(0);
    await folderPopup.getByRole("button", { name: "展开「电商业务」" }).click();
    await expect(folderPopup.getByRole("button", { name: "本地服务", exact: true })).toBeVisible();
    await checkStrictChinese(page, "树形目录选择器");
    await shot(page, "15b-folder-tree-picker");
    await page.keyboard.press("Escape");
    await expect(folderPopup).toHaveCount(0);

    expect(watch.externalRequests).toEqual([]);
    expect(watch.consoleIssues).toEqual([]);
    await context.close();
  });

  test("全新安装默认英文界面，常规设置可切换中文并持久化", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1360, height: 840 } });
    const page = await context.newPage();
    const watch = attachWatchers(page);
    await openApp(page, { language: "default" });

    expect(await page.evaluate(() => document.documentElement.lang)).toBe("en");
    expect(await page.evaluate(() => document.title)).toBe("AI Artifact Workbench");
    await expect(page.getByRole("button", { name: "All Artifacts", exact: true })).toBeVisible();
    // 英文品牌名在侧栏完整显示（两行换行而非截断成省略号）
    const brand = await page.evaluate(() => {
      const el = Array.from(document.querySelectorAll('[data-testid="topbar"] span')).find(
        (node) => node.textContent === "AI Artifact Workbench",
      ) as HTMLElement | undefined;
      if (!el) return null;
      return { scrollW: el.scrollWidth, clientW: el.clientWidth, scrollH: el.scrollHeight, clientH: el.clientHeight };
    });
    expect(brand).not.toBeNull();
    expect(brand!.scrollW).toBeLessThanOrEqual(brand!.clientW + 1);
    expect(brand!.scrollH).toBeLessThanOrEqual(brand!.clientH + 1);
    await clearToasts(page);
    await shot(page, "16a-english-home");

    await page.locator('aside[aria-label="Folder navigation"]').getByRole("button", { name: "Settings", exact: true }).click();
    const dialog = page.locator('[role="dialog"]').last();
    await expect(dialog).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
    const languageSelect = dialog.getByLabel("Language");
    await expect(languageSelect).toHaveValue("en");
    await languageSelect.selectOption("zh");
    await expect(page.getByRole("dialog", { name: "设置" })).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "常规" })).toBeVisible();
    await expect(dialog.getByLabel("界面语言")).toHaveValue("zh");
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("workbench.prefs.v1") || "{}").language)).toBe("zh");
    await clearToasts(page);
    await checkStrictChinese(page, "切换中文后的常规设置");
    await shot(page, "16b-general-switched-to-chinese");

    await dialog.getByLabel("界面语言").selectOption("en");
    await expect(dialog.getByRole("heading", { name: "General" })).toBeVisible();
    await page.reload();
    await page.waitForSelector('[data-testid="item-card"]', { timeout: 20_000 });
    expect(await page.evaluate(() => document.documentElement.lang)).toBe("en");
    await expect(page.getByRole("button", { name: "All Artifacts", exact: true })).toBeVisible();

    expect(watch.externalRequests).toEqual([]);
    expect(watch.consoleIssues).toEqual([]);
    await context.close();
  });
});
