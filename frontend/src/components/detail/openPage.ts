import { getActiveGateway, useWorkbenchStore } from "../../state/store";

/** 通过网关用系统默认浏览器打开产物页面，并统一处理提示与错误。 */
export async function openItemPageWithFeedback(itemId: string, pageUrl: string): Promise<void> {
  if (!pageUrl) return;
  const store = useWorkbenchStore.getState();
  try {
    await getActiveGateway().openItemPage(itemId);
    if (!store.capabilities.businessBackend) {
      store.pushToast({ message: "预览环境未真实打开浏览器，桌面端将用默认浏览器打开该页面", tone: "info" });
    }
  } catch (err) {
    store.pushToast({
      message: err instanceof Error && err.message ? err.message : "打开页面失败，请稍后重试。",
      tone: "danger",
    });
  }
}
