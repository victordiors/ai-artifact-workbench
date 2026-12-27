import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { Folder, ItemSummary } from "../../types/domain";
import { useWorkbenchStore } from "../../state/store";
import { ItemCard } from "./ItemCard";

interface ItemGridProps {
  items: ItemSummary[];
  folders: Folder[];
  commandMatchIds: string[];
  showFolderPath: boolean;
  scrollElementId?: string;
}

const CARD_MIN = 196;
const GAP = 14;
const ROW_PITCH = 168 + GAP;

export function ItemGrid({ items, folders, commandMatchIds, showFolderPath, scrollElementId = "library-scroll" }: ItemGridProps) {
  const selectedIds = useWorkbenchStore((s) => s.selectedIds);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const cmdSet = useMemo(() => new Set(commandMatchIds), [commandMatchIds]);
  const visibleIds = useMemo(() => items.map((i) => i.id), [items]);

  const gridRef = useRef<HTMLDivElement | null>(null);
  const [cols, setCols] = useState(4);
  const [tabStopId, setTabStopId] = useState<string | null>(items[0]?.id ?? null);
  const [scrollMargin, setScrollMargin] = useState(0);
  const virtualized = items.length > 50;

  useEffect(() => {
    if (!items.some((i) => i.id === tabStopId)) setTabStopId(items[0]?.id ?? null);
  }, [items, tabStopId]);

  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth || 800;
      setCols(Math.max(1, Math.floor((w + GAP) / (CARD_MIN + GAP))));
      const scrollEl = document.getElementById(scrollElementId);
      if (scrollEl) {
        const top = el.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top + scrollEl.scrollTop;
        setScrollMargin(Math.max(0, Math.round(top)));
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [scrollElementId, virtualized, items.length]);

  const rows = useMemo(() => {
    const out: ItemSummary[][] = [];
    for (let i = 0; i < items.length; i += cols) out.push(items.slice(i, i + cols));
    return out;
  }, [items, cols]);

  const virtualizer = useVirtualizer({
    count: virtualized ? rows.length : 0,
    getScrollElement: () => document.getElementById(scrollElementId),
    estimateSize: () => ROW_PITCH,
    overscan: 4,
    scrollMargin,
    enabled: virtualized,
  });

  const focusCardAtIndex = (index: number) => {
    const clamped = Math.max(0, Math.min(items.length - 1, index));
    const target = items[clamped];
    if (!target) return;
    setTabStopId(target.id);
    const existing = gridRef.current?.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(target.id)}"]`);
    if (existing) {
      existing.focus();
      return;
    }
    const rowIndex = Math.floor(clamped / cols);
    virtualizer.scrollToIndex(rowIndex, { align: "auto" });
    window.setTimeout(() => {
      gridRef.current?.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(target.id)}"]`)?.focus();
    }, 30);
  };

  const handleGridKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const card = (e.target as HTMLElement).closest<HTMLElement>("[data-item-id]");
    if (!card) return;
    const currentId = card.getAttribute("data-item-id");
    const idx = items.findIndex((i) => i.id === currentId);
    if (idx < 0) return;
    switch (e.key) {
      case "ArrowRight":
        e.preventDefault();
        focusCardAtIndex(idx + 1);
        break;
      case "ArrowLeft":
        e.preventDefault();
        focusCardAtIndex(idx - 1);
        break;
      case "ArrowDown":
        e.preventDefault();
        focusCardAtIndex(idx + cols);
        break;
      case "ArrowUp":
        e.preventDefault();
        focusCardAtIndex(idx - cols);
        break;
      case "Home":
        e.preventDefault();
        focusCardAtIndex(0);
        break;
      case "End":
        e.preventDefault();
        focusCardAtIndex(items.length - 1);
        break;
      default:
        break;
    }
  };

  const renderCard = (item: ItemSummary) => (
    <ItemCard
      key={item.id}
      item={item}
      selected={selectedSet.has(item.id)}
      tabStop={tabStopId === item.id || (!tabStopId && item.id === items[0]?.id)}
      showFolderPath={showFolderPath}
      commandMatch={cmdSet.has(item.id)}
      folders={folders}
      visibleIds={visibleIds}
      onFocusItem={setTabStopId}
    />
  );

  if (!virtualized) {
    return (
      <div
        ref={gridRef}
        role="list"
        aria-label="产物列表"
        data-testid="item-grid"
        onKeyDown={handleGridKeyDown}
        style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(196px, 1fr))", gap: "14px" }}
      >
        {items.map(renderCard)}
      </div>
    );
  }

  return (
    <div
      ref={gridRef}
      role="list"
      aria-label="产物列表"
      data-testid="item-grid"
      onKeyDown={handleGridKeyDown}
      style={{ position: "relative", width: "100%", height: `${virtualizer.getTotalSize() + 8}px` }}
    >
      {virtualizer.getVirtualItems().map((vRow) => {
        const rowItems = rows[vRow.index] ?? [];
        return (
          <div
            key={vRow.key}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              transform: `translateY(${vRow.start - virtualizer.options.scrollMargin}px)`,
              display: "grid",
              gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              gap: "14px",
            }}
          >
            {rowItems.map(renderCard)}
          </div>
        );
      })}
    </div>
  );
}
