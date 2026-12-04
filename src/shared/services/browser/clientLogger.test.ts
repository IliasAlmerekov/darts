// @vitest-environment node
import type { ClientLogTransport } from "@/shared/api/clientLogs";
import { describe, expect, it, vi } from "vitest";
import {
  REDACTED_VALUE,
  clientLogger,
  createClientLogger,
  serializeClientLogError,
} from "./clientLogger";
import { createClientLogRemoteSink } from "./clientLogRemoteSink";

describe("client log context", () => {
  it("redacts sensitive keys recursively without mutating the original payload", () => {
    const warn = vi.fn();
    const logger = createClientLogger({ warn, error: vi.fn() });

    const payload = {
      invitationLink: "https://example.com/invite/42?token=secret",
      nested: {
        password: "top-secret",
        items: [
          {
            csrfToken: "csrf-token",
            safe: "ok",
          },
        ],
      },
    };

    logger.warn("payload", { context: payload });

    expect(warn).toHaveBeenCalledWith("[client:warn] payload", {
      context: {
        invitationLink: REDACTED_VALUE,
        nested: {
          password: REDACTED_VALUE,
          items: [
            {
              csrfToken: REDACTED_VALUE,
              safe: "ok",
            },
          ],
        },
      },
    });
    expect(payload.invitationLink).toBe("https://example.com/invite/42?token=secret");
    expect(payload.nested.password).toBe("top-secret");
  });

  it("writes a circular reference as a marker instead of recursing", () => {
    const warn = vi.fn();
    const logger = createClientLogger({ warn, error: vi.fn() });

    interface LinkedNode {
      name: string;
      self?: LinkedNode;
    }

    const node: LinkedNode = { name: "node" };
    node.self = node;

    logger.warn("circular", { context: node });

    expect(warn).toHaveBeenCalledWith("[client:warn] circular", {
      context: { name: "node", self: "[Circular]" },
    });
  });

  it("redacts and logs null-prototype objects without throwing", () => {
    const warn = vi.fn();
    const logger = createClientLogger({ warn, error: vi.fn() });

    const context: unknown = Object.assign(Object.create(null), {
      token: "x",
      a: 1,
    });

    logger.warn("null-proto", { context });

    expect(warn).toHaveBeenCalledWith("[client:warn] null-proto", {
      context: { token: REDACTED_VALUE, a: 1 },
    });
  });

  it("falls back safely when String(value) throws", () => {
    const warn = vi.fn();
    const logger = createClientLogger({ warn, error: vi.fn() });

    const unstringifiable = {
      [Symbol.toPrimitive]() {
        throw new TypeError("cannot stringify");
      },
    };

    expect(serializeClientLogError(unstringifiable)).toEqual({
      name: "NonError",
      message: "[object Object]",
    });

    const fnWithThrowingToString = Object.assign(() => undefined, {
      toString() {
        throw new TypeError("cannot stringify");
      },
    });

    logger.warn("throwing-to-string", { context: fnWithThrowingToString });

    expect(warn).toHaveBeenCalledWith("[client:warn] throwing-to-string", {
      context: "[object Function]",
    });
  });
});

describe("serializeClientLogError", () => {
  it("returns a stable error shape for unknown error values", () => {
    expect(serializeClientLogError(new Error("boom"))).toEqual(
      expect.objectContaining({
        name: "Error",
        message: "boom",
      }),
    );
    expect(serializeClientLogError("boom")).toEqual({
      name: "NonError",
      message: "boom",
    });
  });
});

describe("createClientLogger", () => {
  it("emits structured warn and error console entries with redacted payloads", () => {
    const warn = vi.fn();
    const error = vi.fn();
    const logger = createClientLogger({ warn, error });

    logger.warn("room_stream_invalid_payload", {
      context: {
        raw: "not-json",
        type: "throw",
        invitationLink: "https://example.com/invite/7",
      },
    });
    logger.error("game-session.persist-invitation.failed", {
      context: {
        invitation: {
          gameId: 7,
          invitationLink: "https://example.com/invite/7",
        },
      },
      error: new Error("quota exceeded"),
    });

    expect(warn).toHaveBeenCalledWith("[client:warn] room_stream_invalid_payload", {
      context: {
        raw: "not-json",
        type: "throw",
        invitationLink: REDACTED_VALUE,
      },
    });
    expect(error).toHaveBeenCalledWith("[client:error] game-session.persist-invitation.failed", {
      context: {
        invitation: {
          gameId: 7,
          invitationLink: REDACTED_VALUE,
        },
      },
      error: expect.objectContaining({
        name: "Error",
        message: "quota exceeded",
      }),
    });
  });
});

describe("createClientLogger with a remote sink", () => {
  function createFakeTransport() {
    const bodies: Array<Blob> = [];

    return {
      bodies,
      transport: {
        sendBeacon: vi.fn((_url: string, body: Blob): boolean => {
          bodies.push(body);

          return true;
        }),
        fetch: vi.fn((_url: string, _init: RequestInit): Promise<Response> =>
          Promise.resolve(new Response(null, { status: 204 })),
        ),
      },
    };
  }

  function createRemoteSink(transport: ClientLogTransport) {
    return createClientLogRemoteSink({
      release: "a1b2c3d",
      transport,
      now: () => new Date("2026-12-04T10:15:00.000Z"),
      currentPath: () => "/start",
    });
  }

  it("sends a warn and an error entry once each, with the redacted context", async () => {
    const consoleSink = { warn: vi.fn(), error: vi.fn() };
    const { bodies, transport } = createFakeTransport();
    const logger = createClientLogger(consoleSink, createRemoteSink(transport));

    logger.warn("room.restore.access_denied", { context: { roomId: 7, sessionId: "abc" } });
    logger.error("game.undo.failed", { error: new TypeError("boom") });

    expect(bodies).toHaveLength(2);

    const warnEntry: unknown = JSON.parse(await (bodies[0]?.text() ?? ""));
    const errorEntry: unknown = JSON.parse(await (bodies[1]?.text() ?? ""));

    expect(warnEntry).toEqual({
      level: "warn",
      event: "room.restore.access_denied",
      occurredAt: "2026-12-04T10:15:00.000Z",
      path: "/start",
      release: "a1b2c3d",
      context: { roomId: 7, sessionId: REDACTED_VALUE },
    });
    expect(errorEntry).toEqual({
      level: "error",
      event: "game.undo.failed",
      occurredAt: "2026-12-04T10:15:00.000Z",
      path: "/start",
      release: "a1b2c3d",
      error: { name: "TypeError", message: "boom", stack: expect.any(String) },
    });
    expect(consoleSink.warn).toHaveBeenCalledWith("[client:warn] room.restore.access_denied", {
      context: { roomId: 7, sessionId: REDACTED_VALUE },
    });
    expect(consoleSink.error).toHaveBeenCalledTimes(1);
  });

  it("logs nothing new when the fallback fetch rejects", async () => {
    const consoleSink = { warn: vi.fn(), error: vi.fn() };

    const transport = {
      sendBeacon: (): boolean => false,
      fetch: vi.fn((_url: string, _init: RequestInit): Promise<Response> =>
        Promise.reject(new TypeError("Failed to fetch")),
      ),
    };

    const logger = createClientLogger(consoleSink, createRemoteSink(transport));

    logger.error("window.error", { error: new Error("boom") });
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });

    expect(transport.fetch).toHaveBeenCalledTimes(1);
    expect(consoleSink.error).toHaveBeenCalledTimes(1);
    expect(consoleSink.warn).not.toHaveBeenCalled();
  });

  it("keeps writing entries over the rate limit to the console", () => {
    const consoleSink = { warn: vi.fn(), error: vi.fn() };
    const { bodies, transport } = createFakeTransport();
    const logger = createClientLogger(consoleSink, createRemoteSink(transport));

    for (let index = 1; index <= 11; index += 1) {
      logger.error(`event.${String(index)}`);
    }

    expect(bodies).toHaveLength(10);
    expect(consoleSink.error).toHaveBeenCalledTimes(11);
  });

  it("sends no request from the app logger outside a production build", () => {
    const sendBeacon = vi.fn(() => true);
    const fetch = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    vi.stubGlobal("navigator", { sendBeacon });
    vi.stubGlobal("fetch", fetch);

    clientLogger.error("window.error", { error: new Error("boom") });

    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(sendBeacon).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("still writes the console line when the remote sink throws", () => {
    const consoleSink = { warn: vi.fn(), error: vi.fn() };

    const logger = createClientLogger(consoleSink, () => {
      throw new Error("sink failed");
    });

    expect(() => {
      logger.error("window.error");
    }).not.toThrow();
    expect(consoleSink.error).toHaveBeenCalledWith("[client:error] window.error");
    expect(consoleSink.warn).not.toHaveBeenCalled();
  });
});
