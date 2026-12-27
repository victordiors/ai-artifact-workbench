import { useState } from "react";
import { useGateway } from "../../api/gateway";
import { useWorkbenchStore } from "../../state/store";
import { AppIcon } from "../icons/AppIcon";
import shared from "./settings-shared.module.css";
import styles from "./PreviewScenarioSection.module.css";

export function PreviewScenarioSection() {
  const gateway = useGateway();
  const businessBackend = useWorkbenchStore((s) => s.capabilities.businessBackend);
  const previewLoading = useWorkbenchStore((s) => s.previewLoading);
  const portConflictPreview = useWorkbenchStore((s) => s.portConflictPreview);
  const [expanded, setExpanded] = useState(true);

  if (businessBackend) return null;

  const pushToast = (message: string, tone: "info" | "success" | "warning" = "info") => {
    useWorkbenchStore.getState().pushToast({ message, tone });
  };

  const toggleLoading = async () => {
    const next = !previewLoading;
    await gateway.previewScenario.setLoadingPreview(next);
    pushToast(next ? "已开启骨架加载预览，列表与详情将显示骨架块" : "已关闭骨架加载预览");
  };

  const togglePortConflict = async () => {
    const next = !portConflictPreview;
    await gateway.previewScenario.setPortConflictPreview(next);
    pushToast(
      next ? "已开启端口占用提示预览，可在 MCP 服务页测试端口冲突" : "已关闭端口占用提示预览",
    );
  };

  const loadStress = async () => {
    await gateway.previewScenario.loadStressItems(1000);
    pushToast("已载入一千条测试数据", "success");
  };

  const resetDemo = () => {
    useWorkbenchStore.getState().openConfirm({
      title: "恢复默认演示数据",
      message: "恢复默认演示数据会清空当前预览中的所有改动，确定恢复吗？",
      confirmLabel: "恢复默认数据",
      tone: "normal",
      onConfirm: async () => {
        await gateway.previewScenario.resetDemoData();
        useWorkbenchStore.getState().pushToast({ message: "已恢复默认演示数据", tone: "success" });
      },
    });
  };

  const simulateFailure = async () => {
    await gateway.previewScenario.simulateFailureDemo();
    useWorkbenchStore.getState().setRunPanelExpanded(true);
    pushToast("已触发运行失败演示，可在底部运行面板查看输出", "warning");
  };

  return (
    <section className={shared.card} aria-label="界面状态预览">
      <div className={shared.cardHeader} style={{ marginBottom: expanded ? 0 : undefined }}>
        <button
          type="button"
          className={styles.toggleBtn}
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          <AppIcon name={expanded ? "chevron-down" : "chevron-right"} size={15} />
          <span>界面状态预览</span>
        </button>
        <span className="badge">仅预览环境</span>
      </div>
      {expanded && (
        <div className={styles.body}>
          <p className={shared.hint}>以下操作只改变当前内存中的演示状态，方便核对加载、异常与大数据量界面。</p>
          <div className={shared.btnRow} style={{ marginTop: 12 }}>
            <button type="button" className="btn btn-sm" onClick={() => void toggleLoading()}>
              切换骨架加载预览
            </button>
            <button type="button" className="btn btn-sm" onClick={() => void togglePortConflict()}>
              切换端口占用提示
            </button>
            <button type="button" className="btn btn-sm" onClick={() => void loadStress()}>
              载入一千条测试数据
            </button>
            <button type="button" className="btn btn-sm" onClick={resetDemo}>
              恢复默认演示数据
            </button>
            <button type="button" className="btn btn-sm" onClick={() => void simulateFailure()}>
              模拟一次运行失败
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
