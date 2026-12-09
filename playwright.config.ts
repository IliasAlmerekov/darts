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

const defaultDevPort = isLinkedWorktree ? 5174 : 5173;
const defaultPreviewPort = isLinkedWorktree ? 4174 : 4173;
const devBaseURL = process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${defaultDevPort}`;
const previewBaseURL = process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${defaultPreviewPort}`;

function getSelectedProjects(argv: ReadonlyArray<string>): Array<string> {
  const projects: Array<string> = [];

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === undefined) {
      continue;
    }

    if (arg.startsWith("--project=")) {
      projects.push(arg.slice("--project=".length));
    } else if (arg === "--project") {
      const next = argv[index + 1];

      if (next !== undefined) {
        projects.push(next);
        index += 1;
      }
    }
  }

  return projects;
}

function getTestPathArgs(argv: ReadonlyArray<string>): Array<string> {
  return argv.filter(
    (arg) =>
      !arg.startsWith("-") &&
      (arg.startsWith("tests/") ||
        arg.startsWith("./tests/") ||
        arg.startsWith("preview/") ||
        arg.endsWith(".spec.ts")),
  );
}

interface WebServerConfig {
  command: string;
  url: string;
  reuseExistingServer: boolean;
  timeout: number;
  stdout: "ignore";
  stderr: "pipe";
}

function buildWebServer(script: "dev" | "preview", url: string): WebServerConfig {
  const parts = new URL(url);
  const host = parts.hostname;
  const port = parts.port || (parts.protocol === "https:" ? "443" : "80");

  return {
    command: `npm run ${script} -- --host ${host} --port ${port} --strictPort`,
    url,
    reuseExistingServer: !process.env.CI && !isLinkedWorktree,
    timeout: 120_000,
    stdout: "ignore",
    stderr: "pipe",
  };
}

const devServer = buildWebServer("dev", devBaseURL);
const previewServer = buildWebServer("preview", previewBaseURL);

function selectWebServer(argv: ReadonlyArray<string>): WebServerConfig | Array<WebServerConfig> {
  const projects = getSelectedProjects(argv);
  let needsDev = true;
  let needsPreview = true;

  if (projects.length > 0) {
    needsPreview = projects.includes("preview");
    needsDev = projects.some((project) => project !== "preview");
  } else {
    const pathArgs = getTestPathArgs(argv);

    if (pathArgs.length > 0) {
      const isPreviewPath = (path: string): boolean => /(?:^|\/)preview(?:\/|$)/.test(path);
      needsPreview = pathArgs.some(isPreviewPath);
      needsDev = pathArgs.some((path) => !isPreviewPath(path));
    }
  }

  if (needsDev && needsPreview) {
    return [devServer, previewServer];
  }

  if (needsPreview) {
    return previewServer;
  }

  return devServer;
}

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

  webServer: selectWebServer(process.argv.slice(2)),
});

if (workers !== undefined) {
  config.workers = workers;
}

export default config;
