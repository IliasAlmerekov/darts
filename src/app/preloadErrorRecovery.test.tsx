// @vitest-environment jsdom
import type React from "react";
import { Component, Suspense } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createClientLogger } from "@/shared/services/browser/clientLogger";
import {
  PRELOAD_ERROR_RELOAD_STORAGE_KEY,
  lazyRoute,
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

interface TestErrorBoundaryProps {
  children: React.ReactNode;
  onError?: (error: Error) => void;
}

interface TestErrorBoundaryState {
  error: Error | null;
}

class TestErrorBoundary extends Component<TestErrorBoundaryProps, TestErrorBoundaryState> {
  override state: TestErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): TestErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error): void {
    this.props.onError?.(error);
  }

  override render(): React.ReactNode {
    if (this.state.error !== null) {
      return <div role="alert">{this.state.error.message}</div>;
    }

    return this.props.children;
  }
}

describe("registerPreloadErrorRecovery", () => {
  afterEach(() => {
    cleanup();
  });

  it("AC6/AC7: reloads once, prevents default, and records the timestamp on first vite:preloadError", () => {
    const target = new EventTarget();
    const reload = vi.fn();
    const logger = createClientLogger({ warn: vi.fn(), error: vi.fn() });
    const storage = createMemoryStorage();
    const event = createPreloadErrorEvent();

    registerPreloadErrorRecovery(target, {
      reload,
      getStorage: () => storage,
      logger,
      now: () => 1_700_000_000_000,
    });

    target.dispatchEvent(event);

    expect(reload).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
    expect(storage.getItem(PRELOAD_ERROR_RELOAD_STORAGE_KEY)).toBe("1700000000000");
  });

  it("H3: prevents default without reloading a second time for a concurrent vite:preloadError in the same document", () => {
    const target = new EventTarget();
    const reload = vi.fn();
    const logger = createClientLogger({ warn: vi.fn(), error: vi.fn() });
    const storage = createMemoryStorage();

    registerPreloadErrorRecovery(target, {
      reload,
      getStorage: () => storage,
      logger,
      now: () => 1_700_000_000_000,
    });

    const firstEvent = createPreloadErrorEvent();
    const secondEvent = createPreloadErrorEvent();

    target.dispatchEvent(firstEvent);
    target.dispatchEvent(secondEvent);

    expect(reload).toHaveBeenCalledTimes(1);
    expect(firstEvent.defaultPrevented).toBe(true);
    expect(secondEvent.defaultPrevented).toBe(true);
  });

  it("AC6/AC7: suppresses reload and lets the error propagate in a new document within the 15-second window", () => {
    const firstDocument = new EventTarget();
    const secondDocument = new EventTarget();
    const reload = vi.fn();
    const logger = createClientLogger({ warn: vi.fn(), error: vi.fn() });
    let currentTime = 1_700_000_000_000;
    const storage = createMemoryStorage();

    registerPreloadErrorRecovery(firstDocument, {
      reload,
      getStorage: () => storage,
      logger,
      now: () => currentTime,
    });

    firstDocument.dispatchEvent(createPreloadErrorEvent());

    // Simulate the reloaded document registering a fresh listener with the same sessionStorage.
    registerPreloadErrorRecovery(secondDocument, {
      reload,
      getStorage: () => storage,
      logger,
      now: () => currentTime,
    });

    currentTime += 14_999;
    const secondEvent = createPreloadErrorEvent();

    secondDocument.dispatchEvent(secondEvent);

    expect(reload).toHaveBeenCalledTimes(1);
    expect(secondEvent.defaultPrevented).toBe(false);
    expect(storage.getItem(PRELOAD_ERROR_RELOAD_STORAGE_KEY)).toBe("1700000000000");
  });

  it("AC6/AC7: triggers a fresh reload after the 15-second window expires", () => {
    const firstDocument = new EventTarget();
    const secondDocument = new EventTarget();
    const reload = vi.fn();
    const logger = createClientLogger({ warn: vi.fn(), error: vi.fn() });
    let currentTime = 1_700_000_000_000;
    const storage = createMemoryStorage();

    registerPreloadErrorRecovery(firstDocument, {
      reload,
      getStorage: () => storage,
      logger,
      now: () => currentTime,
    });

    firstDocument.dispatchEvent(createPreloadErrorEvent());

    registerPreloadErrorRecovery(secondDocument, {
      reload,
      getStorage: () => storage,
      logger,
      now: () => currentTime,
    });

    currentTime += 15_000;
    const laterEvent = createPreloadErrorEvent();

    secondDocument.dispatchEvent(laterEvent);

    expect(reload).toHaveBeenCalledTimes(2);
    expect(laterEvent.defaultPrevented).toBe(true);
    expect(storage.getItem(PRELOAD_ERROR_RELOAD_STORAGE_KEY)).toBe("1700000015000");
  });

  it("AC7: treats a corrupt stored timestamp as missing and reloads", () => {
    const target = new EventTarget();
    const reload = vi.fn();
    const logger = createClientLogger({ warn: vi.fn(), error: vi.fn() });

    const storage = createMemoryStorage({
      [PRELOAD_ERROR_RELOAD_STORAGE_KEY]: "not-a-timestamp",
    });

    const event = createPreloadErrorEvent();

    registerPreloadErrorRecovery(target, {
      reload,
      getStorage: () => storage,
      logger,
      now: () => 1_700_000_000_000,
    });

    target.dispatchEvent(event);

    expect(reload).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
    expect(storage.getItem(PRELOAD_ERROR_RELOAD_STORAGE_KEY)).toBe("1700000000000");
  });

  it("AC7: falls through without crashing or logging when sessionStorage is unavailable", () => {
    const target = new EventTarget();
    const reload = vi.fn();
    const logger = createClientLogger({ warn: vi.fn(), error: vi.fn() });
    const logError = vi.spyOn(logger, "error");
    const event = createPreloadErrorEvent();

    registerPreloadErrorRecovery(target, {
      reload,
      getStorage: () => null,
      logger,
    });

    expect(() => target.dispatchEvent(event)).not.toThrow();
    expect(reload).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
    expect(logError).not.toHaveBeenCalled();
  });

  it("AC7: ignores SecurityError silently when accessing sessionStorage throws", () => {
    const target = new EventTarget();
    const reload = vi.fn();
    const logger = createClientLogger({ warn: vi.fn(), error: vi.fn() });
    const logError = vi.spyOn(logger, "error");
    const event = createPreloadErrorEvent();

    registerPreloadErrorRecovery(target, {
      reload,
      getStorage: () => {
        throw new DOMException("Storage disabled", "SecurityError");
      },
      logger,
    });

    expect(() => target.dispatchEvent(event)).not.toThrow();
    expect(reload).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
    expect(logError).not.toHaveBeenCalled();
  });

  it("AC7: logs unexpected errors when accessing sessionStorage throws a non-SecurityError", () => {
    const target = new EventTarget();
    const reload = vi.fn();
    const logger = createClientLogger({ warn: vi.fn(), error: vi.fn() });
    const logError = vi.spyOn(logger, "error");
    const failure = new Error("Unexpected storage getter failure");
    const event = createPreloadErrorEvent();

    registerPreloadErrorRecovery(target, {
      reload,
      getStorage: () => {
        throw failure;
      },
      logger,
    });

    expect(() => target.dispatchEvent(event)).not.toThrow();
    expect(reload).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
    expect(logError).toHaveBeenCalledWith("preload_error_recovery_storage_check_failed", {
      error: failure,
    });
  });

  it("AC7: logs and falls through when sessionStorage.getItem throws", () => {
    const target = new EventTarget();
    const reload = vi.fn();
    const logger = createClientLogger({ warn: vi.fn(), error: vi.fn() });
    const logError = vi.spyOn(logger, "error");
    const failure = new DOMException("Blocked", "SecurityError");
    const event = createPreloadErrorEvent();

    registerPreloadErrorRecovery(target, {
      reload,
      getStorage: () => ({
        getItem: () => {
          throw failure;
        },
        setItem: vi.fn(),
      }),
      logger,
    });

    expect(() => target.dispatchEvent(event)).not.toThrow();
    expect(reload).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
    expect(logError).toHaveBeenCalledWith("preload_error_recovery_read_failed", {
      context: { storageKey: PRELOAD_ERROR_RELOAD_STORAGE_KEY },
      error: failure,
    });
  });

  it("AC7: logs and falls through without reloading when sessionStorage.setItem throws", () => {
    const target = new EventTarget();
    const reload = vi.fn();
    const logger = createClientLogger({ warn: vi.fn(), error: vi.fn() });
    const logError = vi.spyOn(logger, "error");
    const failure = new DOMException("Quota exceeded", "QuotaExceededError");
    const event = createPreloadErrorEvent();

    registerPreloadErrorRecovery(target, {
      reload,
      getStorage: () => ({
        getItem: () => null,
        setItem: () => {
          throw failure;
        },
      }),
      logger,
    });

    expect(() => target.dispatchEvent(event)).not.toThrow();
    expect(reload).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
    expect(logError).toHaveBeenCalledWith("preload_error_recovery_write_failed", {
      context: { storageKey: PRELOAD_ERROR_RELOAD_STORAGE_KEY },
      error: failure,
    });
  });
});

describe("lazyRoute", () => {
  afterEach(() => {
    cleanup();
  });

  it("H4: keeps Suspense fallback mounted when importer resolves to undefined during an in-flight reload", async () => {
    const target = new EventTarget();
    const reload = vi.fn();
    const onError = vi.fn();
    const logger = createClientLogger({ warn: vi.fn(), error: vi.fn() });
    const storage = createMemoryStorage();

    registerPreloadErrorRecovery(target, {
      reload,
      getStorage: () => storage,
      logger,
      now: () => 1_700_000_000_000,
    });

    const StaleRoute = lazyRoute(async () => {
      target.dispatchEvent(createPreloadErrorEvent());

      return undefined;
    });

    render(
      <TestErrorBoundary onError={onError}>
        <Suspense fallback={<div>Loading route...</div>}>
          <StaleRoute />
        </Suspense>
      </TestErrorBoundary>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(reload).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
    expect(screen.getByText("Loading route...")).toBeTruthy();
  });

  it("H4: keeps Suspense fallback mounted when importer rejects during an in-flight reload", async () => {
    const target = new EventTarget();
    const reload = vi.fn();
    const onError = vi.fn();
    const logger = createClientLogger({ warn: vi.fn(), error: vi.fn() });
    const storage = createMemoryStorage();

    registerPreloadErrorRecovery(target, {
      reload,
      getStorage: () => storage,
      logger,
      now: () => 1_700_000_000_000,
    });

    const FailingRoute = lazyRoute(async () => {
      target.dispatchEvent(createPreloadErrorEvent());

      throw new Error("Chunk fetch failed");
    });

    render(
      <TestErrorBoundary onError={onError}>
        <Suspense fallback={<div>Loading route...</div>}>
          <FailingRoute />
        </Suspense>
      </TestErrorBoundary>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(reload).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
    expect(screen.getByText("Loading route...")).toBeTruthy();
  });

  it("renders normally when the lazy module resolves", async () => {
    const LoadedRoute = lazyRoute(async () => ({
      default: function LoadedPage(): React.JSX.Element {
        return <div>Loaded page</div>;
      },
    }));

    render(
      <TestErrorBoundary>
        <Suspense fallback={<div>Loading route...</div>}>
          <LoadedRoute />
        </Suspense>
      </TestErrorBoundary>,
    );

    expect(await screen.findByText("Loaded page")).toBeTruthy();
  });

  it("surfaces errors to the error boundary when no reload is in progress", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const target = new EventTarget();
    const logger = createClientLogger({ warn: vi.fn(), error: vi.fn() });

    registerPreloadErrorRecovery(target, {
      reload: vi.fn(),
      getStorage: () => null,
      logger,
    });

    const BrokenRoute = lazyRoute(async () => {
      throw new Error("Missing chunk");
    });

    render(
      <TestErrorBoundary>
        <Suspense fallback={<div>Loading route...</div>}>
          <BrokenRoute />
        </Suspense>
      </TestErrorBoundary>,
    );

    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Missing chunk");
    consoleErrorSpy.mockRestore();
  });
});
