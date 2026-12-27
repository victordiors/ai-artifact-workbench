import { describe, expect, it } from "vitest";
import { defaultItemNameForPath, isMachineLikeName, makeUniqueName, suggestReadableName } from "./naming";

describe("命名质量", () => {
  it("识别哈希、UUID、时间戳与长随机串为机器式名称，正常名称不受影响", () => {
    expect(isMachineLikeName("0b_1.jpg")).toBe(false);
    expect(isMachineLikeName("季度对账明细")).toBe(false);
    expect(isMachineLikeName("InvoiceTool")).toBe(false);
    expect(isMachineLikeName("a3f9c2e1b4d7f6a8.png")).toBe(true);
    expect(isMachineLikeName("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
    expect(isMachineLikeName("1766731200000")).toBe(true);
    expect(isMachineLikeName("img_20261226123456")).toBe(true);
  });

  it("建议名称优先使用所在文件夹，通用目录则用类型与日期", () => {
    const now = new Date(2026, 11, 26);
    expect(suggestReadableName("D:\\资料\\20261226\\a3f9c2e1b4d7f6a8.png", "image", now)).toBe("20261226 · 图片");
    expect(suggestReadableName("C:\\Users\\demo\\Downloads\\a3f9c2e1b4d7f6a8.pdf", "pdf", now)).toBe(
      "PDF 文档 · 12月26日",
    );
  });

  it("默认登记名称：文件名可读时沿用文件名，机器编号时才替换为建议名称", () => {
    const now = new Date(2026, 11, 26);
    expect(defaultItemNameForPath("D:\\资料\\季度对账明细.pdf", "pdf", now)).toBe("季度对账明细");
    expect(defaultItemNameForPath("D:\\资料\\20261226\\a3f9c2e1b4d7f6a8.png", "image", now)).toBe("20261226 · 图片");
  });

  it("同批重名时追加序号，避免互相覆盖", () => {
    expect(makeUniqueName("说明", [])).toBe("说明");
    expect(makeUniqueName("说明", ["说明"])).toBe("说明（2）");
    expect(makeUniqueName("说明", ["说明", "说明（2）"])).toBe("说明（3）");
  });
});
