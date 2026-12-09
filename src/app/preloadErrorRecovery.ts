export const PRELOAD_ERROR_RELOAD_STORAGE_KEY = "darts_preload_error_reload_at";
const PRELOAD_ERROR_SUPPRESSION_WINDOW_MS = 15_000;

export interface PreloadErrorStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export interface PreloadErrorRecoveryOptions {
  reload: () => void;
  getStorage: () => PreloadErrorStorage | null;
  now?: () => number;
  windowMs?: number;
}

type PreloadErrorTarget = Pick<Window, "addEventListener">;

function resolveStorage(getStorage: () => PreloadErrorStorage | null): PreloadErrorStorage | null {
  try {
    return getStorage();
  } catch {
    return null;
  }
}

function readLastReloadAt(
  storage: PreloadErrorStorage,
): { ok: true; value: number | null } | { ok: false } {
  try {
    const raw = storage.getItem(PRELOAD_ERROR_RELOAD_STORAGE_KEY);

    if (raw === null || raw.trim() === "") {
      return { ok: true, value: null };
    }

    const parsed = Number(raw);

    return { ok: true, value: Number.isFinite(parsed) ? parsed : null };
  } catch {
    return { ok: false };
  }
}

function writeReloadAt(storage: PreloadErrorStorage, timestamp: number): boolean {
  try {
    storage.setItem(PRELOAD_ERROR_RELOAD_STORAGE_KEY, String(timestamp));

    return true;
  } catch {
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
  const now = options.now ?? (() => Date.now());
  const windowMs = options.windowMs ?? PRELOAD_ERROR_SUPPRESSION_WINDOW_MS;

  target.addEventListener("vite:preloadError", (event) => {
    const storage = resolveStorage(options.getStorage);

    if (storage === null) {
      return;
    }

    const lastReload = readLastReloadAt(storage);

    if (!lastReload.ok) {
      return;
    }

    const currentTime = now();

    if (
      lastReload.value !== null &&
      currentTime >= lastReload.value &&
      currentTime - lastReload.value < windowMs
    ) {
      return;
    }

    if (!writeReloadAt(storage, currentTime)) {
      return;
    }

    event.preventDefault();
    options.reload();
  });
}
