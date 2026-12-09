// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { WorkboxPlugin } from "workbox-core";
import { Route } from "workbox-routing";
import { API_NAVIGATION_DENYLIST, setupServiceWorker } from "./swHandlers";

describe("API_NAVIGATION_DENYLIST", () => {
  it("H1/AC4: matches /api, /api/, /api/games, and /api?foo=bar", () => {
    expect(API_NAVIGATION_DENYLIST.test("/api")).toBe(true);
    expect(API_NAVIGATION_DENYLIST.test("/api/")).toBe(true);
    expect(API_NAVIGATION_DENYLIST.test("/api/games")).toBe(true);
    expect(API_NAVIGATION_DENYLIST.test("/api?foo=bar")).toBe(true);
  });

  it("H1/AC4: does not match non-API client routes like /api-docs or /games", () => {
    expect(API_NAVIGATION_DENYLIST.test("/api-docs")).toBe(false);
    expect(API_NAVIGATION_DENYLIST.test("/games")).toBe(false);
    expect(API_NAVIGATION_DENYLIST.test("/start")).toBe(false);
  });
});

describe("setupServiceWorker", () => {
  it("H2/AC4/AC5: registers RangeRequestsPlugin before precacheAndRoute and configures auto-update and denylist", () => {
    const callOrder: Array<string> = [];
    const rangePlugin: WorkboxPlugin = {};

    const fakeRoute = new Route(
      () => true,
      async () => new Response(),
    );

    const manifest = [{ url: "index.html", revision: "rev-1" }];

    const skipWaiting = vi.fn(async () => {
      callOrder.push("skipWaiting");
    });

    const clientsClaim = vi.fn(() => {
      callOrder.push("clientsClaim");
    });

    const addPlugins = vi.fn(() => {
      callOrder.push("addPlugins");
    });

    const createRangeRequestsPlugin = vi.fn(() => rangePlugin);

    const precacheAndRoute = vi.fn(() => {
      callOrder.push("precacheAndRoute");
    });

    const cleanupOutdatedCaches = vi.fn(() => {
      callOrder.push("cleanupOutdatedCaches");
    });

    const createNavigationRoute = vi.fn(() => fakeRoute);

    const registerRoute = vi.fn(() => {
      callOrder.push("registerRoute");
    });

    setupServiceWorker({
      skipWaiting,
      clientsClaim,
      addPlugins,
      createRangeRequestsPlugin,
      precacheAndRoute,
      cleanupOutdatedCaches,
      createNavigationRoute,
      registerRoute,
      manifest,
    });

    expect(callOrder).toEqual([
      "skipWaiting",
      "clientsClaim",
      "addPlugins",
      "precacheAndRoute",
      "cleanupOutdatedCaches",
      "registerRoute",
    ]);

    expect(addPlugins).toHaveBeenCalledWith([rangePlugin]);
    expect(precacheAndRoute).toHaveBeenCalledWith(manifest);
    expect(createNavigationRoute).toHaveBeenCalledWith("/index.html", [API_NAVIGATION_DENYLIST]);
    expect(registerRoute).toHaveBeenCalledWith(fakeRoute);
  });
});
