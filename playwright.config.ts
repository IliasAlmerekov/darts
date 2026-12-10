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

// A linked git worktree has a `.git` file; the main checkout has a `.git` directory. The dev
// container on :5173 serves the main checkout, so a worktree runs its own Vite on :5174 and
// never reuses a running server: a busy port fails the run instead of testing another branch.
const isLinkedWorktree = existsSync(".git") && statSync(".git").isFile();

const baseURL =
  process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${isLinkedWorktree ? 5174 : 5173}`;

const baseUrlParts = new URL(baseURL);
const devServerHost = baseUrlParts.hostname;
const devServerPort = baseUrlParts.port || (baseUrlParts.protocol === "https:" ? "443" : "80");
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
  // A retry still collects a trace, but a test that passes only on retry fails the CI run.
  failOnFlakyTests: !!process.env.CI,
  reporter: "html",
  use: {
    baseURL,
    storageState: EMPTY_STORAGE_STATE,
    trace: "on-first-retry",
  },

  projects: [
    {
      // Deterministic suite: no secrets, every /api request answered by a route mock.
      name: "mocked",
      testMatch: "**/*.spec.ts",
      testIgnore: ["**/shared/**", "live/**", "preview/**"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "live-preflight",
      testMatch: "live/preflight.setup.ts",
      retries: 0,
    },
    {
      // Opt-in suite against a real backend; the preflight fails the run when it is unreachable.
      name: "live",
      testMatch: "live/**/*.spec.ts",
      dependencies: ["live-preflight"],
      // A live login that only passes on retry is a failure worth seeing.
      retries: 0,
      use: { ...devices["Desktop Chrome"] },
    },
  ],

  webServer: {
    command: `npm run dev -- --host ${devServerHost} --port ${devServerPort} --strictPort`,
    url: baseURL,
    reuseExistingServer: !process.env.CI && !isLinkedWorktree,
    timeout: 120_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});

if (workers !== undefined) {
  config.workers = workers;
}

export default config;
