// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClientLogger } from "@/shared/services/browser/clientLogger";
import { registerGlobalErrorHandlers } from "./globalErrorHandlers";

function createRejectionEvent(reason: Error | string): Event {
  return Object.assign(new Event("unhandledrejection"), { reason, promise: Promise.resolve() });
}

describe("registerGlobalErrorHandlers", () => {
  const logger = createClientLogger({ warn: vi.fn(), error: vi.fn() });
  let target: EventTarget;

  beforeEach(() => {
    target = new EventTarget();
    registerGlobalErrorHandlers(target, logger);
  });

  it("logs a thrown runtime error with its location", () => {
    const logError = vi.spyOn(logger, "error");
    const error = new TypeError("boom");

    target.dispatchEvent(
      new ErrorEvent("error", {
        error,
        message: "Uncaught TypeError: boom",
        filename: "https://darts.test/assets/index.js",
        lineno: 12,
        colno: 34,
      }),
    );

    expect(logError).toHaveBeenCalledWith("window.error", {
      context: { filename: "https://darts.test/assets/index.js", lineno: 12, colno: 34 },
      error,
    });
  });

  it("logs a runtime error that carries only a message", () => {
    const logError = vi.spyOn(logger, "error");

    target.dispatchEvent(new ErrorEvent("error", { message: "Uncaught boom" }));

    expect(logError).toHaveBeenCalledWith("window.error", { error: "Uncaught boom" });
  });

  it("logs an unhandled rejection with its reason", () => {
    const logError = vi.spyOn(logger, "error");
    const reason = new Error("rejected");

    target.dispatchEvent(createRejectionEvent(reason));

    expect(logError).toHaveBeenCalledWith("window.unhandledrejection", { error: reason });
  });

  it("serializes a rejection reason that is not an Error as NonError", () => {
    const consoleSink = { warn: vi.fn(), error: vi.fn() };
    const eventTarget = new EventTarget();

    registerGlobalErrorHandlers(eventTarget, createClientLogger(consoleSink));
    eventTarget.dispatchEvent(createRejectionEvent("plain reason"));

    expect(consoleSink.error).toHaveBeenCalledWith("[client:error] window.unhandledrejection", {
      error: { name: "NonError", message: "plain reason" },
    });
  });

  it("ignores a resource load error", () => {
    const logError = vi.spyOn(logger, "error");

    target.dispatchEvent(new Event("error"));

    expect(logError).not.toHaveBeenCalled();
  });

  it("ignores the opaque cross-origin script error", () => {
    const logError = vi.spyOn(logger, "error");

    target.dispatchEvent(new ErrorEvent("error", { message: "Script error." }));

    expect(logError).not.toHaveBeenCalled();
  });
});
