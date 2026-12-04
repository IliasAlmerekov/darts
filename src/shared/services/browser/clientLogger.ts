import * as v from "valibot";
import {
  createBrowserClientLogRemoteSink,
  type ClientLogRemoteSink,
} from "@/shared/services/browser/clientLogRemoteSink";

const SENSITIVE_KEY_PATTERN =
  /authorization|cookie|csrf|invitationlink|password|secret|session|token/i;

export type ClientLogLevel = "warn" | "error";

type ClientLogSink = Pick<Console, ClientLogLevel>;

export interface ClientLogDetails {
  /** Event data. The logger parses it and redacts sensitive keys before it writes the entry. */
  context?: unknown;
  /** The caught error or rejection reason. */
  error?: unknown;
}

export interface ClientLogger {
  warn(event: string, details?: ClientLogDetails): void;
  error(event: string, details?: ClientLogDetails): void;
}

export interface SerializedClientLogError {
  name: string;
  message: string;
  stack?: string;
}

/** A logged value after parsing: JSON-like data with errors serialized and secrets redacted. */
export type ClientLogValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | SerializedClientLogError
  | Array<ClientLogValue>
  | { [key: string]: ClientLogValue };

interface ClientLogEntry {
  context?: ClientLogValue;
  error?: SerializedClientLogError;
}

export const REDACTED_VALUE = "[REDACTED]";

const CIRCULAR_VALUE = "[Circular]";

function safeStringify(cause: unknown): string {
  try {
    return String(cause);
  } catch {
    return Object.prototype.toString.call(cause);
  }
}

const nonNullObjectSchema = v.union([v.instance(Object), v.record(v.string(), v.unknown())]);

const leafSchema: v.GenericSchema<unknown, ClientLogValue> = v.union([
  v.string(),
  v.number(),
  v.boolean(),
  v.null(),
  v.undefined(),
  // Symbols, bigints and functions are written as their string form.
  v.pipe(
    v.unknown(),
    v.transform((input) => safeStringify(input)),
  ),
]);

// Each parse gets its own schema, so the set of visited objects starts empty.
function createClientLogValueSchema(): v.GenericSchema<unknown, ClientLogValue> {
  const visited = new WeakSet();

  const valueSchema: v.GenericSchema<unknown, ClientLogValue> = v.lazy((input) => {
    if (!v.is(nonNullObjectSchema, input)) {
      return leafSchema;
    }

    if (visited.has(input)) {
      return v.pipe(
        v.unknown(),
        v.transform(() => CIRCULAR_VALUE),
      );
    }

    visited.add(input);

    return nodeSchema;
  });

  const nodeSchema: v.GenericSchema<unknown, ClientLogValue> = v.union([
    v.pipe(
      v.instance(Error),
      v.transform((error) => serializeClientLogError(error)),
    ),
    v.array(valueSchema),
    v.pipe(
      v.record(v.string(), v.unknown()),
      v.transform((record) =>
        Object.fromEntries(
          Object.entries(record).map(([key, nested]): [string, ClientLogValue] => [
            key,
            SENSITIVE_KEY_PATTERN.test(key) ? REDACTED_VALUE : v.parse(valueSchema, nested),
          ]),
        ),
      ),
    ),
    leafSchema,
  ]);

  return valueSchema;
}

export function serializeClientLogError(cause: unknown): SerializedClientLogError {
  if (!(cause instanceof Error)) {
    return { name: "NonError", message: safeStringify(cause) };
  }

  const serialized: SerializedClientLogError = { name: cause.name, message: cause.message };

  if (cause.stack) {
    serialized.stack = cause.stack;
  }

  return serialized;
}

function emitClientLog(
  sinks: ClientLogSinks,
  level: ClientLogLevel,
  event: string,
  details?: ClientLogDetails,
): void {
  const { consoleSink, remoteSink } = sinks;
  const entry: ClientLogEntry = {};

  if (details?.context !== undefined) {
    entry.context = v.parse(createClientLogValueSchema(), details.context);
  }

  if (details?.error !== undefined) {
    entry.error = serializeClientLogError(details.error);
  }

  if (Object.keys(entry).length === 0) {
    consoleSink[level](`[client:${level}] ${event}`);
  } else {
    consoleSink[level](`[client:${level}] ${event}`, entry);
  }

  try {
    remoteSink?.({ level, event, ...entry });
  } catch {
    // The console has the entry already; a failing remote sink must not log, or it loops.
  }
}

interface ClientLogSinks {
  consoleSink: ClientLogSink;
  remoteSink: ClientLogRemoteSink | undefined;
}

/**
 * Writes each entry to `sink` and, when given, also hands it to `remoteSink`. The remote
 * sink gets the parsed and redacted entry, never the raw details.
 */
export function createClientLogger(
  sink: ClientLogSink = console,
  remoteSink?: ClientLogRemoteSink,
): ClientLogger {
  const sinks: ClientLogSinks = { consoleSink: sink, remoteSink };

  return {
    warn: (event: string, details?: ClientLogDetails): void => {
      emitClientLog(sinks, "warn", event, details);
    },
    error: (event: string, details?: ClientLogDetails): void => {
      emitClientLog(sinks, "error", event, details);
    },
  };
}

// Production builds also send warn and error entries to the backend; dev and tests keep
// the console only.
export const clientLogger = createClientLogger(
  console,
  import.meta.env.PROD ? createBrowserClientLogRemoteSink() : undefined,
);
