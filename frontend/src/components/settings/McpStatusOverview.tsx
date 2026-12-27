import { useState } from "react";
import { useGateway } from "../../api/gateway";
import { useWorkbenchStore } from "../../state/store";
import { SettingRow } from "./SettingRow";
import shared from "./settings-shared.module.css";

export function McpStatusOverview() {
  const gateway = useGateway();
  const mcpEnabled = useWorkbenchStore((s) => s.settings.mcpEnabled);
  const clients = useWorkbenchStore((s) => s.clients);
  const real = useWorkbenchStore((s) => s.capabilities.businessBackend);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const statusValues = Object.values(clients);
  const consistentCount = statusValues.filter((v) => v === "consistent").length;
  const unconfiguredCount = statusValues.filter((v) => v === "unconfigured").length;
  const needsSyncCount = statusValues.filter((v) => v === "needs_sync").length;

  const runTestConnection = async () => {
    setTesting(true);
    try {
      const result = await gateway.testMcpConnection();
      setTestResult(result);
      if (real) {
        useWorkbenchStore.getState().pushToast({
          message: result.message,
          tone: result.ok ? "success" : "danger",
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "连接测试失败，请稍后重试。";
      setTestResult({ ok: false, message });
      if (real) {
        useWorkbenchStore.getState().pushToast({ message, tone: "danger" });
      }
    } finally {
      setTesting(false);
    }
  };

  return (
    <section className={shared.card} aria-label="客户端配置状态">
      <h4 className={shared.cardTitle}>{real ? "客户端配置状态" : "状态总览"}</h4>
      <div className={shared.rows}>
        <SettingRow label="运行状态">
          <span className={mcpEnabled ? "badge badge-accent" : "badge"}>{mcpEnabled ? "运行中" : "未开启"}</span>
        </SettingRow>
        <SettingRow label="已注册能力">
          <span>12 个工具与 1 个使用指南</span>
        </SettingRow>
        <SettingRow label={real ? "客户端配置" : "当前演示连接"}>
          <span>
            {`${consistentCount} 个客户端配置一致，${unconfiguredCount} 个未配置`}
            {needsSyncCount > 0 ? `，另有 ${needsSyncCount} 个需要同步` : ""}
          </span>
        </SettingRow>
        <SettingRow label="连接测试">
          <div className={shared.valueLine}>
            <button type="button" className="btn" disabled={testing} onClick={() => void runTestConnection()}>
              {testing ? "正在测试…" : "测试连接"}
            </button>
          </div>
          {testResult && (
            <p className={testResult.ok ? shared.okText : "field-error"} role="status">
              {testResult.message}
            </p>
          )}
        </SettingRow>
      </div>
      <ul className={shared.list}>
        <li>查询与浏览：查看目录结构、列出目录内产物、读取产物详情</li>
        <li>运行与控制：启动产物、停止任务、查询运行状态与历史</li>
        <li>目录与资料：新建或调整目录、移动与整理产物记录</li>
        <li>推送与约定：接收智能体推送、读取推送约定与安全约束</li>
      </ul>
    </section>
  );
}
