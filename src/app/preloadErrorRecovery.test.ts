// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
  PRELOAD_ERROR_RELOAD_STORAGE_KEY,
  registerPreloadErrorRecovery,
  type PreloadErrorStorage,
} from "./preloadErrorRecovery";

function createMemoryStorage(initial?: Record<string, string>): PreloadErrorStorage {
  const store = new Map<string, string>(Object.entries(initial ?? {}));

  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

function createPreloadErrorEvent(): Event {
  return new Event("vite:preloadError", { cancelable: true });
}

describe("registerPreloadErrorRecovery", () => {
  it("AC6/AC7: reloads once, prevents default, and records the timestamp on first vite:preloadError", () => {
    const target = new EventTarget();
    const reload = vi.fn();
    const storage = createMemoryStorage();
    const event = createPreloadErrorEvent();

    registerPreloadErrorRecovery(target, {
      reload,
      getStorage: () => storage,
      now: () => 1_700_000_000_000,
    });

    target.dispatchEvent(event);

    expect(reload).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
    expect(storage.getItem(PRELOAD_ERROR_RELOAD_STORAGE_KEY)).toBe("1700000000000");
  });

  it("AC6/AC7: suppresses reload and lets the error propagate within the 15-second window", () => {
    const target = new EventTarget();
    const reload = vi.fn();
    let currentTime = 1_700_000_000_000;
    const storage = createMemoryStorage();

    registerPreloadErrorRecovery(target, {
      reload,
      getStorage: () => storage,
      now: () => currentTime,
    });

    target.dispatchEvent(createPreloadErrorEvent());

    currentTime += 14_999;
    const secondEvent = createPreloadErrorEvent();

    target.dispatchEvent(secondEvent);

    expect(reload).toHaveBeenCalledTimes(1);
    expect(secondEvent.defaultPrevented).toBe(false);
    expect(storage.getItem(PRELOAD_ERROR_RELOAD_STORAGE_KEY)).toBe("1700000000000");
  });

  it("AC6/AC7: triggers a fresh reload after the 15-second window expires", () => {
    const target = new EventTarget();
    const reload = vi.fn();
    let currentTime = 1_700_000_000_000;
    const storage = createMemoryStorage();

    registerPreloadErrorRecovery(target, {
      reload,
      getStorage: () => storage,
      now: () => currentTime,
    });

    target.dispatchEvent(createPreloadErrorEvent());

    currentTime += 15_000;
    const laterEvent = createPreloadErrorEvent();

    target.dispatchEvent(laterEvent);

    expect(reload).toHaveBeenCalledTimes(2);
    expect(laterEvent.defaultPrevented).toBe(true);
    expect(storage.getItem(PRELOAD_ERROR_RELOAD_STORAGE_KEY)).toBe("1700000015000");
  });

  it("AC7: treats a corrupt stored timestamp as missing and reloads", () => {
    const target = new EventTarget();
    const reload = vi.fn();

    const storage = createMemoryStorage({
      [PRELOAD_ERROR_RELOAD_STORAGE_KEY]: "not-a-timestamp",
    });

    const event = createPreloadErrorEvent();

    registerPreloadErrorRecovery(target, {
      reload,
      getStorage: () => storage,
      now: () => 1_700_000_000_000,
    });

    target.dispatchEvent(event);

    expect(reload).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
    expect(storage.getItem(PRELOAD_ERROR_RELOAD_STORAGE_KEY)).toBe("1700000000000");
  });

  it("AC7: falls through without crashing when sessionStorage is unavailable", () => {
    const target = new EventTarget();
    const reload = vi.fn();
    const event = createPreloadErrorEvent();

    registerPreloadErrorRecovery(target, {
      reload,
      getStorage: () => null,
    });

    expect(() => target.dispatchEvent(event)).not.toThrow();
    expect(reload).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it("AC7: falls through without crashing when accessing sessionStorage throws", () => {
    const target = new EventTarget();
    const reload = vi.fn();
    const event = createPreloadErrorEvent();

    registerPreloadErrorRecovery(target, {
      reload,
      getStorage: () => {
        throw new DOMException("Storage disabled", "SecurityError");
      },
    });

    expect(() => target.dispatchEvent(event)).not.toThrow();
    expect(reload).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it("AC7: falls through without crashing when sessionStorage.getItem throws", () => {
    const target = new EventTarget();
    const reload = vi.fn();
    const event = createPreloadErrorEvent();

    registerPreloadErrorRecovery(target, {
      reload,
      getStorage: () => ({
        getItem: () => {
          throw new DOMException("Blocked", "SecurityError");
        },
        setItem: vi.fn(),
      }),
    });

    expect(() => target.dispatchEvent(event)).not.toThrow();
    expect(reload).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it("AC7: falls through without reloading when sessionStorage.setItem throws", () => {
    const target = new EventTarget();
    const reload = vi.fn();
    const event = createPreloadErrorEvent();

    registerPreloadErrorRecovery(target, {
      reload,
      getStorage: () => ({
        getItem: () => null,
        setItem: () => {
          throw new DOMException("Quota exceeded", "QuotaExceededError");
        },
      }),
    });

    expect(() => target.dispatchEvent(event)).not.toThrow();
    expect(reload).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });
});
