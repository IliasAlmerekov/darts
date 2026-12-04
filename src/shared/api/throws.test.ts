// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TimeoutError } from "./errors";
import { getGameThrows } from "./game";
import { recordThrow, undoLastThrow } from "./throws";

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

describe("request deadline without a server answer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(stalledFetch));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it.each([
    ["recordThrow", 8000, () => recordThrow(42, { playerId: 7, value: 20 })],
    ["undoLastThrow", 8000, () => undoLastThrow(42)],
    ["getGameThrows", 30_000, () => getGameThrows(42)],
  ])("%s rejects with TimeoutError at %i ms and not before", async (_name, deadline, send) => {
    const request = send();
    const assertion = expect(request).rejects.toBeInstanceOf(TimeoutError);

    expect(await isSettledAfter(request, deadline - 1)).toBe(false);
    expect(await isSettledAfter(request, 1)).toBe(true);

    await assertion;
  });
});
