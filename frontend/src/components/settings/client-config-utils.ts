import { useWorkbenchStore } from "../../state/store";
import type { ClientStatus } from "../../types/domain";
import type { WorkbenchGateway } from "../../types/gateway";
import { copyText } from "../../utils/clipboard";

export function clientStatusMeta(status: ClientStatus): { label: string; badgeClass: string } {
  if (status === "consistent") return { label: "配置一致", badgeClass: "badge badge-accent" };
  if (status === "needs_sync") return { label: "需要同步", badgeClass: "badge badge-warning" };
  return { label: "未配置", badgeClass: "badge" };
}

export async function copyClientConfigText(
  gateway: WorkbenchGateway,
  targetId: string,
  method: "http" | "stdio",
): Promise<void> {
  const store = useWorkbenchStore.getState();
  try {
    const text = await gateway.copyClientConfigPreview(targetId, method);
    const ok = await copyText(text);
    if (ok) store.pushToast({ message: "已复制配置原文（含访问口令，请妥善保管）", tone: "success" });
    else store.openModal({ type: "text-fallback", title: "手动复制连接配置", text });
  } catch (err) {
    store.pushToast({
      message: err instanceof Error ? err.message : "复制配置原文失败，请稍后重试。",
      tone: "danger",
    });
  }
}
