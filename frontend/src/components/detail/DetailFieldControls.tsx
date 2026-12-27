import { useEffect, useId, useState } from "react";
import type { ItemSummary } from "../../types/domain";
import { getActiveGateway, useWorkbenchStore } from "../../state/store";
import { chooseDirectory } from "../../api/shell-bridge";
import { getParentPath } from "../../utils/path";
import { Switch } from "../common/Switch";
import styles from "./DetailDrawer.module.css";

function errorText(err: unknown, fallback: string): string {
  const msg = err instanceof Error ? err.message : "";
  return msg && !/[A-Za-z]/.test(msg) ? msg : fallback;
}

export function WorkDirControl({ item }: { item: ItemSummary }) {
  const folders = useWorkbenchStore((s) => s.folders);
  const real = useWorkbenchStore((s) => s.capabilities.businessBackend);
  const [draft, setDraft] = useState(item.workDir);
  const [error, setError] = useState("");
  const errorId = useId();

  useEffect(() => {
    setDraft(item.workDir);
    setError("");
  }, [item.id, item.workDir]);

  const saveWorkDir = async (value: string) => {
    setError("");
    try {
      const updated = await getActiveGateway().updateItem(item.id, { workDir: value.trim() });
      setDraft(updated.workDir);
      await useWorkbenchStore.getState().refreshDrawer();
    } catch (err) {
      setError(errorText(err, "保存工作目录失败，请稍后重试"));
    }
  };

  const linkedPath = folders.find((f) => f.id === item.folderId)?.linkedPath ?? "";
  const defaultDir = item.filePath ? getParentPath(item.filePath) : linkedPath;

  const handleBrowse = async () => {
    const chosen = await chooseDirectory("选择工作目录");
    if (chosen) {
      setDraft(chosen);
      await saveWorkDir(chosen);
    } else if (!real) {
      useWorkbenchStore.getState().pushToast({
        message: "当前预览环境无法弹出系统目录框，请直接输入路径",
        tone: "info",
      });
    }
  };

  const openCurrentDir = async () => {
    const target = (draft.trim() || defaultDir).trim();
    const store = useWorkbenchStore.getState();
    if (!real) {
      store.pushToast({ message: "预览阶段未打开目录，未访问磁盘", tone: "info" });
      return;
    }
    if (!target) {
      store.pushToast({ message: "当前没有可打开的工作目录。", tone: "warning" });
      return;
    }
    try {
      await getActiveGateway().openDirectory(target);
    } catch (err) {
      store.pushToast({
        message: err instanceof Error && err.message ? err.message : "打开目录失败，请稍后重试。",
        tone: "danger",
      });
    }
  };

  return (
    <div
      className={styles.stack}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) void saveWorkDir(draft);
      }}
    >
      <div data-raw-text="true" className="raw-text">
        <input
          type="text"
          className="field-input"
          value={draft}
          aria-label="工作目录"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
              e.preventDefault();
              void saveWorkDir(draft);
            }
          }}
        />
      </div>
      <div className={styles.buttonGroup}>
        <button type="button" className="btn btn-sm" onClick={() => void handleBrowse()}>
          浏览…
        </button>
        <button type="button" className="btn btn-sm" onClick={() => void saveWorkDir(defaultDir)}>
          使用默认目录
        </button>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={() => void openCurrentDir()}
        >
          打开目录
        </button>
      </div>
      {error && (
        <p id={errorId} className="field-error" role="alert">
          {error}
        </p>
      )}
      <p className="field-hint">留空时依次使用关联项目目录、文件所在目录（命令类使用当前用户目录）</p>
    </div>
  );
}

export function AutoLaunchControl({ item }: { item: ItemSummary }) {
  const [delayDraft, setDelayDraft] = useState(String(item.autoDelaySec));
  const [delayError, setDelayError] = useState("");
  const errorId = useId();

  useEffect(() => {
    setDelayDraft(String(item.autoDelaySec));
    setDelayError("");
  }, [item.id, item.autoDelaySec]);

  const commitDelay = async () => {
    const trimmed = delayDraft.trim();
    if (!/^\d+$/.test(trimmed)) {
      setDelayError("延迟秒数需为 0 到 300 之间的整数。");
      return;
    }
    const sec = Number(trimmed);
    if (!Number.isInteger(sec) || sec < 0 || sec > 300) {
      setDelayError("延迟秒数需为 0 到 300 之间的整数。");
      return;
    }
    try {
      await getActiveGateway().setAutoLaunch(item.id, item.autoLaunch, sec);
      setDelayError("");
      await useWorkbenchStore.getState().refreshDrawer();
    } catch (err) {
      setDelayError(errorText(err, "保存延迟秒数失败，请稍后重试"));
    }
  };

  const toggleAuto = async (next: boolean) => {
    try {
      await getActiveGateway().setAutoLaunch(item.id, next);
      setDelayDraft(String(item.autoDelaySec));
      setDelayError("");
      await useWorkbenchStore.getState().refreshDrawer();
    } catch (err) {
      setDelayError(errorText(err, "更新自动运行设置失败，请稍后重试"));
    }
  };

  return (
    <div className={styles.stack}>
      <div className={styles.inlineRow}>
        <Switch checked={item.autoLaunch} label="自动运行" size="sm" onChange={(next) => void toggleAuto(next)} />
        <span className={styles.mutedText}>{item.autoLaunch ? "已开启" : "已关闭"}</span>
      </div>
      <div
        className={styles.inlineRow}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) void commitDelay();
        }}
      >
        <label htmlFor={`${errorId}-input`} className={styles.mutedText}>
          延迟秒数
        </label>
        <input
          id={`${errorId}-input`}
          type="number"
          min={0}
          max={300}
          step={1}
          className={`field-input ${styles.delayInput}`}
          value={delayDraft}
          disabled={!item.autoLaunch}
          aria-label="延迟秒数"
          aria-invalid={Boolean(delayError)}
          aria-describedby={delayError ? errorId : undefined}
          onChange={(e) => setDelayDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void commitDelay();
            }
          }}
        />
        <button
          type="button"
          className="btn btn-sm"
          aria-label="应用延迟秒数"
          onClick={() => void commitDelay()}
        >
          应用
        </button>
      </div>
      {delayError && (
        <p id={errorId} className="field-error" role="alert">
          {delayError}
        </p>
      )}
    </div>
  );
}

export function LaunchArgumentsControl({ itemId, value }: { itemId: string; value: string }) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState("");

  useEffect(() => {
    setDraft(value);
  }, [itemId, value]);

  const save = async () => {
    try {
      await getActiveGateway().updateItem(itemId, { launchArguments: draft });
      setError("");
      await useWorkbenchStore.getState().refreshDrawer();
    } catch (err) {
      setError(errorText(err, "保存启动参数失败，请稍后重试"));
    }
  };

  return (
    <div className={styles.stack}>
      <div data-raw-text="true" className="raw-text">
        <input
          type="text"
          className="field-input"
          value={draft}
          aria-label="启动参数"
          aria-invalid={Boolean(error)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (draft !== value) void save();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
              e.preventDefault();
              void save();
            }
          }}
        />
      </div>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
