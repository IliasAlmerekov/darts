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

interface ActiveRecoveryState {
  options: PreloadErrorRecoveryOptions;
  reloadInProgress: boolean;
}

let activeRecovery: ActiveRecoveryState | null = null;
const preloadErrors = new WeakSet<Error>();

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

function attemptPreloadReload(recovery: ActiveRecoveryState): boolean {
  if (recovery.reloadInProgress) {
    return true;
  }

  const storage = resolveStorage(recovery.options.getStorage, recovery.options.logger);

  if (storage === null) {
    return false;
  }

  const lastReload = readLastReloadAt(storage, recovery.options.logger);

  if (!lastReload.ok) {
    return false;
  }

  const now = recovery.options.now ?? (() => Date.now());
  const currentTime = now();

  if (
    lastReload.value !== null &&
    currentTime >= lastReload.value &&
    currentTime - lastReload.value < PRELOAD_ERROR_SUPPRESSION_WINDOW_MS
  ) {
    return false;
  }

  if (!writeReloadAt(storage, currentTime, recovery.options.logger)) {
    return false;
  }

  recovery.reloadInProgress = true;
  recovery.options.reload();

  return true;
}

/**
 * Records Vite stale-chunk preload errors so rendered `lazyRoute` imports can reload once
 * (guarded by a 15-second sessionStorage window) while background route warm-up failures
 * stay silent.
 */
export function registerPreloadErrorRecovery(
  target: PreloadErrorTarget,
  options: PreloadErrorRecoveryOptions,
): void {
  activeRecovery = { options, reloadInProgress: false };

  target.addEventListener("vite:preloadError", (event) => {
    if (event.payload instanceof Error) {
      preloadErrors.add(event.payload);
    }
  });
}

/**
 * Wraps `React.lazy` for route modules so a recorded `vite:preloadError` triggers one
 * guarded page reload while keeping `<Suspense>` on its fallback until the reload completes.
 */
export function lazyRoute<T extends React.ComponentType>(
  importer: () => Promise<{ default: T }>,
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      return await importer();
    } catch (cause) {
      if (
        activeRecovery !== null &&
        cause instanceof Error &&
        preloadErrors.has(cause) &&
        attemptPreloadReload(activeRecovery)
      ) {
        return await new Promise<{ default: T }>(() => {});
      }

      throw cause;
    }
  });
}
