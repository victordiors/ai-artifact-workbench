import { defineConfig } from "@playwright/test";
import os from "node:os";
import path from "node:path";

export default defineConfig({
  testDir: "./tests",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  outputDir: path.join(os.tmpdir(), "ai-artifact-workbench-review", "pw-output"),
  use: {
    baseURL: "http://127.0.0.1:9250",
    headless: true,
    viewport: { width: 1360, height: 840 },
    launchOptions: {
      channel: process.env.PW_CHANNEL || "msedge",
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    },
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npx vite --host 127.0.0.1 --port 9250 --strictPort",
    url: "http://127.0.0.1:9250",
    reuseExistingServer: false,
    timeout: 60_000,
    stdout: "pipe",
    stderr: "pipe",
  },
});
