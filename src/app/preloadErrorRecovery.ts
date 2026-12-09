import type React from "react";
import { lazy } from "react";
import type { ClientLogger } from "@/shared/services/browser/clientLogger";

export const PRELOAD_ERROR_RELOAD_STORAGE_KEY = "darts_preload_error_reload_at";
const PRELOAD_ERROR_SUPPRESSION_WINDOW_MS = 15_000;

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
      logger.error("preload_error_recovery_storage_check_failed", { error });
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

    if (raw === null || raw.trim() === "") {
      return { ok: true, value: null };
    }

    const parsed = Number(raw);

    return { ok: true, value: Number.isFinite(parsed) ? parsed : null };
  } catch (error) {
    logger.error("preload_error_recovery_read_failed", {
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
    logger.error("preload_error_recovery_write_failed", {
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
        if (isReloadInProgress()) {
          return await new Promise<{ default: T }>(() => {});
        }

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
