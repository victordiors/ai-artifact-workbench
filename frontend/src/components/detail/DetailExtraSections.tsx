import { useId, useState } from "react";
import type { ItemDetail, ItemSummary, ShellType } from "../../types/domain";
import type { ItemInput } from "../../types/gateway";
import { getActiveGateway, useWorkbenchStore } from "../../state/store";
import { formatDateTime, formatRelativeTime } from "../../utils/format";
import { SOURCE_CLIENT_LABELS } from "../../utils/labels";
import { getTypeCapabilities } from "../../utils/type-capabilities";
import { Switch } from "../common/Switch";
import { AppIcon } from "../icons/AppIcon";
import { PropertyRow } from "./PropertyRow";
import { LaunchArgumentsControl } from "./DetailFieldControls";
import styles from "./DetailDrawer.module.css";

export function AdvancedSection({ item, detail }: { item: ItemSummary; detail: ItemDetail | null }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const real = useWorkbenchStore((s) => s.capabilities.businessBackend);
  const panelId = useId();
  const shellGroup = useId();
  const shell = detail?.shell ?? "cmd";
  const caps = getTypeCapabilities(item.kind, item.subtype, item.filePath);
  const showLaunchArgs = caps.launchArgs || (detail?.launchArguments ?? "").trim() !== "";

  const patchItem = async (patch: Partial<ItemInput>) => {
    try {
      await getActiveGateway().updateItem(item.id, patch);
      setError("");
      await useWorkbenchStore.getState().refreshDrawer();
    } catch {
      setError("保存高级设置失败，请稍后重试");
    }
  };

  const selectShell = (next: ShellType) => void patchItem({ shell: next });

  return (
    <section className={styles.foldSection}>
      <button
        type="button"
        className={styles.sectionToggle}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
      >
        <span>高级运行设置</span>
        <AppIcon name={open ? "chevron-up" : "chevron-down"} size={15} />
      </button>
      {open && (
        <div id={panelId} className={styles.foldBody}>
          <div className={styles.propertyList}>
            {showLaunchArgs && (
              <PropertyRow label="启动参数">
                <LaunchArgumentsControl itemId={item.id} value={detail?.launchArguments ?? ""} />
              </PropertyRow>
            )}
            {caps.shell && (
              <PropertyRow label="终端类型">
                <div className={styles.radioGroup} role="radiogroup" aria-label="终端类型">
                  <label className={styles.radioLabel}>
                    <input
                      type="radio"
                      name={shellGroup}
                      value="cmd"
                      checked={shell === "cmd"}
                      onChange={() => selectShell("cmd")}
                    />
                    <span>CMD（默认）</span>
                  </label>
                  <label className={styles.radioLabel}>
                    <input
                      type="radio"
                      name={shellGroup}
                      value="powershell"
                      checked={shell === "powershell"}
                      onChange={() => selectShell("powershell")}
                    />
                    <span>PowerShell</span>
                  </label>
                </div>
              </PropertyRow>
            )}
            {item.runMode === "external_window" && (
              <PropertyRow label="独立窗口驻留">
                <Switch
                  checked={detail?.keepWindowOpen ?? false}
                  label="独立窗口驻留"
                  size="sm"
                  onChange={(next) => void patchItem({ keepWindowOpen: next })}
                />
              </PropertyRow>
            )}
            <PropertyRow label="允许多个实例同时运行">
              <Switch
                checked={detail?.allowConcurrent ?? false}
                label="允许多个实例同时运行"
                size="sm"
                onChange={(next) => void patchItem({ allowConcurrent: next })}
              />
            </PropertyRow>
            {caps.filePath && (
              <PropertyRow label="路径状态">
                <div className={styles.stack}>
                  <span className={item.exists ? styles.okText : styles.warningText}>
                    {item.exists ? "路径正常" : "路径失效"}
                  </span>
                  <p className="field-hint">
                    {real ? "按本地磁盘实际检查路径状态" : "预览阶段仅按记录标记展示状态，未实时扫描磁盘"}
                  </p>
                </div>
              </PropertyRow>
            )}
          </div>
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

export function InfoSection({ item }: { item: ItemSummary }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <section className={styles.foldSection}>
      <button
        type="button"
        className={styles.sectionToggle}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
      >
        <span>记录信息</span>
        <AppIcon name={open ? "chevron-up" : "chevron-down"} size={15} />
      </button>
      {open && (
        <div id={panelId} className={`${styles.foldBody} ${styles.propertyList}`}>
          <PropertyRow label="记录来源">{SOURCE_CLIENT_LABELS[item.sourceClientKey]}</PropertyRow>
          <PropertyRow label="启动次数">{item.launchCount} 次</PropertyRow>
          <PropertyRow label="上次启动">{formatRelativeTime(item.lastLaunchedAt)}</PropertyRow>
          <PropertyRow label="创建时间">{formatDateTime(item.createdAt)}</PropertyRow>
          <PropertyRow label="最近修改">{formatDateTime(item.updatedAt)}</PropertyRow>
          <PropertyRow label="内部编号">
            <span className={styles.numberValue}>{item.numericId}</span>
          </PropertyRow>
        </div>
      )}
    </section>
  );
}
