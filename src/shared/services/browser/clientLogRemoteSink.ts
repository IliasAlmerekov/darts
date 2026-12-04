import { postClientLog, type ClientLogTransport } from "@/shared/api/clientLogs";
import type {
  ClientLogLevel,
  ClientLogValue,
  SerializedClientLogError,
} from "@/shared/services/browser/clientLogger";

/** A log entry after the logger parsed and redacted it. */
interface ClientLogRemoteEntry {
  level: ClientLogLevel;
  event: string;
  context?: ClientLogValue;
  error?: SerializedClientLogError;
}

export type ClientLogRemoteSink = (entry: ClientLogRemoteEntry) => void;

interface ClientLogRemoteSinkOptions {
  release: string;
  /** Leave it out to send with the browser's own beacon and fetch. */
  transport?: ClientLogTransport;
  now: () => Date;
  currentPath: () => string;
}

interface ClientLogPayload {
  level: ClientLogLevel;
  event: string;
  occurredAt: string;
  path: string;
  release: string;
  context?: ClientLogValue;
  error?: SerializedClientLogError;
}

// Limits of POST /api/client-logs: the backend drops a larger body and cuts longer fields.
const MAX_BODY_BYTES = 16_384;

const MAX_LENGTH = {
  event: 200,
  path: 500,
  release: 100,
  errorName: 200,
  errorMessage: 2000,
  errorStack: 8000,
} as const;

const RATE_LIMIT_ENTRIES = 10;

const RATE_LIMIT_WINDOW_MS = 60_000;

interface RateLimitWindow {
  startedAt: number;
  sentKeys: Set<string>;
}

/** Admits 10 entries per minute and each `event` + `error.message` once per minute. */
function createRateLimiter(now: () => Date): (entry: ClientLogRemoteEntry) => boolean {
  let window: RateLimitWindow | null = null;

  return (entry): boolean => {
    const time = now().getTime();

    if (window === null || time - window.startedAt >= RATE_LIMIT_WINDOW_MS) {
      window = { startedAt: time, sentKeys: new Set() };
    }

    const key = JSON.stringify([entry.event, entry.error?.message]);

    if (window.sentKeys.size >= RATE_LIMIT_ENTRIES || window.sentKeys.has(key)) {
      return false;
    }

    window.sentKeys.add(key);

    return true;
  };
}

function cutError(error: SerializedClientLogError): SerializedClientLogError {
  const cut: SerializedClientLogError = {
    name: error.name.slice(0, MAX_LENGTH.errorName),
    message: error.message.slice(0, MAX_LENGTH.errorMessage),
  };

  if (error.stack !== undefined) {
    cut.stack = error.stack.slice(0, MAX_LENGTH.errorStack);
  }

  return cut;
}

function buildPayload(
  entry: ClientLogRemoteEntry,
  options: ClientLogRemoteSinkOptions,
): ClientLogPayload {
  const payload: ClientLogPayload = {
    level: entry.level,
    event: entry.event.slice(0, MAX_LENGTH.event),
    occurredAt: options.now().toISOString(),
    path: options.currentPath().slice(0, MAX_LENGTH.path),
    release: options.release.slice(0, MAX_LENGTH.release),
  };

  if (entry.context !== undefined) {
    payload.context = entry.context;
  }

  if (entry.error !== undefined) {
    payload.error = cutError(entry.error);
  }

  return payload;
}

/** The JSON body, without `context` when the whole entry would exceed the backend limit. */
function serializePayload(payload: ClientLogPayload): string {
  const body = JSON.stringify(payload);

  if (new TextEncoder().encode(body).length <= MAX_BODY_BYTES) {
    return body;
  }

  const withoutContext = { ...payload };

  delete withoutContext.context;

  return JSON.stringify(withoutContext);
}

/**
 * Sends warn and error entries to the backend, one entry per request, at most 10 a minute,
 * cut to the backend's field and body limits.
 */
export function createClientLogRemoteSink(
  options: ClientLogRemoteSinkOptions,
): ClientLogRemoteSink {
  const admit = createRateLimiter(options.now);

  return (entry): void => {
    if (!admit(entry)) {
      return;
    }

    const body = serializePayload(buildPayload(entry, options));

    postClientLog(body, options.transport);
  };
}

/** The build's release: the short commit SHA, or `dev` for a build without one. */
function buildRelease(): string {
  const release = import.meta.env.VITE_RELEASE?.trim();

  return release === undefined || release === "" ? "dev" : release;
}

/** The remote sink of the running app, on the browser's own transport, clock and location. */
export function createBrowserClientLogRemoteSink(): ClientLogRemoteSink {
  return createClientLogRemoteSink({
    release: buildRelease(),
    now: () => new Date(),
    currentPath: () => window.location.pathname,
  });
}
