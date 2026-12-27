import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const runtimePath = fileURLToPath(new URL("./src/i18n/jsx-runtime.ts", import.meta.url));
const devRuntimePath = fileURLToPath(new URL("./src/i18n/jsx-dev-runtime.ts", import.meta.url));

/** 将 src 内的 JSX 运行时指向本地化包装，让所有 JSX 文案在渲染时按当前语言翻译。 */
export function localizedJsxRuntime(): Plugin {
  return {
    name: "ai-workbench-localized-jsx-runtime",
    enforce: "pre",
    resolveId(source, importer) {
      if (!importer) return null;
      const normalized = importer.replace(/\\/g, "/");
      if (!normalized.includes("/src/") || normalized.includes("/src/i18n/")) return null;
      if (source === "react/jsx-runtime") return runtimePath;
      if (source === "react/jsx-dev-runtime") return devRuntimePath;
      return null;
    },
  };
}
