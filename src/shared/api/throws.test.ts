// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TimeoutError } from "./errors";
import { getGameThrows } from "./game";
import { createFetchStub } from "@/test/fetchStub";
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

describe("If-Match from the last known state version", () => {
  const ack = {
    success: true,
    gameId: 42,
    stateVersion: "v2",
    scoreboardDelta: { changedPlayers: [], status: "started", currentRound: 1 },
    serverTs: "2026-01-01T00:00:00Z",
  };

  let stub: ReturnType<typeof createFetchStub>;

  beforeEach(() => {
    stub = createFetchStub();
    vi.stubGlobal("fetch", stub.fetch);
    stub.respond("POST", "/api/game/42/throw/delta", { body: ack });
    stub.respond("DELETE", "/api/game/42/throw/delta", { body: ack });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function sentIfMatch(): string | null {
    return new Headers(stub.requests[0]?.init?.headers).get("If-Match");
  }

  it("recordThrow sends the version as a strong entity tag", async () => {
    await recordThrow(42, { playerId: 7, value: 20 }, "v1");

    expect(sentIfMatch()).toBe('"v1"');
  });

  it("undoLastThrow sends the version as a strong entity tag", async () => {
    await undoLastThrow(42, "v1");

    expect(sentIfMatch()).toBe('"v1"');
  });

  it.each([
    ["recordThrow", () => recordThrow(42, { playerId: 7, value: 20 }, null)],
    ["undoLastThrow", () => undoLastThrow(42, null)],
    ["recordThrow without a version", () => recordThrow(42, { playerId: 7, value: 20 })],
    ["undoLastThrow without a version", () => undoLastThrow(42)],
  ])("%s sends no If-Match when no version is known", async (_name, send) => {
    await send();

    expect(sentIfMatch()).toBeNull();
  });

  it.each([
    ["an empty version", ""],
    ["a version with a quote", 'v"1'],
    ["a version with whitespace", "v 1"],
  ])("sends no If-Match for %s", async (_name, version) => {
    await recordThrow(42, { playerId: 7, value: 20 }, version);
    await undoLastThrow(42, version);

    expect(
      stub.requests.map((request) => new Headers(request.init?.headers).get("If-Match")),
    ).toEqual([null, null]);
  });
});
