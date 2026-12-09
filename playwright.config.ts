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

const isPreviewProject = process.argv.some(
  (arg, index, args) =>
    arg === "--project=preview" || (arg === "--project" && args[index + 1] === "preview"),
);

const defaultDevPort = isLinkedWorktree ? 5174 : 5173;
const defaultPreviewPort = isLinkedWorktree ? 4174 : 4173;
const devBaseURL = process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${defaultDevPort}`;
const previewBaseURL = process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${defaultPreviewPort}`;
const webServerURL = isPreviewProject ? previewBaseURL : devBaseURL;

const webServerUrlParts = new URL(webServerURL);
const serverHost = webServerUrlParts.hostname;

const serverPort =
  webServerUrlParts.port || (webServerUrlParts.protocol === "https:" ? "443" : "80");

const serverScript = isPreviewProject ? "preview" : "dev";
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
    baseURL: devBaseURL,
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
      // Production-build suite: serves dist/ via vite preview with service workers blocked
      // so route mocks intercept lazy chunk requests instead of Workbox precache.
      name: "preview",
      testMatch: "preview/**/*.spec.ts",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: previewBaseURL,
        serviceWorkers: "block",
      },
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
    command: `npm run ${serverScript} -- --host ${serverHost} --port ${serverPort} --strictPort`,
    url: webServerURL,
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
