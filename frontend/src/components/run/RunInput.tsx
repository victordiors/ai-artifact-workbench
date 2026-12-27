import { useEffect, useState, type KeyboardEvent } from "react";
import type { RunSession } from "../../types/domain";
import { getActiveGateway, useWorkbenchStore } from "../../state/store";
import { AppIcon } from "../icons/AppIcon";
import styles from "./RunInput.module.css";

export interface RunInputProps {
  run?: RunSession;
}

export function RunInput({ run }: RunInputProps) {
  const [draft, setDraft] = useState("");
  const runId = run?.id;

  useEffect(() => {
    setDraft("");
  }, [runId]);

  const canInput = Boolean(run && run.status === "running" && run.acceptsInput);
  const placeholder = canInput
    ? "输入内容后按回车发送"
    : run && run.status === "running" && !run.acceptsInput
      ? "该进程不支持交互输入"
      : "任务已结束，可点击重跑再次运行";

  const send = async () => {
    if (!run || !canInput) return;
    const text = draft.trim();
    if (!text) return;
    try {
      await getActiveGateway().sendRunInput(run.id, draft);
      setDraft("");
    } catch (err) {
      useWorkbenchStore.getState().pushToast({
        message: err instanceof Error ? err.message : "发送失败",
        tone: "warning",
      });
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const composing = e.nativeEvent.isComposing || e.keyCode === 229;
    if (e.key === "Enter" && !composing && canInput) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <div className={styles.bar}>
      <span className={styles.prompt} aria-hidden="true">&gt; </span>
      <input
        type="text"
        className={`${styles.input} raw-text`}
        aria-label="运行输入"
        placeholder={placeholder}
        disabled={!canInput}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={handleKeyDown}
      />
      <button type="button" className="btn btn-primary btn-sm" disabled={!canInput} onClick={() => void send()}>
        <AppIcon name="send" size={13} />
        发送
      </button>
    </div>
  );
}
