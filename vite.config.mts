/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type HtmlTagDescriptor, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import path from "node:path";
import { fileURLToPath } from "node:url";

const configDir = path.dirname(fileURLToPath(import.meta.url));
const REGULAR_FONT_PATTERN = /(^|\/)CircularXXWeb-Regular-[^/]+\.woff2$/;

function preloadRegularFontPlugin(): Plugin {
  return {
    name: "preload-regular-font",
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx): Array<HtmlTagDescriptor> {
        if (ctx.bundle === undefined) {
          return [];
        }

        const fontAsset = Object.values(ctx.bundle).find(
          (entry) => entry.type === "asset" && REGULAR_FONT_PATTERN.test(entry.fileName),
        );

        if (fontAsset === undefined) {
          return [];
        }

        return [
          {
            tag: "link",
            attrs: {
              rel: "preload",
              href: `/${fontAsset.fileName}`,
              as: "font",
              type: "font/woff2",
              crossorigin: true,
            },
            injectTo: "head",
          },
        ];
      },
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const apiTarget = env.VITE_API_TARGET || "http://localhost:8001";

  return {
    plugins: [
      react(),
      preloadRegularFontPlugin(),
      VitePWA({
        strategies: "injectManifest",
        srcDir: "src/app",
        filename: "sw.ts",
        registerType: "autoUpdate",
        injectRegister: false,
        includeManifestIcons: false,
        devOptions: {
          enabled: false,
        },
        manifest: {
          name: "Dart App",
          short_name: "Dart App",
          description: "An app where you can keep track of your dart games",
          start_url: "/",
          scope: "/",
          display: "standalone",
          theme_color: "#0000db",
          background_color: "#ffffff",
          icons: [
            {
              src: "/pwa-192x192.png",
              sizes: "192x192",
              type: "image/png",
              purpose: "any",
            },
            {
              src: "/pwa-512x512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "any",
            },
            {
              src: "/pwa-maskable-512x512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "maskable",
            },
          ],
        },
        injectManifest: {
          globPatterns: ["**/*.{js,css,html,ico,png,svg,webp,woff,woff2,mp3}"],
        },
      }),
    ],
    resolve: {
      alias: {
        "@/app": path.resolve(configDir, "./src/app"),
        "@/assets": path.resolve(configDir, "./src/assets"),
        "@/pages": path.resolve(configDir, "./src/pages"),
        "@/shared": path.resolve(configDir, "./src/shared"),
        "@/lib": path.resolve(configDir, "./src/shared/lib"),
        "@/types": path.resolve(configDir, "./src/shared/types"),
        "@": path.resolve(configDir, "./src"),
      },
    },
    server: {
      proxy: {
        "/api": {
          target: apiTarget,
          changeOrigin: true,
          configure: (proxy) => {
            proxy.on("proxyReq", (proxyReq) => {
              proxyReq.setHeader("origin", apiTarget);
            });
          },
        },
      },
    },
    test: {
      environment: "jsdom",
      globals: true,
      unstubGlobals: true,
      restoreMocks: true,
      include: ["src/**/*.test.{ts,tsx}"],
      setupFiles: ["src/test/failOnConsole.ts"],
      // Unit tests expect the default `/api` base, so a VITE_API_BASE_URL
      // from the shell or a .env file must not reach them.
      env: { VITE_API_BASE_URL: "" },
      coverage: {
        provider: "v8",
        reporter: ["text", "lcov", "html"],
        reportsDirectory: "coverage",
        include: ["src/**/*.{ts,tsx}"],
        exclude: ["src/**/*.test.{ts,tsx}", "src/**/*.d.ts", "src/main.tsx", "src/vite-env.d.ts"],
        // Just below the coverage of main (95/97/87/95 on 2026-12-03), so new code without
        // tests fails the run. Raise them as coverage grows; do not lower them.
        thresholds: {
          lines: 93,
          functions: 95,
          branches: 85,
          statements: 93,
        },
      },
    },
  };
});
