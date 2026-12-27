import { useId, useState } from "react";
import { useGateway } from "../../api/gateway";
import { useWorkbenchStore } from "../../state/store";
import { copyText } from "../../utils/clipboard";
import { SettingRow } from "./SettingRow";
import shared from "./settings-shared.module.css";
import styles from "./McpSettings.module.css";

export function McpConnectionParams() {
  const gateway = useGateway();
  const settings = useWorkbenchStore((s) => s.settings);
  const clients = useWorkbenchStore((s) => s.clients);
  const portConflictPreview = useWorkbenchStore((s) => s.portConflictPreview);
  const real = useWorkbenchStore((s) => s.capabilities.businessBackend);
  const portInputId = useId();
  const portErrorId = useId();

  const [portInput, setPortInput] = useState(() => String(settings.mcpPort));
  const [portError, setPortError] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const handleApplyPort = async () => {
    const trimmed = portInput.trim();
    const p = Number(trimmed);
    if (!trimmed || !Number.isInteger(p) || p < 1024 || p > 65535) {
      setPortError("端口需为 1024 到 65535 之间的整数。");
      return;
    }
    if (!real && useWorkbenchStore.getState().portConflictPreview) {
      setPortError(`端口 ${p} 已被其他程序占用`);
      return;
    }
    setPortError("");
    try {
      await gateway.updateSettings({ mcpPort: p });
      useWorkbenchStore.getState().pushToast({
        message: real ? "端口设置已应用。" : "端口设置已应用（模拟）",
        tone: "success",
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "端口设置失败，请稍后重试。";
      setPortError(message);
    }
  };

  const handleUseFreePort = async () => {
    setPortError("");
    try {
      const freePort = real ? await gateway.findFreePort() : 17881;
      await gateway.updateSettings({ mcpPort: freePort });
      setPortInput(String(freePort));
      useWorkbenchStore.getState().pushToast({
        message: real ? `已改用空闲端口 ${freePort}。` : `已改用空闲端口 ${freePort}（模拟）`,
        tone: "success",
      });
    } catch (err) {
      setPortError(err instanceof Error ? err.message : "未找到可用端口，请稍后重试。");
    }
  };

  const toggleTokenReveal = async () => {
    if (token !== null) {
      setToken(null);
      return;
    }
    try {
      setToken(await gateway.getTokenForDisplay());
    } catch (err) {
      useWorkbenchStore.getState().pushToast({
        message: err instanceof Error ? err.message : "读取访问口令失败，请稍后重试。",
        tone: "danger",
      });
    }
  };

  const copyToken = async () => {
    try {
      const value = await gateway.getTokenForDisplay();
      const ok = await copyText(value);
      const store = useWorkbenchStore.getState();
      if (ok) store.pushToast({ message: "已复制访问口令", tone: "success" });
      else store.openModal({ type: "text-fallback", title: "手动复制访问口令", text: value });
    } catch (err) {
      useWorkbenchStore.getState().pushToast({
        message: err instanceof Error ? err.message : "复制访问口令失败，请稍后重试。",
        tone: "danger",
      });
    }
  };

  const regenerateToken = () => {
    useWorkbenchStore.getState().openConfirm({
      title: "重新生成访问口令",
      message: real
        ? "重新生成后，旧口令立即失效，已接入的客户端需要重新同步配置。"
        : "重新生成后，旧口令立即失效，已接入的客户端需要重新同步配置。当前预览仅更新内存中的演示口令。",
      confirmLabel: "重新生成口令",
      tone: "normal",
      onConfirm: async () => {
        try {
          await gateway.regenerateToken();
          if (token !== null) setToken(await gateway.getTokenForDisplay());
          useWorkbenchStore.getState().pushToast({
            message: real ? "已重新生成访问口令，已配置客户端需要同步。" : "已重新生成演示口令，已配置客户端需要同步",
            tone: "success",
          });
        } catch (err) {
          useWorkbenchStore.getState().pushToast({
            message: err instanceof Error ? err.message : "重新生成访问口令失败，请稍后重试。",
            tone: "danger",
          });
        }
      },
    });
  };

  const syncAllClients = async () => {
    setSyncing(true);
    try {
      const currentClients = useWorkbenchStore.getState().clients;
      for (const [key, value] of Object.entries(currentClients)) {
        if (value !== "unconfigured") await gateway.applyClientConfig(key);
      }
      useWorkbenchStore.getState().pushToast({ message: "已同步全部已配置客户端", tone: "success" });
    } catch (err) {
      useWorkbenchStore.getState().pushToast({
        message: err instanceof Error ? err.message : "同步客户端配置失败，请稍后重试。",
        tone: "danger",
      });
    } finally {
      setSyncing(false);
    }
  };

  const needsSyncCount = Object.values(clients).filter((v) => v === "needs_sync").length;
  const isConflictError = portError.includes("占用");

  return (
    <section className={shared.card} aria-label="连接参数">
      <h4 className={shared.cardTitle}>连接参数</h4>
      <div className={shared.rows}>
        <SettingRow label="监听地址">
          <div className={shared.valueLine}>
            <span className="raw-text" data-raw-text="true">
              127.0.0.1
            </span>
          </div>
          <p className={shared.hint}>仅允许这台电脑本机访问，不对外网开放</p>
        </SettingRow>
        <SettingRow label="端口" htmlFor={portInputId}>
          <div className={shared.valueLine}>
            <input
              id={portInputId}
              type="number"
              className={`field-input ${styles.portInput}`}
              aria-label="端口"
              aria-invalid={portError ? "true" : undefined}
              aria-describedby={portError ? portErrorId : undefined}
              value={portInput}
              onChange={(e) => {
                setPortInput(e.target.value);
                setPortError("");
              }}
            />
            <button type="button" className="btn" onClick={() => void handleApplyPort()}>
              检查并应用
            </button>
            {isConflictError && (
              <button type="button" className="btn btn-primary" onClick={() => void handleUseFreePort()}>
                改用空闲端口
              </button>
            )}
          </div>
          {portError && (
            <p id={portErrorId} className={`field-error ${styles.inlineError}`}>
              {portError}
            </p>
          )}
          {!real && portConflictPreview && !portError && (
            <p className={shared.hint}>当前已开启端口占用提示预览，应用合法端口时会演示占用错误。</p>
          )}
        </SettingRow>
        <SettingRow label="访问口令">
          <div className={shared.valueLine}>
            <span className={`raw-text ${styles.tokenBox}`} data-raw-text="true">
              {token ?? "••••••••••••"}
            </span>
          </div>
          <div className={shared.btnRow}>
            <button type="button" className="btn btn-sm" onClick={() => void toggleTokenReveal()}>
              {token !== null ? "隐藏口令" : "显示口令"}
            </button>
            <button type="button" className="btn btn-sm" onClick={() => void copyToken()}>
              复制口令
            </button>
            <button type="button" className="btn btn-sm" onClick={regenerateToken}>
              重新生成口令
            </button>
            {needsSyncCount > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={syncing}
                onClick={() => void syncAllClients()}
              >
                {syncing ? "正在同步…" : "同步全部已配置客户端"}
              </button>
            )}
          </div>
        </SettingRow>
      </div>
    </section>
  );
}
