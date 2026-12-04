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

/** `context` as the contract types it: a JSON object. */
type ClientLogPayloadContext = Exclude<
  ClientLogValue,
  string | number | boolean | null | undefined | Array<ClientLogValue>
>;

interface ClientLogPayload {
  level: ClientLogLevel;
  event: string;
  occurredAt: string;
  path: string;
  release: string;
  context?: ClientLogPayloadContext;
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

/** Cuts `text` to `maxLength` UTF-16 units without leaving half of a surrogate pair. */
function cutText(text: string, maxLength: number): string {
  const head = text.slice(0, maxLength);

  // A lone high surrogate makes the backend's JSON decoder reject the whole body.
  return /[\uD800-\uDBFF]$/.test(head) ? head.slice(0, -1) : head;
}

function cutError(error: SerializedClientLogError): SerializedClientLogError {
  const cut: SerializedClientLogError = {
    name: cutText(error.name, MAX_LENGTH.errorName),
    message: cutText(error.message, MAX_LENGTH.errorMessage),
  };

  if (error.stack !== undefined) {
    cut.stack = cutText(error.stack, MAX_LENGTH.errorStack);
  }

  return cut;
}

/** Keeps an object `context` and wraps any other value as `{ value }`, so it stays an object. */
function toPayloadContext(context: ClientLogValue): ClientLogPayloadContext {
  if (context instanceof Object && !Array.isArray(context)) {
    return context;
  }

  return { value: context };
}

function buildPayload(
  entry: ClientLogRemoteEntry,
  options: ClientLogRemoteSinkOptions,
): ClientLogPayload {
  const payload: ClientLogPayload = {
    level: entry.level,
    event: cutText(entry.event, MAX_LENGTH.event),
    occurredAt: options.now().toISOString(),
    path: cutText(options.currentPath(), MAX_LENGTH.path),
    release: cutText(options.release, MAX_LENGTH.release),
  };

  if (entry.context !== undefined) {
    payload.context = toPayloadContext(entry.context);
  }

  if (entry.error !== undefined) {
    payload.error = cutError(entry.error);
  }

  return payload;
}

function fitsBackendLimit(body: string): boolean {
  return new TextEncoder().encode(body).length <= MAX_BODY_BYTES;
}

/**
 * The JSON body. Over the backend limit it drops `context`, and if a multibyte stack still
 * keeps it over, the stack as well: the backend drops a larger body without telling.
 */
function serializePayload(payload: ClientLogPayload): string {
  const body = JSON.stringify(payload);

  if (fitsBackendLimit(body)) {
    return body;
  }

  const withoutContext = { ...payload };

  delete withoutContext.context;

  const bodyWithoutContext = JSON.stringify(withoutContext);

  if (fitsBackendLimit(bodyWithoutContext) || withoutContext.error === undefined) {
    return bodyWithoutContext;
  }

  const errorWithoutStack = { ...withoutContext.error };

  delete errorWithoutStack.stack;

  return JSON.stringify({ ...withoutContext, error: errorWithoutStack });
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
function currentRelease(): string {
  const release = import.meta.env.VITE_RELEASE?.trim();

  return release === undefined || release === "" ? "dev" : release;
}

/** The remote sink of the running app, on the browser's own transport, clock and location. */
export function createBrowserClientLogRemoteSink(): ClientLogRemoteSink {
  return createClientLogRemoteSink({
    release: currentRelease(),
    now: () => new Date(),
    currentPath: () => window.location.pathname,
  });
}
