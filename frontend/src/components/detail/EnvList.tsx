import { useState } from "react";
import { useWorkbenchStore } from "../../state/store";
import { isSensitiveKey, maskValue } from "../../utils/mask";
import { AppIcon } from "../icons/AppIcon";
import styles from "./EnvList.module.css";

export function EnvList({ env }: { env: Record<string, string> }) {
  const [expanded, setExpanded] = useState(true);
  const revealedEnvKeys = useWorkbenchStore((s) => s.revealedEnvKeys);
  const toggleEnvRevealed = useWorkbenchStore((s) => s.toggleEnvRevealed);
  const entries = Object.entries(env);

  return (
    <div className={styles.wrap}>
      <div className={styles.summaryBar}>
        <span className={styles.summary}>
          {entries.length === 0 ? "未设置环境变量" : `已设置 ${entries.length} 个（敏感值已隐藏）`}
        </span>
        {entries.length > 0 && (
          <button type="button" className="btn btn-sm btn-ghost" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
            {expanded ? "收起列表" : "展开列表"}
          </button>
        )}
      </div>
      {entries.length === 0 && <p className="field-hint">可在编辑弹窗中添加</p>}
      {entries.length > 0 && expanded && (
        <ul className={styles.list}>
          {entries.map(([key, value]) => {
            const sensitive = isSensitiveKey(key);
            const revealed = sensitive ? revealedEnvKeys.includes(key) : true;
            const displayValue = sensitive && !revealed ? maskValue(key, value) : value;
            return (
              <li key={key} className={styles.row}>
                <code className={`raw-text ${styles.key}`} data-raw-text="true">
                  {key}
                </code>
                <div className={styles.valueCell}>
                  <span className={`raw-text ${styles.value}`} data-raw-text="true">
                    {displayValue}
                  </span>
                  {sensitive && (
                    <button
                      type="button"
                      className={`icon-btn ${styles.eyeBtn}`}
                      aria-label={revealed ? "重新隐藏此值" : "临时显示此值"}
                      title={revealed ? "重新隐藏此值" : "临时显示此值"}
                      aria-pressed={revealed}
                      onClick={() => toggleEnvRevealed(key)}
                    >
                      <AppIcon name={revealed ? "eye-off" : "eye"} size={14} />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
