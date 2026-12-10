// eslint.config.mjs
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactPlugin from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";
import jsxA11y from "eslint-plugin-jsx-a11y";
import unicorn from "eslint-plugin-unicorn";
import conventions from "./eslint/conventions.mjs";
import antiSlop from "./eslint/anti-slop/index.ts";

// Test code: Vitest files, the test-only helpers in src/test/ and the *.test-support.ts factories.
const SRC_TESTS = ["**/*.test.{ts,tsx}", "src/test/**", "**/*.test-support.ts"];

const sharedLibAlias = {
  group: ["@/shared/lib/*"],
  message: "Import shared lib through @/lib/.",
};

export default [
  {
    // eslint/anti-slop/ is vendored Oxlint plugin code (eslint/anti-slop/README.md).
    ignores: ["commitlint.config.mjs", "dist/**", "eslint/anti-slop/**"],
  },
  {
    // ESLint ignores eslint-disable and other config comments and warns about each one, and
    // `npm run eslint` fails on warnings. An exception goes in this file, scoped and explained.
    linterOptions: { noInlineConfig: true },
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.ts", "**/*.tsx"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        project: "./tsconfig.eslint.json",
        ecmaVersion: "latest",
        sourceType: "module",
        ecmaFeatures: {
          jsx: true,
        },
      },
    },
    plugins: {
      react: reactPlugin,
      "react-hooks": reactHooks,
      "jsx-a11y": jsxA11y,
    },
    rules: {
      ...reactPlugin.configs.recommended.rules,
      ...reactHooks.configs.recommended.rules,
      // The recommended preset only warns on these.
      "react-hooks/exhaustive-deps": "error",
      "react-hooks/incompatible-library": "error",
      "react-hooks/unsupported-syntax": "error",
      ...jsxA11y.configs.recommended.rules,
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "@typescript-eslint/naming-convention": [
        "error",
        {
          selector: "default",
          format: ["camelCase", "PascalCase", "UPPER_CASE", "snake_case"],
          leadingUnderscore: "allow",
          trailingUnderscore: "allow",
          filter: {
            regex: "^(Content-Type|[a-z]+(-[a-z]+)+)$",
            match: false,
          },
        },
        {
          selector: "variable",
          format: ["camelCase", "PascalCase", "UPPER_CASE", "snake_case"],
        },
        {
          selector: "property",
          format: null,
          leadingUnderscore: "allow",
          trailingUnderscore: "allow",
        },
        {
          selector: "interface",
          format: ["PascalCase"],
          custom: {
            regex: "^I[A-Z]",
            match: false,
          },
        },
        {
          selector: "typeLike",
          format: ["PascalCase"],
        },
      ],
      "react/react-in-jsx-scope": "off",
    },
    settings: {
      react: {
        version: "detect",
        runtime: "automatic",
      },
    },
  },
  {
    // Ported from @cloudflare/oxlint-config 0.2.0 and the bug-catching rules of its nkzw base.
    // import/no-self-import and unicorn/prefer-set-has are left out: they need new plugins.
    files: ["**/*.ts", "**/*.tsx"],
    rules: {
      curly: "error",
      eqeqeq: "error",
      "no-console": "error",
      "no-eval": "error",
      "no-promise-executor-return": "error",
      "prefer-object-has-own": "error",
      "preserve-caught-error": "error",
      "react/button-has-type": "error",
      "@typescript-eslint/await-thenable": "error",
      // typescript.md forbids every @ts- directive, @ts-expect-error included.
      "@typescript-eslint/ban-ts-comment": [
        "error",
        { "ts-expect-error": true, "ts-ignore": true, "ts-nocheck": true },
      ],
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-confusing-non-null-assertion": "error",
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-implied-eval": "error",
      "@typescript-eslint/no-import-type-side-effects": "error",
      // A JSX event handler may return a promise; the handler catches its own rejection.
      "@typescript-eslint/no-misused-promises": [
        "error",
        { checksVoidReturn: { attributes: false } },
      ],
      "@typescript-eslint/no-misused-spread": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/no-unnecessary-type-assertion": "error",
      "@typescript-eslint/no-unsafe-argument": "error",
      "@typescript-eslint/no-unsafe-assignment": "error",
      "@typescript-eslint/no-unsafe-call": "error",
      "@typescript-eslint/no-unsafe-member-access": "error",
      "@typescript-eslint/no-unsafe-return": "error",
      "@typescript-eslint/no-unsafe-type-assertion": "error",
      // React Router loaders throw a Response (notFound, redirect) on purpose.
      "@typescript-eslint/only-throw-error": [
        "error",
        { allow: [{ from: "lib", name: "Response" }] },
      ],
      "@typescript-eslint/prefer-promise-reject-errors": "error",
      "@typescript-eslint/require-array-sort-compare": "error",
      "@typescript-eslint/return-await": ["error", "error-handling-correctness-only"],
      "@typescript-eslint/switch-exhaustiveness-check": [
        "error",
        { allowDefaultCaseForExhaustiveSwitch: true, considerDefaultExhaustiveForUnions: true },
      ],
      "@typescript-eslint/unbound-method": "error",
      "@typescript-eslint/use-unknown-in-catch-callback-variable": "error",
    },
  },
  {
    // The rules of @nkzw/oxlint-config 4.1.0 that core ESLint, typescript-eslint and
    // eslint-plugin-react provide (#556). Its unicorn, import, promise and @nkzw rules need new
    // plugins, so they stay out.
    files: ["**/*.ts", "**/*.tsx"],
    rules: {
      "array-callback-return": "error",
      "no-extra-bind": "error",
      "no-new-wrappers": "error",
      "no-self-compare": "error",
      "no-useless-assignment": "error",
      "no-useless-rename": "error",
      "no-warning-comments": "error",
      "object-shorthand": "error",
      // React.memo(function Name(...)) keeps the name React DevTools shows.
      "prefer-arrow-callback": ["error", { allowNamedFunctions: true }],
      "react/checked-requires-onchange-or-readonly": "error",
      "react/jsx-no-script-url": "error",
      "react/jsx-props-no-spread-multi": "error",
      "react/void-dom-elements-no-children": "error",
      // Array<string | number> leaves no doubt that string | number[] would.
      "@typescript-eslint/array-type": ["error", { default: "generic" }],
      "@typescript-eslint/no-unnecessary-parameter-property-assignment": "error",
    },
  },
  {
    // The unicorn rules of @nkzw/oxlint-config 4.1.0, plus prefer-set-has from
    // @cloudflare/oxlint-config (#558). eslint-plugin-unicorn 66 and later need ESLint 10.
    files: ["**/*.ts", "**/*.tsx"],
    plugins: { unicorn },
    rules: {
      // anti-slop/no-unknown-parameters allows an unknown parameter only when it is named cause.
      "unicorn/catch-error-name": ["error", { ignore: ["^cause$"] }],
      "unicorn/consistent-empty-array-spread": "error",
      "unicorn/consistent-function-scoping": "error",
      "unicorn/no-abusive-eslint-disable": "error",
      "unicorn/no-array-fill-with-reference-type": "error",
      "unicorn/no-hex-escape": "error",
      "unicorn/no-invalid-fetch-options": "error",
      "unicorn/no-invalid-remove-event-listener": "error",
      "unicorn/no-magic-array-flat-depth": "error",
      "unicorn/no-typeof-undefined": "error",
      "unicorn/no-unnecessary-slice-end": "error",
      "unicorn/no-useless-promise-resolve-reject": "error",
      "unicorn/no-useless-spread": "error",
      "unicorn/numeric-separators-style": "error",
      "unicorn/prefer-array-flat-map": "error",
      "unicorn/prefer-array-index-of": "error",
      "unicorn/prefer-array-some": "error",
      "unicorn/prefer-at": "error",
      "unicorn/prefer-dom-node-append": "error",
      "unicorn/prefer-import-meta-properties": "error",
      "unicorn/prefer-native-coercion-functions": "error",
      "unicorn/prefer-node-protocol": "error",
      "unicorn/prefer-number-properties": "error",
      "unicorn/prefer-optional-catch-binding": "error",
      "unicorn/prefer-set-has": "error",
      "unicorn/prefer-set-size": "error",
      "unicorn/prefer-single-call": "error",
      "unicorn/prefer-string-raw": "error",
      "unicorn/prefer-string-replace-all": "error",
      "unicorn/prefer-string-slice": "error",
      "unicorn/prefer-structured-clone": "error",
      "unicorn/prefer-top-level-await": "error",
      "unicorn/text-encoding-identifier-case": "error",
    },
  },
  {
    // The rules of typescript-eslint strictTypeChecked that the blocks above do not enable,
    // plus explicit module boundary types (#548). prefer-nullish-coalescing (stylistic preset)
    // stays off: || on strings and booleans here is deliberate, e.g. alt={alt || "Delete"}
    // falls back on "" and aria-disabled={disabled || undefined} drops the attribute on false.
    files: ["**/*.ts", "**/*.tsx"],
    rules: {
      "@typescript-eslint/explicit-module-boundary-types": "error",
      "@typescript-eslint/no-array-delete": "error",
      // FormData.get() types a text field as string | File. The login and registration forms have
      // no file input, so String(formData.get(name) ?? "") never meets a File.
      "@typescript-eslint/no-base-to-string": [
        "error",
        { ignoredTypeNames: ["Error", "RegExp", "URL", "URLSearchParams", "File"] },
      ],
      "@typescript-eslint/no-confusing-void-expression": "error",
      "@typescript-eslint/no-deprecated": "error",
      "@typescript-eslint/no-duplicate-type-constituents": "error",
      "@typescript-eslint/no-dynamic-delete": "error",
      "@typescript-eslint/no-extraneous-class": "error",
      "@typescript-eslint/no-for-in-array": "error",
      "@typescript-eslint/no-generated-empty-object-type": "error",
      "@typescript-eslint/no-invalid-void-type": "error",
      "@typescript-eslint/no-meaningless-void-operator": "error",
      "@typescript-eslint/no-mixed-enums": "error",
      "@typescript-eslint/no-non-null-asserted-nullish-coalescing": "error",
      "@typescript-eslint/no-redundant-type-constituents": "error",
      "@typescript-eslint/no-unnecessary-boolean-literal-compare": "error",
      "@typescript-eslint/no-unnecessary-condition": "error",
      "@typescript-eslint/no-unnecessary-template-expression": "error",
      "@typescript-eslint/no-unnecessary-type-arguments": "error",
      "@typescript-eslint/no-unnecessary-type-conversion": "error",
      "@typescript-eslint/no-unnecessary-type-parameters": "error",
      "@typescript-eslint/no-unsafe-class-instance-assignment": "error",
      "@typescript-eslint/no-unsafe-enum-assignment": "error",
      "@typescript-eslint/no-unsafe-enum-comparison": "error",
      "@typescript-eslint/no-unsafe-unary-minus": "error",
      "@typescript-eslint/no-useless-constructor": "error",
      "@typescript-eslint/no-useless-default-assignment": "error",
      "@typescript-eslint/prefer-literal-enum-member": "error",
      "@typescript-eslint/prefer-reduce-type-parameter": "error",
      "@typescript-eslint/prefer-return-this-type": "error",
      "@typescript-eslint/related-getter-setter-pairs": "error",
      "@typescript-eslint/require-await": "error",
      "@typescript-eslint/restrict-plus-operands": [
        "error",
        {
          allowAny: false,
          allowBoolean: false,
          allowNullish: false,
          allowNumberAndString: false,
          allowRegExp: false,
        },
      ],
      // Default options: numbers and booleans stay allowed in template strings.
      "@typescript-eslint/restrict-template-expressions": "error",
      "@typescript-eslint/unified-signatures": "error",
    },
  },
  {
    // A query factory returns queryOptions(), whose inferred type brands the query key with the
    // data type that useQuery and getQueryData read. A written return type would only repeat it.
    files: ["src/shared/query/*.queries.ts"],
    rules: { "@typescript-eslint/explicit-module-boundary-types": "off" },
  },
  {
    // Copying the invite link falls back to execCommand("copy") where navigator.clipboard is
    // missing: browsers expose the Clipboard API only in secure contexts (HTTPS or localhost).
    files: ["src/pages/StartPage/qr-code/QRCode.{tsx,test.tsx}"],
    rules: {
      "@typescript-eslint/no-deprecated": [
        "error",
        { allow: [{ from: "lib", name: "execCommand" }] },
      ],
    },
  },
  {
    // Cloudflare's test override, widened to the test-only helpers listed in testing.md:
    // mocks and fixtures are built from loosely typed values.
    files: [
      "**/*.{test,spec}.{ts,tsx}",
      "**/*.test-support.ts",
      "src/test/**/*.{ts,tsx}",
      "src/shared/api/test-utils.ts",
      "tests/**/*.ts",
    ],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-non-null-assertion": "off",
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/only-throw-error": "off",
      "@typescript-eslint/unbound-method": "off",
      // typescript.md allows isolated assertions when a test builds a mock.
      "@typescript-eslint/no-unsafe-type-assertion": "off",
      // Tests pass void-returning calls as arrow shorthand to act(), waitFor() and expect().
      "@typescript-eslint/no-confusing-void-expression": "off",
      // Mock signatures and Playwright fixtures use void as a type argument
      // (vi.fn<() => Promise<JsonValue | void>>, an auto fixture typed void).
      "@typescript-eslint/no-invalid-void-type": "off",
      // Mock implementations stay async without an await so they return a promise like the real code.
      "@typescript-eslint/require-await": "off",
      // A fake class keeps the constructor signature of the browser class it replaces.
      "@typescript-eslint/no-useless-constructor": "off",
      // Tests parse recorded request bodies, which the stubs type as a loose BodyInit.
      "@typescript-eslint/no-base-to-string": "off",
      // A test keeps its throwing component, no-op callback or response helper next to the
      // assertions that use it, instead of at the top of a long file.
      "unicorn/consistent-function-scoping": "off",
    },
  },
  {
    // A fake fetch rejects with the abort reason, whatever its type, as the real one does.
    files: ["src/shared/api/client.test.ts"],
    rules: { "@typescript-eslint/prefer-promise-reject-errors": "off" },
  },
  {
    // The Vitest console guard replaces console.error and console.warn, and its test calls them.
    files: ["src/test/failOnConsole.ts", "src/test/failOnConsole.test.ts"],
    rules: { "no-console": "off" },
  },
  {
    // rejectOnAbort rejects with signal.reason as is: request() tells its own timeout apart
    // by TIMEOUT_REASON, and a caller's abort keeps the caller's reason.
    files: ["src/shared/api/abortRejection.ts"],
    rules: { "@typescript-eslint/prefer-promise-reject-errors": "off" },
  },
  {
    files: [
      "src/app/**/*.{ts,tsx}",
      "src/index.tsx",
      "src/shared/**/*.{ts,tsx}",
      "src/pages/**/*.{ts,tsx}",
    ],
    ignores: ["**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "ImportExpression > Literal.source[value=/^@\\/shared\\/lib\\//]",
          message: "Import shared lib through @/lib/.",
        },
        {
          selector:
            "ImportExpression > TemplateLiteral.source > TemplateElement:first-child[value.raw=/^@\\/shared\\/lib\\//]",
          message: "Import shared lib through @/lib/.",
        },
      ],
    },
  },
  {
    files: ["src/shared/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: ["@/pages/*", "@/app/*", "../pages/*", "../app/*"],
        },
      ],
    },
  },
  {
    files: ["src/app/**/*.{ts,tsx}", "src/index.tsx"],
    ignores: ["**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [sharedLibAlias] }],
    },
  },
  {
    files: ["src/shared/**/*.{ts,tsx}"],
    ignores: ["**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [{ group: ["@/pages/*", "@/app/*", "../pages/*", "../app/*"] }, sharedLibAlias],
        },
      ],
    },
  },
  {
    files: ["src/pages/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/pages/*", "../pages/*"],
              message: "Pages must not import from other pages. Use shared/ for cross-page code.",
            },
            {
              group: ["@/app/*", "../app/*"],
              message: "Pages must not import from app/. Move shared logic to shared/.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/pages/**/*.{ts,tsx}"],
    ignores: ["**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/pages/*", "../pages/*"],
              message: "Pages must not import from other pages. Use shared/ for cross-page code.",
            },
            {
              group: ["@/app/*", "../app/*"],
              message: "Pages must not import from app/. Move shared logic to shared/.",
            },
            sharedLibAlias,
          ],
        },
      ],
    },
  },
  {
    // A later block replaces the rule options of the pages block above, so it repeats them.
    files: ["src/pages/**/*.tsx", "src/pages/**/use*.ts"],
    ignores: [
      // Tests run mappers as the real store does, so their expectations follow the mapper.
      "src/pages/**/*.test.{ts,tsx}",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/pages/*", "../pages/*"],
              message: "Pages must not import from other pages. Use shared/ for cross-page code.",
            },
            {
              group: ["@/app/*", "../app/*"],
              message: "Pages must not import from app/. Move shared logic to shared/.",
            },
            sharedLibAlias,
            {
              allowTypeImports: true,
              regex:
                "^@/(shared/lib|lib)/(game/(applyScoreboardDelta|finishedGameStandings|gameStateNormalizer|parseThrowValue|roundAverage)|player/(currentGame|gameSeat|profile))(\\.ts)?$",
              message:
                "Render-flow files must not call DTO mappers. Call them from an API function, queryFn, store action, route loader or page lib/ file (docs/convention/api.md, Mappers).",
            },
            {
              // These modules also hold UI-to-UI helpers (sortLobbyPlayers, getFinishedPlayers), so only
              // their DTO mappers are banned.
              regex: "^@/(shared/lib|lib)/game/(roster|player-mappers)(\\.ts)?$",
              importNames: ["toRoster", "mapPlayersToUI"],
              message:
                "Render-flow files must not call DTO mappers. Call them from an API function, queryFn, store action, route loader or page lib/ file (docs/convention/api.md, Mappers).",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["tests/**/*.spec.ts"],
    ignores: ["tests/live/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@playwright/test",
              importNames: ["test", "expect"],
              message:
                "Mocked specs import { test, expect } from tests/shared/test.ts, which fails on unmocked /api requests.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["tests/**/*.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "Literal[value=/^https?:\\/\\//]",
          message: "Navigate with paths relative to baseURL so PLAYWRIGHT_BASE_URL applies.",
        },
        {
          selector: "TemplateElement[value.raw=/^https?:\\/\\//]",
          message: "Navigate with paths relative to baseURL so PLAYWRIGHT_BASE_URL applies.",
        },
      ],
    },
  },
  {
    files: ["**/*.ts", "**/*.tsx"],
    plugins: { "anti-slop": antiSlop },
    rules: {
      "anti-slop/no-array-filter-map": "error",
      "anti-slop/no-chained-type-assertions": "error",
      "anti-slop/no-conditional-empty-object-spread": "error",
      "anti-slop/no-known-value-widening": "error",
      "anti-slop/no-module-mocking": "error",
      "anti-slop/no-object-parameters": "error",
      "anti-slop/no-reduce-accumulator-copy": "error",
      "anti-slop/no-reflect-apply": "error",
      "anti-slop/no-reflect-get": "error",
      "anti-slop/no-runtime-typeof": "error",
      "anti-slop/no-shape-in-symbol-names": "error",
      "anti-slop/no-unknown-parameters": "error",
      "anti-slop/no-unknown-returns": "error",
      "anti-slop/no-unknown-type-aliases": "error",
      "anti-slop/no-unsafe-dictionary-type": "error",
      "anti-slop/no-widen-then-assert": "error",
      "anti-slop/require-readable-spacing": "error",
      "anti-slop/require-safety-comment-for-type-assertion": "error",
    },
  },
  // Checks from the Verification sections of docs/convention/, as local rules
  // (eslint/conventions.mjs). Each block keeps the scope the former rg command had.
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { conventions },
    rules: {
      "conventions/hook-result-interface": "error",
      "conventions/no-global-class-name": "error",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: SRC_TESTS,
    rules: {
      "conventions/no-ui-deep-import": "error",
      "conventions/no-types-deep-import": "error",
      "conventions/no-test-support-import": "error",
      "conventions/no-as-unknown": "error",
      "conventions/no-global-jsx": "error",
      "conventions/no-react-fc": "error",
      "conventions/no-dispatch-set-state-action": "error",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: [...SRC_TESTS, "src/shared/api/**"],
    rules: {
      "conventions/no-api-internal-import": "error",
      "conventions/no-api-client-outside-api": "error",
    },
  },
  {
    files: ["src/shared/api/**/*.ts"],
    ignores: SRC_TESTS,
    rules: {
      "conventions/no-response-cast": "error",
      "conventions/no-handwritten-response-guard": "error",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    // clientLogs.ts posts log entries with sendBeacon and a keepalive fetch fallback, which
    // apiClient cannot send: the request must outlive the page and carry a text/plain body.
    ignores: [...SRC_TESTS, "src/shared/api/client.ts", "src/shared/api/clientLogs.ts"],
    rules: { "conventions/no-fetch-outside-client": "error" },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: [...SRC_TESTS, "src/shared/query/**"],
    rules: { "conventions/no-inline-query-key": "error" },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: [...SRC_TESTS, "src/shared/api/errors.ts"],
    rules: { "conventions/no-api-error-subclass": "error" },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: [...SRC_TESTS, "src/shared/lib/useIsomorphicLayoutEffect.ts"],
    rules: { "conventions/no-use-layout-effect": "error" },
  },
  {
    files: ["src/**/*.tsx"],
    ignores: SRC_TESTS,
    rules: {
      "conventions/no-nested-ternary-in-view": "error",
      "conventions/no-visibility-prop": "error",
    },
  },
  {
    files: ["src/pages/**/*.tsx"],
    ignores: SRC_TESTS,
    rules: { "conventions/no-effect-in-page-view": "error" },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: [...SRC_TESTS, "src/shared/ui/**"],
    rules: { "conventions/no-ui-kit-outside-shared-ui": "error" },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/shared/store/**"],
    rules: { "conventions/no-atom-set-outside-store": "error" },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/index.tsx", "src/app/App.tsx"],
    rules: { "conventions/no-global-css-import": "error" },
  },
  {
    // Fuji UI styles load with the profile-statistics chunk so other pages do not download them.
    files: ["src/shared/ui/profile-statistics/**/*.{ts,tsx}"],
    rules: {
      "conventions/no-global-css-import": ["error", { allow: "^@fujiui/react/styles\\.css$" }],
    },
  },
  {
    // A static placeholder list never reorders, so its index is a stable key (react.md, Lists).
    files: ["src/**/*.tsx"],
    ignores: ["src/shared/ui/skeletons/**"],
    rules: { "react/no-array-index-key": "error" },
  },
  {
    files: ["src/pages/**/*.{ts,tsx}", "src/shared/**/*.{ts,tsx}"],
    rules: { "conventions/no-foreign-css-module": "error" },
  },
  {
    // A page section (components/, lib/ or a part folder) may use its page's styles (styling.md).
    files: ["src/pages/*/*/*.{ts,tsx}"],
    rules: {
      "conventions/no-foreign-css-module": [
        "error",
        { allow: "^\\.\\./[A-Za-z]+\\.module\\.css$" },
      ],
    },
  },
];
