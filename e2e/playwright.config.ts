import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const hasMsEdge =
  process.platform === "win32" &&
  (fs.existsSync("C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe") ||
    fs.existsSync("C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"));

export default defineConfig({
  testDir: ".",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  reporter: "list",
  outputDir: path.join(os.tmpdir(), "easing-studio-playwright-results"),
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "off",
    viewport: { width: 1440, height: 900 },
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...(hasMsEdge && !process.env.PW_USE_BUNDLED_CHROMIUM ? { channel: "msedge" } : {}),
      },
    },
  ],
  webServer: {
    command: "bun run dev -- --host 127.0.0.1 --port 4173 --strictPort --bypass-lock",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
