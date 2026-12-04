// @vitest-environment node
import type { ClientLogTransport } from "@/shared/api/clientLogs";
import { describe, expect, it, vi } from "vitest";
import { createClientLogRemoteSink } from "./clientLogRemoteSink";

const CLIENT_LOGS_URL = "/api/client-logs";

function createFakeTransport() {
  const beacons: Array<{ url: string; body: Blob }> = [];

  const sendBeacon = vi.fn((url: string, body: Blob): boolean => {
    beacons.push({ url, body });

    return true;
  });

  const fetch = vi.fn((_url: string, _init: RequestInit): Promise<Response> =>
    Promise.resolve(new Response(null, { status: 204 })),
  );

  return { beacons, transport: { sendBeacon, fetch } };
}

function createSink(transport: ClientLogTransport) {
  let now = new Date("2026-12-04T10:15:00.000Z");

  const sink = createClientLogRemoteSink({
    release: "a1b2c3d",
    transport,
    now: () => now,
    currentPath: () => "/game/42",
  });

  return {
    sink,
    advance: (ms: number): void => {
      now = new Date(now.getTime() + ms);
    },
  };
}

describe("client log remote sink", () => {
  it("sends one entry as a text/plain beacon with the backend payload", async () => {
    const { beacons, transport } = createFakeTransport();
    const { sink } = createSink(transport);

    sink({
      level: "error",
      event: "game.undo.failed",
      context: { gameId: 42 },
      error: { name: "TypeError", message: "boom", stack: "TypeError: boom" },
    });

    expect(beacons).toHaveLength(1);
    expect(beacons[0]?.url).toBe(CLIENT_LOGS_URL);
    expect(beacons[0]?.body.type).toBe("text/plain;charset=utf-8");
    expect(JSON.parse(await (beacons[0]?.body.text() ?? ""))).toEqual({
      level: "error",
      event: "game.undo.failed",
      occurredAt: "2026-12-04T10:15:00.000Z",
      path: "/game/42",
      release: "a1b2c3d",
      context: { gameId: 42 },
      error: { name: "TypeError", message: "boom", stack: "TypeError: boom" },
    });
    expect(transport.fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["a string", "seat 3", { value: "seat 3" }],
    ["a list", [1, 2], { value: [1, 2] }],
    ["null", null, { value: null }],
  ])(
    "sends a context that is %s inside an object, as the contract types it",
    async (_label, context, expected) => {
      const { beacons, transport } = createFakeTransport();
      const { sink } = createSink(transport);

      sink({ level: "warn", event: "room.seat.taken", context });

      expect(JSON.parse(await (beacons[0]?.body.text() ?? ""))).toMatchObject({
        context: expected,
      });
    },
  );

  it.each([
    [
      "is missing",
      (): boolean => {
        throw new TypeError("navigator.sendBeacon is not a function");
      },
    ],
    ["returns false", (): boolean => false],
  ])("falls back to a keepalive fetch when sendBeacon %s", (_label, sendBeacon) => {
    const fetch = vi.fn((_url: string, _init: RequestInit): Promise<Response> =>
      Promise.resolve(new Response(null, { status: 204 })),
    );

    const { sink } = createSink({ sendBeacon, fetch });

    sink({ level: "warn", event: "room.restore.access_denied" });

    expect(fetch).toHaveBeenCalledTimes(1);

    const [url, init] = fetch.mock.calls[0] ?? [];

    expect(url).toBe(CLIENT_LOGS_URL);
    expect(init).toMatchObject({
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
    });
    expect(JSON.parse(String(init?.body))).toEqual({
      level: "warn",
      event: "room.restore.access_denied",
      occurredAt: "2026-12-04T10:15:00.000Z",
      path: "/game/42",
      release: "a1b2c3d",
    });
  });

  it("swallows a rejected fallback fetch", async () => {
    const rejection = Promise.reject(new TypeError("Failed to fetch"));
    const fetch = vi.fn((_url: string, _init: RequestInit): Promise<Response> => rejection);
    const { sink } = createSink({ sendBeacon: () => false, fetch });

    expect(() => {
      sink({ level: "error", event: "window.error" });
    }).not.toThrow();
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("sends at most 10 entries per minute", () => {
    const { beacons, transport } = createFakeTransport();
    const { sink, advance } = createSink(transport);

    for (let index = 1; index <= 11; index += 1) {
      sink({ level: "error", event: `event.${String(index)}` });
      advance(1000);
    }

    expect(beacons).toHaveLength(10);
  });

  it("sends a repeated event and error message once inside the window", () => {
    const { beacons, transport } = createFakeTransport();
    const { sink, advance } = createSink(transport);
    const error = { name: "TypeError", message: "boom" };

    sink({ level: "error", event: "window.error", error });
    advance(30_000);
    sink({ level: "error", event: "window.error", error });
    sink({ level: "error", event: "window.error", error: { name: "TypeError", message: "other" } });

    expect(beacons).toHaveLength(2);
  });

  it("sends entries again once the minute is over", () => {
    const { beacons, transport } = createFakeTransport();
    const { sink, advance } = createSink(transport);
    const error = { name: "TypeError", message: "boom" };

    for (let index = 1; index <= 10; index += 1) {
      sink({ level: "error", event: `event.${String(index)}`, error });
    }

    sink({ level: "error", event: "event.11", error });
    advance(60_000);
    sink({ level: "error", event: "event.1", error });
    sink({ level: "error", event: "event.11", error });

    expect(beacons).toHaveLength(12);
  });

  it("cuts an oversized entry to a body under 16 KB and keeps level, event and occurredAt", async () => {
    const { beacons, transport } = createFakeTransport();
    const { sink } = createSink(transport);

    sink({
      level: "error",
      event: "root.render.failed",
      context: { componentStack: "x".repeat(20_000) },
      error: { name: "TypeError", message: "boom", stack: "s".repeat(20_000) },
    });

    const body = beacons[0]?.body;

    expect(body?.size).toBeLessThan(16 * 1024);

    const payload: unknown = JSON.parse(await (body?.text() ?? ""));

    expect(payload).toEqual({
      level: "error",
      event: "root.render.failed",
      occurredAt: "2026-12-04T10:15:00.000Z",
      path: "/game/42",
      release: "a1b2c3d",
      error: { name: "TypeError", message: "boom", stack: "s".repeat(8000) },
    });
  });

  it("cuts each field to its backend limit and keeps a context that fits", async () => {
    const { beacons, transport } = createFakeTransport();

    const sink = createClientLogRemoteSink({
      release: "r".repeat(150),
      transport,
      now: () => new Date("2026-12-04T10:15:00.000Z"),
      currentPath: () => "/p".repeat(400),
    });

    sink({
      level: "warn",
      event: "e".repeat(300),
      context: { note: "kept" },
      error: { name: "n".repeat(300), message: "m".repeat(3000) },
    });

    expect(JSON.parse(await (beacons[0]?.body.text() ?? ""))).toEqual({
      level: "warn",
      event: "e".repeat(200),
      occurredAt: "2026-12-04T10:15:00.000Z",
      path: "/p".repeat(250),
      release: "r".repeat(100),
      context: { note: "kept" },
      error: { name: "n".repeat(200), message: "m".repeat(2000) },
    });
  });

  it("never cuts a field inside a surrogate pair", async () => {
    const { beacons, transport } = createFakeTransport();
    const { sink } = createSink(transport);

    sink({ level: "warn", event: `${"e".repeat(199)}😀` });

    const body = await (beacons[0]?.body.text() ?? "");

    expect(body).not.toMatch(/\\ud83d/i);
    expect(JSON.parse(body)).toMatchObject({ event: "e".repeat(199) });
  });

  it("drops the stack too when a multibyte stack alone exceeds 16 KB", async () => {
    const { beacons, transport } = createFakeTransport();
    const { sink } = createSink(transport);

    sink({
      level: "error",
      event: "window.error",
      context: { note: "x" },
      error: { name: "Error", message: "boom", stack: "€".repeat(20_000) },
    });

    const body = beacons[0]?.body;

    expect(body?.size).toBeLessThanOrEqual(16 * 1024);
    expect(JSON.parse(await (body?.text() ?? ""))).toEqual({
      level: "error",
      event: "window.error",
      occurredAt: "2026-12-04T10:15:00.000Z",
      path: "/game/42",
      release: "a1b2c3d",
      error: { name: "Error", message: "boom" },
    });
  });
});
