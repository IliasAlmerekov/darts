import * as v from "valibot";
import { ApiError, ForbiddenError, NetworkError, TimeoutError, UnauthorizedError } from "./errors";
import type { ApiRequestConfig, JsonValue, QueryParams, RequestBody } from "./types";

const DEFAULT_TIMEOUT_MS = 30_000;

// A private symbol, so a caller that aborts its own signal with "timeout" is not
// mistaken for the client's deadline.
const TIMEOUT_REASON = Symbol("apiClient timeout");

const ENV_API_BASE_URL = import.meta.env.VITE_API_BASE_URL;

type AuthRedirectHandler = () => void;

interface ApiResponse<T> {
  data: T;
  response: Response;
}

type ResponseSchema = v.GenericSchema;

type ValidatedApiRequestConfig<TSchema extends ResponseSchema> = ApiRequestConfig & {
  validate: TSchema;
};

let onUnauthorized: AuthRedirectHandler | null = null;

function resolveApiBaseUrl(): string {
  if (!ENV_API_BASE_URL) {
    return "/api";
  }

  const normalizedBaseUrl = ENV_API_BASE_URL.trim().replace(/\/+$/, "");

  return normalizedBaseUrl.endsWith("/api") ? normalizedBaseUrl : `${normalizedBaseUrl}/api`;
}

/** `/api`, or `VITE_API_BASE_URL` with `/api` appended when it lacks it. */
export const API_BASE_URL = resolveApiBaseUrl();

export class ApiValidationError extends Error {
  constructor(public readonly raw: JsonValue) {
    super("API response failed validation");
  }
}

/**
 * Parses a response body with its schema and throws `ApiValidationError` with the raw body
 * when it does not match.
 */
export function parseResponse<TSchema extends ResponseSchema>(
  schema: TSchema,
  data: JsonValue,
): v.InferOutput<TSchema> {
  const result = v.safeParse(schema, data);

  if (!result.success) {
    throw new ApiValidationError(data);
  }

  return result.output;
}

export function setUnauthorizedHandler(handler: AuthRedirectHandler): void {
  if (onUnauthorized !== null) {
    throw new Error("Unauthorized handler is already registered");
  }

  onUnauthorized = handler;
}

export function clearUnauthorizedHandler(): void {
  onUnauthorized = null;
}

function triggerUnauthorizedHandler(): void {
  onUnauthorized?.();
}

function buildUrl(endpoint: string, query?: QueryParams): string {
  const path = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  const url = new URL(`${API_BASE_URL}${path}`, window.location.origin);

  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== null && value !== undefined) {
        url.searchParams.set(key, String(value));
      }
    }
  }

  return url.toString();
}

function isRawBody(body: RequestBody): body is string | FormData | Blob {
  return v.is(v.string(), body) || body instanceof FormData || body instanceof Blob;
}

function isJsonBody(body: RequestBody | undefined): boolean {
  return body !== null && body !== undefined && !isRawBody(body);
}

const errorFieldSchema = v.object({ error: v.pipe(v.string(), v.nonEmpty()) });
const messageFieldSchema = v.object({ message: v.pipe(v.string(), v.nonEmpty()) });

function getErrorMessage(data: JsonValue, fallback: string): string {
  if (v.is(errorFieldSchema, data)) {
    return data.error;
  }

  if (v.is(messageFieldSchema, data)) {
    return data.message;
  }

  return fallback;
}

// Response.json() is typed `any`, but it returns what JSON.parse returns: always a JsonValue.
function readJson(response: Response): Promise<JsonValue> {
  return response.json().then((json: JsonValue) => json);
}

async function parseResponseData(response: Response): Promise<JsonValue> {
  if (response.status === 204 || response.status === 205 || response.status === 304) {
    return null;
  }

  return response.headers.get("content-type")?.includes("application/json")
    ? await readJson(response).catch(() => null)
    : await response.text().catch(() => null);
}

// parseResponseData maps any read failure to null, so an abort while the body is
// still streaming would look like a malformed body. Racing the signal keeps the
// abort reason, and also settles a stalled body that never reacts to the abort.
function readResponseData(response: Response, signal: AbortSignal): Promise<JsonValue> {
  const abortRejection = new Promise<never>((_resolve, reject) => {
    // The abort reason passes through as is: request() tells its own timeout by TIMEOUT_REASON.
    if (signal.aborted) {
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- see above
      reject(signal.reason);

      return;
    }

    signal.addEventListener(
      "abort",
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- see above
      () => reject(signal.reason),
      { once: true },
    );
  });

  return Promise.race([parseResponseData(response), abortRejection]);
}

const TOO_MANY_REQUESTS = 429;

// The backend sends Retry-After as whole seconds. The HTTP-date form is not used, so it
// and any other value count as absent.
function readRetryAfterSeconds(response: Response): number | undefined {
  if (response.status !== TOO_MANY_REQUESTS) {
    return undefined;
  }

  const value = response.headers.get("Retry-After")?.trim() ?? "";

  if (!/^\d+$/.test(value)) {
    return undefined;
  }

  const seconds = parseInt(value, 10);

  // A long digit string parses to an imprecise number or Infinity.
  return Number.isSafeInteger(seconds) && seconds > 0 ? seconds : undefined;
}

function isAcceptedStatus(status: number, acceptedStatuses?: number[]): boolean {
  return acceptedStatuses?.includes(status) ?? false;
}

async function request<TSchema extends ResponseSchema>(
  endpoint: string,
  config: ValidatedApiRequestConfig<TSchema> & { returnResponse: true },
): Promise<ApiResponse<v.InferOutput<TSchema>>>;
async function request<TSchema extends ResponseSchema>(
  endpoint: string,
  config: ValidatedApiRequestConfig<TSchema>,
): Promise<v.InferOutput<TSchema>>;
async function request<TSchema extends ResponseSchema>(
  endpoint: string,
  config: ValidatedApiRequestConfig<TSchema>,
): Promise<v.InferOutput<TSchema> | ApiResponse<v.InferOutput<TSchema>>> {
  const {
    method = "GET",
    query,
    body,
    headers,
    skipAuthRedirect,
    timeoutMs,
    acceptedStatuses,
    returnResponse,
    validate,
    ...rest
  } = config;

  const timeoutDuration = timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const externalSignal = rest.signal;

  const abortFromExternal = (): void => controller.abort(externalSignal?.reason);

  if (externalSignal?.aborted) {
    controller.abort(externalSignal.reason);
  } else {
    externalSignal?.addEventListener("abort", abortFromExternal, { once: true });
  }

  const timeoutId = window.setTimeout(() => controller.abort(TIMEOUT_REASON), timeoutDuration);

  const fetchConfig: RequestInit = {
    method,
    credentials: "include",
    headers: {
      Accept: "application/json",
      ...(isJsonBody(body) && { "Content-Type": "application/json" }),
      ...headers,
    },
    ...rest,
    signal: controller.signal,
  };

  if (body !== null && body !== undefined && method !== "GET") {
    fetchConfig.body = isRawBody(body) ? body : JSON.stringify(body);
  }

  const url = buildUrl(endpoint, query);
  let response: Response;
  let data: JsonValue;

  try {
    response = await fetch(url, fetchConfig);
    data = await readResponseData(response, controller.signal);
  } catch (error) {
    if (controller.signal.aborted) {
      if (controller.signal.reason === TIMEOUT_REASON) {
        throw new TimeoutError(`Request timed out after ${timeoutDuration}ms`, url);
      }

      // Browsers reject an aborted fetch with the signal's reason; mocks and older
      // engines reject with a fresh AbortError. Anything else is a network failure.
      if (
        error === controller.signal.reason ||
        (error instanceof DOMException && error.name === "AbortError")
      ) {
        throw error;
      }
    }

    throw new NetworkError("Network request failed", error);
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener("abort", abortFromExternal);
  }

  if (response.status === 401) {
    if (!skipAuthRedirect) {
      triggerUnauthorizedHandler();
    }

    throw new UnauthorizedError("Unauthorized", data, response.url);
  }

  if (response.status === 403) {
    throw new ForbiddenError(getErrorMessage(data, "Access denied"), data, response.url);
  }

  if (!response.ok && !isAcceptedStatus(response.status, acceptedStatuses)) {
    throw new ApiError(getErrorMessage(data, "Request failed"), {
      status: response.status,
      data,
      url: response.url,
      retryAfterSeconds: readRetryAfterSeconds(response),
    });
  }

  const validatedData = parseResponse(validate, data);

  if (returnResponse) {
    return {
      data: validatedData,
      response,
    };
  }

  return validatedData;
}

type MethodConfig<TSchema extends ResponseSchema> = Omit<
  ValidatedApiRequestConfig<TSchema>,
  "method" | "body"
>;

export const apiClient = {
  request,
  get: <TSchema extends ResponseSchema>(endpoint: string, config: MethodConfig<TSchema>) =>
    request(endpoint, { ...config, method: "GET" }),

  post: <TSchema extends ResponseSchema>(
    endpoint: string,
    body: RequestBody | undefined,
    config: MethodConfig<TSchema>,
  ) => request(endpoint, { ...config, method: "POST", body }),

  put: <TSchema extends ResponseSchema>(
    endpoint: string,
    body: RequestBody | undefined,
    config: MethodConfig<TSchema>,
  ) => request(endpoint, { ...config, method: "PUT", body }),

  patch: <TSchema extends ResponseSchema>(
    endpoint: string,
    body: RequestBody | undefined,
    config: MethodConfig<TSchema>,
  ) => request(endpoint, { ...config, method: "PATCH", body }),

  delete: <TSchema extends ResponseSchema>(
    endpoint: string,
    config: Omit<ValidatedApiRequestConfig<TSchema>, "method">,
  ) => request(endpoint, { ...config, method: "DELETE" }),
};
