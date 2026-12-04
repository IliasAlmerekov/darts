import { API_BASE_URL } from "./client";

const CLIENT_LOGS_ENDPOINT = "/client-logs";

// The backend reads the raw body, so a CORS-safelisted content type keeps the beacon free
// of a preflight (backend ADR 0011).
const BODY_CONTENT_TYPE = "text/plain;charset=UTF-8";

/** The browser calls `postClientLog` sends through; tests pass a fake. */
export interface ClientLogTransport {
  /** `navigator.sendBeacon`. A throw counts as a missing beacon. */
  sendBeacon(url: string, body: Blob): boolean;
  fetch(url: string, init: RequestInit): Promise<Response>;
}

const browserTransport: ClientLogTransport = {
  sendBeacon: (url, body) => navigator.sendBeacon(url, body),
  fetch: (url, init) => fetch(url, init),
};

function sendBeacon(transport: ClientLogTransport, url: string, body: string): boolean {
  try {
    return transport.sendBeacon(url, new Blob([body], { type: BODY_CONTENT_TYPE }));
  } catch {
    return false;
  }
}

function sendFetch(transport: ClientLogTransport, url: string, body: string): void {
  try {
    transport
      .fetch(url, {
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": BODY_CONTENT_TYPE },
        body,
      })
      .catch(() => undefined);
  } catch {
    // A synchronous throw is dropped like a rejection.
  }
}

/**
 * Posts one JSON log entry to `POST /api/client-logs`, which always answers 204 (backend
 * ADR 0011). It uses `navigator.sendBeacon`, so the entry still leaves while the page
 * closes, and falls back to a keepalive `fetch` when the beacon is missing or refused.
 * A failure is dropped silently: logging it would feed the log back into itself.
 */
export function postClientLog(
  body: string,
  transport: ClientLogTransport = browserTransport,
): void {
  const url = `${API_BASE_URL}${CLIENT_LOGS_ENDPOINT}`;

  if (sendBeacon(transport, url, body)) {
    return;
  }

  sendFetch(transport, url, body);
}
