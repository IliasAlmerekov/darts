// @vitest-environment node
import { ESLint } from "eslint";
import tseslint from "typescript-eslint";
import { beforeAll, describe, expect, it } from "vitest";

const eslint = new ESLint({ overrideConfig: tseslint.configs.disableTypeChecked });

async function ruleIds(code: string, filePath = "src/shared/lib/x.ts"): Promise<Array<string>> {
  const [result] = await eslint.lintText(code, { filePath });

  return result?.messages.map((message) => message.ruleId ?? "") ?? [];
}

describe("anti-slop/no-unsafe-dictionary-type scoped interfaces", () => {
  // The first call loads eslint.config.mjs and its plugins, which can exceed the default timeout
  // while the full suite runs in parallel.
  beforeAll(async () => {
    await eslint.calculateConfigForFile("src/shared/lib/x.ts");
  }, 120_000);
  it("flags a local empty interface used as a dictionary value type", async () => {
    const code = `
      export function run(): void {
        interface LocalEmpty {}
        const map: Record<string, LocalEmpty> = {};
        void map;
      }
    `;

    expect(await ruleIds(code)).toContain("anti-slop/no-unsafe-dictionary-type");
  });

  it("allows a local nonempty interface shadowing a top-level empty interface", async () => {
    const code = `
      interface Item {}

      export function run(): void {
        interface Item {
          id: string;
        }
        const map: Record<string, Item> = {};
        void map;
      }

      export type KeepTopLevel = Item;
    `;

    expect(await ruleIds(code)).not.toContain("anti-slop/no-unsafe-dictionary-type");
  });

  it("flags a local empty interface shadowing a top-level nonempty interface", async () => {
    const code = `
      interface Item {
        id: string;
      }

      export function run(): void {
        interface Item {}
        const map: Record<string, Item> = {};
        void map;
      }

      export type KeepTopLevel = Item;
    `;

    expect(await ruleIds(code)).toContain("anti-slop/no-unsafe-dictionary-type");
  });
});
