import type { ShellCapabilities } from "../types/domain";

export interface NativeDropPayload {
  paths: string[];
  targetId: string;
  folderId: string;
}

const BROWSER_CAPABILITIES: ShellCapabilities = {
  desktopShell: false,
  nativeFileDrop: false,
  nativeDialogs: false,
  trayEnabled: false,
  businessBackend: false,
};

let nativeDetected: boolean | null = null;

export function isNativeShell(): boolean {
  if (nativeDetected !== null) return nativeDetected;
  if (typeof window === "undefined") return false;
  const w = window as unknown as {
    chrome?: { webview?: { postMessage?: unknown } };
    webkit?: { messageHandlers?: { external?: { postMessage?: unknown } } };
  };
  nativeDetected = Boolean(
    w.chrome?.webview?.postMessage || w.webkit?.messageHandlers?.external?.postMessage,
  );
  return nativeDetected;
}

async function loadService() {
  if (!isNativeShell()) return null;
  try {
    const mod = await import("../../bindings/ai-artifact-workbench/services/previewshellservice");
    return mod;
  } catch {
    return null;
  }
}

export async function getShellCapabilities(): Promise<ShellCapabilities> {
  const service = await loadService();
  if (!service) return { ...BROWSER_CAPABILITIES };
  try {
    return await service.GetCapabilities();
  } catch {
    return { ...BROWSER_CAPABILITIES };
  }
}

function pickBrowserFiles(accept?: string, multiple = true): Promise<string[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = multiple;
    if (accept) input.accept = accept;
    input.style.display = "none";
    let settled = false;
    const finish = (paths: string[]) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(paths);
    };
    input.addEventListener("change", () => {
      const files = Array.from(input.files ?? []).map((f) => `D:\\演示选择文件\\${f.name}`);
      finish(files);
    });
    window.addEventListener("focus", () => window.setTimeout(() => finish([]), 500), { once: true });
    document.body.appendChild(input);
    input.click();
  });
}

export async function chooseFiles(): Promise<string[]> {
  const service = await loadService();
  if (service) {
    try {
      return (await service.ChooseFiles()) ?? [];
    } catch {
      return [];
    }
  }
  return pickBrowserFiles(undefined, true);
}

export async function chooseDirectory(title = "选择目录"): Promise<string> {
  const service = await loadService();
  if (service) {
    try {
      return await service.ChooseDirectory(title);
    } catch {
      return "";
    }
  }
  return "";
}

export async function subscribeFilesDropped(
  callback: (payload: NativeDropPayload) => void,
): Promise<() => void> {
  if (!isNativeShell()) return () => undefined;
  try {
    const { Events } = await import("@wailsio/runtime");
    const off = Events.On("workbench:files-dropped", (ev) => {
      const raw = (ev.data ?? {}) as unknown as Record<string, unknown>;
      const rawPaths = raw.paths ?? raw.Paths;
      const paths = Array.isArray(rawPaths) ? rawPaths.filter((p): p is string => typeof p === "string") : [];
      const targetId = String(raw.targetId ?? raw.TargetID ?? "");
      const folderId = String(raw.folderId ?? raw.FolderID ?? "");
      callback({ paths, targetId, folderId });
    });
    return typeof off === "function" ? off : () => undefined;
  } catch {
    return () => undefined;
  }
}
