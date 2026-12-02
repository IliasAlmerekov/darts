import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import * as v from "valibot";

// npm runs scripts through sh, which has no globstar: an unquoted `**/*.css` is
// expanded by the shell like `*/*.css`. With generated CSS in coverage/ that can hand
// stylelint only ignored files (AllFilesIgnoredError). Double-quoted, the glob reaches
// stylelint verbatim and stylelint resolves it itself.
const QUOTED_SOURCE_CSS_GLOB = /^stylelint "src\/\*\*\/\*\.css"(\s|$)/;

const packageJsonSchema = v.object({ scripts: v.record(v.string(), v.string()) });

describe("stylelint npm scripts", () => {
  let scripts = new Map<string, string>();

  beforeAll(() => {
    const packageJson = v.parse(
      packageJsonSchema,
      JSON.parse(readFileSync(resolve(process.cwd(), "package.json"), "utf8")),
    );

    scripts = new Map(Object.entries(packageJson.scripts));
  });

  it.each(["stylelint", "stylelint:fix"])(
    "%s passes the double-quoted src/**/*.css glob to stylelint",
    (scriptName) => {
      expect(scripts.get(scriptName)).toEqual(expect.stringMatching(QUOTED_SOURCE_CSS_GLOB));
    },
  );
});
