import { useEffect, useId, useRef, useState } from "react";
import { useGateway } from "../../api/gateway";
import { chooseDirectory } from "../../api/shell-bridge";
import { useWorkbenchStore } from "../../state/store";
import { Modal } from "../modals/Modal";
import shared from "./settings-shared.module.css";
import styles from "./DataSettings.module.css";

interface DataMigrationModalProps {
  onClose: () => void;
}

export function DataMigrationModal({ onClose }: DataMigrationModalProps) {
  const gateway = useGateway();
  const real = useWorkbenchStore((s) => s.capabilities.businessBackend);
  const inputId = useId();
  const errorId = useId();
  const [dir, setDir] = useState("");
  const [error, setError] = useState("");
  const [migrating, setMigrating] = useState(false);
  const [progress, setProgress] = useState(0);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
    };
  }, []);

  const handleBrowse = async () => {
    const picked = await chooseDirectory("选择新的数据目录");
    if (picked) {
      setDir(picked);
      setError("");
    }
  };

  const handleStart = () => {
    const target = dir.trim();
    if (!target) {
      setError("请填写或选择新的数据目录。");
      return;
    }
    setError("");
    setMigrating(true);
    setProgress(0);
    if (real) {
      void (async () => {
        try {
          await gateway.changeDataDirectory(target);
          setMigrating(false);
          onClose();
          useWorkbenchStore.getState().pushToast({
            message: "数据目录已迁移，原目录已保留为备份副本。",
            tone: "success",
          });
        } catch (err) {
          setMigrating(false);
          setError(err instanceof Error ? err.message : "迁移数据目录失败，请检查目录权限后重试。");
        }
      })();
      return;
    }
    let current = 0;
    timerRef.current = window.setInterval(() => {
      current = Math.min(100, current + 20);
      setProgress(current);
      if (current >= 100 && timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
        void (async () => {
          try {
            await gateway.changeDataDirectory(target);
            setMigrating(false);
            onClose();
            useWorkbenchStore.getState().pushToast({
              message: "数据目录已更新（预览未读写磁盘）",
              tone: "success",
            });
          } catch (err) {
            setMigrating(false);
            setError(err instanceof Error ? err.message : "迁移数据目录失败，请稍后重试。");
          }
        })();
      }
    }, 120);
  };

  return (
    <Modal
      title="更改并迁移数据目录"
      onClose={() => {
        if (!migrating) onClose();
      }}
      width={540}
      footer={
        <>
          <span className={shared.footerHint}>原目录会保留为备份副本</span>
          <div className={shared.footerRight}>
            <button type="button" className="btn" disabled={migrating} onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={migrating}
              onClick={handleStart}
            >
              {migrating ? "正在迁移…" : "开始迁移"}
            </button>
          </div>
        </>
      }
    >
      <div className={shared.stack}>
        <div>
          <label htmlFor={inputId} className="field-label">
            新数据目录
          </label>
          <div className={shared.valueLine} style={{ flexWrap: "nowrap" }}>
            <input
              id={inputId}
              className="field-input raw-text"
              aria-label="新数据目录"
              aria-invalid={error ? "true" : undefined}
              aria-describedby={error ? errorId : undefined}
              placeholder="请输入或选择新的数据目录路径"
              value={dir}
              disabled={migrating}
              onChange={(e) => {
                setDir(e.target.value);
                if (error) setError("");
              }}
            />
            <button type="button" className="btn" disabled={migrating} onClick={() => void handleBrowse()}>
              浏览…
            </button>
          </div>
          {error && (
            <p id={errorId} className="field-error">
              {error}
            </p>
          )}
        </div>

        <div className={shared.valueLine}>
          <span className="badge badge-accent">自动执行</span>
          <span>迁移时会完整复制现有数据，并保留原目录作为备份</span>
        </div>

        <p className={shared.hint}>
          {real ? "迁移期间请勿关闭工作台，完成后原目录会保留为备份副本" : "预览阶段只演示目录变更流程，不读写磁盘"}
        </p>

        {real && migrating ? (
          <div className={styles.progressWrap} role="status" aria-live="polite">
            <div
              className={styles.progressTrack}
              role="progressbar"
              aria-label="迁移进度"
              aria-busy="true"
            >
              <div className={styles.progressFill} style={{ width: "100%", opacity: 0.65 }} />
            </div>
            <span className={styles.progressLabel}>正在迁移数据，请稍候…</span>
          </div>
        ) : (
          !real &&
          (migrating || progress > 0) && (
            <div className={styles.progressWrap}>
              <div
                className={styles.progressTrack}
                role="progressbar"
                aria-label="迁移进度"
                aria-valuenow={progress}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div className={styles.progressFill} style={{ width: `${progress}%` }} />
              </div>
              <span className={styles.progressLabel}>{progress}%</span>
            </div>
          )
        )}
      </div>
    </Modal>
  );
}
