import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Folder } from "../../types/domain";
import { assertStrictChinese } from "../../test/chinese-text";
import { FolderTreePicker } from "./FolderTreePicker";

function folder(id: string, parentId: string | null, name: string, sortOrder = 1): Folder {
  return {
    id,
    parentId,
    name,
    icon: "folder",
    iconColor: "#0B7268",
    linkedPath: "",
    sortOrder,
    createdAt: 1,
    updatedAt: 1,
    deletedAt: null,
    deletionBatchId: null,
  };
}

const folders: Folder[] = [
  folder("trade", null, "电商业务", 1),
  folder("local", "trade", "本地服务", 1),
  folder("release", "trade", "发布与运维", 2),
  folder("data", null, "数据处理", 2),
];

afterEach(() => {
  cleanup();
});

describe("FolderTreePicker", () => {
  it("根级目录固定在最上方，默认只显示第一层目录，点箭头才展开或收起", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<FolderTreePicker folders={folders} value={null} onChange={onChange} ariaLabel="选择目录" />);

    await user.click(screen.getByLabelText(/选择目录/));
    const tree = screen.getByRole("tree", { name: "目录选项" });
    const buttons = Array.from(tree.querySelectorAll<HTMLButtonElement>("button")).map((b) => b.textContent?.trim());
    expect(buttons[0]).toBe("根级目录");
    expect(screen.getByRole("button", { name: "电商业务" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "数据处理" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "本地服务" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "展开「电商业务」" }));
    expect(screen.getByRole("button", { name: "本地服务" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "发布与运维" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "收起「电商业务」" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "本地服务" }));
    expect(onChange).toHaveBeenCalledWith("local");
    expect(screen.queryByRole("tree", { name: "目录选项" })).toBeNull();
    assertStrictChinese(document.body);
  });

  it("搜索时只显示匹配目录并自动展开上级路径，无匹配时给出中文提示", async () => {
    const user = userEvent.setup();
    render(<FolderTreePicker folders={folders} value="trade" onChange={() => undefined} ariaLabel="选择目录" />);
    await user.click(screen.getByLabelText(/选择目录/));
    const search = screen.getByPlaceholderText("搜索目录");
    await user.type(search, "发布");
    expect(screen.getByRole("button", { name: "发布与运维" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "电商业务" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "数据处理" })).toBeNull();
    expect(screen.queryByRole("button", { name: "本地服务" })).toBeNull();

    await user.clear(search);
    await user.type(search, "不存在目录");
    expect(screen.getByText("没有找到匹配的目录")).toBeInTheDocument();
    assertStrictChinese(document.body);
  });

  it("排除自身与后代后不再显示，选中根级目录返回空值", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <FolderTreePicker
        folders={folders}
        value="data"
        onChange={onChange}
        ariaLabel="上级目录"
        excludeIds={new Set(["trade", "local", "release"])}
      />,
    );
    expect(screen.getByLabelText(/上级目录/)).toHaveTextContent("数据处理");
    await user.click(screen.getByLabelText(/上级目录/));
    expect(screen.queryByRole("button", { name: "电商业务" })).toBeNull();
    expect(screen.getByRole("button", { name: "数据处理" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "根级目录" }));
    expect(onChange).toHaveBeenCalledWith(null);
    assertStrictChinese(document.body);
  });
});
