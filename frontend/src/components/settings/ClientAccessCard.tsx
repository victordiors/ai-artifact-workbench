import { useId, useState, type ReactNode } from "react";
import { useGateway } from "../../api/gateway";
import { AppIcon } from "../icons/AppIcon";
import { useWorkbenchStore } from "../../state/store";
import { clientStatusMeta, copyClientConfigText } from "./client-config-utils";
import { ConfigPreviewBlock } from "./ConfigPreviewBlock";
import { SettingRow } from "./SettingRow";
import shared from "./settings-shared.module.css";

interface ClientAccessCardProps {
  title: string;
  targetId: string;
  method: "http" | "stdio";
  description: string;
  pathText: string;
  pathHints?: string[];
  extraAction?: ReactNode;
  defaultOpen?: boolean;
}

export function ClientAccessCard({
  title,
  targetId,
  method,
  description,
  pathText,
  pathHints = [],
  extraAction,
  defaultOpen = false,
}: ClientAccessCardProps) {
  const gateway = useGateway();
  const status = useWorkbenchStore((s) => s.clients[targetId] ?? "unconfigured");
  const real = useWorkbenchStore((s) => s.capabilities.businessBackend);
  const [writing, setWriting] = useState(false);
  const [testing, setTesting] = useState(false);
  const [writeError, setWriteError] = useState("");
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();

  const meta = clientStatusMeta(status);

  const writeConfig = async () => {
    setWriting(true);
    setWriteError("");
    try {
      await gateway.applyClientConfig(targetId);
      useWorkbenchStore.getState().pushToast({
        message: real ? "已写入客户端配置。" : "已完成模拟写入（未修改本机真实配置文件）",
        tone: "success",
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "写入客户端配置失败，请稍后重试。";
      setWriteError(message);
      useWorkbenchStore.getState().pushToast({ message, tone: "danger" });
    } finally {
      setWriting(false);
    }
  };

  const testConnection = async () => {
    setTesting(true);
    try {
      setTestResult(await gateway.testClientConnection(targetId));
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : "测试客户端连接失败，请稍后重试。",
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <section className={shared.card} aria-label={title}>
      <h4 className={shared.cardTitle}>
        <button
          type="button"
          className={shared.accordionHeader}
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((v) => !v)}
        >
          <span className={shared.accordionTitle}>{title}</span>
          <span className={meta.badgeClass}>{meta.label}</span>
          <span className={shared.accordionChevron} aria-hidden="true">
            <AppIcon name={open ? "chevron-up" : "chevron-down"} size={16} />
          </span>
        </button>
      </h4>
      <p className={shared.cardDesc}>{description}</p>
      {open && (
        <div id={bodyId} className={shared.accordionBody}>
          <div className={shared.rows}>
            <SettingRow label="配置路径">
              <span className="raw-text" data-raw-text="true">
                {pathText}
              </span>
              {pathHints.map((hint) => (
                <p key={hint} className={shared.hint}>
                  {hint}
                </p>
              ))}
              {extraAction}
            </SettingRow>
          </div>
          <div className={shared.btnRow} style={{ marginTop: 12 }}>
            <button type="button" className="btn btn-primary" disabled={writing} onClick={() => void writeConfig()}>
              {writing ? "正在写入…" : "一键写入配置"}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => void copyClientConfigText(gateway, targetId, method)}
            >
              复制配置
            </button>
            <button type="button" className="btn" disabled={testing} onClick={() => void testConnection()}>
              {testing ? "正在测试…" : "测试连接"}
            </button>
          </div>
          {writeError && (
            <p className="field-error" role="alert" style={{ marginTop: 8 }}>
              {writeError}
            </p>
          )}
          {testResult && (
            <p className={testResult.ok ? shared.okText : "field-error"} role="status" style={{ marginTop: 8 }}>
              {testResult.message}
            </p>
          )}
          <ConfigPreviewBlock targetId={targetId} method={method} />
        </div>
      )}
    </section>
  );
}
