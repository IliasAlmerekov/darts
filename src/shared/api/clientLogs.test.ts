// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { API_BASE_URL } from "./client";
import { postClientLog, type ClientLogTransport } from "./clientLogs";

const CLIENT_LOGS_URL = `${API_BASE_URL}/client-logs`;

// The ClientLogEntryRequest examples of docs/backend-api-contract.json, plus context and error.
const body = JSON.stringify({
  level: "error",
  event: "window.error",
  occurredAt: "2026-12-04T10:15:00.000Z",
  path: "/game/42",
  release: "a1b2c3d",
  context: { gameId: 42 },
  error: { name: "TypeError", message: "boom" },
});

function createFetch(response: () => Promise<Response>) {
  return vi.fn((_url: string, _init: RequestInit): Promise<Response> => response());
}

const answerNoContent = (): Promise<Response> =>
  Promise.resolve(new Response(null, { status: 204 }));

describe("postClientLog", () => {
  it("sends the body as a text/plain beacon to POST /api/client-logs", async () => {
    const beacons: Array<{ url: string; body: Blob }> = [];
    const fetch = createFetch(answerNoContent);

    const transport: ClientLogTransport = {
      sendBeacon: (url, beaconBody) => {
        beacons.push({ url, body: beaconBody });

        return true;
      },
      fetch,
    };

    postClientLog(body, transport);

    expect(beacons).toHaveLength(1);
    expect(beacons[0]?.url).toBe(CLIENT_LOGS_URL);
    expect(beacons[0]?.body.type).toBe("text/plain;charset=utf-8");
    expect(await beacons[0]?.body.text()).toBe(body);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    [
      "throws",
      (): boolean => {
        throw new TypeError("navigator.sendBeacon is not a function");
      },
    ],
    ["returns false", (): boolean => false],
  ])("posts a keepalive fetch when sendBeacon %s", (_label, sendBeacon) => {
    const fetch = createFetch(answerNoContent);

    postClientLog(body, { sendBeacon, fetch });

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(CLIENT_LOGS_URL, {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body,
    });
  });

  it("drops a rejected fetch without throwing", async () => {
    const rejection = Promise.reject(new TypeError("Failed to fetch"));
    const fetch = createFetch(() => rejection);

    expect(() => {
      postClientLog(body, { sendBeacon: () => false, fetch });
    }).not.toThrow();
    await expect(rejection).rejects.toThrow("Failed to fetch");
  });

  it("drops a fetch that throws synchronously", () => {
    const fetch = createFetch(() => {
      throw new TypeError("keepalive quota exceeded");
    });

    expect(() => {
      postClientLog(body, { sendBeacon: () => false, fetch });
    }).not.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
