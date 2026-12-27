import { useState } from "react";
import type { ImportPreviewSummary } from "../../types/gateway";
import { Modal } from "../modals/Modal";
import shared from "./settings-shared.module.css";
import styles from "./DataSettings.module.css";

interface DataImportModalProps {
  summary: ImportPreviewSummary | null;
  error: string;
  mode: "merge" | "replace";
  onModeChange: (mode: "merge" | "replace") => void;
  onClose: () => void;
  onRechoose: () => void;
  onConfirm: (mode: "merge" | "replace") => Promise<void>;
}

export function DataImportModal({
  summary,
  error,
  mode,
  onModeChange,
  onClose,
  onRechoose,
  onConfirm,
}: DataImportModalProps) {
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState("");

  const submit = async () => {
    setBusy(true);
    setSubmitError("");
    try {
      await onConfirm(mode);
    } catch {
      setSubmitError("导入过程中遇到问题，数据未完全写入，请重试或重新选择文件。");
      setBusy(false);
    }
  };

  return (
    <Modal
      title="导入数据"
      onClose={() => {
        if (!busy) onClose();
      }}
      width={540}
      footer={
        <div className={shared.footerRight} style={{ width: "100%" }}>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            取消
          </button>
          {!error && summary && (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void submit()}>
              {busy ? "正在导入…" : "确认导入"}
            </button>
          )}
        </div>
      }
    >
      {error ? (
        <div className={shared.stack}>
          <p className="field-error" role="alert" style={{ margin: 0 }}>
            {error}
          </p>
          <p className={shared.hint}>
            修复建议：请确认文件未损坏且包含版本号、目录与产物列表；可先用「导出数据」生成一份标准文件对照格式。
          </p>
          <div className={shared.btnRow}>
            <button type="button" className="btn" onClick={onRechoose}>
              重新选择文件
            </button>
          </div>
        </div>
      ) : (
        summary && (
          <div>
            <div className={styles.summaryBox}>
              <p className={styles.summaryText}>
                {`将新增目录 ${summary.addFolders} 个、新增产物 ${summary.addItems} 个、更新已有 ${summary.updateItems} 个、跳过无效记录 ${summary.skipped} 条`}
              </p>
            </div>
            <div className={shared.radioGroup} role="radiogroup" aria-label="导入方式">
              <label className={shared.radioLabel}>
                <input
                  type="radio"
                  name="import-mode"
                  checked={mode === "merge"}
                  onChange={() => onModeChange("merge")}
                />
                <span>合并导入（推荐）</span>
              </label>
              <label className={`${shared.radioLabel} ${mode === "replace" ? shared.radioDanger : ""}`}>
                <input
                  type="radio"
                  name="import-mode"
                  checked={mode === "replace"}
                  onChange={() => onModeChange("replace")}
                />
                <span>替换全部现有记录（导入前自动保留当前快照）</span>
              </label>
            </div>
            <p className={shared.hint} style={{ marginTop: 12 }}>
              导入只修改工作台内的记录，不会删除或覆盖你电脑上的原文件。
            </p>
            {submitError && (
              <p className="field-error" role="alert">
                {submitError}
              </p>
            )}
          </div>
        )
      )}
    </Modal>
  );
}
