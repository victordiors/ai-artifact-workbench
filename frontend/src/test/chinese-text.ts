export const ALLOWED_LATIN_PATTERN = /PowerShell|CMD|MCP|AI|PDF|Trae|Codex/g;

export function collectLatinViolations(root: ParentNode): string[] {
  const violations: string[] = [];
  const doc = root.nodeType === Node.DOCUMENT_NODE ? (root as Document) : (root as Node).ownerDocument;
  if (!doc) return violations;
  const walker = doc.createTreeWalker(root as Node, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest('[data-raw-text="true"]')) return NodeFilter.FILTER_REJECT;
      if (parent.tagName === "SCRIPT" || parent.tagName === "STYLE") return NodeFilter.FILTER_REJECT;
      if (!node.textContent?.trim()) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const seen: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    seen.push(current as Text);
    current = walker.nextNode();
  }
  for (const textNode of seen) {
    const cleaned = (textNode.textContent ?? "").replace(ALLOWED_LATIN_PATTERN, "");
    if (/[A-Za-z]/.test(cleaned)) violations.push(cleaned.trim());
  }
  return violations;
}

export function assertStrictChinese(root: ParentNode): void {
  const violations = collectLatinViolations(root);
  if (violations.length > 0) {
    throw new Error(`界面出现非白名单英文文字：${Array.from(new Set(violations)).slice(0, 12).join(" | ")}`);
  }
}
