type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** A value that `JSON.parse` returns. `JSON.stringify` drops an `undefined` property. */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | ReadonlyArray<JsonValue>
  | { readonly [key: string]: JsonValue | undefined };

/** A request body: JSON, or a string, form or blob that fetch sends as is. */
export type RequestBody = JsonValue | FormData | Blob;

type QueryValue = string | number | boolean | null | undefined;

export type QueryParams = Record<string, QueryValue>;

export interface ApiRequestConfig extends Omit<
  RequestInit,
  "body" | "method" | "headers" | "signal"
> {
  method?: HttpMethod;
  query?: QueryParams | undefined;
  body?: RequestBody | undefined;
  // A plain object: request() spreads it, which would drop the entries of a Headers instance.
  headers?: Record<string, string>;
  signal?: AbortSignal | null | undefined;
  skipAuthRedirect?: boolean;
  timeoutMs?: number;
  acceptedStatuses?: Array<number>;
  returnResponse?: boolean;
}
