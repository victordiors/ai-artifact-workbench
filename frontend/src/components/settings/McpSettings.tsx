import { useEffect, useRef, useState } from "react";
import { useGateway } from "../../api/gateway";
import { useWorkbenchStore } from "../../state/store";
import { Switch } from "../common/Switch";
import { McpConnectionParams } from "./McpConnectionParams";
import { McpStatusOverview } from "./McpStatusOverview";
import { PreviewNotice } from "./PreviewNotice";
import { SettingRow } from "./SettingRow";
import shared from "./settings-shared.module.css";

export function McpSettings() {
  const gateway = useGateway();
  const mcpEnabled = useWorkbenchStore((s) => s.settings.mcpEnabled);
  const real = useWorkbenchStore((s) => s.capabilities.businessBackend);
  const [starting, setStarting] = useState(false);
  const timerRef = useRef<number | null>(null);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => () => clearTimer(), []);

  const reportError = (err: unknown, fallback: string) => {
    useWorkbenchStore.getState().pushToast({
      message: err instanceof Error ? err.message : fallback,
      tone: "danger",
    });
  };

  const handleMcpSwitch = (next: boolean) => {
    clearTimer();
    if (next) {
      setStarting(true);
      if (real) {
        void gateway
          .updateSettings({ mcpEnabled: true })
          .catch((err) => reportError(err, "开启本机 MCP 服务失败，请稍后重试。"))
          .finally(() => setStarting(false));
        return;
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        void gateway.updateSettings({ mcpEnabled: true }).finally(() => setStarting(false));
      }, 400);
    } else {
      setStarting(false);
      if (real) {
        void gateway
          .updateSettings({ mcpEnabled: false })
          .catch((err) => reportError(err, "关闭本机 MCP 服务失败，请稍后重试。"));
      } else {
        void gateway.updateSettings({ mcpEnabled: false });
      }
    }
  };

  return (
    <div className={shared.stack}>
      {!real && <PreviewNotice />}
      <div className={shared.pageHeader}>
        <h3 className={shared.pageTitle}>MCP 服务</h3>
      </div>

      <section className={shared.card} aria-label="本机服务开关">
        <div className={shared.rows}>
          <SettingRow label="启用本机 MCP 服务">
            <div className={shared.valueLine}>
              <Switch checked={mcpEnabled || starting} onChange={handleMcpSwitch} label="启用本机 MCP 服务" />
              {starting ? (
                <span className="badge badge-warning">正在启动…</span>
              ) : mcpEnabled ? (
                <span className="badge badge-accent">服务运行中</span>
              ) : (
                <span className="badge">服务未开启</span>
              )}
            </div>
            <p className={shared.hint}>开启后本机客户端可通过下方监听地址连接，关闭后正在运行的客户端将无法继续调用。</p>
          </SettingRow>
        </div>
      </section>

      <McpConnectionParams />
      <McpStatusOverview />
    </div>
  );
}
