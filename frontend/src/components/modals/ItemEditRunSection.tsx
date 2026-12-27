import { useEffect, useState, type RefObject } from "react";
import { useGateway } from "../../api/gateway";
import { chooseFiles } from "../../api/shell-bridge";
import { useWorkbenchStore } from "../../state/store";
import type { RunMode } from "../../types/domain";
import { RUN_MODE_LABELS } from "../../utils/labels";
import { defaultColorForSubtype, defaultIconForSubtype } from "../../utils/defaults";
import { isSensitiveKey } from "../../utils/mask";
import { getTypeCapabilities } from "../../utils/type-capabilities";
import { Switch } from "../common/Switch";
import { AppIcon } from "../icons/AppIcon";
import { TypeVisual } from "../library/TypeVisual";
import { IconPickerPanel } from "./IconPicker";
import type { ItemFormErrors, ItemFormState } from "./ItemEditBasicSection";
import styles from "./ItemEditModal.module.css";

const EXTRACT_NOTE = "预览阶段使用示意图标，接入桌面端后自动读取程序自带图标";

function hasCustomSettings(form: ItemFormState): boolean {
  return (
    form.runMode !== "in_app" ||
    form.launchArguments.trim() !== "" ||
    form.pageUrl.trim() !== "" ||
    form.envRows.some((r) => r.key.trim() !== "") ||
    form.autoLaunch ||
    form.allowConcurrent ||
    form.keepWindowOpen ||
    form.icon !== defaultIconForSubtype(form.subtype) ||
    form.iconColor !== defaultColorForSubtype(form.subtype)
  );
}

interface Props {
  form: ItemFormState;
  errors: ItemFormErrors;
  delayInputRef: RefObject<HTMLInputElement>;
  onChange: (patch: Partial<ItemFormState>) => void;
}

export function ItemEditRunSection({ form, errors, delayInputRef, onChange }: Props) {
  const gateway = useGateway();
  const real = useWorkbenchStore((s) => s.capabilities.businessBackend);
  const caps = getTypeCapabilities(form.kind, form.subtype, form.filePath);
  const [open, setOpen] = useState(() => hasCustomSettings(form));
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [extractNote, setExtractNote] = useState("");
  const [extractError, setExtractError] = useState("");
  const [extractPath, setExtractPath] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [revealed, setRevealed] = useState<Record<number, boolean>>({});

  const pickExtractFile = async () => {
    const picked = await chooseFiles();
    if (picked[0]) {
      setExtractPath(picked[0]);
      setExtractError("");
      setExtractNote("");
    }
  };

  const extractIcon = async () => {
    if (!caps.extractProgramIcon) return;
    if (!real) {
      setExtractError("");
      setExtractNote(EXTRACT_NOTE);
      onChange({ icon: "app-window" });
      return;
    }
    const target = extractPath.trim() || (caps.filePath ? form.filePath.trim() : "");
    if (!target) {
      setExtractNote("");
      setExtractError("请先填写程序文件路径，或点击「选择程序文件…」选择可执行文件。");
      return;
    }
    setExtracting(true);
    setExtractNote("");
    setExtractError("");
    try {
      const dataUrl = await gateway.extractAppIcon(target);
      if (!dataUrl) {
        setExtractError("未能从该程序读取图标，请确认文件完整且不是系统受保护文件。");
        return;
      }
      onChange({ icon: dataUrl });
      setExtractNote("已从程序读取图标，保存后生效。");
    } catch (err) {
      setExtractError(
        err instanceof Error && err.message ? err.message : "未能从该程序读取图标，请确认文件完整且不是系统受保护文件。",
      );
    } finally {
      setExtracting(false);
    }
  };

  useEffect(() => {
    if ((errors.delay || errors.pageUrl) && caps.runSettings) setOpen(true);
  }, [errors.delay, errors.pageUrl, caps.runSettings]);

  const showPageUrl = caps.pageUrl || form.pageUrl.trim() !== "";
  const showLaunchArgs = caps.launchArgs || form.launchArguments.trim() !== "";

  const updateEnvRow = (index: number, patch: { key?: string; value?: string }) => {
    const next = form.envRows.map((row, i) => (i === index ? { ...row, ...patch } : row));
    onChange({ envRows: next });
  };

  return (
    <div className={styles.fieldGroup}>
      <button type="button" className={styles.sectionToggle} aria-expanded={open} aria-controls="item-run-section-body" onClick={() => setOpen(!open)}>
        <span className={styles.sectionToggleTitle}>
          <AppIcon name={open ? "chevron-down" : "chevron-right"} size={15} />
          {caps.runSettings ? "图标、运行与环境变量" : "图标与颜色"}
        </span>
        <span className="badge">{open ? "收起" : "展开"}</span>
      </button>
      {open && (
        <div id="item-run-section-body" className={styles.sectionPanel}>
          <div className={styles.fieldGroup}>
            {caps.runSettings && <span className="field-label">图标与颜色</span>}
            <div className={styles.iconSummaryRow}>
              <TypeVisual icon={form.icon} color={form.iconColor} boxSize={44} iconSize={22} />
              <button type="button" className="btn btn-sm" aria-expanded={iconPickerOpen} onClick={() => setIconPickerOpen(!iconPickerOpen)}>
                选择图标与颜色…
              </button>
              {caps.extractProgramIcon && real && (
                <button type="button" className="btn btn-sm" onClick={() => void pickExtractFile()}>
                  选择程序文件…
                </button>
              )}
              {caps.extractProgramIcon && (
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={extracting}
                  onClick={() => void extractIcon()}
                >
                  {extracting ? "正在读取图标…" : "从程序提取图标"}
                </button>
              )}
            </div>
            {caps.extractProgramIcon && real && (
              <p className="field-hint">
                提取目标：<span data-raw-text="true">{extractPath || form.filePath || "尚未填写程序路径"}</span>
              </p>
            )}
            {caps.extractProgramIcon && extractNote && <p className="field-hint" role="status">{extractNote}</p>}
            {caps.extractProgramIcon && extractError && <p className="field-error" role="alert">{extractError}</p>}
            {iconPickerOpen && (
              <IconPickerPanel
                embedded
                icon={form.icon}
                color={form.iconColor}
                allowExtractProgramIcon={caps.extractProgramIcon}
                onApply={(r) => onChange({ icon: r.icon, iconColor: r.color })}
                onCancel={() => setIconPickerOpen(false)}
              />
            )}
          </div>

          {caps.runSettings && (
            <>
              <div className={styles.fieldGroup}>
                <span className="field-label">运行方式</span>
                <div className={styles.radioGroup} role="radiogroup" aria-label="运行方式">
                  {(["in_app", "external_window"] as RunMode[]).map((mode) => (
                    <label key={mode} className={styles.radioLabel}>
                      <input type="radio" name="item-run-mode" value={mode} checked={form.runMode === mode} onChange={() => onChange({ runMode: mode })} />
                      {RUN_MODE_LABELS[mode]}
                    </label>
                  ))}
                </div>
              </div>
              {showLaunchArgs && (
                <div className={styles.fieldGroup}>
                  <label htmlFor="item-launch-args" className="field-label">启动参数</label>
                  <input id="item-launch-args" className="field-input raw-text" data-raw-text="true" value={form.launchArguments} placeholder="可选，填写附加启动参数" onChange={(e) => onChange({ launchArguments: e.target.value })} />
                </div>
              )}
              {showPageUrl && (
                <div className={styles.fieldGroup}>
                  <label htmlFor="item-page-url" className="field-label">页面地址（可选）</label>
                  <input
                    id="item-page-url"
                    className="field-input raw-text"
                    data-raw-text="true"
                    value={form.pageUrl}
                    placeholder="http://127.0.0.1:5173"
                    aria-invalid={errors.pageUrl ? true : undefined}
                    aria-describedby={errors.pageUrl ? "item-page-url-error" : "item-page-url-hint"}
                    onChange={(e) => onChange({ pageUrl: e.target.value })}
                  />
                  {errors.pageUrl && <p id="item-page-url-error" className="field-error" role="alert">{errors.pageUrl}</p>}
                  <p id="item-page-url-hint" className="field-hint">配置后可在详情抽屉中点击「打开页面」用默认浏览器打开；支持 <span data-raw-text="true">http/https</span>，留空表示不配置。</p>
                </div>
              )}
              <div className={styles.switchList}>
                {form.runMode === "external_window" && (
                  <div className={styles.switchRow}>
                    <span className={styles.switchLabel}>独立窗口驻留</span>
                    <Switch label="独立窗口驻留" checked={form.keepWindowOpen} onChange={(v) => onChange({ keepWindowOpen: v })} />
                  </div>
                )}
                <div className={styles.switchRow}>
                  <span className={styles.switchLabel}>允许多个实例同时运行</span>
                  <Switch label="允许多个实例同时运行" checked={form.allowConcurrent} onChange={(v) => onChange({ allowConcurrent: v })} />
                </div>
                <div className={styles.switchRow}>
                  <span className={styles.switchLabel}>自动运行</span>
                  <Switch label="自动运行" checked={form.autoLaunch} onChange={(v) => onChange({ autoLaunch: v })} />
                </div>
              </div>
              <div className={styles.fieldGroup}>
                <div className={styles.delayRow}>
                  <label htmlFor="item-auto-delay" className="switchLabel">延迟秒数（0 到 300 的整数）</label>
                  <input
                    id="item-auto-delay"
                    ref={delayInputRef}
                    type="text"
                    inputMode="numeric"
                    className="field-input"
                    value={form.delayText}
                    aria-invalid={errors.delay ? true : undefined}
                    aria-describedby={errors.delay ? "item-delay-error" : undefined}
                    onChange={(e) => onChange({ delayText: e.target.value })}
                  />
                </div>
                {errors.delay && <p id="item-delay-error" className="field-error" role="alert">{errors.delay}</p>}
                <p className="field-hint">
                  {real
                    ? "开启后，工作台启动约 1.5 秒时按延迟秒数自动拉起该产物。"
                    : "当前预览仅记录该偏好，不会自动运行程序。"}
                </p>
              </div>
              <div className={styles.fieldGroup}>
                <div className={styles.labelRow}>
                  <span className="field-label" style={{ marginBottom: 0 }}>环境变量</span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setRevealed({});
                      onChange({ envRows: [...form.envRows, { key: "", value: "" }] });
                    }}
                  >
                    新增环境变量
                  </button>
                </div>
                {form.envRows.length > 0 && (
                  <div className={styles.envList}>
                    {form.envRows.map((row, index) => {
                      const sensitive = isSensitiveKey(row.key);
                      const show = Boolean(revealed[index]);
                      return (
                        <div key={index} className={styles.envRow}>
                          <input
                            className="field-input raw-text"
                            data-raw-text="true"
                            aria-label="环境变量键名"
                            placeholder="键名"
                            value={row.key}
                            onChange={(e) => updateEnvRow(index, { key: e.target.value })}
                          />
                          <input
                            className="field-input raw-text"
                            data-raw-text="true"
                            aria-label="环境变量值"
                            placeholder="值"
                            type={sensitive && !show ? "password" : "text"}
                            value={row.value}
                            onChange={(e) => updateEnvRow(index, { value: e.target.value })}
                          />
                          {sensitive ? (
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={show ? "隐藏此值" : "临时显示此值"}
                              title={show ? "隐藏此值" : "临时显示此值"}
                              aria-pressed={show}
                              onClick={() => setRevealed((prev) => ({ ...prev, [index]: !prev[index] }))}
                            >
                              <AppIcon name={show ? "eye-off" : "eye"} size={15} />
                            </button>
                          ) : <span />}
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label={`删除第 ${index + 1} 行环境变量`}
                            title="删除此行"
                            onClick={() => {
                              setRevealed({});
                              onChange({ envRows: form.envRows.filter((_, i) => i !== index) });
                            }}
                          >
                            <AppIcon name="trash" size={15} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
                <p className="field-hint">键名含口令/密码特征的，展示时会自动隐藏内容</p>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
