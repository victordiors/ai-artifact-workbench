import { getActiveGateway, useWorkbenchStore } from "../../state/store";
import { copyText } from "../../utils/clipboard";
import { AppIcon } from "../icons/AppIcon";
import styles from "./CommandBlock.module.css";

export interface CommandBlockProps {
  itemId: string;
  command?: string;
  onCopy?: () => void | Promise<void>;
}

export function CommandBlock({ itemId, command, onCopy }: CommandBlockProps) {
  const expanded = useWorkbenchStore((s) => s.expandedCommandItemId === itemId);
  const storeCommand = useWorkbenchStore((s) => (s.drawerDetail?.id === itemId ? s.drawerDetail.command : ""));
  const text = command !== undefined ? command : storeCommand;

  const handleCopy = async () => {
    if (onCopy) {
      await onCopy();
      return;
    }
    const store = useWorkbenchStore.getState();
    const content = text || (await getActiveGateway().getItemDetail(itemId)).command;
    const ok = await copyText(content);
    if (ok) {
      store.pushToast({ message: "已复制命令", tone: "success" });
    } else {
      store.openModal({ type: "text-fallback", title: "手动复制命令", text: content });
    }
  };

  if (!expanded) {
    return (
      <div className={styles.collapsed}>
        <AppIcon name="lock" size={14} />
        <span className={styles.lockHint}>命令内容默认隐藏，避免误读或泄露。</span>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          aria-expanded={false}
          onClick={() => useWorkbenchStore.getState().toggleCommandExpanded(itemId)}
        >
          显示命令
        </button>
      </div>
    );
  }

  return (
    <div className={styles.expanded}>
      <div className={styles.bar}>
        <span className={styles.title}>完整命令</span>
        <div className={styles.actions}>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            aria-expanded={true}
            onClick={() => useWorkbenchStore.getState().toggleCommandExpanded(itemId)}
          >
            收起命令
          </button>
          <button
            type="button"
            className="btn btn-sm"
            aria-label="复制命令"
            title="复制命令"
            onClick={() => void handleCopy()}
          >
            <AppIcon name="copy" size={13} />
            复制命令
          </button>
        </div>
      </div>
      <pre className={`raw-text ${styles.commandText}`} data-raw-text="true">
        {text}
      </pre>
    </div>
  );
}
