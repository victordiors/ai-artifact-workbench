import { useEffect, useRef, useState } from "react";
import { useGateway } from "../../api/gateway";
import { chooseFiles } from "../../api/shell-bridge";
import type { IconPickerModalProps, IconPickerPanelProps } from "../../types/component-props";
import { getActiveGateway, useWorkbenchStore } from "../../state/store";
import { getIconLabel, PRESET_COLORS, PRESET_ICON_GROUPS } from "../icons/AppIcon";
import { getTypeCapabilities } from "../../utils/type-capabilities";
import { AppIcon } from "../icons/AppIcon";
import { TypeVisual } from "../library/TypeVisual";
import { Modal } from "./Modal";
import styles from "./IconPicker.module.css";

const DEFAULT_ICON = "folder";
const DEFAULT_COLOR = "#0B7268";
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const SAFE_IMAGE_RESULT = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const EXTRACT_NOTE = "预览阶段使用示意图标，接入桌面端后自动读取程序自带图标";

function labelFor(key: string): string {
  if (key === "clipboard") return "剪贴板";
  if (key === "filter") return "筛选漏斗";
  return getIconLabel(key);
}

export function IconPickerPanel(props: IconPickerPanelProps) {
  const { icon, color, initialTab, onApply, onCancel, embedded = false, allowExtractProgramIcon = true } = props;
  const [highlight, setHighlight] = useState<"icon" | "color" | null>(initialTab ?? null);
  const [draftIcon, setDraftIcon] = useState(icon);
  const [draftColor, setDraftColor] = useState(color);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [extractPath, setExtractPath] = useState("");
  const [extracting, setExtracting] = useState(false);
  const real = useWorkbenchStore((s) => s.capabilities.businessBackend);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const iconSectionRef = useRef<HTMLDivElement | null>(null);
  const colorSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDraftIcon(icon);
    setDraftColor(color);
  }, [icon, color]);

  useEffect(() => {
    if (!initialTab) return;
    setHighlight(initialTab);
    const target = initialTab === "color" ? colorSectionRef.current : iconSectionRef.current;
    target?.scrollIntoView?.({ block: "nearest" });
  }, [initialTab]);

  const commit = (nextIcon: string, nextColor: string) => {
    setDraftIcon(nextIcon);
    setDraftColor(nextColor);
    if (embedded) onApply({ icon: nextIcon, color: nextColor });
  };

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setError("图片格式不支持，请选择常见的静态图片文件。");
      setNotice("");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError("图片大小不能超过 2 兆，请换一张较小的图片");
      setNotice("");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      if (!SAFE_IMAGE_RESULT.test(result) || result.length > 3_000_000) {
        setError("图片内容无法识别，请换一张图片。");
        return;
      }
      setError("");
      setNotice("已读取所选图片，保存后生效。");
      commit(result, draftColor);
    };
    reader.onerror = () => setError("读取图片失败，请换一张图片。");
    reader.readAsDataURL(file);
  };

  const pickExtractFile = async () => {
    const picked = await chooseFiles();
    if (picked[0]) {
      setExtractPath(picked[0]);
      setError("");
      setNotice("");
    }
  };

  const handleExtract = async () => {
    if (!real) {
      setError("");
      setNotice(EXTRACT_NOTE);
      commit("app-window", draftColor);
      return;
    }
    const target = extractPath.trim();
    if (!target) {
      setNotice("");
      setError("请先点击「选择程序文件…」选择可执行文件或快捷方式。");
      return;
    }
    setExtracting(true);
    setError("");
    setNotice("");
    try {
      const dataUrl = await getActiveGateway().extractAppIcon(target);
      if (!dataUrl) {
        setError("未能从该程序读取图标，请确认文件完整且不是系统受保护文件。");
        return;
      }
      commit(dataUrl, draftColor);
      setNotice("已从程序读取图标，保存后生效。");
    } catch (err) {
      setError(
        err instanceof Error && err.message ? err.message : "未能从该程序读取图标，请确认文件完整且不是系统受保护文件。",
      );
    } finally {
      setExtracting(false);
    }
  };

  const keyword = query.trim();
  const seenIcons = new Set<string>();
  const groups = PRESET_ICON_GROUPS.map((group) => ({
    label: group.label,
    icons: group.icons.filter((k) => {
      if (seenIcons.has(k) || (keyword && !labelFor(k).includes(keyword) && !group.label.includes(keyword))) return false;
      seenIcons.add(k);
      return true;
    }),
  })).filter((g) => g.icons.length > 0);
  const hasIcons = groups.some((g) => g.icons.length > 0);
  const safeColor = /^#[0-9A-Fa-f]{6}$/.test(draftColor) ? draftColor : DEFAULT_COLOR;

  return (
    <div className={styles.panel}>
      <div className={styles.bodyGrid}>
        <div
          ref={iconSectionRef}
          className={`${styles.sectionBlock} ${highlight === "icon" ? styles.sectionHighlight : ""}`}
          data-section="icon"
          data-highlight={highlight === "icon" ? "true" : "false"}
        >
          <h3 className={styles.sectionTitle}>选择图标</h3>
          <input
            type="search"
            className="field-input"
            placeholder="搜索图标名称"
            aria-label="搜索图标名称"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {!hasIcons && <p className={styles.emptyText}>没有找到匹配的图标，请换个中文名称试试。</p>}
          {groups.map((group) => (
            <div key={group.label} className={styles.groupBlock}>
              <h4 className={styles.groupTitle}>{group.label}</h4>
              <div className={styles.iconGrid}>
                {group.icons.map((key) => {
                  const selected = draftIcon === key;
                  const text = labelFor(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      className={`${styles.iconBtn} ${selected ? styles.iconBtnSelected : ""}`}
                      aria-label={text}
                      title={text}
                      aria-pressed={selected}
                      onClick={() => {
                        setError("");
                        commit(key, draftColor);
                      }}
                    >
                      <AppIcon name={key} size={18} />
                      {selected && (
                        <span className={styles.checkCorner}>
                          <AppIcon name="check" size={10} strokeWidth={2.5} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        <div
          ref={colorSectionRef}
          className={`${styles.sectionBlock} ${highlight === "color" ? styles.sectionHighlight : ""}`}
          data-section="color"
          data-highlight={highlight === "color" ? "true" : "false"}
        >
          <h3 className={styles.sectionTitle}>选择颜色</h3>
          <div className={styles.colorGrid}>
            {PRESET_COLORS.map((c, i) => {
              const selected = draftColor.toLowerCase() === c.toLowerCase();
              return (
                <button
                  key={c}
                  type="button"
                  className={styles.colorBtn}
                  style={{ backgroundColor: c }}
                  aria-label={`选择颜色 ${i + 1}`}
                  title={`选择颜色 ${i + 1}`}
                  aria-pressed={selected}
                  onClick={() => commit(draftIcon, c)}
                >
                  {selected && (
                    <span className={styles.colorCheck}>
                      <AppIcon name="check" size={12} strokeWidth={2.5} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <label className={styles.customColorRow}>
            <span>自定义颜色</span>
            <input
              type="color"
              className={styles.colorInput}
              aria-label="自定义颜色"
              value={safeColor}
              onChange={(e) => commit(draftIcon, e.target.value)}
            />
          </label>
          <div className={styles.previewRow}>
            <TypeVisual icon={draftIcon} color={draftColor} boxSize={56} iconSize={28} />
            <div>
              <div className={styles.previewValue}>实时预览</div>
              <div className={styles.previewLabel}>图标与背景颜色随选择即时更新</div>
            </div>
          </div>
        </div>
      </div>
      <div className={styles.imageSection}>
        <h3 className={styles.sectionTitle}>{allowExtractProgramIcon ? "图片与程序图标" : "图片图标"}</h3>
        <div className={styles.imageActions}>
          <button type="button" className="btn btn-sm" onClick={() => fileInputRef.current?.click()}>
            上传图片…
          </button>
          {allowExtractProgramIcon && real && (
            <button type="button" className="btn btn-sm" onClick={() => void pickExtractFile()}>
              选择程序文件…
            </button>
          )}
          {allowExtractProgramIcon && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={extracting}
              onClick={() => void handleExtract()}
            >
              {extracting ? "正在读取图标…" : "从程序提取图标"}
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            aria-label="选择要上传的图片文件"
            style={{ display: "none" }}
            onChange={(e) => {
              handleFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
        {allowExtractProgramIcon && real && extractPath && (
          <p className="field-hint">
            已选择程序：<span data-raw-text="true">{extractPath}</span>
          </p>
        )}
        {notice && <p className="field-hint" role="status">{notice}</p>}
        {error && <p className="field-error" role="alert">{error}</p>}
      </div>
      {embedded ? (
        <div className={styles.embeddedFooter}>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => commit(DEFAULT_ICON, DEFAULT_COLOR)}>
            恢复默认图标与颜色
          </button>
        </div>
      ) : (
        <div className={styles.footerBar}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => commit(DEFAULT_ICON, DEFAULT_COLOR)}
          >
            恢复默认图标与颜色
          </button>
          <div className={styles.footerButtons}>
            <button type="button" className="btn" onClick={onCancel}>
              取消
            </button>
            <button type="button" className="btn btn-primary" onClick={() => onApply({ icon: draftIcon, color: draftColor })}>
              应用
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function IconPickerModal(props: IconPickerModalProps) {
  const { target, targetId, initialTab, onClose } = props;
  const gateway = useGateway();
  const record = useWorkbenchStore((s) =>
    target === "item" ? s.items.find((i) => i.id === targetId) : s.folders.find((f) => f.id === targetId),
  );
  const [error, setError] = useState("");
  const allowExtractProgramIcon =
    target === "item" && record && "kind" in record
      ? getTypeCapabilities(record.kind, record.subtype, record.filePath).extractProgramIcon
      : false;

  const handleApply = async (result: { icon: string; color: string }) => {
    try {
      if (target === "item") {
        await gateway.updateItem(targetId, { icon: result.icon, iconColor: result.color });
      } else {
        await gateway.updateFolder(targetId, { icon: result.icon, iconColor: result.color });
      }
      await useWorkbenchStore.getState().refreshDrawer();
      useWorkbenchStore.getState().pushToast({ message: "已更新图标与颜色", tone: "success" });
      onClose();
    } catch {
      setError("更新图标与颜色未能完成，请稍后重试。");
    }
  };

  return (
    <Modal
      title="更换图标与颜色"
      onClose={onClose}
      width={720}
      maxHeight="min(700px, calc(100vh - 56px))"
      bodyClassName={styles.modalBody}
    >
      {record ? (
        <>
          <IconPickerPanel
            icon={record.icon}
            color={record.iconColor}
            initialTab={initialTab}
            allowExtractProgramIcon={allowExtractProgramIcon}
            onApply={(r) => void handleApply(r)}
            onCancel={onClose}
          />
          {error && <p className="field-error" role="alert">{error}</p>}
        </>
      ) : (
        <p className="field-error">未找到对应记录，可能已被移入回收站。</p>
      )}
    </Modal>
  );
}
