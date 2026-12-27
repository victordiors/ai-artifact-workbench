import { useState } from "react";
import { useGateway } from "../../api/gateway";
import { useWorkbenchStore } from "../../state/store";
import type { ExportDataFile } from "../../types/gateway";
import { copyText } from "../../utils/clipboard";
import { Modal } from "../modals/Modal";
import shared from "./settings-shared.module.css";
import styles from "./DataSettings.module.css";

interface DataExportModalProps {
  onClose: () => void;
}

export function DataExportModal({ onClose }: DataExportModalProps) {
  const gateway = useGateway();
  const real = useWorkbenchStore((s) => s.capabilities.businessBackend);
  const [includeEnv, setIncludeEnv] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedPath, setSavedPath] = useState("");
  const [exportedText, setExportedText] = useState("");
  const [exportedData, setExportedData] = useState<ExportDataFile | null>(null);
  const [exportedIncludeEnv, setExportedIncludeEnv] = useState(false);

  const generate = async () => {
    setBusy(true);
    setSavedPath("");
    try {
      const data = await gateway.exportData(includeEnv);
      setExportedText(JSON.stringify(data, null, 2));
      setExportedData(data);
      setExportedIncludeEnv(includeEnv);
    } catch (err) {
      useWorkbenchStore.getState().pushToast({
        message: err instanceof Error ? err.message : "生成导出内容失败，请稍后重试。",
        tone: "danger",
      });
    } finally {
      setBusy(false);
    }
  };

  const saveExportedToFile = async () => {
    setSaving(true);
    try {
      const now = new Date();
      const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
      const result = await gateway.saveExportFile(`工作台数据-${stamp}.json`, exportedText);
      if (result.saved) {
        setSavedPath(result.path);
        useWorkbenchStore.getState().pushToast({ message: "数据文件已保存", tone: "success" });
      }
    } catch (err) {
      useWorkbenchStore.getState().pushToast({
        message: err instanceof Error ? err.message : "保存数据文件失败，请稍后重试。",
        tone: "danger",
      });
    } finally {
      setSaving(false);
    }
  };

  const copyExported = async () => {
    const ok = await copyText(exportedText);
    const store = useWorkbenchStore.getState();
    if (ok) store.pushToast({ message: "已复制导出内容", tone: "success" });
    else store.openModal({ type: "text-fallback", title: "手动复制导出内容", text: exportedText });
  };

  const downloadExported = () => {
    try {
      if (typeof URL.createObjectURL !== "function") throw new Error("不支持下载");
      const blob = new Blob([exportedText], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "工作台数据-20261224.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      useWorkbenchStore.getState().openModal({
        type: "text-fallback",
        title: "手动保存导出内容",
        text: exportedText,
      });
    }
  };

  return (
    <Modal
      title="导出数据"
      onClose={onClose}
      width={560}
      footer={
        <>
          <span className={shared.footerHint}>生成后可复制内容，或保存为数据文件</span>
          <div className={shared.footerRight}>
            <button type="button" className="btn" onClick={onClose}>
              关闭
            </button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void generate()}>
              {busy ? "正在生成…" : "生成导出内容"}
            </button>
          </div>
        </>
      }
    >
      <div className={shared.stack}>
        <label className={shared.checkLabel}>
          <input
            type="checkbox"
            checked={includeEnv}
            onChange={(e) => setIncludeEnv(e.target.checked)}
          />
          <span>同时导出普通环境变量</span>
        </label>
        <p className={shared.hint}>
          默认不包含环境变量；即使勾选，含口令/密码特征的敏感值也会以星号替代
        </p>
        <p className={shared.hint}>绝不会包含 MCP 访问口令</p>

        {exportedData && (
          <div>
            <div className={styles.exportSummary}>
              <div className={styles.statCard}>
                <span className={styles.statLabel}>目录数量</span>
                <span className={styles.statValue}>{exportedData.folders.length} 个</span>
              </div>
              <div className={styles.statCard}>
                <span className={styles.statLabel}>产物数量</span>
                <span className={styles.statValue}>{exportedData.items.length} 项</span>
              </div>
              <div className={styles.statCard}>
                <span className={styles.statLabel}>包含普通环境变量</span>
                <span className={styles.statValue}>{exportedIncludeEnv ? "是" : "否"}</span>
              </div>
            </div>
            <div className={shared.btnRow}>
              <button type="button" className="btn" onClick={() => void copyExported()}>
                复制导出内容
              </button>
              {real ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={saving}
                  onClick={() => void saveExportedToFile()}
                >
                  {saving ? "正在保存…" : "保存到文件"}
                </button>
              ) : (
                <button type="button" className="btn" onClick={downloadExported}>
                  下载数据文件
                </button>
              )}
            </div>
            {savedPath && (
              <p className={shared.hint} style={{ marginTop: 8 }}>
                已保存到：<span data-raw-text="true">{savedPath}</span>
              </p>
            )}
            <p className={shared.hint} style={{ marginTop: 8 }}>
              {real ? "保存成功后可在文件管理器中找到导出的数据文件。" : "若桌面窗口拦截下载，可使用复制按钮保存内容。"}
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
}
