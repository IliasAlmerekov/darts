import type { ComponentType } from "react";
import { queryClient } from "@/shared/query/queryClient";
import { INITIAL_PLAYER_STATS_PARAMS, statsQueries } from "@/shared/query/statistics.queries";

export interface RouteWarmUpTarget {
  id: "start" | "joined";
  load: () => Promise<{ default: ComponentType }>;
}

interface WarmUpScheduler {
  requestIdleCallback?: (callback: IdleRequestCallback) => number;
  cancelIdleCallback?: (handle: number) => void;
  setTimeout: (handler: () => void, timeout?: number) => number;
  clearTimeout: (handle: number) => void;
}

// Warm up only the most common post-auth landing routes.
export const selectiveRouteWarmUpTargets: ReadonlyArray<RouteWarmUpTarget> = [
  {
    id: "start",
    load: () => import("@/pages/StartPage/StartPage"),
  },
  {
    id: "joined",
    load: () => import("@/pages/JoinedGamePage"),
  },
];

export function warmUpSelectiveRoutes(
  targets: ReadonlyArray<RouteWarmUpTarget> = selectiveRouteWarmUpTargets,
): void {
  targets.forEach((target) => {
    void target.load().catch(() => undefined);
  });
}

function scheduleIdleTask(scheduler: WarmUpScheduler = window, task: () => void): () => void {
  if (scheduler.requestIdleCallback && scheduler.cancelIdleCallback) {
    const idleCallbackId = scheduler.requestIdleCallback(() => {
      task();
    });

    return () => {
      scheduler.cancelIdleCallback?.(idleCallbackId);
    };
  }

  const timeoutId = scheduler.setTimeout(() => {
    task();
  }, 300);

  return () => {
    scheduler.clearTimeout(timeoutId);
  };
}

export function scheduleSelectiveRouteWarmUp(
  scheduler: WarmUpScheduler = window,
  warmUp: () => void = warmUpSelectiveRoutes,
): () => void {
  return scheduleIdleTask(scheduler, warmUp);
}

async function prefetchStatisticsPageData(): Promise<void> {
  await queryClient.query(statsQueries.players(INITIAL_PLAYER_STATS_PARAMS)).catch(() => undefined);
}

export function scheduleStatisticsPrefetch(
  scheduler: WarmUpScheduler = window,
  prefetch: () => Promise<void> | void = prefetchStatisticsPageData,
): () => void {
  return scheduleIdleTask(scheduler, () => {
    void prefetch();
  });
}

function loadGamePage(): Promise<{ default: ComponentType }> {
  return import("@/pages/GamePage");
}

export function warmUpGamePage(
  load: () => Promise<{ default: ComponentType }> = loadGamePage,
): void {
  void load().catch(() => undefined);
}

export function scheduleGamePageWarmUp(
  scheduler: WarmUpScheduler = window,
  warmUp: () => void = warmUpGamePage,
): () => void {
  return scheduleIdleTask(scheduler, warmUp);
}
