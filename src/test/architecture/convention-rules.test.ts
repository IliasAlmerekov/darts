import { ESLint } from "eslint";
import tseslint from "typescript-eslint";
import { beforeAll, describe, expect, it } from "vitest";

const eslint = new ESLint({ overrideConfig: tseslint.configs.disableTypeChecked });

async function ruleIds(code: string, filePath: string): Promise<Array<string>> {
  const [result] = await eslint.lintText(code, { filePath });

  return result?.messages.map((message) => message.ruleId ?? "") ?? [];
}

interface RuleCase {
  rule: string;
  filePath: string;
  invalid: string;
  valid: string;
}

const cases: Array<RuleCase> = [
  {
    rule: "anti-slop/no-module-mocking",
    filePath: "src/example.test.ts",
    invalid: `import * as framework from "vitest"; framework.vi.${"mo" + "ck"}("x");`,
    valid: `import * as framework from "other"; framework.vi.${"mo" + "ck"}("x");`,
  },
  {
    rule: "conventions/no-api-internal-import",
    filePath: "src/pages/GamePage/useGameSession.ts",
    invalid: 'import { ApiError } from "@/shared/api/errors";',
    valid: 'import { ApiError } from "@/shared/api";',
  },
  {
    rule: "conventions/no-ui-deep-import",
    filePath: "src/pages/StartPage/StartPage.tsx",
    invalid: 'import { Button } from "@/shared/ui/button/Button";',
    valid: 'import { Button } from "@/shared/ui/button";',
  },
  {
    rule: "conventions/no-types-deep-import",
    filePath: "src/pages/StartPage/StartPage.tsx",
    invalid: 'import type { Player } from "@/shared/types/player";',
    valid: 'import type { Player } from "@/types";',
  },
  {
    rule: "conventions/no-test-support-import",
    filePath: "src/pages/StartPage/useStartPage.ts",
    invalid: 'import { buildPlayer } from "@/shared/types/player.test-support";',
    valid: 'import { buildPlayer } from "@/lib/player/build";',
  },
  {
    rule: "conventions/no-use-layout-effect",
    filePath: "src/pages/GamePage/useGameSession.ts",
    invalid: 'import { useLayoutEffect } from "react";',
    valid: 'import { useEffect } from "react";',
  },
  {
    rule: "conventions/hook-result-interface",
    filePath: "src/pages/GamePage/useGameSession.ts",
    invalid: "export type UseGameSessionResult = { ready: boolean };",
    valid: "export interface UseGameSessionResult { ready: boolean }",
  },
  {
    rule: "anti-slop/no-chained-type-assertions",
    filePath: "src/shared/lib/x.ts",
    invalid: "export const x = (1 as unknown) as string;",
    valid: "export const x = 1 as const;",
  },
  {
    rule: "anti-slop/no-chained-type-assertions",
    filePath: "src/example.test.ts",
    invalid: "export const x = (1 as unknown) as string;",
    valid: "export const x = 1 as const;",
  },
  {
    rule: "anti-slop/no-chained-type-assertions",
    filePath: "src/shared/lib/x.ts",
    invalid: "export const x = <string>(<unknown>1);",
    valid: "export const x = <const>[1];",
  },
  {
    rule: "conventions/no-as-unknown",
    filePath: "src/shared/lib/x.ts",
    invalid: "export const x = 1 as unknown;",
    valid: "export const x: unknown = 1;",
  },
  {
    rule: "conventions/no-global-jsx",
    filePath: "src/shared/ui/x/X.tsx",
    invalid: "export function X(): JSX.Element { return <div />; }",
    valid: "export function X(): React.JSX.Element { return <div />; }",
  },
  {
    rule: "conventions/no-react-fc",
    filePath: "src/shared/ui/x/X.tsx",
    invalid: "export const X: React.FC = () => <div />;",
    valid: "export function X(): React.JSX.Element { return <div />; }",
  },
  {
    rule: "conventions/no-dispatch-set-state-action",
    filePath: "src/shared/ui/x/X.tsx",
    invalid: "export interface XProps { onChange: React.Dispatch<React.SetStateAction<number>> }",
    valid: "export interface XProps { onChange: (value: number) => void }",
  },
  {
    rule: "conventions/no-nested-ternary-in-view",
    filePath: "src/pages/StartPage/StartPage.tsx",
    invalid: 'export const x = a ? "a" : b ? "b" : "c";',
    valid: 'export const x = a ? "a" : "c";',
  },
  {
    rule: "conventions/no-visibility-prop",
    filePath: "src/pages/StartPage/StartPage.tsx",
    invalid: "export const x = <Banner isVisible={open} />;",
    valid: "export const x = open && <Banner />;",
  },
  {
    rule: "conventions/no-effect-in-page-view",
    filePath: "src/pages/StartPage/StartPage.tsx",
    invalid: 'import { useEffect } from "react";',
    valid: 'import { useStartPage } from "./useStartPage";',
  },
  {
    rule: "conventions/no-effect-in-page-view",
    filePath: "src/pages/GamePage/scoreboard/GamePlayerItemList.tsx",
    invalid: 'import useIsomorphicLayoutEffect from "@/lib/useIsomorphicLayoutEffect";',
    valid: 'import { useScrollToActivePlayer } from "./useScrollToActivePlayer";',
  },
  {
    rule: "conventions/no-nested-ternary-in-view",
    filePath: "src/pages/StartPage/StartPage.tsx",
    invalid: 'export const x = (a ? b : c) ? "d" : "e";',
    valid: 'export const x = a ? <Banner tone={b ? "on" : "off"} /> : null;',
  },
  {
    rule: "conventions/no-visibility-prop",
    filePath: "src/pages/StartPage/StartPage.tsx",
    invalid: "export const x = <Widgets.Banner isVisible={open} />;",
    valid: "export const x = open && <Widgets.Banner />;",
  },
  {
    rule: "conventions/no-effect-in-page-view",
    filePath: "src/pages/StartPage/StartPage.tsx",
    invalid: 'import * as R from "react"; R.useEffect(() => undefined, []);',
    valid: 'import * as R from "react"; R.useState(0);',
  },
  {
    rule: "conventions/no-effect-in-page-view",
    filePath: "src/pages/StartPage/StartPage.tsx",
    invalid: 'import React from "react"; const { useEffect: run } = React;',
    valid: "export const x = preferences.useEffect;",
  },
  {
    rule: "conventions/no-ui-kit-outside-shared-ui",
    filePath: "src/pages/PlayerProfilePage/index.tsx",
    invalid: 'import { Popover } from "@fujiui/react";',
    valid: 'import { RangeSelect } from "@/shared/ui/profile-statistics";',
  },
  {
    rule: "conventions/no-atom-set-outside-store",
    filePath: "src/pages/GamePage/useGameSession.ts",
    invalid: "$gameData.set(null);",
    valid: "resetGameStore();",
  },
  {
    rule: "conventions/no-fetch-outside-client",
    filePath: "src/pages/GamePage/useGameSession.ts",
    invalid: 'void fetch("/api/game");',
    valid: "void getGame(1);",
  },
  {
    rule: "conventions/no-api-client-outside-api",
    filePath: "src/pages/GamePage/useGameSession.ts",
    invalid: 'void apiClient.get("/game");',
    valid: "void getGame(1);",
  },
  {
    rule: "conventions/no-response-cast",
    filePath: "src/shared/api/game.ts",
    invalid: "export const game = data as Game;",
    valid: "export const game = v.parse(gameSchema, data);",
  },
  {
    rule: "conventions/no-handwritten-response-guard",
    filePath: "src/shared/api/game.ts",
    invalid: "function isGameResponse(value: unknown): boolean { return value !== null; }",
    valid: "const gameSchema = v.object({ id: v.number() });",
  },
  {
    rule: "conventions/no-inline-query-key",
    filePath: "src/pages/GamePage/useGameSession.ts",
    invalid: 'void queryClient.invalidateQueries(["game", 1]);',
    valid: "void queryClient.invalidateQueries({ queryKey: gameQueries.game(1).queryKey });",
  },
  {
    rule: "conventions/no-api-error-subclass",
    filePath: "src/shared/api/game.ts",
    invalid: "export class GameError extends ApiError {}",
    valid: "export class GameError extends Error {}",
  },
  {
    rule: "conventions/no-global-css-import",
    filePath: "src/pages/GamePage/GamePage.tsx",
    invalid: 'import "./GamePage.css";',
    valid: 'import styles from "./GamePage.module.css";',
  },
  {
    rule: "conventions/no-global-class-name",
    filePath: "src/shared/ui/x/X.tsx",
    invalid: 'export const x = <div className="card" />;',
    valid: "export const x = <div className={styles.card} />;",
  },
  {
    rule: "conventions/no-foreign-css-module",
    filePath: "src/pages/StartPage/StartPage.tsx",
    invalid: 'import styles from "@/pages/GamePage/GamePage.module.css";',
    valid: 'import styles from "./StartPage.module.css";',
  },
  {
    rule: "react/no-array-index-key",
    filePath: "src/shared/ui/x/X.tsx",
    invalid: "export const x = items.map((item, index) => <li key={index}>{item}</li>);",
    valid: "export const x = items.map((item) => <li key={item.id}>{item.name}</li>);",
  },
];

describe("convention lint rules", () => {
  // The first call loads eslint.config.mjs and its plugins, which outlasts the default timeout
  // while the full suite runs.
  beforeAll(async () => {
    await eslint.calculateConfigForFile("src/index.tsx");
  }, 120_000);

  it.each(cases)("$rule reports the violation", async ({ rule, filePath, invalid }) => {
    expect(await ruleIds(invalid, filePath)).toContain(rule);
  });

  it.each(cases)("$rule allows the convention", async ({ rule, filePath, valid }) => {
    expect(await ruleIds(valid, filePath)).not.toContain(rule);
  });

  it("lets a page section import its page's CSS Module", async () => {
    const ids = await ruleIds(
      'import styles from "../GamePage.module.css";',
      "src/pages/GamePage/keyboard/KeyboardSection.tsx",
    );

    expect(ids).not.toContain("conventions/no-foreign-css-module");
  });

  it("keeps index keys for the static skeleton list", async () => {
    const ids = await ruleIds(
      "export const x = items.map((item, index) => <li key={index}>{item}</li>);",
      "src/shared/ui/skeletons/StartPageSkeleton.tsx",
    );

    expect(ids).not.toContain("react/no-array-index-key");
  });

  it("lets a page hook run effects", async () => {
    const ids = await ruleIds(
      'import { useEffect } from "react";',
      "src/pages/GamePage/scoreboard/useScrollToActivePlayer.ts",
    );

    expect(ids).not.toContain("conventions/no-effect-in-page-view");
  });

  it("lets shared/ui wrap the UI kit", async () => {
    const ids = await ruleIds(
      'import { Popover } from "@fujiui/react";',
      "src/shared/ui/profile-statistics/HitDistribution.tsx",
    );

    expect(ids).not.toContain("conventions/no-ui-kit-outside-shared-ui");
  });

  it("AC2: lets profile-statistics import the Fuji stylesheet, and no other global CSS", async () => {
    const fujiIds = await ruleIds(
      'import "@fujiui/react/styles.css";',
      "src/shared/ui/profile-statistics/RangeSelect.tsx",
    );

    expect(fujiIds).not.toContain("conventions/no-global-css-import");

    const otherCssIds = await ruleIds(
      'import "./extra.css";',
      "src/shared/ui/profile-statistics/RangeSelect.tsx",
    );

    expect(otherCssIds).toContain("conventions/no-global-css-import");
  });

  it("leaves test files free to deep-import test-support factories", async () => {
    const ids = await ruleIds(
      'import { buildPlayer } from "@/shared/types/player.test-support";',
      "src/pages/StartPage/useStartPage.test.ts",
    );

    expect(ids).not.toContain("conventions/no-test-support-import");
  });
});
