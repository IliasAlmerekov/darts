import type { JsonValue } from "./types";

export class ApiError extends Error {
  status: number;
  data?: unknown;
  url?: string | undefined;
  originalError?: unknown;
  /** Seconds from the `Retry-After` header of a 429; undefined when absent or unparseable. */
  retryAfterSeconds?: number | undefined;

  constructor(
    message: string,
    options: {
      status: number;
      data?: unknown;
      url?: string | undefined;
      originalError?: unknown;
      retryAfterSeconds?: number | undefined;
    },
  ) {
    super(message);
    this.name = "ApiError";
    this.status = options.status;
    this.data = options.data;
    this.url = options.url;
    this.originalError = options.originalError;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export class UnauthorizedError extends ApiError {
  constructor(message = "Unauthorized", data?: JsonValue, url?: string) {
    super(message, { status: 401, data, url });
    this.name = "UnauthorizedError";
  }
}

export class ForbiddenError extends ApiError {
  constructor(message = "Access denied", data?: JsonValue, url?: string) {
    super(message, { status: 403, data, url });
    this.name = "ForbiddenError";
  }
}

export class NetworkError extends ApiError {
  constructor(message = "Network request failed", cause?: unknown) {
    super(message, { status: 0, originalError: cause });
    this.name = "NetworkError";
  }
}

export class TimeoutError extends ApiError {
  constructor(message = "Request timed out", url?: string) {
    super(message, { status: 0, url });
    this.name = "TimeoutError";
  }
}
