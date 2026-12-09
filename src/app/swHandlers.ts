import type { PrecacheEntry } from "workbox-precaching";
import type { WorkboxPlugin } from "workbox-core";
import type { Route } from "workbox-routing";

/**
 * Excludes `/api`, `/api/...`, and `/api?...` from SPA navigation fallback while
 * allowing client routes like `/api-docs` or `/games`.
 */
export const API_NAVIGATION_DENYLIST = /^\/api(?:[/?]|$)/;

export interface ServiceWorkerRuntime<TRoute = Route> {
  skipWaiting: () => Promise<void>;
  clientsClaim: () => void;
  addPlugins: (plugins: Array<WorkboxPlugin>) => void;
  createRangeRequestsPlugin: () => WorkboxPlugin;
  precacheAndRoute: (entries: Array<PrecacheEntry | string>) => void;
  cleanupOutdatedCaches: () => void;
  createNavigationRoute: (fallbackUrl: string, denylist: Array<RegExp>) => TRoute;
  registerRoute: (route: TRoute) => void;
  manifest: Array<PrecacheEntry | string>;
}

/**
 * Configures auto-updating Workbox precaching with HTTP Range request support
 * (for Safari/iPadOS audio playback) and SPA navigation fallback excluding `/api`.
 */
export function setupServiceWorker<TRoute = Route>(runtime: ServiceWorkerRuntime<TRoute>): void {
  void runtime.skipWaiting();
  runtime.clientsClaim();
  runtime.addPlugins([runtime.createRangeRequestsPlugin()]);
  runtime.precacheAndRoute(runtime.manifest);
  runtime.cleanupOutdatedCaches();
  runtime.registerRoute(runtime.createNavigationRoute("/index.html", [API_NAVIGATION_DENYLIST]));
}
