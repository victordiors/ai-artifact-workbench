import { describe, expect, it } from "vitest";
import type { ItemSummary } from "../types/domain";
import { selectVisibleItems } from "./selectors";

function item(id: string, createdAt: number, name: string): ItemSummary {
  return {
    id,
    numericId: 1,
    folderId: null,
    name,
    kind: "file",
    subtype: "doc",
    filePath: `D:\\资料\\${name}.docx`,
    workDir: "D:\\资料",
    description: "",
    pageUrl: "",
    tags: [],
    favorite: false,
    autoLaunch: false,
    autoDelaySec: 0,
    runMode: "in_app",
    icon: "file-text",
    iconColor: "#0B7268",
    exists: true,
    isRunning: false,
    source: "manual",
    sourceClientKey: "manual",
    lastLaunchedAt: null,
    launchCount: 0,
    createdAt,
    updatedAt: createdAt,
    deletedAt: null,
    deletionBatchId: null,
    sortOrder: 1,
  };
}

function visible(sortBy: "createdAt" | "name", sortDir: "asc" | "desc", items: ItemSummary[]) {
  return selectVisibleItems({
    folders: [],
    items,
    route: { page: "library", mode: "all", folderId: null },
    filters: { typeGroup: "all", status: "all", tags: [] },
    searchQuery: "",
    searchActive: false,
    searchScope: "all",
    searchResultIds: null,
    commandMatchIds: [],
    sortBy,
    sortDir,
    favoriteFirst: false,
  }).items;
}

describe("产物排序", () => {
  const items = [item("old", 1000, "乙文件"), item("new", 3000, "甲文件"), item("mid", 2000, "丙文件")];

  it("按加入日期降序时最新在前，升序时最早在前", () => {
    expect(visible("createdAt", "desc", items).map((i) => i.id)).toEqual(["new", "mid", "old"]);
    expect(visible("createdAt", "asc", items).map((i) => i.id)).toEqual(["old", "mid", "new"]);
  });

  it("加入日期相同按名称排序", () => {
    const same = [item("b", 1000, "乙文件"), item("a", 1000, "甲文件")];
    expect(visible("createdAt", "desc", same).map((i) => i.name)).toEqual(["甲文件", "乙文件"]);
  });
});
