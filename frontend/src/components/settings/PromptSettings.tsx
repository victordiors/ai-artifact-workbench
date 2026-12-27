import { useEffect, useState } from "react";
import { useGateway } from "../../api/gateway";
import { DEFAULT_PROMPT_EXTRA } from "../../mock/seed-data";
import { useWorkbenchStore } from "../../state/store";
import { AppIcon } from "../icons/AppIcon";
import shared from "./settings-shared.module.css";
import styles from "./PromptSettings.module.css";

export interface PromptSettingsProps {
  onDirtyChange?: (dirty: boolean) => void;
}

const FIXED_RULES = [
  "不能删除用户电脑上的任何原文件；「移除」与「清空回收站」只删工作台记录；",
  "添加、修改、删除记录前必须先核对目标，优先使用工具返回的数字编号或先查询列表；",
  "写入或修改后如实汇报结果，失败时说明原因与可采取的下一步，不虚构成功；",
  "不把完整命令或敏感环境变量内容写入外部汇报或多余日志（本工作台界面同样默认隐藏命令）。",
];

export function PromptSettings({ onDirtyChange }: PromptSettingsProps) {
  const gateway = useGateway();
  const promptSaved = useWorkbenchStore((s) => s.settings.promptSaved);
  const initialText = promptSaved || DEFAULT_PROMPT_EXTRA;
  const [draft, setDraft] = useState(initialText);
  const [savedBase, setSavedBase] = useState(initialText);
  const [busy, setBusy] = useState(false);

  const dirty = draft !== savedBase;

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  const handleSave = async () => {
    setBusy(true);
    try {
      await gateway.updateSettings({ promptExtra: draft, promptSaved: draft });
      setSavedBase(draft);
      useWorkbenchStore.getState().pushToast({
        message: "附加约定已保存，将随使用指南立即提供给 AI",
        tone: "success",
      });
    } catch (err) {
      useWorkbenchStore.getState().pushToast({
        message: err instanceof Error ? err.message : "保存附加约定失败，请稍后重试。",
        tone: "danger",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={shared.stack}>
      <div className={shared.pageHeader}>
        <h3 className={shared.pageTitle}>AI 推送约定</h3>
        <p className={shared.pageDesc}>这里的约定会随使用指南提供给智能体，安全约束始终生效且不可关闭。</p>
      </div>

      <section className={shared.card} aria-label="固定安全约束">
        <h4 className={shared.cardTitle}>
          <AppIcon name="lock" size={15} />
          <span>固定安全约束（不可关闭）</span>
        </h4>
        <ul className={shared.list}>
          {FIXED_RULES.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      </section>

      <section className={shared.card} aria-label="自定义附加约定">
        <h4 className={shared.cardTitle}>附加约定（可自定义）</h4>
        <textarea
          className="field-textarea"
          aria-label="附加约定"
          rows={4}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <div className={styles.statusRow}>
          {dirty ? (
            <span className="badge badge-warning">未保存更改</span>
          ) : (
            <span className="badge">已保存</span>
          )}
          <div className={shared.btnRow}>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => setDraft(DEFAULT_PROMPT_EXTRA)}
            >
              恢复默认文本
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!dirty || busy}
              onClick={() => void handleSave()}
            >
              {busy ? "正在保存…" : "保存并应用"}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
