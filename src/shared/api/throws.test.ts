// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TimeoutError } from "./errors";
import { getGameThrows, recordThrow, undoLastThrow } from "./game";

/** A server that never answers: the request settles only when its signal aborts. */
function stalledFetch(_input: string | URL | Request, init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => {
      reject(new DOMException("The operation was aborted.", "AbortError"));
    });
  });
}

async function isSettledAfter(request: Promise<unknown>, ms: number): Promise<boolean> {
  let isSettled = false;
  request.then(
    () => (isSettled = true),
    () => (isSettled = true),
  );
  await vi.advanceTimersByTimeAsync(ms);

  return isSettled;
}

describe("throw request deadline", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(stalledFetch));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it.each([
    ["recordThrow", () => recordThrow(42, { playerId: 7, value: 20 })],
    ["undoLastThrow", () => undoLastThrow(42)],
  ])("%s rejects with TimeoutError at 8 s and not before", async (_name, send) => {
    const request = send();
    const assertion = expect(request).rejects.toBeInstanceOf(TimeoutError);

    expect(await isSettledAfter(request, 7999)).toBe(false);
    expect(await isSettledAfter(request, 1)).toBe(true);

    await assertion;
  });

  it("leaves other game requests on the 30 s default", async () => {
    const request = getGameThrows(42);
    const assertion = expect(request).rejects.toBeInstanceOf(TimeoutError);

    expect(await isSettledAfter(request, 29_999)).toBe(false);
    expect(await isSettledAfter(request, 1)).toBe(true);

    await assertion;
  });
});
