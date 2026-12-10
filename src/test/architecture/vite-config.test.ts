// @vitest-environment node
import { describe, expect, it } from "vitest";
import path from "node:path";
import {
  loadConfigFromFile,
  type IndexHtmlTransformContext,
  type Plugin,
  type PluginOption,
} from "vite";

function collectPlugins(options: ReadonlyArray<PluginOption> | undefined): Array<Plugin> {
  if (options === undefined) {
    return [];
  }

  const collected: Array<Plugin> = [];

  for (const option of options) {
    if (Array.isArray(option)) {
      collected.push(...collectPlugins(option));
    } else if (option !== null && option !== undefined && option !== false && "name" in option) {
      collected.push(option);
    }
  }

  return collected;
}

describe("Vite config", () => {
  it("loads with the native config loader", async () => {
    const result = await loadConfigFromFile(
      { command: "build", mode: "production" },
      undefined,
      process.cwd(),
      "error",
      undefined,
      "native",
    );

    expect(result?.path).toBe(path.join(process.cwd(), "vite.config.mts"));
    expect(result?.config.resolve?.alias).toMatchObject({
      "@": path.join(process.cwd(), "src"),
    });
  });

  it("AC4: preloads only the hashed regular CircularXX woff2 font in built HTML", async () => {
    const result = await loadConfigFromFile(
      { command: "build", mode: "production" },
      undefined,
      process.cwd(),
      "error",
      undefined,
      "native",
    );

    const plugin = collectPlugins(result?.config.plugins).find(
      (entry) => entry.name === "preload-regular-font",
    );

    expect(plugin).toBeDefined();

    const transform = plugin?.transformIndexHtml;

    const handler =
      transform !== undefined && "handler" in transform ? transform.handler : undefined;

    expect(handler).toBeTypeOf("function");

    type BundleAsset = NonNullable<IndexHtmlTransformContext["bundle"]>[string];

    const makeAsset = (fileName: string): BundleAsset => {
      const partial: Partial<BundleAsset> = { type: "asset", fileName };

      // SAFETY: preloadRegularFontPlugin only reads `type` and `fileName` on bundle assets.
      return partial as BundleAsset;
    };

    const buildContext: IndexHtmlTransformContext = {
      path: "/index.html",
      filename: "index.html",
      bundle: {
        "assets/CircularXXWeb-Regular-Abc123.woff2": makeAsset(
          "assets/CircularXXWeb-Regular-Abc123.woff2",
        ),
        "assets/CircularXXWeb-Bold-Def456.woff2": makeAsset(
          "assets/CircularXXWeb-Bold-Def456.woff2",
        ),
      },
    };

    // SAFETY: preloadRegularFontPlugin does not read `this` in transformIndexHtml.
    const pluginContext = {} as ThisParameterType<NonNullable<typeof handler>>;

    const tags = handler?.call(pluginContext, "<html><head></head></html>", buildContext);

    expect(tags).toEqual([
      {
        tag: "link",
        attrs: {
          rel: "preload",
          href: "/assets/CircularXXWeb-Regular-Abc123.woff2",
          as: "font",
          type: "font/woff2",
          crossorigin: true,
        },
        injectTo: "head",
      },
    ]);

    const devContext: IndexHtmlTransformContext = {
      path: "/index.html",
      filename: "index.html",
    };

    expect(handler?.call(pluginContext, "<html><head></head></html>", devContext)).toEqual([]);
  });
});
