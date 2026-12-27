import { useEffect, useRef, useState, type CSSProperties, type DragEvent } from "react";
import { GatewayProvider } from "./api/gateway";
import { createGateway } from "./api/gateway-factory";
import type { NativeGateway } from "./api/native-gateway";
import { getShellCapabilities, isNativeShell, subscribeFilesDropped } from "./api/shell-bridge";
import type { MockGateway } from "./mock/mock-gateway";
import type { WorkbenchGateway } from "./types/gateway";
import { bindGateway, useWorkbenchStore } from "./state/store";
import { selectVisibleItems } from "./state/selectors";
import { ThemeProvider } from "./theme/ThemeContext";
import { useLanguage } from "./i18n";
import { hasExternalFiles, hasInternalDrag } from "./utils/dnd";
import { TopBar } from "./components/layout/TopBar";
import { SidebarTree } from "./components/layout/SidebarTree";
import { ContentHeader } from "./components/layout/ContentHeader";
import { LibraryView } from "./components/library/LibraryView";
import { BatchActionBar } from "./components/library/BatchActionBar";
import { DetailDrawer } from "./components/detail/DetailDrawer";
import { ContextMenu } from "./components/navigation/ContextMenu";
import { RunPanel } from "./components/run/RunPanel";
import { TrashView } from "./views/TrashView";
import { ActivityView } from "./views/ActivityView";
import { ModalHost } from "./components/modals/ModalHost";
import { ToastRegion } from "./components/common/ToastRegion";
import { AppIcon } from "./components/icons/AppIcon";
import styles from "./App.module.css";

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]'));
}

function AppShellInner({
  gateway,
  nativeGateway,
  mockGateway,
}: {
  gateway: WorkbenchGateway;
  nativeGateway?: NativeGateway;
  mockGateway?: MockGateway;
}) {
  const sidebarCollapsed = useWorkbenchStore((s) => s.sidebarCollapsed);
  const drawerOpen = useWorkbenchStore((s) => s.drawerOpen);
  const route = useWorkbenchStore((s) => s.route);
  const language = useLanguage();

  const [fileDragOver, setFileDragOver] = useState(false);
  const dragDepthRef = useRef(0);
  const workspaceRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const unbind = bindGateway(gateway);
    let cancelled = false;
    if (nativeGateway) {
      void nativeGateway.initialize();
    }
    if (mockGateway) {
      // 仅浏览器预览需要根据外壳探测结果更新 Mock 能力；桌面原生模式使用真实能力。
      void getShellCapabilities()
        .then((caps) => {
          if (!cancelled) mockGateway.setShellCapabilities(caps);
        })
        .catch(() => undefined);
    }

    let offDrop: (() => void) | undefined;
    void subscribeFilesDropped((payload) => {
      useWorkbenchStore.getState().receiveFilesDropped(payload);
    })
      .then((off) => {
        if (cancelled) off();
        else offDrop = off;
      })
      .catch(() => undefined);

    if (import.meta.env.DEV) {
      (window as unknown as Record<string, unknown>).__workbench = {
        gateway,
        store: useWorkbenchStore,
      };
    }

    return () => {
      cancelled = true;
      offDrop?.();
      unbind();
    };
  }, [gateway, nativeGateway, mockGateway]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const st = useWorkbenchStore.getState();

      if (e.key === "Escape") {
        if (st.modalStack.length > 0) return;
        if (st.contextMenu) {
          st.closeContextMenu();
          return;
        }
        if (st.bulkMode || st.selectedIds.length > 0) {
          st.setBulkMode(false);
          return;
        }
        if (st.drawerOpen) {
          st.closeDrawer();
          return;
        }
        if (st.searchActive) st.exitSearch();
        return;
      }

      if (st.modalStack.length > 0 || st.contextMenu) return;
      if (isEditableTarget(e.target)) return;

      const keyLower = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && keyLower === "z") {
        e.preventDefault();
        void st.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && keyLower === "a") {
        e.preventDefault();
        const visible = selectVisibleItems({
          folders: st.folders,
          items: st.items,
          route: st.route,
          filters: st.filters,
          searchQuery: st.searchQuery,
          searchActive: st.searchActive,
          searchScope: st.searchScope,
          searchResultIds: st.searchResultIds,
          commandMatchIds: st.commandMatchIds,
          sortBy: st.sortBy,
          sortDir: st.sortDir,
          favoriteFirst: st.favoriteFirst,
          showSubfolders: st.showSubfolders,
        }).items.map((i) => i.id);
        st.setSelectedIds(visible);
        return;
      }

      if (st.route.page !== "library") return;
      const targetEl = e.target instanceof HTMLElement ? e.target : null;
      const onButton = Boolean(targetEl?.closest('button, a, [role="menuitem"], [role="switch"]'));

      if (e.key === "Delete" && st.selectedIds.length > 0) {
        e.preventDefault();
        void st.trashItems(st.selectedIds);
        return;
      }
      if (e.key === "F2" && st.selectedIds.length === 1) {
        e.preventDefault();
        st.openItemEdit(st.selectedIds[0]);
        return;
      }
      if (e.key === "Enter" && st.selectedIds.length > 0 && !onButton) {
        e.preventDefault();
        if (st.selectedIds.length > 1) {
          st.pushToast({ message: "批量状态下请通过右键菜单选择操作", tone: "info" });
        } else {
          const id = st.selectedIds[0];
          if (e.altKey) void st.openDrawer(id, { expandCommand: false });
          else if (st.commandMatchIds.includes(id)) void st.openDrawer(id, { expandCommand: true });
          else void st.launchItem(id);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (hasExternalFiles(e.dataTransfer.types) && !hasInternalDrag(e.dataTransfer.types)) {
      dragDepthRef.current += 1;
      setFileDragOver(true);
    }
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (hasExternalFiles(e.dataTransfer.types)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      if (!fileDragOver) setFileDragOver(true);
    } else if (fileDragOver) {
      setFileDragOver(false);
    }
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (hasExternalFiles(e.dataTransfer.types) || fileDragOver) {
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0 || (e.relatedTarget && !workspaceRef.current?.contains(e.relatedTarget as Node))) {
        dragDepthRef.current = 0;
        setFileDragOver(false);
      }
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    dragDepthRef.current = 0;
    setFileDragOver(false);
    if (hasInternalDrag(e.dataTransfer.types)) return;
    if (isNativeShell()) return;
    e.preventDefault();
    const names = Array.from(e.dataTransfer.files).map((f) => f.name).filter(Boolean);
    if (names.length === 0) return;
    const folderEl = (e.target as HTMLElement).closest<HTMLElement>("[data-folder-id]");
    const currentFolderId = route.page === "library" && route.mode === "folder" ? route.folderId : null;
    const targetFolderId = folderEl?.getAttribute("data-folder-id") ?? currentFolderId;
    useWorkbenchStore.getState().receiveBrowserDrop(names, targetFolderId);
  };

  const shellStyle = {
    "--sidebar-width": sidebarCollapsed ? "64px" : "248px",
  } as CSSProperties;

  return (
    <>
      <div id="app-shell-root" className={styles.shell} style={shellStyle} data-language={language}>
        <a href="#main-content" className="skip-link">
          跳到主要内容
        </a>
        <TopBar />
        <SidebarTree />
        <div
          id="workspace-drop-zone"
          data-file-drop-target
          ref={workspaceRef}
          className={styles.workspace}
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          {route.page === "library" && <ContentHeader />}
          <div className={styles.contentStage} data-testid="content-stage">
            <main
              id="main-content"
              tabIndex={-1}
              className={styles.main}
              onContextMenu={(e) => {
                if ((e.target as HTMLElement).closest("[data-item-id], [data-folder-id], [role='row']")) return;
                e.preventDefault();
                useWorkbenchStore.getState().openContextMenu({ kind: "workspace", targetId: null, x: e.clientX, y: e.clientY });
              }}
            >
              {route.page === "library" ? (
                <LibraryView />
              ) : route.page === "trash" ? (
                <div className={styles.pageScroll}>
                  <TrashView />
                </div>
              ) : (
                <div className={styles.pageScroll}>
                  <ActivityView />
                </div>
              )}
            </main>
            {drawerOpen && <DetailDrawer />}
            <BatchActionBar />
          </div>
          <RunPanel />
          {fileDragOver && (
            <div className={styles.dropOverlay} data-testid="drop-overlay" aria-hidden="true">
              <div className={styles.dropOverlayCard}>
                <AppIcon name="download" size={32} />
                <h2 className={styles.dropOverlayTitle}>松开以添加到工作台</h2>
                <p className={styles.dropOverlaySub}>只会登记文件路径，不会移动或复制原文件</p>
              </div>
            </div>
          )}
        </div>
      </div>
      <ModalHost />
      <ContextMenu />
      <ToastRegion />
    </>
  );
}

export default function App() {
  const [factory] = useState(() => createGateway());
  return (
    <GatewayProvider value={factory.gateway}>
      <ThemeProvider>
        <AppShellInner
          gateway={factory.gateway}
          nativeGateway={factory.nativeGateway}
          mockGateway={factory.mockGateway}
        />
      </ThemeProvider>
    </GatewayProvider>
  );
}
