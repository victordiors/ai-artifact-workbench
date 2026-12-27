import { useEffect, useId, useState } from "react";
import { useGateway } from "../../api/gateway";
import { useWorkbenchStore } from "../../state/store";
import { getParentPath, joinWindowsPath } from "../../utils/path";
import { copyClientConfigText } from "./client-config-utils";
import { ConfigPreviewBlock } from "./ConfigPreviewBlock";
import { SettingRow } from "./SettingRow";
import shared from "./settings-shared.module.css";

const MANUAL_STEPS = [
  "选择需要的方式，点击「复制配置原文」复制对应的配置内容。",
  "在目标客户端的配置中找到对应服务段落，整体替换或合并粘贴的内容。",
  "保存客户端配置后重新加载会话，让新配置生效。",
  "回到对应接入卡点击「测试连接」，确认连接正常后再开始使用。",
];

export function ManualClientConfigCard() {
  const gateway = useGateway();
  const mcpHost = useWorkbenchStore((s) => s.settings.mcpHost);
  const mcpPort = useWorkbenchStore((s) => s.settings.mcpPort);
  const real = useWorkbenchStore((s) => s.capabilities.businessBackend);
  const appExePath = useWorkbenchStore((s) => s.settings.appExePath ?? "");
  const defaultBridgePath =
    real && appExePath
      ? joinWindowsPath(getParentPath(appExePath), "mcp-bridge.exe")
      : "C:\\Tools\\AIArtifactWorkbench\\mcp-bridge.exe";
  const [method, setMethod] = useState<"http" | "stdio">("http");
  const [bridgePath, setBridgePath] = useState(defaultBridgePath);
  useEffect(() => {
    setBridgePath(defaultBridgePath);
  }, [defaultBridgePath]);
  const [helpOpen, setHelpOpen] = useState(false);
  const bridgeInputId = useId();

  return (
    <section className={shared.card} aria-label="手动复制配置">
      <div className={shared.cardHeader}>
        <h4 className={shared.cardTitle}>手动复制配置</h4>
        <span className="badge">人工粘贴方式</span>
      </div>
      <p className={shared.cardDesc}>适合不支持自动写入的客户端，按所选方式复制完整配置后手动粘贴。</p>

      <div className={shared.rows}>
        <SettingRow label="配置方式">
          <div className={shared.segGroup} role="group" aria-label="连接配置方式">
            <button
              type="button"
              className={`btn btn-sm ${shared.segBtn}`}
              aria-pressed={method === "http"}
              onClick={() => setMethod("http")}
            >
              网络直连（推荐）
            </button>
            <button
              type="button"
              className={`btn btn-sm ${shared.segBtn}`}
              aria-pressed={method === "stdio"}
              onClick={() => setMethod("stdio")}
            >
              标准输入输出方式（备选）
            </button>
          </div>
        </SettingRow>

        {method === "http" ? (
          <>
            <SettingRow label="监听地址">
              <span className="raw-text" data-raw-text="true">
                {mcpHost || "127.0.0.1"}
              </span>
            </SettingRow>
            <SettingRow label="端口">
              <span>{mcpPort}</span>
            </SettingRow>
          </>
        ) : (
          <SettingRow label="桥接程序路径" htmlFor={bridgeInputId}>
            <input
              id={bridgeInputId}
              className="field-input raw-text"
              aria-label="桥接程序路径"
              data-raw-text="true"
              value={bridgePath}
              onChange={(e) => setBridgePath(e.target.value)}
            />
            {bridgePath.includes(" ") && (
              <p className="field-hint">路径包含空格时，复制出的客户端配置会自动加上引号；手动粘贴时请保留引号。</p>
            )}
          </SettingRow>
        )}
      </div>

      <div className={shared.btnRow} style={{ marginTop: 12 }}>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void copyClientConfigText(gateway, "trae-global", method)}
        >
          复制配置原文
        </button>
        <button
          type="button"
          className="btn"
          aria-expanded={helpOpen}
          onClick={() => setHelpOpen((v) => !v)}
        >
          查看说明
        </button>
      </div>

      {helpOpen && (
        <ol className={shared.list}>
          {MANUAL_STEPS.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      )}

      <ConfigPreviewBlock targetId="trae-global" method={method} />
    </section>
  );
}
