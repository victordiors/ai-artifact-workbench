import { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useWorkbenchStore } from "../../state/store";
import { AppIcon } from "../icons/AppIcon";
import { buildSuggestionGroups, SearchSuggestions } from "./SearchSuggestions";
import styles from "./SearchBox.module.css";

export function SearchBox() {
  const searchQuery = useWorkbenchStore((s) => s.searchQuery);
  const searchScope = useWorkbenchStore((s) => s.searchScope);
  const searchActive = useWorkbenchStore((s) => s.searchActive);
  const searchResultIds = useWorkbenchStore((s) => s.searchResultIds);
  const commandMatchIds = useWorkbenchStore((s) => s.commandMatchIds);
  const recentSearches = useWorkbenchStore((s) => s.recentSearches);
  const folders = useWorkbenchStore((s) => s.folders);
  const items = useWorkbenchStore((s) => s.items);
  const route = useWorkbenchStore((s) => s.route);

  const [draft, setDraft] = useState(searchQuery);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [widthPx, setWidthPx] = useState(440);

  const wrapRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const debounceRef = useRef<number | null>(null);
  const rawListboxId = useId();
  const listboxId = `search-listbox-${rawListboxId.replace(/:/g, "")}`;

  const deferredQuery = useDeferredValue(draft);
  const currentFolderId = route.page === "library" && route.mode === "folder" ? route.folderId : null;

  useEffect(() => {
    if (!searchQuery) setDraft("");
  }, [searchQuery]);

  useEffect(() => {
    return () => {
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const updateWidth = () => {
      const rect = inputRef.current?.getBoundingClientRect();
      if (!rect) return;
      const avail = window.innerWidth - rect.left - 16;
      setWidthPx(Math.max(300, Math.min(480, avail)));
    };
    updateWidth();
    window.addEventListener("resize", updateWidth);
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (wrapRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("resize", updateWidth);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  const closeSuggestions = useCallback(() => setOpen(false), []);

  const pickQuery = useCallback((text: string) => {
    setDraft(text);
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    void useWorkbenchStore.getState().runSearch(text);
    useWorkbenchStore.getState().commitRecentSearch(text);
    inputRef.current?.focus();
    setOpen(false);
  }, []);

  const clearRecent = useCallback(() => useWorkbenchStore.getState().clearRecentSearches(), []);

  const groups = useMemo(
    () =>
      buildSuggestionGroups({
        query: deferredQuery,
        scope: searchScope,
        currentFolderId,
        folders,
        items,
        searchActive,
        searchResultIds,
        searchQuery,
        commandMatchIds,
        recentSearches,
        inputEl: inputRef.current,
        onClose: closeSuggestions,
        onPickQuery: pickQuery,
        onClearRecent: clearRecent,
      }),
    [
      deferredQuery,
      searchScope,
      currentFolderId,
      folders,
      items,
      searchActive,
      searchResultIds,
      searchQuery,
      commandMatchIds,
      recentSearches,
      closeSuggestions,
      pickQuery,
      clearRecent,
    ],
  );

  const flatItems = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const el = document.getElementById(flatItems[activeIndex]?.domId ?? "");
    el?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, open, flatItems]);

  const scheduleSearch = (value: string) => {
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      const trimmed = value.trim();
      if (trimmed) void useWorkbenchStore.getState().runSearch(trimmed);
      else useWorkbenchStore.getState().exitSearch();
    }, 120);
  };

  const handleChange = (value: string) => {
    setDraft(value);
    setOpen(true);
    setActiveIndex(-1);
    scheduleSearch(value);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const composing = e.nativeEvent.isComposing || e.keyCode === 229;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) setOpen(true);
      else if (flatItems.length > 0) setActiveIndex((prev) => (prev + 1) % flatItems.length);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) setOpen(true);
      else if (flatItems.length > 0) setActiveIndex((prev) => (prev <= 0 ? flatItems.length - 1 : prev - 1));
      return;
    }
    if (e.key === "Enter") {
      if (composing) return;
      e.preventDefault();
      e.stopPropagation();
      if (open && activeIndex >= 0 && flatItems[activeIndex]) {
        flatItems[activeIndex].action();
        return;
      }
      const trimmed = draft.trim();
      if (trimmed) {
        useWorkbenchStore.getState().commitRecentSearch(trimmed);
        void useWorkbenchStore.getState().runSearch(trimmed);
        setOpen(false);
      }
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (open) {
        setOpen(false);
        return;
      }
      if (draft) {
        setDraft("");
        useWorkbenchStore.getState().exitSearch();
      } else if (searchActive) {
        useWorkbenchStore.getState().exitSearch();
      }
    }
  };

  const activeDescendant = open && activeIndex >= 0 ? flatItems[activeIndex]?.domId : undefined;

  return (
    <div ref={wrapRef} className={styles.searchWrap}>
      <div className={styles.inputBox}>
        <AppIcon name="search" size={15} className={styles.searchIcon} />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          className={styles.input}
          placeholder="搜索名称、说明、标签…"
          aria-label="搜索产物"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={activeDescendant}
          value={draft}
          onFocus={() => setOpen(true)}
          onChange={(e) => handleChange(e.target.value)}
          onKeyDown={handleKeyDown}
        />
        {draft && (
          <button
            type="button"
            className={styles.clearBtn}
            aria-label="清空搜索"
            title="清空搜索"
            onClick={() => {
              if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
              setDraft("");
              useWorkbenchStore.getState().exitSearch();
              setActiveIndex(-1);
              inputRef.current?.focus();
            }}
          >
            <AppIcon name="x" size={13} />
          </button>
        )}
      </div>
      {open && (
        <SearchSuggestions
          groups={groups}
          flatItems={flatItems}
          activeIndex={activeIndex}
          onActiveIndexChange={setActiveIndex}
          onClearRecent={clearRecent}
          onScopeChange={(scope) => useWorkbenchStore.getState().setSearchScope(scope)}
          scope={searchScope}
          showScope
          hasQuery={Boolean(draft.trim())}
          listboxId={listboxId}
          widthPx={widthPx}
        />
      )}
    </div>
  );
}
