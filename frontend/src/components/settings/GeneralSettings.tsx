import { useEffect, useState } from "react";
import { useGateway } from "../../api/gateway";
import { chooseFiles } from "../../api/shell-bridge";
import { useWorkbenchStore } from "../../state/store";
import type { Language, ThemeName } from "../../types/domain";
import { THEME_LABELS } from "../../utils/labels";
import { Switch } from "../common/Switch";
import { AppIcon } from "../icons/AppIcon";
import { PreviewScenarioSection } from "./PreviewScenarioSection";
import { SettingRow } from "./SettingRow";
import shared from "./settings-shared.module.css";
import styles from "./GeneralSettings.module.css";

const TRAY_MESSAGE =
  "正式版固定隐藏到系统托盘以保证本机 MCP 持续可用；当前预览未接入托盘，关闭窗口会直接退出预览程序";

const TRAY_MESSAGE_REAL =
  "关闭主窗口后将最小化到系统托盘，本机 MCP 服务继续运行；可从托盘菜单重新显示或退出工作台";

const THEME_SWATCHES: Record<ThemeName, { side: string; canvas: string; card: string; accent: string }> = {
  qingmo: { side: "#182A2E", canvas: "#F5F6F4", card: "#FFFFFF", accent: "#0F8A7E" },
  wulan: { side: "#1E2D4A", canvas: "#F3F6FB", card: "#FFFFFF", accent: "#2F66D9" },
  yemu: { side: "#141922", canvas: "#1B212B", card: "#242C38", accent: "#2DD4BF" },
};

const THEME_ORDER: ThemeName[] = ["qingmo", "wulan", "yemu"];

export function GeneralSettings() {
  const gateway = useGateway();
  const theme = useWorkbenchStore((s) => s.theme);
  const setTheme = useWorkbenchStore((s) => s.setTheme);
  const language = useWorkbenchStore((s) => s.language);
  const setLanguage = useWorkbenchStore((s) => s.setLanguage);
  const viewMode = useWorkbenchStore((s) => s.viewMode);
  const setViewMode = useWorkbenchStore((s) => s.setViewMode);
  const showSubfolders = useWorkbenchStore((s) => s.showSubfolders);
  const setShowSubfolders = useWorkbenchStore((s) => s.setShowSubfolders);
  const favoriteFirst = useWorkbenchStore((s) => s.favoriteFirst);
  const setFavoriteFirst = useWorkbenchStore((s) => s.setFavoriteFirst);
  const reducedTransparency = useWorkbenchStore((s) => s.reducedTransparency);
  const setReducedTransparency = useWorkbenchStore((s) => s.setReducedTransparency);
  const openAtLogin = useWorkbenchStore((s) => s.settings.openAtLogin);
  const pythonPath = useWorkbenchStore((s) => s.settings.pythonPath ?? "");
  const real = useWorkbenchStore((s) => s.capabilities.businessBackend);
  const [pythonDraft, setPythonDraft] = useState(pythonPath);
  const [savingPython, setSavingPython] = useState(false);

  useEffect(() => {
    setPythonDraft(pythonPath);
  }, [pythonPath]);

  const applyPythonPath = async (value: string) => {
    setSavingPython(true);
    try {
      await gateway.updateSettings({ pythonPath: value.trim() });
      setPythonDraft(value.trim());
      useWorkbenchStore.getState().pushToast({
        message: value.trim() ? "已保存 Python 解释器路径。" : "已清空 Python 路径，将自动探测本机解释器。",
        tone: "success",
      });
    } catch (err) {
      useWorkbenchStore.getState().pushToast({
        message: err instanceof Error ? err.message : "保存 Python 解释器路径失败，请稍后重试。",
        tone: "danger",
      });
    } finally {
      setSavingPython(false);
    }
  };

  const browsePython = async () => {
    const picked = await chooseFiles();
    if (picked.length > 0) {
      setPythonDraft(picked[0]);
      await applyPythonPath(picked[0]);
    }
  };

  const toggleOpenAtLogin = async (next: boolean) => {
    try {
      await gateway.updateSettings({ openAtLogin: next });
    } catch (err) {
      useWorkbenchStore.getState().pushToast({
        message: err instanceof Error ? err.message : "更新开机自动启动设置失败，请稍后重试。",
        tone: "danger",
      });
    }
  };

  return (
    <div className={shared.stack}>
      <div className={shared.pageHeader}>
        <h3 className={shared.pageTitle}>常规</h3>
        <p className={shared.pageDesc}>调整主题、视图与启动偏好，外观偏好会保存在本机。</p>
      </div>

      <section className={shared.card} aria-label="主题选择">
        <h4 className={shared.cardTitle}>主题选择</h4>
        <div className={styles.themeGrid} role="group" aria-label="主题色预览">
          {THEME_ORDER.map((key) => {
            const sw = THEME_SWATCHES[key];
            const selected = theme === key;
            return (
              <button
                key={key}
                type="button"
                className={styles.themeCard}
                aria-pressed={selected}
                onClick={() => setTheme(key)}
              >
                <div className={styles.themePreview} aria-hidden="true">
                  <div className={styles.themeSide} style={{ backgroundColor: sw.side }} />
                  <div className={styles.themeCanvas} style={{ backgroundColor: sw.canvas }}>
                    <div className={styles.themeCardBlock} style={{ backgroundColor: sw.card }} />
                    <div className={styles.themeAccentBar} style={{ backgroundColor: sw.accent }} />
                  </div>
                </div>
                <div className={styles.themeMeta}>
                  <span>{THEME_LABELS[key]}</span>
                  {selected && (
                    <span className={styles.checkMark}>
                      <AppIcon name="check" size={15} />
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <section className={shared.card} aria-label="视图与排序">
        <h4 className={shared.cardTitle}>视图与排序</h4>
        <div className={shared.rows}>
          <SettingRow label="默认视图">
            <div className={shared.segGroup} role="group" aria-label="默认视图">
              <button
                type="button"
                className={`btn btn-sm ${shared.segBtn}`}
                aria-pressed={viewMode === "grid"}
                onClick={() => setViewMode("grid")}
              >
                卡片
              </button>
              <button
                type="button"
                className={`btn btn-sm ${shared.segBtn}`}
                aria-pressed={viewMode === "list"}
                onClick={() => setViewMode("list")}
              >
                列表
              </button>
            </div>
          </SettingRow>
          <SettingRow label="显示子目录卡片">
            <div className={shared.valueLine}>
              <Switch checked={showSubfolders} onChange={setShowSubfolders} label="显示子目录卡片" />
              <span className={shared.hint}>关闭后主区仅显示当前目录内的产物，目录通过左侧树与面包屑进入</span>
            </div>
          </SettingRow>
          <SettingRow label="收藏优先排序">
            <div className={shared.valueLine}>
              <Switch checked={favoriteFirst} onChange={setFavoriteFirst} label="收藏优先排序" />
              <span className={shared.hint}>开启后收藏的卡片与列表项排在最前面</span>
            </div>
          </SettingRow>
          <SettingRow label="减少浮层透明效果">
            <div className={shared.valueLine}>
              <Switch checked={reducedTransparency} onChange={setReducedTransparency} label="减少浮层透明效果" />
              <span className={shared.hint}>开启后下拉与右键浮层使用不透明底色</span>
            </div>
          </SettingRow>
        </div>
      </section>

      <section className={shared.card} aria-label="启动与系统">
        <h4 className={shared.cardTitle}>启动与系统</h4>
        <div className={shared.rows}>
          <SettingRow label="关闭主窗口时隐藏到系统托盘">
            <div className={shared.valueLine}>
              <span className="badge badge-accent">固定开启</span>
              <span className={shared.hint}>{real ? TRAY_MESSAGE_REAL : TRAY_MESSAGE}</span>
            </div>
          </SettingRow>
          <SettingRow label="开机自动启动工作台">
            <div className={shared.valueLine}>
              <Switch
                checked={openAtLogin}
                onChange={(next) => void toggleOpenAtLogin(next)}
                label="开机自动启动工作台"
              />
            </div>
            <p className={shared.hint}>
              {real ? "开启后随系统登录自动以托盘后台方式启动工作台" : "当前仅记录偏好，不会修改系统启动项"}
            </p>
          </SettingRow>
          <SettingRow label="自动拉起策略">
            <p className={shared.hint}>
              {real
                ? "启动后自动拉起标记为自动运行的产物：界面就绪约 1.5 秒后，按各产物延迟设置依次启动已开启自动运行的项"
                : "启动后自动拉起标记为自动运行的产物：工作台启动时会按各产物延迟设置拉起开启自动运行的项（当前预览不执行）"}
            </p>
          </SettingRow>
          {real && (
            <SettingRow label="Python 解释器路径">
              <div className={shared.valueLine}>
                <input
                  className="input"
                  type="text"
                  value={pythonDraft}
                  onChange={(e) => setPythonDraft(e.target.value)}
                  placeholder="留空自动探测"
                  data-raw-text="true"
                  aria-label="Python 解释器路径"
                  style={{ minWidth: 280 }}
                />
                <button type="button" className="btn btn-sm" onClick={() => void browsePython()}>
                  浏览…
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={savingPython}
                  onClick={() => void applyPythonPath(pythonDraft)}
                >
                  {savingPython ? "正在保存…" : "保存路径"}
                </button>
              </div>
              <p className={shared.hint}>用于运行 Python 脚本产物；留空时自动探测本机 Python 解释器</p>
            </SettingRow>
          )}
          <SettingRow label="界面语言">
            <select
              className="field-select"
              aria-label="界面语言"
              value={language}
              onChange={(e) => setLanguage(e.target.value as Language)}
              style={{ width: 180 }}
            >
              <option value="en" data-raw-text="true">English</option>
              <option value="zh">简体中文</option>
            </select>
            <p className={shared.hint}>同时决定 MCP 提示词、工具说明与使用指南的语言</p>
          </SettingRow>
        </div>
      </section>

      {!real && <PreviewScenarioSection />}
    </div>
  );
}
