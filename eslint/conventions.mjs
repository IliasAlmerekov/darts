// Rules for the checks that docs/convention/ used to list as manual `rg` commands.
// Each check is its own rule, so a config block can scope it without replacing the
// options of another check, as a second no-restricted-syntax block would.
// A message says what to do instead and which convention file holds the rule.

/**
 * A rule that reports every node one of the esquery selectors matches.
 * @param {string[]} selectors
 * @param {string} message
 */
function selectorRule(selectors, message) {
  return {
    meta: { type: "problem", schema: [], messages: { violation: message } },
    create(context) {
      const report = (node) => context.report({ node, messageId: "violation" });
      return Object.fromEntries(selectors.map((selector) => [selector, report]));
    },
  };
}

/**
 * A rule that reports every import, re-export or dynamic import whose source matches
 * `source`. The `allow` option exempts sources that match its pattern.
 * @param {RegExp} source
 * @param {string} message
 */
function importSourceRule(source, message) {
  return {
    meta: {
      type: "problem",
      schema: [
        {
          type: "object",
          properties: { allow: { type: "string" } },
          additionalProperties: false,
        },
      ],
      messages: { violation: message },
    },
    create(context) {
      const allowPattern = context.options[0]?.allow;
      const allow = allowPattern === undefined ? null : new RegExp(allowPattern);
      const check = (node) => {
        const value = node.source?.value;
        if (typeof value !== "string" || !source.test(value)) {
          return;
        }
        if (allow !== null && allow.test(value)) {
          return;
        }
        context.report({ node: node.source, messageId: "violation" });
      };
      return {
        ImportDeclaration: check,
        ExportAllDeclaration: check,
        ExportNamedDeclaration: check,
        ImportExpression: check,
      };
    },
  };
}

const EFFECT_HOOK = /^use(Layout|Insertion)?Effect$/;

/**
 * A rule that reports effect hooks taken from "react" however the file reaches them: a named
 * import, a call through the default or namespace binding under any name, or destructuring
 * from that binding. It also reports importing the useIsomorphicLayoutEffect wrapper. A
 * property named useEffect on any other object is not an effect.
 * @param {string} message
 */
function effectInPageViewRule(message) {
  return {
    meta: { type: "problem", schema: [], messages: { violation: message } },
    create(context) {
      const reactBindings = new Set();
      const report = (node) => context.report({ node, messageId: "violation" });
      const isReactBinding = (node) => node?.type === "Identifier" && reactBindings.has(node.name);
      const isEffectName = (node) => node?.type === "Identifier" && EFFECT_HOOK.test(node.name);

      return {
        ImportDeclaration(node) {
          const source = node.source.value;
          if (typeof source === "string" && /useIsomorphicLayoutEffect(\.ts)?$/.test(source)) {
            report(node);
            return;
          }
          if (source !== "react") {
            return;
          }
          for (const specifier of node.specifiers) {
            if (specifier.type !== "ImportSpecifier") {
              reactBindings.add(specifier.local.name);
            } else if (isEffectName(specifier.imported)) {
              report(specifier);
            }
          }
        },
        MemberExpression(node) {
          if (isReactBinding(node.object) && isEffectName(node.property)) {
            report(node);
          }
        },
        VariableDeclarator(node) {
          if (!isReactBinding(node.init) || node.id.type !== "ObjectPattern") {
            return;
          }
          for (const property of node.id.properties) {
            if (property.type === "Property" && isEffectName(property.key)) {
              report(property);
            }
          }
        },
      };
    },
  };
}

const rules = {
  // architecture.md
  "no-api-internal-import": importSourceRule(
    /^@\/shared\/api\/(client|abortRejection|errors|types|endpoints|schemas|throws|rematch)(\.ts)?$/,
    "Import from @/shared/api or a domain module (@/shared/api/game, ...). This file is internal to shared/api (docs/convention/architecture.md, shared/api).",
  ),
  "no-ui-deep-import": importSourceRule(
    /^@\/shared\/ui\/[^/]+\//,
    'Import the component through its folder barrel: "@/shared/ui/<component>" (docs/convention/architecture.md, shared/ui).',
  ),
  "no-types-deep-import": importSourceRule(
    /^@\/(shared\/)?types\//,
    'Import shared types through the "@/types" barrel (docs/convention/architecture.md, shared/types).',
  ),
  "no-test-support-import": importSourceRule(
    /\.test-support(\.ts)?$/,
    "Only test files import *.test-support factories; production code would bundle the fixtures (docs/convention/architecture.md, Test-only files).",
  ),

  // react.md
  "no-use-layout-effect": selectorRule(
    [
      "ImportSpecifier[imported.name='useLayoutEffect']",
      "MemberExpression[property.name='useLayoutEffect']",
    ],
    "Use useIsomorphicLayoutEffect from @/lib/useIsomorphicLayoutEffect. useLayoutEffect breaks Vitest node environments (docs/convention/react.md, Effects).",
  ),
  "hook-result-interface": selectorRule(
    [
      "TSInterfaceDeclaration[id.name=/Return$/]",
      "TSTypeAliasDeclaration[id.name=/Return$/]",
      "TSTypeAliasDeclaration[id.name=/^Use\\w+Result$/]",
    ],
    "Declare a hook's return shape as `interface Use<Name>Result` (docs/convention/react.md, Hooks).",
  ),
  "no-nested-ternary-in-view": selectorRule(
    [
      "ConditionalExpression > ConditionalExpression.consequent",
      "ConditionalExpression > ConditionalExpression.alternate",
      "ConditionalExpression > ConditionalExpression.test",
    ],
    "Do not nest ternaries in a component. Use a lookup object, a small function with early returns, or separate conditions in JSX (docs/convention/react.md, View layer).",
  ),
  "no-visibility-prop": selectorRule(
    [
      "JSXOpeningElement:matches([name.name=/^[A-Z]/], [name.type='JSXMemberExpression']) > JSXAttribute[name.name=/^(isVisible|visible|isShown|shouldShow|shouldRender)$/]",
    ],
    "The parent decides whether a component renders: wrap it in a condition and remove the prop (docs/convention/react.md, View layer).",
  ),
  "no-effect-in-page-view": effectInPageViewRule(
    "A page component only renders. Move the effect into a use* hook in a .ts file next to it (docs/convention/react.md, View layer).",
  ),
  "no-ui-kit-outside-shared-ui": importSourceRule(
    /^@fujiui\/react(\/.*)?$/,
    "Import @fujiui/react only inside src/shared/ui/. Render or add a wrapper component there (docs/convention/react.md, View layer).",
  ),

  // typescript.md
  "no-as-unknown": selectorRule(
    ["TSAsExpression > TSUnknownKeyword.typeAnnotation"],
    "Do not cast to unknown in production code. Validate the value at runtime instead (docs/convention/typescript.md, Forbidden).",
  ),
  "no-global-jsx": selectorRule(
    ["TSQualifiedName[left.type='Identifier'][left.name='JSX']"],
    "Use React.JSX.Element. @types/react 19 has no global JSX namespace (docs/convention/typescript.md, Forbidden).",
  ),
  "no-react-fc": selectorRule(
    [
      "TSQualifiedName[left.name='React'][right.name=/^(FC|FunctionComponent)$/]",
      "ImportSpecifier[imported.name=/^(FC|FunctionComponent)$/]",
    ],
    "Write the component as a function declaration with an explicit React.JSX.Element return type, not React.FC (docs/convention/react.md, Components).",
  ),
  "no-dispatch-set-state-action": selectorRule(
    [
      "TSTypeReference:matches([typeName.name='Dispatch'], [typeName.right.name='Dispatch']) TSTypeReference:matches([typeName.name='SetStateAction'], [typeName.right.name='SetStateAction'])",
    ],
    "Type the setter as `(value: T) => void`, not Dispatch<SetStateAction<T>> (docs/convention/typescript.md, Forbidden).",
  ),

  // state.md
  "no-atom-set-outside-store": selectorRule(
    [
      "CallExpression[callee.type='MemberExpression'][callee.property.name='set'][callee.object.name=/^\\$/]",
    ],
    "Change an atom through an exported action in src/shared/store/, not with $atom.set() (docs/convention/state.md).",
  ),

  // api.md
  "no-fetch-outside-client": selectorRule(
    [
      "CallExpression[callee.name='fetch']",
      "CallExpression[callee.object.name=/^(window|globalThis)$/][callee.property.name='fetch']",
    ],
    "Call the backend through a domain function in src/shared/api/. Only apiClient in client.ts and postClientLog in clientLogs.ts call fetch (docs/convention/api.md).",
  ),
  "no-api-client-outside-api": selectorRule(
    ["Identifier[name='apiClient']"],
    "Use a domain function from @/shared/api/<domain>. apiClient stays inside src/shared/api/ (docs/convention/architecture.md, shared/api).",
  ),
  "no-response-cast": selectorRule(
    ["TSAsExpression[expression.type='Identifier'][expression.name=/^(data|response)$/]"],
    "Do not cast a response. Pass a Valibot schema as `validate` and let apiClient infer the type (docs/convention/api.md).",
  ),
  "no-handwritten-response-guard": selectorRule(
    [
      "FunctionDeclaration[id.name=/^is\\w+Response$/]",
      "VariableDeclarator[id.typeAnnotation.typeAnnotation.type='TSUnknownKeyword'][init.type='AwaitExpression'][init.argument.callee.object.name='apiClient']",
      "CallExpression[callee.object.name='v'][callee.property.name='custom']",
    ],
    "Describe the response with a Valibot schema and pass it as `validate`; do not write a guard or re-check the result (docs/convention/api.md).",
  ),
  "no-inline-query-key": selectorRule(
    [
      "Property[key.name='queryKey'] > ArrayExpression.value",
      "CallExpression[callee.property.name=/^((get|set|remove|cancel|invalidate|refetch|reset)Quer(y|ies)(Data)?|(ensure|fetch|prefetch)Query(Data)?)$/][arguments.0.type='ArrayExpression']",
    ],
    "Take the query key from a factory in src/shared/query/ (gameQueries.roster(id).queryKey, ...) (docs/convention/api.md).",
  ),

  // errors.md
  "no-api-error-subclass": selectorRule(
    ["ClassDeclaration[superClass.name='ApiError']", "ClassExpression[superClass.name='ApiError']"],
    "Use ApiError with its data, url and originalError fields, or a domain Error subclass; do not extend ApiError (docs/convention/errors.md).",
  ),

  // styling.md
  "no-global-css-import": importSourceRule(
    /^(?!.*\.module\.css$).*\.css$/,
    "Import a CSS Module (*.module.css). Only src/index.tsx and src/app/App.tsx import global CSS (docs/convention/styling.md).",
  ),
  "no-global-class-name": selectorRule(
    [
      "JSXAttribute[name.name='className'] > Literal[value=/^[A-Za-z]/]",
      "JSXAttribute[name.name='className'] > JSXExpressionContainer > Literal[value=/^[A-Za-z]/]",
    ],
    "Take class names from the file's CSS Module (styles.x), not global string classes (docs/convention/styling.md).",
  ),
  "no-foreign-css-module": importSourceRule(
    /^(@\/|\.\.\/).*\.module\.css$/,
    "Import only the CSS Module of this folder. Move shared styles into a shared/ui component (docs/convention/styling.md).",
  ),
};

export default {
  meta: { name: "darts-conventions" },
  rules,
};
