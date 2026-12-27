import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { localizedJsxRuntime } from "./jsx-i18n-plugin";

export default defineConfig({
  plugins: [localizedJsxRuntime(), react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    css: true,
    include: ["src/**/*.test.{ts,tsx}"],
    restoreMocks: true,
  },
});
