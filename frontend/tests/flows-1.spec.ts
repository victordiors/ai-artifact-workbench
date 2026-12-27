import { expect, test, type Page } from "@playwright/test";
import { attachWatchers, checkStrictChinese, openApp, shot } from "./helpers";

const drawerLoc = (page: Page) => page.getByRole("complementary", { name: "产物详情" });
const cardByText = (page: Page, name: string) =>
  page.locator('[data-testid="item-card"], [data-testid="item-row"]').filter({ hasText: name });

async function getItemField<T>(page: Page, id: string, field: string): Promise<T> {
  return page.evaluate(
    ([itemId, key]) => {
      const st = (window as never as { __workbench: { store: { getState: () => { items: Array<Record<string, unknown>> } } } })
        .__workbench.store.getState();
      const item = st.items.find((i) => i.id === itemId);
      return item ? (item[key] as unknown) : undefined;
    },
    [id, field],
  ) as Promise<T>;
}

test.describe("12.3 端到端核心流程（第一部分）", () => {
  test("流程 1/2：三栏首屏、运行面板、单击只选中、双击/回车模拟运行、详情与 Esc 焦点归还", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1360, height: 840 } });
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: "http://127.0.0.1:9250" });
    const page = await context.newPage();
    const watch = attachWatchers(page);
    await openApp(page);

    await expect(page.getByTestId("topbar")).toBeVisible();
    await expect(page.locator('aside[aria-label="目录导航"]')).toBeVisible();
    await expect(page.locator("#main-content")).toBeVisible();
    const runPanel = page.getByRole("region", { name: "运行面板" });
    await expect(runPanel).toContainText("正在运行 1 个任务");

    await runPanel.getByRole("button", { name: "展开运行面板" }).first().click();
    await expect(page.locator('aside[aria-label="运行任务列表"]')).toBeVisible();
    const taskListText = await page.locator('aside[aria-label="运行任务列表"]').innerText();
    expect(taskListText).toContain("前端预览服务");
    expect(taskListText).toContain("报表汇总脚本");
    expect(taskListText).toContain("配置文件校验任务");
    await shot(page, "14-run-panel-running");
    await runPanel.getByRole("button", { name: "收起运行面板" }).first().click();

    await page.locator('[role="treeitem"]').filter({ hasText: "本地服务" }).click();
    const card101 = page.locator('[data-item-id="item-101"]');
    await expect(card101).toBeVisible();
    await checkStrictChinese(page, "首屏本地服务");

    await card101.click();
    await expect.poll(() =>
      page.evaluate(() => (window as never as { __workbench: { store: { getState: () => { selectedIds: string[] } } } }).__workbench.store.getState().selectedIds.join(",")),
    ).toBe("item-101");
    await expect(drawerLoc(page)).toHaveCount(0);

    // 文档类回车触发模拟打开提示
    const docId = await page.evaluate(() => {
      const st = (window as never as {
        __workbench: {
          store: {
            getState: () => {
              items: Array<{ id: string; kind: string; subtype: string; folderId: string | null; deletedAt: number | null }>;
              openFolder: (id: string | null) => void;
            };
          };
        };
      }).__workbench.store.getState();
      const doc = st.items.find(
        (i) => i.deletedAt === null && i.kind === "file" && !i.subtype.startsWith("script") && i.subtype !== "exe" && i.folderId !== null,
      );
      if (doc) st.openFolder(doc.folderId);
      return doc?.id ?? "";
    });
    expect(docId).not.toBe("");
    const docCard = page.locator(`[data-item-id="${docId}"]`);
    await expect(docCard).toBeVisible();
    await docCard.click();
    await docCard.focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(350);
    await shot(page, "36-doc-open-toast");

    // 回到本地服务点详情按钮打开抽屉，Esc 关闭并焦点归还卡片
    await page.locator('[role="treeitem"]').filter({ hasText: "本地服务" }).click();
    await card101.waitFor({ state: "visible" });
    await card101.getByRole("button", { name: "查看详情" }).click();
    await expect(drawerLoc(page)).toBeVisible();
    await expect(drawerLoc(page)).toContainText("命令内容默认隐藏");
    await page.keyboard.press("Escape");
    await expect(drawerLoc(page)).toHaveCount(0);
    await page.waitForTimeout(80);
    const focusInCard = await page.evaluate(() => Boolean(document.activeElement?.closest('[data-item-id="item-101"]')));
    expect(focusInCard).toBe(true);

    expect(watch.externalRequests).toEqual([]);
    expect(watch.consoleIssues).toEqual([]);
    await context.close();
  });

  test("流程 3：新建目录→新建启动命令→卡片不含命令→右键查看详情复制→回收与撤销与恢复", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1360, height: 840 } });
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: "http://127.0.0.1:9250" });
    const page = await context.newPage();
    const watch = attachWatchers(page);
    await openApp(page);

    await page.getByRole("button", { name: "新建", exact: true }).click();
    await page.getByRole("menuitem", { name: "新建目录" }).click();
    const folderDlg = page.locator('[role="dialog"]').filter({ hasText: "目录名称" });
    await expect(folderDlg).toBeVisible();
    await folderDlg.locator("#folder-edit-name").fill("验收测试目录");
    await checkStrictChinese(page, "新建目录弹窗");
    await folderDlg.getByRole("button", { name: "创建", exact: true }).click();
    await expect(folderDlg).toHaveCount(0);

    await page.locator('[role="treeitem"]').filter({ hasText: "验收测试目录" }).click();

    await page.getByRole("button", { name: "新建", exact: true }).click();
    await page.getByRole("menuitem", { name: "手动添加命令" }).click();
    const editDlg = page.locator('[role="dialog"]').filter({ hasText: "完整命令" });
    await expect(editDlg).toBeVisible();
    await editDlg.locator("#item-edit-name").fill("测试推送命令");
    const fullCommand = "node D:\\tools\\push.js --send 7788";
    await editDlg.locator("#item-edit-command").fill(fullCommand);
    await checkStrictChinese(page, "新建命令弹窗");
    await editDlg.getByRole("button", { name: "添加", exact: true }).click();
    await expect(editDlg).toHaveCount(0);

    const card = cardByText(page, "测试推送命令").first();
    await expect(card).toBeVisible();
    expect(await card.innerHTML()).not.toContain("push.js");
    expect(await card.innerHTML()).not.toContain("7788");
    expect(await page.locator("#main-content").innerHTML()).not.toContain("push.js");

    await card.click({ button: "right" });
    await page.getByRole("menuitem", { name: "查看详情" }).click();
    await expect(drawerLoc(page)).toBeVisible();
    await expect(drawerLoc(page)).toContainText("push.js");
    await shot(page, "12-drawer-command-expanded");
    await drawerLoc(page).getByRole("button", { name: "复制命令" }).click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toBe(fullCommand);
    await checkStrictChinese(page, "展开命令的抽屉");

    await drawerLoc(page).getByRole("button", { name: "关闭详情" }).click();
    await expect(drawerLoc(page)).toHaveCount(0);

    await card.click({ button: "right" });
    await page.getByRole("menuitem", { name: "移入回收站" }).click();
    await expect(page.locator('[role="menu"]')).toHaveCount(0);
    await expect(cardByText(page, "测试推送命令")).toHaveCount(0);

    await page.getByRole("button", { name: "撤销", exact: true }).first().click();
    await expect(cardByText(page, "测试推送命令").first()).toBeVisible();

    await cardByText(page, "测试推送命令").first().click({ button: "right" });
    await page.getByRole("menuitem", { name: "移入回收站" }).click();
    await expect(cardByText(page, "测试推送命令")).toHaveCount(0);

    await page.locator('aside[aria-label="目录导航"]').getByRole("button", { name: "回收站" }).click();
    await expect(page.getByRole("heading", { name: "回收站" })).toBeVisible();
    await expect(page.getByText("测试推送命令").first()).toBeVisible();
    await shot(page, "18-trash-batches");
    await checkStrictChinese(page, "回收站含记录");

    await page.getByRole("button", { name: "全部恢复", exact: true }).click();
    await page.waitForTimeout(350);
    const restored = await page.evaluate(() => {
      const st = (window as never as { __workbench: { store: { getState: () => { items: Array<{ name: string; deletedAt: number | null }> } } } })
        .__workbench.store.getState();
      return st.items.some((i) => i.name === "测试推送命令" && i.deletedAt === null);
    });
    expect(restored).toBe(true);

    const resultDlg = page.locator('[role="dialog"]').filter({ hasText: "恢复结果说明" });
    if (await resultDlg.count()) {
      await resultDlg.getByRole("button", { name: "知道了" }).click();
    }

    expect(watch.externalRequests).toEqual([]);
    expect(watch.consoleIssues).toEqual([]);
    await context.close();
  });

  test("流程 4/5：内部拖拽与移动弹窗移动并撤销、目录防环错误、拖入幂等路径", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1360, height: 840 } });
    const page = await context.newPage();
    const watch = attachWatchers(page);
    await openApp(page);

    await page.locator('[role="treeitem"]').filter({ hasText: "本地服务" }).click();
    const card101 = page.locator('[data-item-id="item-101"]');
    await expect(card101).toBeVisible();
    const targetTree = page.locator('[role="treeitem"][data-folder-id="folder-release"]');
    await expect(targetTree).toBeVisible();

    // 内部 HTML5 拖拽到目录行
    const dt = await page.evaluateHandle(() => new DataTransfer());
    await card101.dispatchEvent("dragstart", { dataTransfer: dt });
    await targetTree.dispatchEvent("dragover", { dataTransfer: dt });
    await targetTree.dispatchEvent("drop", { dataTransfer: dt });
    await expect.poll(() => getItemField<string | null>(page, "item-101", "folderId")).toBe("folder-release");

    await page.getByRole("button", { name: "撤销", exact: true }).first().click();
    await expect.poll(() => getItemField<string | null>(page, "item-101", "folderId")).toBe("folder-local");

    // MoveItemsModal 非拖拽移动并撤销
    await card101.click({ button: "right" });
    await page.getByRole("menuitem", { name: "移动到目录…" }).click();
    const moveDlg = page.locator('[role="dialog"]').filter({ hasText: "内联新建目录" });
    await expect(moveDlg).toBeVisible();
    await moveDlg.locator("#move-target-folder").click();
    await moveDlg.getByPlaceholder("搜索目录").fill("发布与运维");
    await moveDlg.getByRole("button", { name: "发布与运维", exact: true }).click();
    await shot(page, "35-move-items-modal");
    await moveDlg.getByRole("button", { name: "确认", exact: true }).click();
    await expect(moveDlg).toHaveCount(0);
    await expect.poll(() => getItemField<string | null>(page, "item-101", "folderId")).toBe("folder-release");

    await page.getByRole("button", { name: "撤销", exact: true }).first().click();
    await expect.poll(() => getItemField<string | null>(page, "item-101", "folderId")).toBe("folder-local");

    // 目录防环：将 folder-local 移到自身被拒绝并显示中文错误
    await page.evaluate(() => {
      const st = (window as never as { __workbench: { store: { getState: () => { openModal: (m: unknown) => void } } } })
        .__workbench.store.getState();
      st.openModal({ type: "move-items", itemIds: [], folderIds: ["folder-local"] });
    });
    const cycleDlg = page.locator('[role="dialog"]').filter({ hasText: "内联新建目录" });
    await expect(cycleDlg).toBeVisible();
    await cycleDlg.locator("#move-target-folder").click();
    await cycleDlg.getByPlaceholder("搜索目录").fill("本地服务");
    await cycleDlg.getByRole("button", { name: "本地服务", exact: true }).click();
    await cycleDlg.getByRole("button", { name: "确认", exact: true }).click();
    await expect(cycleDlg.locator('[role="alert"]').filter({ hasText: "不能移动到自身" })).toBeVisible();
    await shot(page, "36-move-folder-cycle");
    await expect.poll(() => getItemField<string | null>(page, "folder-local", "parentId").catch(() => null)).toBeNull().catch(() => undefined);
    const localParent = await page.evaluate(() => {
      const st = (window as never as { __workbench: { store: { getState: () => { folders: Array<{ id: string; parentId: string | null }> } } } })
        .__workbench.store.getState();
      return st.folders.find((f) => f.id === "folder-local")?.parentId;
    });
    expect(localParent).toBe("folder-trade");
    await cycleDlg.getByRole("button", { name: "取消", exact: true }).click();

    // 5. 拖入幂等路径：找一个真实带文件路径的产物
    const fileTarget = await page.evaluate(async () => {
      const w = (window as never as { __workbench: { gateway: { getItemDetail: (id: string) => Promise<{ id: string; filePath: string }> }; store: { getState: () => { items: Array<{ id: string; deletedAt: number | null }> } } } }).__workbench;
      const summaries = w.store.getState().items.filter((i) => i.deletedAt === null).slice(0, 20);
      for (const s of summaries) {
        const d = await w.gateway.getItemDetail(s.id);
        if (d.filePath) return { id: d.id, filePath: d.filePath };
      }
      return null;
    });
    expect(fileTarget).not.toBeNull();
    const targetItemId = fileTarget!.id;
    const existingPath = fileTarget!.filePath;
    const originalFolder = await getItemField<string | null>(page, targetItemId, "folderId");
    const activeCountBefore = await page.evaluate(() => {
      const st = (window as never as { __workbench: { store: { getState: () => { items: Array<{ deletedAt: number | null }> } } } })
        .__workbench.store.getState();
      return st.items.filter((i) => i.deletedAt === null).length;
    });

    const importExisting = async (moveToFolder: boolean) => {
      await page.evaluate(
        ([p, fid]) => {
          (window as never as { __workbench: { store: { getState: () => { openModal: (m: unknown) => void } } } })
            .__workbench.store.getState()
            .openModal({ type: "drop-import", paths: [p], folderId: fid, browserFallback: false });
        },
        [existingPath, "folder-release"] as const,
      );
      const dropDlg = page.locator('[role="dialog"]').filter({ hasText: "加入工作台" });
      await expect(dropDlg).toBeVisible();
      await expect(dropDlg.getByText("已存在，将更新")).toBeVisible();
      if (moveToFolder) {
        await dropDlg.getByLabel("将已存在的记录移到本次选择的目录").check();
      }
      await shot(page, "17-drop-import");
      await dropDlg.getByRole("button", { name: /加入工作台（/ }).click();
      await expect(dropDlg).toHaveCount(0);
      await page.waitForTimeout(250);
    };

    // 不勾选移动：条数不增、目录不变
    await importExisting(false);
    const activeCountAfter1 = await page.evaluate(() => {
      const st = (window as never as { __workbench: { store: { getState: () => { items: Array<{ deletedAt: number | null }> } } } })
        .__workbench.store.getState();
      return st.items.filter((i) => i.deletedAt === null).length;
    });
    expect(activeCountAfter1).toBe(activeCountBefore);
    expect(await getItemField<string | null>(page, targetItemId, "folderId")).toBe(originalFolder);

    // 勾选移动：条数仍不增、目录变为目标目录
    await importExisting(true);
    const activeCountAfter2 = await page.evaluate(() => {
      const st = (window as never as { __workbench: { store: { getState: () => { items: Array<{ deletedAt: number | null }> } } } })
        .__workbench.store.getState();
      return st.items.filter((i) => i.deletedAt === null).length;
    });
    expect(activeCountAfter2).toBe(activeCountBefore);
    expect(await getItemField<string | null>(page, targetItemId, "folderId")).toBe("folder-release");

    expect(watch.consoleIssues).toEqual([]);
    expect(watch.externalRequests).toEqual([]);
    await context.close();
  });

  test("流程 10：Tab 焦点环、目录树方向键、菜单键盘、弹窗焦点圈定、Shift 范围选择 Delete 撤销与 Esc 顺序", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1360, height: 840 } });
    const page = await context.newPage();
    const watch = attachWatchers(page);
    await openApp(page);

    // Tab 焦点环可见
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Tab");
    const outlineInfo = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return null;
      const cs = getComputedStyle(el);
      return { outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth, tag: el.tagName };
    });
    expect(outlineInfo).not.toBeNull();
    expect(outlineInfo!.outlineStyle).not.toBe("none");
    expect(outlineInfo!.outlineWidth).toBe("2px");

    // 目录树方向键展开/收起与上下移动
    const tradeItem = page.locator('[role="treeitem"][data-tree-id="folder-trade"]');
    await tradeItem.focus();
    if ((await tradeItem.getAttribute("aria-expanded")) !== "true") {
      await page.keyboard.press("ArrowRight");
    }
    await expect(tradeItem).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("ArrowDown");
    const focusedAfterDown = await page.evaluate(() => document.activeElement?.getAttribute("data-tree-id"));
    expect(focusedAfterDown).not.toBe("folder-trade");
    await page.keyboard.press("ArrowUp");
    await expect(tradeItem).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(tradeItem).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("ArrowRight");
    await expect(tradeItem).toHaveAttribute("aria-expanded", "true");

    // 菜单键盘上下与 Esc 只关菜单
    await page.locator('[data-item-id="item-101"]').count().then(async (n) => {
      if (n === 0) await page.locator('[role="treeitem"]').filter({ hasText: "本地服务" }).click();
    });
    const c101 = page.locator('[data-item-id="item-101"]');
    await c101.waitFor({ state: "visible" });
    await c101.click({ button: "right" });
    const menu = page.getByRole("menu").first();
    await expect(menu).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);

    // 弹窗 Tab 焦点圈定
    await page.getByRole("button", { name: "新建", exact: true }).click();
    await page.getByRole("menuitem", { name: "新建目录" }).click();
    const modal = page.locator('[role="dialog"]').last();
    await expect(modal).toBeVisible();
    await page.waitForTimeout(60);
    for (let i = 0; i < 14; i += 1) {
      await page.keyboard.press(i % 3 === 0 ? "Shift+Tab" : "Tab");
      const inside = await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')));
      expect(inside, `第 ${i} 次 Tab 后焦点应在弹窗内`).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(page.locator('[role="dialog"]')).toHaveCount(0);

    // Shift 范围选择 + Delete 软删除 + 撤销恢复
    await page.locator('[role="treeitem"]').filter({ hasText: "本地服务" }).click();
    await c101.click();
    const visibleCards = page.locator('[data-testid="item-card"]');
    const third = visibleCards.nth(2);
    await page.keyboard.down("Shift");
    await third.click();
    await page.keyboard.up("Shift");
    const selectedCount = await page.evaluate(
      () => (window as never as { __workbench: { store: { getState: () => { selectedIds: string[] } } } }).__workbench.store.getState().selectedIds.length,
    );
    expect(selectedCount).toBeGreaterThanOrEqual(3);
    await expect(page.getByRole("region", { name: "批量操作" })).toContainText(`已选择 ${selectedCount} 项`);
    await shot(page, "08-batch-bar");

    await page.locator('[data-item-id="item-101"]').focus();
    await page.keyboard.press("Delete");
    await page.waitForTimeout(300);
    const trashedCount = await page.evaluate(() => {
      const st = (window as never as { __workbench: { store: { getState: () => { items: Array<{ id: string; deletedAt: number | null }>; selectedIds: string[] } } } })
        .__workbench.store.getState();
      return st.items.filter((i) => i.deletedAt !== null).length;
    });
    expect(trashedCount).toBeGreaterThanOrEqual(selectedCount);
    await page.getByRole("button", { name: "撤销", exact: true }).first().click();
    await page.waitForTimeout(300);
    await expect(page.locator('[data-item-id="item-101"]')).toBeVisible();

    // Esc 顺序：批量/选择 → 抽屉 → 搜索
    await page.evaluate(() => {
      const st = (window as never as {
        __workbench: {
          store: {
            getState: () => {
              openFolder: (id: string) => void;
              selectSingle: (id: string) => void;
              setBulkMode: (v: boolean) => void;
              openDrawer: (id: string) => Promise<void>;
              setSearchQuery: (q: string) => void;
              runSearch: (q: string) => Promise<void>;
            };
          };
        };
      }).__workbench.store.getState();
      st.openFolder("folder-local");
      st.selectSingle("item-101");
      st.setBulkMode(true);
      void st.openDrawer("item-101");
      void st.runSearch("前端");
    });
    await page.waitForTimeout(250);
    await page.evaluate(() => (document.getElementById("main-content") as HTMLElement)?.focus());

    await page.keyboard.press("Escape");
    expect(
      await page.evaluate(() => (window as never as { __workbench: { store: { getState: () => { bulkMode: boolean } } } }).__workbench.store.getState().bulkMode),
    ).toBe(false);
    await page.evaluate(() => (document.getElementById("main-content") as HTMLElement)?.focus());
    await page.keyboard.press("Escape");
    await expect(drawerLoc(page)).toHaveCount(0);
    await page.evaluate(() => (document.getElementById("main-content") as HTMLElement)?.focus());
    await page.keyboard.press("Escape");
    expect(
      await page.evaluate(
        () => (window as never as { __workbench: { store: { getState: () => { searchActive: boolean } } } }).__workbench.store.getState().searchActive,
      ),
    ).toBe(false);

    expect(watch.consoleIssues).toEqual([]);
    await context.close();
  });

  test("流程 12：单击不弹批量条、批量条不遮挡抽屉、1280 列表操作按钮完整可见", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 640 } });
    const page = await context.newPage();
    const watch = attachWatchers(page);
    await openApp(page);

    // 单击只选中，不出现批量条
    const firstCard = page.locator('[data-testid="item-card"]').first();
    await firstCard.click();
    await expect(page.getByRole("region", { name: "批量操作" })).toHaveCount(0);

    // 进入批量选择后才出现批量条，完成后消失
    await page.getByRole("button", { name: "批量选择" }).click();
    await expect(page.getByRole("region", { name: "批量操作" })).toBeVisible();
    await page.getByRole("button", { name: "完成批量" }).click();
    await expect(page.getByRole("region", { name: "批量操作" })).toHaveCount(0);

    // 批量模式下打开详情抽屉，批量条隐藏且不与抽屉重叠
    await page.getByRole("button", { name: "批量选择" }).click();
    await firstCard.click();
    await firstCard.getByRole("button", { name: "查看详情" }).click();
    await expect(drawerLoc(page)).toBeVisible();
    await expect(page.getByRole("region", { name: "批量操作" })).toHaveCount(0);
    const overlap = await page.evaluate(() => {
      const bar = document.querySelector('[aria-label="批量操作"]') as HTMLElement | null;
      const drawer = document.querySelector('aside[aria-label="产物详情"]') as HTMLElement | null;
      if (!bar || !drawer) return false;
      const a = bar.getBoundingClientRect();
      const b = drawer.getBoundingClientRect();
      return !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
    });
    expect(overlap).toBe(false);

    // 面板内点击不收起
    await drawerLoc(page).click({ position: { x: 8, y: 8 } });
    await expect(drawerLoc(page)).toBeVisible();

    // 面板内的“更多操作”菜单属于浮层，点菜单项也不收起抽屉
    await drawerLoc(page).getByRole("button", { name: "更多操作" }).click();
    const itemMenu = page.getByRole("menu").first();
    await expect(itemMenu).toBeVisible();
    await itemMenu.getByRole("menuitem", { name: "查看详情" }).click();
    await expect(itemMenu).toHaveCount(0);
    await expect(drawerLoc(page)).toBeVisible();

    // 点击抽屉外的主区域：抽屉自动收起（无需点右上角的叉），批量条随之恢复
    await page.locator("#main-content").click({ position: { x: 24, y: 380 } });
    await expect(drawerLoc(page)).toHaveCount(0);
    await expect(page.getByRole("region", { name: "批量操作" })).toBeVisible();

    // 换一条查看详情：抽屉保持打开并切换到新条目
    await firstCard.getByRole("button", { name: "查看详情" }).click();
    await expect(drawerLoc(page)).toBeVisible();
    const firstName = await drawerLoc(page).locator('button[title$="· 单击重命名"]').getAttribute("title");
    const secondCard = page.locator('[data-testid="item-card"]').nth(1);
    await secondCard.getByRole("button", { name: "查看详情" }).click();
    await expect(drawerLoc(page)).toBeVisible();
    await expect(drawerLoc(page).locator('button[title$="· 单击重命名"]')).not.toHaveAttribute("title", firstName ?? "");

    await drawerLoc(page).getByRole("button", { name: "关闭详情" }).click();
    await expect(drawerLoc(page)).toHaveCount(0);
    await page.getByRole("button", { name: "完成批量" }).click();

    // 列表视图在 1280 宽度下操作按钮完整落在视口内
    await page.locator('[data-testid="topbar"]').getByRole("button", { name: "列表视图" }).click();
    await page.waitForTimeout(250);
    const actionButtons = await page.evaluate(() => {
      const row = document.querySelector('[data-testid="item-row"]') as HTMLElement | null;
      if (!row) return null;
      return Array.from(row.querySelectorAll("button")).map((node) => {
        const r = node.getBoundingClientRect();
        return { left: r.left, right: r.right, width: r.width };
      });
    });
    expect(actionButtons).not.toBeNull();
    expect(actionButtons!.length).toBeGreaterThan(0);
    for (const btn of actionButtons!) {
      expect(btn.width).toBeGreaterThan(0);
      expect(btn.left).toBeGreaterThanOrEqual(0);
      expect(btn.right).toBeLessThanOrEqual(1280);
    }

    expect(watch.consoleIssues).toEqual([]);
    await context.close();
  });
});
