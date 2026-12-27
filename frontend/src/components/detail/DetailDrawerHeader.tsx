import { useEffect, useRef, useState, type RefObject } from "react";
import type { ItemSummary } from "../../types/domain";
import { getActiveGateway, useWorkbenchStore } from "../../state/store";
import { getItemTypeLabel, isRunnableSummary } from "../../utils/labels";
import { getTypeCapabilities } from "../../utils/type-capabilities";
import { AppIcon } from "../icons/AppIcon";
import { StatusBadge } from "../library/StatusBadge";
import { TypeVisual } from "../library/TypeVisual";
import { openItemPageWithFeedback } from "./openPage";
import styles from "./DetailDrawer.module.css";

function safeErrorText(err: unknown, fallback: string): string {
  const msg = err instanceof Error ? err.message : "";
  return msg && !/[A-Za-z]/.test(msg) ? msg : fallback;
}

export function DrawerHeader({
  item,
  closeButtonRef,
}: {
  item: ItemSummary;
  closeButtonRef: RefObject<HTMLButtonElement>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.name);
  const [error, setError] = useState("");
  const savingRef = useRef(false);
  const skipBlurRef = useRef(false);

  useEffect(() => {
    setEditing(false);
    setDraft(item.name);
    setError("");
  }, [item.id, item.name]);

  const commitName = async () => {
    if (!editing || savingRef.current) return;
    const name = draft.trim();
    if (!name) {
      setError("名称不能为空，请输入名称。");
      return;
    }
    const conflict = useWorkbenchStore
      .getState()
      .items.some((i) => i.id !== item.id && i.deletedAt === null && i.folderId === item.folderId && i.name.trim() === name);
    if (conflict) {
      const label = /[A-Za-z]/.test(name) ? "" : `「${name}」`;
      setError(`同级目录下已存在名为${label}的产物，请换一个名称。`);
      return;
    }
    if (name === item.name) {
      setDraft(item.name);
      setEditing(false);
      setError("");
      return;
    }
    savingRef.current = true;
    try {
      await getActiveGateway().updateItem(item.id, { name });
      setEditing(false);
      setError("");
    } catch (err) {
      setError(safeErrorText(err, "保存名称失败，请稍后重试"));
    } finally {
      savingRef.current = false;
    }
  };

  return (
    <div className={styles.headerBlock}>
      <div className={styles.headerMain}>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="更换图标与颜色"
          title="更换图标与颜色"
          onClick={() => useWorkbenchStore.getState().openModal({ type: "icon-picker", target: "item", targetId: item.id })}
        >
          <TypeVisual icon={item.icon} color={item.iconColor} subtype={item.subtype} boxSize={56} iconSize={28} rounded="12px" />
        </button>
        <div className={styles.titleColumn}>
          {editing ? (
            <input
              className={`field-input ${styles.nameInput}`}
              value={draft}
              aria-label="重命名产物"
              aria-invalid={Boolean(error)}
              autoFocus
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => {
                if (skipBlurRef.current) {
                  skipBlurRef.current = false;
                  return;
                }
                void commitName();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                  e.preventDefault();
                  void commitName();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  skipBlurRef.current = true;
                  setDraft(item.name);
                  setError("");
                  setEditing(false);
                }
              }}
            />
          ) : (
            <button
              type="button"
              className={styles.nameButton}
              title={`${item.name} · 单击重命名`}
              onClick={() => {
                setDraft(item.name);
                setError("");
                setEditing(true);
              }}
            >
              <span translate="no">{item.name}</span>
            </button>
          )}
          <div className={styles.badges}>
            <span className="badge badge-accent">{getItemTypeLabel(item)}</span>
            <StatusBadge exists={item.exists} isRunning={item.isRunning} />
          </div>
        </div>
        <div className={styles.headerActions}>
          <button
            type="button"
            className="icon-btn"
            aria-label={item.favorite ? "取消收藏" : "收藏"}
            title={item.favorite ? "取消收藏" : "收藏"}
            aria-pressed={item.favorite}
            onClick={() => void useWorkbenchStore.getState().toggleFavorite([item.id])}
          >
            <AppIcon name="star" size={17} filled={item.favorite} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="编辑产物"
            title="编辑产物"
            onClick={() => useWorkbenchStore.getState().openItemEdit(item.id)}
          >
            <AppIcon name="edit" size={16} />
          </button>
          <button
            ref={closeButtonRef}
            type="button"
            className="icon-btn"
            data-drawer-close="true"
            aria-label="关闭详情"
            title="关闭详情"
            onClick={() => useWorkbenchStore.getState().closeDrawer()}
          >
            <AppIcon name="x" size={17} />
          </button>
        </div>
      </div>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function DrawerActions({ item }: { item: ItemSummary }) {
  const runningRun = useWorkbenchStore((s) => s.runs.find((r) => r.itemId === item.id && r.status === "running"));
  const store = useWorkbenchStore.getState();
  const caps = getTypeCapabilities(item.kind, item.subtype, item.filePath);

  return (
    <div className={styles.primaryActions}>
      <button type="button" className="btn btn-primary" onClick={() => void store.launchItem(item.id)}>
        <AppIcon name="play" size={14} />
        {isRunnableSummary(item) ? "运行" : "打开"}
      </button>
      {caps.pageUrl && item.pageUrl && (
        <button
          type="button"
          className="btn"
          title="用系统默认浏览器打开页面"
          onClick={() => void openItemPageWithFeedback(item.id, item.pageUrl)}
        >
          <AppIcon name="external-link" size={14} />
          打开页面
        </button>
      )}
      {caps.runSettings && runningRun && (
        <button type="button" className="btn" onClick={() => void store.stopRun(runningRun.id)}>
          <AppIcon name="stop-circle" size={14} />
          停止
        </button>
      )}
      {!item.exists && (
        <button
          type="button"
          className="btn btn-danger-outline"
          onClick={() => store.openModal({ type: "relocate", itemId: item.id })}
        >
          <AppIcon name="circle-alert" size={14} />
          重新定位
        </button>
      )}
      <button
        type="button"
        className="icon-btn"
        aria-label="更多操作"
        title="更多操作"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          store.openContextMenu({ kind: "item", targetId: item.id, x: rect.left, y: rect.bottom + 4 });
        }}
      >
        <AppIcon name="more" size={17} />
      </button>
    </div>
  );
}
