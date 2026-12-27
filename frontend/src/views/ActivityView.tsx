import { useMemo, useRef, useState, type CSSProperties } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { ActivityAction, ActivityEntry } from "../types/domain";
import { getActiveGateway, useWorkbenchStore } from "../state/store";
import { ACTION_LABELS, ACTOR_SHORT_LABELS } from "../utils/labels";
import { formatTime } from "../utils/format";
import styles from "./ActivityView.module.css";

type ActorFilter = "all" | "me" | "ai";
const ACTION_KEYS = Object.keys(ACTION_LABELS) as ActivityAction[];
const ROW_HEIGHT = 56;

export function ActivityView() {
  const activities = useWorkbenchStore((s) => s.activities);
  const items = useWorkbenchStore((s) => s.items);
  const folders = useWorkbenchStore((s) => s.folders);
  const [actorFilter, setActorFilter] = useState<ActorFilter>("all");
  const [actionFilter, setActionFilter] = useState<ActivityAction | "all">("all");
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const filtered = useMemo(
    () =>
      activities
        .slice(0, 500)
        .filter((a) => (actorFilter === "all" || a.actor === actorFilter) && (actionFilter === "all" || a.action === actionFilter)),
    [activities, actorFilter, actionFilter],
  );

  const useVirtual = filtered.length > 50;
  const virtualizer = useVirtualizer({
    count: useVirtual ? filtered.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    initialRect: { width: 960, height: 560 },
    overscan: 8,
  });

  const canLocate = (a: ActivityEntry) => {
    if (!a.targetId) return false;
    if (a.targetKind === "item") return items.some((i) => i.id === a.targetId && i.deletedAt === null);
    if (a.targetKind === "folder") return folders.some((f) => f.id === a.targetId && f.deletedAt === null);
    return false;
  };

  const handleLocate = (a: ActivityEntry) => {
    const store = useWorkbenchStore.getState();
    if (a.targetKind === "item" && a.targetId) {
      const target = store.items.find((i) => i.id === a.targetId && i.deletedAt === null);
      if (!target) return;
      store.openFolder(target.folderId);
      store.selectSingle(target.id);
      store.pushToast({ message: `已定位到「${target.name}」`, tone: "info" });
    } else if (a.targetKind === "folder" && a.targetId) {
      const folder = store.folders.find((f) => f.id === a.targetId && f.deletedAt === null);
      if (!folder) return;
      store.openFolder(folder.id);
      store.pushToast({ message: `已进入目录「${folder.name}」`, tone: "info" });
    }
  };

  const handleClear = () => {
    useWorkbenchStore.getState().openConfirm({
      title: "清空动态记录",
      message: "将清空动态记录列表，不会影响目录、产物或电脑上的任何文件。",
      confirmLabel: "清空动态记录",
      tone: "danger",
      onConfirm: async () => {
        await getActiveGateway().clearActivity();
        useWorkbenchStore.getState().pushToast({ message: "已清空动态记录", tone: "info" });
      },
    });
  };

  const renderRow = (a: ActivityEntry, style?: CSSProperties) => {
    const ok = canLocate(a);
    return (
      <div key={a.id} data-entry-id={a.id} className={styles.row} style={style}>
        <span className={styles.time}>{formatTime(a.time)}</span>
        <span className={styles.actor}>{ACTOR_SHORT_LABELS[a.sourceClientKey]}</span>
        <span className={styles.actionCell}><span className="badge">{ACTION_LABELS[a.action]}</span></span>
        <span className={styles.summary}>{a.summary}</span>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={!ok}
          title={ok ? "定位到对应位置" : "对象已不在当前目录中"}
          onClick={() => handleLocate(a)}
        >
          定位
        </button>
      </div>
    );
  };

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.title}>动态记录</h1>
        <button type="button" className="btn btn-danger-outline" onClick={handleClear}>清空动态记录</button>
      </div>

      <div className={styles.filterBar}>
        <div className={styles.actorGroup} role="group" aria-label="操作者筛选">
          {([["all", "全部"], ["me", "我"], ["ai", "智能体"]] as Array<[ActorFilter, string]>).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`btn btn-sm ${actorFilter === key ? "btn-primary" : ""}`}
              aria-pressed={actorFilter === key}
              onClick={() => setActorFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <select
          aria-label="动作类型"
          className={`field-select ${styles.select}`}
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value as ActivityAction | "all")}
        >
          <option value="all">全部动作</option>
          {ACTION_KEYS.map((key) => (
            <option key={key} value={key}>{ACTION_LABELS[key]}</option>
          ))}
        </select>
      </div>

      <div className={`surface-card ${styles.listCard}`}>
        {filtered.length === 0 ? (
          <div className={styles.empty}>
            <p>{activities.length === 0 ? "暂无动态记录" : "没有符合筛选条件的动态记录"}</p>
            {activities.length > 0 && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setActorFilter("all");
                  setActionFilter("all");
                }}
              >
                清除筛选
              </button>
            )}
          </div>
        ) : (
          <div ref={scrollRef} className={styles.scrollArea}>
            {useVirtual ? (
              <div style={{ height: virtualizer.getTotalSize(), position: "relative", width: "100%" }}>
                {virtualizer.getVirtualItems().map((vi) =>
                  renderRow(filtered[vi.index], {
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: ROW_HEIGHT,
                    transform: `translateY(${vi.start}px)`,
                  }),
                )}
              </div>
            ) : (
              filtered.map((a) => renderRow(a))
            )}
          </div>
        )}
      </div>
      <p className={styles.footNote}>最多展示最近 500 条记录</p>
    </div>
  );
}
