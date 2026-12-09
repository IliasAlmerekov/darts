import { clientsClaim, type WorkboxPlugin } from "workbox-core";
import {
  addPlugins,
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
  type PrecacheEntry,
} from "workbox-precaching";
import { RangeRequestsPlugin } from "workbox-range-requests";
import { NavigationRoute, registerRoute } from "workbox-routing";
import { setupServiceWorker } from "./swHandlers";

declare const self: {
  skipWaiting: () => Promise<void>;
  __WB_MANIFEST: Array<PrecacheEntry | string>;
};

function createRangeRequestsPlugin(): WorkboxPlugin {
  const plugin = new RangeRequestsPlugin();

  return plugin.cachedResponseWillBeUsed !== undefined
    ? { cachedResponseWillBeUsed: plugin.cachedResponseWillBeUsed }
    : {};
}

setupServiceWorker({
  skipWaiting: () => self.skipWaiting(),
  clientsClaim,
  addPlugins,
  createRangeRequestsPlugin,
  precacheAndRoute,
  cleanupOutdatedCaches,
  createNavigationRoute: (fallbackUrl, denylist) =>
    new NavigationRoute(createHandlerBoundToURL(fallbackUrl), { denylist }),
  registerRoute,
  manifest: self.__WB_MANIFEST,
});
