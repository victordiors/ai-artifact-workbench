import { useState } from "react";
import { useGateway } from "../../api/gateway";
import { useWorkbenchStore } from "../../state/store";
import { AppIcon } from "../icons/AppIcon";
import { copyClientConfigText } from "./client-config-utils";
import shared from "./settings-shared.module.css";
import styles from "./ClientsSettings.module.css";

interface ConfigPreviewBlockProps {
  targetId: string;
  method: "http" | "stdio";
}

export function ConfigPreviewBlock({ targetId, method }: ConfigPreviewBlockProps) {
  const gateway = useGateway();
  const real = useWorkbenchStore((s) => s.capabilities.businessBackend);
  const [open, setOpen] = useState(false);
  const [revealToken, setRevealToken] = useState(false);

  return (
    <div style={{ marginTop: 12 }}>
      <button
        type="button"
        className="btn btn-sm"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <AppIcon name={open ? "chevron-down" : "chevron-right"} size={14} />
        <span>连接配置原文</span>
      </button>
      {open && (
        <div className={styles.previewBody}>
          <p className={shared.hint}>以下内容为机器可读的原始格式，请按说明整体替换或合并。</p>
          <pre className={`raw-text ${shared.codeBox} ${styles.codeBox}`} data-raw-text="true">
            {gateway.getClientConfigPreview(targetId, method, revealToken)}
          </pre>
          <div className={shared.btnRow}>
            <button
              type="button"
              className="btn btn-sm"
              aria-pressed={revealToken}
              onClick={() => setRevealToken((v) => !v)}
            >
              {revealToken ? "隐藏口令预览" : "显示口令后预览"}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void copyClientConfigText(gateway, targetId, method)}
            >
              复制配置原文
            </button>
          </div>
          <p className={shared.hint}>
            {real ? "配置内容含访问口令，请妥善保管，不要分享给他人" : "当前为演示口令，不会写入任何本机软件"}
          </p>
        </div>
      )}
    </div>
  );
}
