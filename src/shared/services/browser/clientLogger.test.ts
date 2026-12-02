// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { REDACTED_VALUE, createClientLogger, serializeClientLogError } from "./clientLogger";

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
