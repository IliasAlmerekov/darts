import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ESLint } from "eslint";
import tseslint from "typescript-eslint";
import { beforeAll, describe, expect, it } from "vitest";
import * as v from "valibot";

const GLOBAL_IGNORES = ["commitlint.config.mjs", "dist/**", "eslint/anti-slop/**"];
const TS_FILES = ["**/*.ts", "**/*.tsx"];
const SHARED_FILES = ["src/shared/**/*.{ts,tsx}"];

// lintText runs without a TypeScript program, so the rules that need type information go off.
const UNTYPED_LINT = tseslint.configs.disableTypeChecked;

type FlatConfigItem = {
  files?: Array<string>;
  ignores?: Array<string>;
  languageOptions?: {
    parserOptions?: {
      project?: string | Array<string>;
    };
  };
};

let flatConfig: Array<FlatConfigItem> = [];

const hasFiles = (
  value: FlatConfigItem | undefined,
  files: Array<string>,
): value is FlatConfigItem & { files: Array<string> } => {
  if (!value || !Array.isArray(value.files)) {
    return false;
  }

  const valueFiles = value.files;

  return valueFiles.length === files.length && files.every((file) => valueFiles.includes(file));
};

describe("eslint flat config global ignores", () => {
  beforeAll(async () => {
    const configModule = await import("../../../eslint.config.mjs");
    // SAFETY: eslint.config.mjs default-exports the flat config array ESLint loads.
    flatConfig = configModule.default as Array<FlatConfigItem>;
  }, 30_000);

  it("keeps global ignores in the first standalone config item", () => {
    const firstConfig = flatConfig[0];

    expect(firstConfig).toBeDefined();

    if (!firstConfig) {
      throw new Error("Expected first config item to be defined.");
    }

    expect(firstConfig.ignores).toHaveLength(GLOBAL_IGNORES.length);
    expect(firstConfig.ignores).toEqual(expect.arrayContaining(GLOBAL_IGNORES));
  });

  it("does not define global ignore patterns in the TypeScript config block", () => {
    const tsConfig = flatConfig.find((item) => hasFiles(item, TS_FILES));

    expect(tsConfig).toBeDefined();
    expect(tsConfig?.ignores?.some((ignore) => GLOBAL_IGNORES.includes(ignore)) ?? false).toBe(
      false,
    );
  });

  it("uses the eslint tsconfig so staged test files can be linted", () => {
    const tsConfig = flatConfig.find((item) => hasFiles(item, TS_FILES));

    expect(tsConfig).toBeDefined();
    expect(tsConfig?.languageOptions?.parserOptions?.project).toBe("./tsconfig.eslint.json");
  });

  it("keeps the shared override at full scope, with no ignores", () => {
    const sharedOverride = flatConfig.find((item) => hasFiles(item, SHARED_FILES));

    expect(sharedOverride).toBeDefined();

    if (!sharedOverride) {
      throw new Error("Expected shared override config item to be defined.");
    }

    expect(sharedOverride.ignores).toBeUndefined();
  });
});

describe("shared lib import aliases", () => {
  const eslint = new ESLint({
    overrideConfig: UNTYPED_LINT,
  });

  it.each([
    "src/index.tsx",
    "src/app/App.tsx",
    "src/shared/lib/guards/guards.ts",
    "src/pages/StartPage/startPageLoader.ts",
    "src/pages/StartPage/lib/useIsCurrentGame.ts",
    "src/pages/StatisticsPage/StatisticsPage.tsx",
  ])(
    "rejects the long alias in production file %s",
    async (filePath) => {
      const [result] = await eslint.lintText('import "@/shared/lib/guards/guards";', { filePath });
      expect(result?.messages.some((message) => message.ruleId === "no-restricted-imports")).toBe(
        true,
      );
    },
    120_000,
  );

  it.each([
    "src/app/App.test.tsx",
    "src/shared/ui/navigation-bar/NavigationBar.test.tsx",
    "src/pages/GamePage/overlays/SettingsOverlay.test.tsx",
  ])("allows the long alias in test file %s", async (filePath) => {
    const [result] = await eslint.lintText('import "@/shared/lib/guards/guards";', { filePath });
    expect(result?.messages.some((message) => message.ruleId === "no-restricted-imports")).toBe(
      false,
    );
  });
});

describe("DTO mapper imports", () => {
  const eslint = new ESLint({
    overrideConfig: UNTYPED_LINT,
  });

  it("rejects the roster mapper in render-flow hooks", async () => {
    const [result] = await eslint.lintText('import { toRoster } from "@/lib/game/roster";', {
      filePath: "src/pages/StartPage/roster/useRoster.ts",
    });

    expect(result?.messages.some((message) => message.ruleId === "no-restricted-imports")).toBe(
      true,
    );
  });

  it("rejects the scoreboard mapper in render-flow hooks", async () => {
    const [result] = await eslint.lintText(
      'import { applyScoreboardDelta } from "@/lib/game/applyScoreboardDelta";',
      { filePath: "src/pages/GamePage/useGameSession.ts" },
    );

    expect(result?.messages.some((message) => message.ruleId === "no-restricted-imports")).toBe(
      true,
    );
  });
});

describe("dynamic shared lib imports", () => {
  const eslint = new ESLint({
    overrideConfig: UNTYPED_LINT,
  });

  it.each([
    "src/index.tsx",
    "src/app/App.tsx",
    "src/shared/lib/guards/guards.ts",
    "src/pages/StartPage/startPageLoader.ts",
    "src/pages/StartPage/lib/useIsCurrentGame.ts",
    "src/pages/StatisticsPage/StatisticsPage.tsx",
  ])(
    "rejects dynamic imports in %s",
    async (filePath) => {
      for (const code of [
        'import("@/shared/lib/guards/guards");',
        "import(`@/shared/lib/guards/guards`);",
        "import(`@/shared/lib/${name}`);",
      ]) {
        const [result] = await eslint.lintText(code, { filePath });
        expect(result?.messages.some((message) => message.ruleId === "no-restricted-syntax")).toBe(
          true,
        );
      }
    },
    120_000,
  );

  it.each([
    "src/app/App.test.tsx",
    "src/shared/ui/navigation-bar/NavigationBar.test.tsx",
    "src/pages/GamePage/overlays/SettingsOverlay.test.tsx",
  ])("allows dynamic imports in %s", async (filePath) => {
    const [result] = await eslint.lintText('import("@/shared/lib/guards/guards");', { filePath });
    expect(result?.messages.some((message) => message.ruleId === "no-restricted-syntax")).toBe(
      false,
    );
  });

  it("allows dynamic imports through the short alias", async () => {
    const [result] = await eslint.lintText('import("@/lib/guards/guards");', {
      filePath: "src/app/App.tsx",
    });

    expect(result?.messages.some((message) => message.ruleId === "no-restricted-syntax")).toBe(
      false,
    );
  });
});

describe("Playwright URL restrictions", () => {
  it("still rejects absolute URLs in mocked specs", async () => {
    const eslint = new ESLint({
      overrideConfig: UNTYPED_LINT,
    });

    const [result] = await eslint.lintText('const url = "https://example.com";', {
      filePath: "tests/routing/invalid-game-id.spec.ts",
    });

    expect(result?.messages.some((message) => message.ruleId === "no-restricted-syntax")).toBe(
      true,
    );
  });
});

describe("ESLint config comments", () => {
  const eslint = new ESLint({ overrideConfig: UNTYPED_LINT });

  it.each([
    "/* eslint-disable */\nconsole.log(1);\n",
    "// eslint-disable-next-line no-console -- a reason\nconsole.log(1);\n",
    "console.log(1); // eslint-disable-line no-console\n",
    "/* eslint no-console: off */\nconsole.log(1);\n",
  ])("ignores the comment and still reports the rule in %j", async (code) => {
    const [result] = await eslint.lintText(code, { filePath: "src/app/App.tsx" });
    const messages = result?.messages ?? [];

    expect(messages.some((message) => message.ruleId === "no-console")).toBe(true);
    expect(messages.some((message) => message.ruleId === null && message.severity === 1)).toBe(
      true,
    );
  });

  it("fails the npm script on any warning, so an ignored comment fails the run", () => {
    const packageJson = v.parse(
      v.object({ scripts: v.object({ eslint: v.string() }) }),
      JSON.parse(readFileSync(resolve(process.cwd(), "package.json"), "utf8")),
    );

    expect(packageJson.scripts.eslint).toMatch(/^eslint --max-warnings 0 /);
  });
});
