// @vitest-environment jsdom
import type React from "react";
import { Component, Suspense } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createClientLogger } from "@/shared/services/browser/clientLogger";
import { warmUpSelectiveRoutes } from "./routeWarmup";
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

function dispatchPreloadError(target: EventTarget, payload: Error): Event {
  const event = Object.assign(new Event("vite:preloadError", { cancelable: true }), { payload });

  target.dispatchEvent(event);

  return event;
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

function createFailingLazyRoute(
  target: EventTarget,
  payload: Error,
): React.LazyExoticComponent<React.ComponentType> {
  return lazyRoute(async () => {
    dispatchPreloadError(target, payload);

    throw payload;
  });
}

describe("preloadErrorRecovery", () => {
  afterEach(() => {
    cleanup();
  });

  it("AC6/AC7: reloads once, keeps Suspense mounted, and records the timestamp on first rendered route preload error", async () => {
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

    const StaleRoute = createFailingLazyRoute(target, new Error("Stale chunk"));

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
    expect(storage.getItem(PRELOAD_ERROR_RELOAD_STORAGE_KEY)).toBe("1700000000000");
  });

  it("H3: reloads only once when two rendered routes fail with preload errors in the same document", async () => {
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

    const FirstRoute = createFailingLazyRoute(target, new Error("First stale chunk"));
    const SecondRoute = createFailingLazyRoute(target, new Error("Second stale chunk"));

    render(
      <TestErrorBoundary onError={onError}>
        <Suspense fallback={<div>Loading routes...</div>}>
          <FirstRoute />
          <SecondRoute />
        </Suspense>
      </TestErrorBoundary>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(reload).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
    expect(screen.getByText("Loading routes...")).toBeTruthy();
  });

  it("AC6/AC7: suppresses reload and surfaces to ErrorBoundary in a new document within the 15-second window", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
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

    const FirstRoute = createFailingLazyRoute(firstDocument, new Error("First stale chunk"));

    render(
      <TestErrorBoundary>
        <Suspense fallback={<div>Loading first...</div>}>
          <FirstRoute />
        </Suspense>
      </TestErrorBoundary>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    cleanup();

    registerPreloadErrorRecovery(secondDocument, {
      reload,
      getStorage: () => storage,
      logger,
      now: () => currentTime,
    });

    currentTime += 14_999;

    const SecondRoute = createFailingLazyRoute(secondDocument, new Error("Still stale chunk"));

    render(
      <TestErrorBoundary>
        <Suspense fallback={<div>Loading second...</div>}>
          <SecondRoute />
        </Suspense>
      </TestErrorBoundary>,
    );

    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Still stale chunk");
    expect(reload).toHaveBeenCalledTimes(1);
    expect(storage.getItem(PRELOAD_ERROR_RELOAD_STORAGE_KEY)).toBe("1700000000000");
    consoleErrorSpy.mockRestore();
  });

  it("AC6/AC7: triggers a fresh reload after the 15-second window expires", async () => {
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

    const FirstRoute = createFailingLazyRoute(firstDocument, new Error("First stale chunk"));

    render(
      <TestErrorBoundary>
        <Suspense fallback={<div>Loading first...</div>}>
          <FirstRoute />
        </Suspense>
      </TestErrorBoundary>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    cleanup();

    registerPreloadErrorRecovery(secondDocument, {
      reload,
      getStorage: () => storage,
      logger,
      now: () => currentTime,
    });

    currentTime += 15_000;

    const LaterRoute = createFailingLazyRoute(secondDocument, new Error("Later stale chunk"));

    render(
      <TestErrorBoundary>
        <Suspense fallback={<div>Loading later...</div>}>
          <LaterRoute />
        </Suspense>
      </TestErrorBoundary>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(reload).toHaveBeenCalledTimes(2);
    expect(storage.getItem(PRELOAD_ERROR_RELOAD_STORAGE_KEY)).toBe("1700000015000");
  });

  it("ignores speculative warmUpSelectiveRoutes preload failures without reloading, then still reloads a rendered lazyRoute", async () => {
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

    warmUpSelectiveRoutes([
      {
        id: "start",
        load: async () => {
          const warmupError = new Error("Background warmup chunk failed");

          dispatchPreloadError(target, warmupError);

          throw warmupError;
        },
      },
    ]);

    await act(async () => {
      await Promise.resolve();
    });

    expect(reload).not.toHaveBeenCalled();
    expect(storage.getItem(PRELOAD_ERROR_RELOAD_STORAGE_KEY)).toBeNull();

    const RenderedRoute = createFailingLazyRoute(target, new Error("Navigated route chunk failed"));

    render(
      <TestErrorBoundary>
        <Suspense fallback={<div>Loading route...</div>}>
          <RenderedRoute />
        </Suspense>
      </TestErrorBoundary>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(reload).toHaveBeenCalledTimes(1);
    expect(storage.getItem(PRELOAD_ERROR_RELOAD_STORAGE_KEY)).toBe("1700000000000");
  });

  it("does not reload for a non-preload error in lazyRoute and surfaces it to ErrorBoundary", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const target = new EventTarget();
    const reload = vi.fn();
    const logger = createClientLogger({ warn: vi.fn(), error: vi.fn() });
    const storage = createMemoryStorage();

    registerPreloadErrorRecovery(target, {
      reload,
      getStorage: () => storage,
      logger,
    });

    const BrokenRoute = lazyRoute(async () => {
      throw new Error("Module evaluation error");
    });

    render(
      <TestErrorBoundary>
        <Suspense fallback={<div>Loading route...</div>}>
          <BrokenRoute />
        </Suspense>
      </TestErrorBoundary>,
    );

    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "Module evaluation error",
    );
    expect(reload).not.toHaveBeenCalled();
    expect(storage.getItem(PRELOAD_ERROR_RELOAD_STORAGE_KEY)).toBeNull();
    consoleErrorSpy.mockRestore();
  });

  it("AC7: treats a corrupt stored timestamp as missing and reloads", async () => {
    const target = new EventTarget();
    const reload = vi.fn();
    const logger = createClientLogger({ warn: vi.fn(), error: vi.fn() });

    const storage = createMemoryStorage({
      [PRELOAD_ERROR_RELOAD_STORAGE_KEY]: "not-a-timestamp",
    });

    registerPreloadErrorRecovery(target, {
      reload,
      getStorage: () => storage,
      logger,
      now: () => 1_700_000_000_000,
    });

    const StaleRoute = createFailingLazyRoute(target, new Error("Stale chunk"));

    render(
      <TestErrorBoundary>
        <Suspense fallback={<div>Loading route...</div>}>
          <StaleRoute />
        </Suspense>
      </TestErrorBoundary>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(reload).toHaveBeenCalledTimes(1);
    expect(storage.getItem(PRELOAD_ERROR_RELOAD_STORAGE_KEY)).toBe("1700000000000");
  });

  it("AC7: falls through without crashing or logging when sessionStorage is unavailable", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const target = new EventTarget();
    const reload = vi.fn();
    const logger = createClientLogger({ warn: vi.fn(), error: vi.fn() });
    const logError = vi.spyOn(logger, "error");

    registerPreloadErrorRecovery(target, {
      reload,
      getStorage: () => null,
      logger,
    });

    const StaleRoute = createFailingLazyRoute(target, new Error("Stale chunk"));

    render(
      <TestErrorBoundary>
        <Suspense fallback={<div>Loading route...</div>}>
          <StaleRoute />
        </Suspense>
      </TestErrorBoundary>,
    );

    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Stale chunk");
    expect(reload).not.toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
    consoleErrorSpy.mockRestore();
  });

  it("AC7: ignores SecurityError silently when accessing sessionStorage throws", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const target = new EventTarget();
    const reload = vi.fn();
    const logger = createClientLogger({ warn: vi.fn(), error: vi.fn() });
    const logError = vi.spyOn(logger, "error");

    registerPreloadErrorRecovery(target, {
      reload,
      getStorage: () => {
        throw new DOMException("Storage disabled", "SecurityError");
      },
      logger,
    });

    const StaleRoute = createFailingLazyRoute(target, new Error("Stale chunk"));

    render(
      <TestErrorBoundary>
        <Suspense fallback={<div>Loading route...</div>}>
          <StaleRoute />
        </Suspense>
      </TestErrorBoundary>,
    );

    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Stale chunk");
    expect(reload).not.toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
    consoleErrorSpy.mockRestore();
  });

  it("AC7: logs unexpected errors when accessing sessionStorage throws a non-SecurityError", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const target = new EventTarget();
    const reload = vi.fn();
    const logger = createClientLogger({ warn: vi.fn(), error: vi.fn() });
    const logError = vi.spyOn(logger, "error");
    const failure = new Error("Unexpected storage getter failure");

    registerPreloadErrorRecovery(target, {
      reload,
      getStorage: () => {
        throw failure;
      },
      logger,
    });

    const StaleRoute = createFailingLazyRoute(target, new Error("Stale chunk"));

    render(
      <TestErrorBoundary>
        <Suspense fallback={<div>Loading route...</div>}>
          <StaleRoute />
        </Suspense>
      </TestErrorBoundary>,
    );

    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Stale chunk");
    expect(reload).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith("preload.storage-check.failed", {
      error: failure,
    });
    consoleErrorSpy.mockRestore();
  });

  it("AC7: logs and falls through when sessionStorage.getItem throws", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const target = new EventTarget();
    const reload = vi.fn();
    const logger = createClientLogger({ warn: vi.fn(), error: vi.fn() });
    const logError = vi.spyOn(logger, "error");
    const failure = new DOMException("Blocked", "SecurityError");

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

    const StaleRoute = createFailingLazyRoute(target, new Error("Stale chunk"));

    render(
      <TestErrorBoundary>
        <Suspense fallback={<div>Loading route...</div>}>
          <StaleRoute />
        </Suspense>
      </TestErrorBoundary>,
    );

    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Stale chunk");
    expect(reload).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith("preload.storage-read.failed", {
      context: { storageKey: PRELOAD_ERROR_RELOAD_STORAGE_KEY },
      error: failure,
    });
    consoleErrorSpy.mockRestore();
  });

  it("AC7: logs and falls through without reloading when sessionStorage.setItem throws", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const target = new EventTarget();
    const reload = vi.fn();
    const logger = createClientLogger({ warn: vi.fn(), error: vi.fn() });
    const logError = vi.spyOn(logger, "error");
    const failure = new DOMException("Quota exceeded", "QuotaExceededError");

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

    const StaleRoute = createFailingLazyRoute(target, new Error("Stale chunk"));

    render(
      <TestErrorBoundary>
        <Suspense fallback={<div>Loading route...</div>}>
          <StaleRoute />
        </Suspense>
      </TestErrorBoundary>,
    );

    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Stale chunk");
    expect(reload).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith("preload.storage-write.failed", {
      context: { storageKey: PRELOAD_ERROR_RELOAD_STORAGE_KEY },
      error: failure,
    });
    consoleErrorSpy.mockRestore();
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
});
