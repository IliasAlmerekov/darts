import { existsSync, statSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

const EMPTY_STORAGE_STATE = {
  cookies: [],
  origins: [],
};

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

const isLinkedWorktree = existsSync(".git") && statSync(".git").isFile();

const baseURL =
  process.env.PLAYWRIGHT_PREVIEW_BASE_URL ?? `http://localhost:${isLinkedWorktree ? 4174 : 4173}`;

const baseUrlParts = new URL(baseURL);
const previewServerHost = baseUrlParts.hostname;
const previewServerPort = baseUrlParts.port || (baseUrlParts.protocol === "https:" ? "443" : "80");
const ciWorkersRaw = process.env.PLAYWRIGHT_WORKERS;
const ciWorkers = ciWorkersRaw === undefined ? 2 : Number.parseInt(ciWorkersRaw, 10);

const workers =
  process.env.CI && Number.isFinite(ciWorkers) && ciWorkers > 0 ? ciWorkers : undefined;

const config = defineConfig({
  testDir: "./tests",
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  failOnFlakyTests: !!process.env.CI,
  reporter: "html",
  use: {
    baseURL,
    storageState: EMPTY_STORAGE_STATE,
    trace: "on-first-retry",
  },

  projects: [
    {
      name: "preview",
      testMatch: "preview/**/*.spec.ts",
      use: {
        ...devices["Desktop Chrome"],
        serviceWorkers: "block",
      },
    },
  ],

  webServer: {
    command: `npm run preview -- --host ${previewServerHost} --port ${previewServerPort} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});

if (workers !== undefined) {
  config.workers = workers;
}

export default config;
