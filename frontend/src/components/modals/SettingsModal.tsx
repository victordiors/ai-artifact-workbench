import { useCallback, useEffect, useState } from "react";
import { useWorkbenchStore } from "../../state/store";
import type { SettingsModalProps } from "../../types/component-props";
import type { SettingsTab } from "../../types/domain";
import { AppIcon } from "../icons/AppIcon";
import { ClientsSettings } from "../settings/ClientsSettings";
import { DataSettings } from "../settings/DataSettings";
import { GeneralSettings } from "../settings/GeneralSettings";
import { McpSettings } from "../settings/McpSettings";
import { PromptSettings } from "../settings/PromptSettings";
import { Modal } from "./Modal";
import styles from "./SettingsModal.module.css";

const NAV_ITEMS: Array<{ key: SettingsTab; label: string; icon: string }> = [
  { key: "general", label: "常规", icon: "sliders" },
  { key: "mcp", label: "MCP 服务", icon: "plug" },
  { key: "prompt", label: "AI 推送约定", icon: "message" },
  { key: "clients", label: "客户端一键接入", icon: "monitor" },
  { key: "data", label: "数据与备份", icon: "hard-drive" },
];

export function SettingsModal(props: SettingsModalProps) {
  const { tab, onClose } = props;
  const [activeTab, setActiveTab] = useState<SettingsTab>(tab ?? "general");
  const [promptDirty, setPromptDirty] = useState(false);

  useEffect(() => {
    if (tab) setActiveTab(tab);
  }, [tab]);

  const handlePromptDirty = useCallback((dirty: boolean) => {
    setPromptDirty(dirty);
  }, []);

  const openDiscardConfirm = useCallback((afterConfirm: () => void) => {
    useWorkbenchStore.getState().openConfirm({
      title: "放弃未保存的修改？",
      message: "附加约定有尚未保存的修改，关闭后将恢复为上次保存的内容。",
      confirmLabel: "放弃修改",
      tone: "danger",
      onConfirm: afterConfirm,
    });
  }, []);

  const guardedClose = useCallback(() => {
    if (activeTab === "prompt" && promptDirty) {
      openDiscardConfirm(() => {
        setPromptDirty(false);
        onClose();
      });
      return;
    }
    onClose();
  }, [activeTab, promptDirty, onClose, openDiscardConfirm]);

  const handleTabClick = (next: SettingsTab) => {
    if (next === activeTab) return;
    if (activeTab === "prompt" && promptDirty) {
      openDiscardConfirm(() => {
        setPromptDirty(false);
        setActiveTab(next);
      });
      return;
    }
    setActiveTab(next);
  };

  return (
    <Modal
      title="设置"
      onClose={guardedClose}
      width={1040}
      maxHeight="min(720px, calc(100vh - 64px))"
      className={styles.panel}
      bodyClassName={styles.body}
    >
      <div className={styles.layout}>
        <nav aria-label="设置分类" className={styles.nav}>
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                data-settings-tab={item.key}
                aria-current={active ? "page" : undefined}
                className={`${styles.navBtn} ${active ? styles.navBtnActive : ""}`}
                onClick={() => handleTabClick(item.key)}
              >
                <AppIcon name={item.icon} size={16} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
        <div className={styles.main}>
          <div className={styles.contentScroll}>
            {activeTab === "general" && <GeneralSettings />}
            {activeTab === "mcp" && <McpSettings />}
            {activeTab === "prompt" && <PromptSettings onDirtyChange={handlePromptDirty} />}
            {activeTab === "clients" && <ClientsSettings />}
            {activeTab === "data" && <DataSettings />}
          </div>
        </div>
      </div>
    </Modal>
  );
}
