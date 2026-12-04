// Layer boundaries live in eslint.config.mjs (no-restricted-imports); this file only adds what
// ESLint cannot see: cycles across the whole module graph (#560).
/** @type {import("dependency-cruiser").IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-circular",
      comment:
        "This import closes a runtime cycle, so one module can read the other's exports before they are set. Move the shared code into a third module that both import.",
      severity: "error",
      from: {},
      to: {
        circular: true,
        // An import type is erased at build time, so a cycle through one does not exist at runtime.
        viaOnly: { dependencyTypesNot: ["type-only"] },
      },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    // Keep type-only imports in the graph and mark them, so viaOnly above can skip them.
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.json" },
  },
};
