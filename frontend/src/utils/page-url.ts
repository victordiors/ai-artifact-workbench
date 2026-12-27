/**
 * 校验并规范化页面地址；空字符串表示未配置，非法时抛出中文错误。
 * 规则与后端 model.NormalizePageURL 保持一致：支持 http/https，无协议时自动补 http://。
 */
export function normalizePageUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return "";
  if (Array.from(trimmed).length > 2048) throw new Error("页面地址不能超过 2048 个字符。");
  if (/[\s\\]/.test(trimmed)) throw new Error("页面地址格式不正确，请填写完整的网页地址。");
  const candidate = trimmed.includes("://") ? trimmed : `http://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error("页面地址格式不正确，请填写完整的网页地址。");
  }
  if (!parsed.host) throw new Error("页面地址格式不正确，请填写完整的网页地址。");
  const schemeEnd = candidate.indexOf("://");
  const scheme = candidate.slice(0, schemeEnd).toLowerCase();
  if (scheme !== "http" && scheme !== "https") throw new Error("页面地址仅支持普通网页链接，不支持其他协议。");
  return `${scheme}://${candidate.slice(schemeEnd + 3)}`;
}
