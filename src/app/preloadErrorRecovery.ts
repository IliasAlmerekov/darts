import type React from "react";
import { lazy } from "react";
import * as v from "valibot";
import type { ClientLogger } from "@/shared/services/browser/clientLogger";

export const PRELOAD_ERROR_RELOAD_STORAGE_KEY = "darts_preload_error_reload_at";
const PRELOAD_ERROR_SUPPRESSION_WINDOW_MS = 15_000;

const storedTimestampSchema = v.pipe(
  v.string(),
  v.trim(),
  v.nonEmpty(),
  v.transform(Number),
  v.number(),
  v.finite(),
);

export interface PreloadErrorStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export interface PreloadErrorRecoveryOptions {
  reload: () => void;
  getStorage: () => PreloadErrorStorage | null;
  logger: ClientLogger;
  now?: () => number;
}

type PreloadErrorTarget = Pick<Window, "addEventListener">;

let reloadInProgress = false;

function isReloadInProgress(): boolean {
  return reloadInProgress;
}

function isSecurityError(cause: unknown): boolean {
  return cause instanceof DOMException && cause.name === "SecurityError";
}

function resolveStorage(
  getStorage: () => PreloadErrorStorage | null,
  logger: ClientLogger,
): PreloadErrorStorage | null {
  try {
    return getStorage();
  } catch (error) {
    if (!isSecurityError(error)) {
      logger.error("preload.storage-check.failed", { error });
    }

    return null;
  }
}

function readLastReloadAt(
  storage: PreloadErrorStorage,
  logger: ClientLogger,
): { ok: true; value: number | null } | { ok: false } {
  try {
    const raw = storage.getItem(PRELOAD_ERROR_RELOAD_STORAGE_KEY);
    const parsed = v.safeParse(storedTimestampSchema, raw);

    return { ok: true, value: parsed.success ? parsed.output : null };
  } catch (error) {
    logger.error("preload.storage-read.failed", {
      context: { storageKey: PRELOAD_ERROR_RELOAD_STORAGE_KEY },
      error,
    });

    return { ok: false };
  }
}

function writeReloadAt(
  storage: PreloadErrorStorage,
  timestamp: number,
  logger: ClientLogger,
): boolean {
  try {
    storage.setItem(PRELOAD_ERROR_RELOAD_STORAGE_KEY, String(timestamp));

    return true;
  } catch (error) {
    logger.error("preload.storage-write.failed", {
      context: { storageKey: PRELOAD_ERROR_RELOAD_STORAGE_KEY },
      error,
    });

    return false;
  }
}

/**
 * Reloads the page once when Vite reports a stale lazy-chunk preload error,
 * guarding against reload loops with a sessionStorage timestamp window.
 */
export function registerPreloadErrorRecovery(
  target: PreloadErrorTarget,
  options: PreloadErrorRecoveryOptions,
): void {
  reloadInProgress = false;
  let localReloadInProgress = false;
  const now = options.now ?? (() => Date.now());

  target.addEventListener("vite:preloadError", (event) => {
    if (localReloadInProgress) {
      event.preventDefault();

      return;
    }

    const storage = resolveStorage(options.getStorage, options.logger);

    if (storage === null) {
      return;
    }

    const lastReload = readLastReloadAt(storage, options.logger);

    if (!lastReload.ok) {
      return;
    }

    const currentTime = now();

    if (
      lastReload.value !== null &&
      currentTime >= lastReload.value &&
      currentTime - lastReload.value < PRELOAD_ERROR_SUPPRESSION_WINDOW_MS
    ) {
      return;
    }

    if (!writeReloadAt(storage, currentTime, options.logger)) {
      return;
    }

    localReloadInProgress = true;
    reloadInProgress = true;
    event.preventDefault();
    options.reload();
  });
}

/**
 * Wraps `React.lazy` for route modules so that when `vite:preloadError` triggers an
 * in-flight reload (causing Vite's preload helper to resolve the import to `undefined`),
 * Suspense stays on its fallback until the reload completes instead of throwing into ErrorBoundary.
 */
export function lazyRoute<T extends React.ComponentType>(
  importer: () => Promise<{ default: T } | undefined>,
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      const loadedModule = await importer();

      if (loadedModule === undefined) {
        throw new Error("Lazy route module resolved to undefined");
      }

      return loadedModule;
    } catch (cause) {
      if (isReloadInProgress()) {
        return await new Promise<{ default: T }>(() => {});
      }

      throw cause;
    }
  });
}
