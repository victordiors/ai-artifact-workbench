import { useState } from "react";
import type { ItemDetail, ItemSummary, RunMode } from "../../types/domain";
import { getActiveGateway, useWorkbenchStore } from "../../state/store";
import { copyText } from "../../utils/clipboard";
import { RUN_MODE_LABELS, getItemTypeLabel } from "../../utils/labels";
import { getTypeCapabilities } from "../../utils/type-capabilities";
import { FolderTreePicker } from "../common/FolderTreePicker";
import { TagEditor } from "./TagEditor";
import { PropertyRow } from "./PropertyRow";
import { CommandBlock } from "./CommandBlock";
import { EnvList } from "./EnvList";
import { AutoLaunchControl, WorkDirControl } from "./DetailFieldControls";
import { openItemPageWithFeedback } from "./openPage";
import styles from "./DetailDrawer.module.css";

export function DetailBasicFields({ item, detail }: { item: ItemSummary; detail: ItemDetail | null }) {
  const folders = useWorkbenchStore((s) => s.folders);
  const real = useWorkbenchStore((s) => s.capabilities.businessBackend);
  const [tagError, setTagError] = useState("");
  const [runModeError, setRunModeError] = useState("");
  const store = useWorkbenchStore.getState();
  const caps = getTypeCapabilities(item.kind, item.subtype, item.filePath);
  const hasFile = caps.filePath && Boolean(item.filePath);
  const pathSegments = hasFile ? item.filePath.split(/(?<=[\\/])/) : [];

  const copyPath = async () => {
    if (!item.filePath) return;
    const ok = await copyText(item.filePath);
    if (ok) store.pushToast({ message: "已复制路径", tone: "success" });
    else store.openModal({ type: "text-fallback", title: "手动复制路径", text: item.filePath });
  };

  const copyPageUrl = async () => {
    if (!item.pageUrl) return;
    const ok = await copyText(item.pageUrl);
    if (ok) store.pushToast({ message: "已复制页面地址", tone: "success" });
    else store.openModal({ type: "text-fallback", title: "手动复制页面地址", text: item.pageUrl });
  };

  const handleTags = async (tags: string[]) => {
    try {
      await getActiveGateway().updateItem(item.id, { tags });
      setTagError("");
      await store.refreshDrawer();
    } catch (err) {
      const msg = err instanceof Error && !/[A-Za-z]/.test(err.message) ? err.message : "更新标签失败，请稍后重试";
      setTagError(msg);
    }
  };

  const openLocation = async () => {
    if (!real) {
      store.pushToast({ message: "预览阶段未打开资源管理器，原文件位置未做任何改动", tone: "info" });
      return;
    }
    try {
      await getActiveGateway().openItemLocation(item.id);
    } catch (err) {
      store.pushToast({
        message: err instanceof Error && err.message ? err.message : "打开文件所在位置失败，请稍后重试。",
        tone: "danger",
      });
    }
  };

  const handleRunMode = async (mode: RunMode) => {
    try {
      await getActiveGateway().setRunMode(item.id, mode);
      setRunModeError("");
      store.pushToast({ message: "已更新运行方式", tone: "success" });
      await store.refreshDrawer();
    } catch {
      setRunModeError("更新运行方式失败，请稍后重试");
    }
  };

  return (
    <div className={styles.propertyList}>
      {hasFile && (
        <PropertyRow label="完整路径">
          <div className={styles.stack}>
            <span className={`raw-text ${styles.pathText}`} data-raw-text="true" title={item.filePath}>
              {pathSegments.map((segment, index) => (
                <span key={index}>{segment}<wbr /></span>
              ))}
            </span>
            <div className={styles.buttonGroup}>
              <button type="button" className="btn btn-sm" onClick={() => void copyPath()}>
                复制路径
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => void openLocation()}
              >
                打开所在目录
              </button>
            </div>
          </div>
        </PropertyRow>
      )}

      <PropertyRow label="类型">
        <span>{getItemTypeLabel(item)}</span>
      </PropertyRow>

      {caps.command && (
        <PropertyRow label="命令内容">
          <CommandBlock itemId={item.id} command={detail ? detail.command : ""} />
        </PropertyRow>
      )}

      {caps.workDir && (
        <PropertyRow label="工作目录">
          <WorkDirControl item={item} />
        </PropertyRow>
      )}

      {caps.runSettings && (
        <PropertyRow label="运行方式">
          <div className={styles.stack}>
            <select
              className="field-select"
              aria-label="运行方式"
              value={item.runMode}
              onChange={(e) => void handleRunMode(e.target.value as RunMode)}
            >
              <option value="in_app">{RUN_MODE_LABELS.in_app}</option>
              <option value="external_window">{RUN_MODE_LABELS.external_window}</option>
            </select>
            {runModeError && (
              <p className="field-error" role="alert">
                {runModeError}
              </p>
            )}
          </div>
        </PropertyRow>
      )}

      {caps.pageUrl && (
        <PropertyRow label="页面地址">
          {item.pageUrl ? (
            <div className={styles.stack}>
              <button
                type="button"
                className={`raw-text ${styles.pageUrlLink}`}
                data-raw-text="true"
                title="点击用系统默认浏览器打开"
                onClick={() => void openItemPageWithFeedback(item.id, item.pageUrl)}
              >
                {item.pageUrl}
              </button>
              <div className={styles.buttonGroup}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void openItemPageWithFeedback(item.id, item.pageUrl)}
                >
                  打开页面
                </button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => void copyPageUrl()}>
                  复制地址
                </button>
              </div>
            </div>
          ) : (
            <span className={styles.mutedText}>未配置</span>
          )}
        </PropertyRow>
      )}

      {caps.runSettings && (
        <PropertyRow label="环境变量">
          <EnvList env={detail ? detail.env : {}} />
        </PropertyRow>
      )}

      <PropertyRow label="标签">
        <div className={styles.stack}>
          <TagEditor compact tags={item.tags} onChange={(tags) => void handleTags(tags)} />
          {tagError && (
            <p className="field-error" role="alert">
              {tagError}
            </p>
          )}
        </div>
      </PropertyRow>

      <PropertyRow label="所属目录">
        <FolderTreePicker
          folders={folders}
          value={item.folderId}
          ariaLabel="所属目录"
          onChange={(folderId) => {
            if (folderId !== item.folderId) void store.moveItems([item.id], folderId);
          }}
        />
      </PropertyRow>

      {caps.runSettings && (
        <PropertyRow label="自动运行">
          <AutoLaunchControl item={item} />
        </PropertyRow>
      )}
    </div>
  );
}
