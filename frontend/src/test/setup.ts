import "@testing-library/jest-dom/vitest";

// 现有单元测试以中文界面为基准；真实应用默认语言为英文，单独的语言测试会显式切换。
try {
  const key = "workbench.prefs.v1";
  if (!window.localStorage.getItem(key)) {
    window.localStorage.setItem(
      key,
      JSON.stringify({
        version: 1,
        theme: "qingmo",
        viewMode: "grid",
        sidebarCollapsed: false,
        sortBy: "custom",
        sortDir: "asc",
        showSubfolders: true,
        favoriteFirst: false,
        reducedTransparency: false,
        language: "zh",
      }),
    );
  }
} catch {
  // 忽略受限环境下的本地存储异常
}

if (!window.matchMedia) {
  window.matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  });
}

if (!HTMLElement.prototype.scrollIntoView) {
  HTMLElement.prototype.scrollIntoView = () => undefined;
}

if (!globalThis.ResizeObserver) {
  class ResizeObserverStub {
    private cb: ResizeObserverCallback;
    constructor(cb: ResizeObserverCallback) {
      this.cb = cb;
    }
    observe(target: Element) {
      this.cb([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver);
    }
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;
}
