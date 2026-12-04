import * as v from "valibot";
import { parseResponse } from "./client";
import type { JsonValue } from "./types";

type MockResponseOptions = {
  body?: JsonValue | ReadableStream | undefined;
  headers?: HeadersInit;
  status?: number;
  url?: string;
};

export function createMockResponse({
  body,
  headers,
  status = 200,
  url,
}: MockResponseOptions = {}): Response {
  const responseInit: ResponseInit = { status };

  if (headers !== undefined) {
    responseInit.headers = headers;
  }

  const isStream = body instanceof ReadableStream;
  const isText = v.is(v.string(), body);

  const responseBody =
    body === undefined || body === null ? null : isText || isStream ? body : JSON.stringify(body);

  const response = new Response(responseBody, responseInit);

  if (url !== undefined) {
    Object.defineProperty(response, "url", {
      configurable: true,
      value: url,
    });
  }

  if (body !== undefined && !isText && !isStream) {
    Object.defineProperty(response, "json", {
      configurable: true,
      value: () => Promise.resolve(body),
    });
  }

  return response;
}

/**
 * Mock implementation for an `apiClient` method. It parses `payload` with the schema the
 * caller passed in `validate`, as the real client does, so a malformed payload rejects with
 * `ApiValidationError`. A call with `returnResponse: true` resolves to `{ data, response }`;
 * `response` defaults to a 200 JSON response carrying `payload`.
 */
// The last argument of every apiClient method: its config with the Valibot schema.
const callConfigSchema = v.object({
  validate: v.object({ kind: v.literal("schema") }),
  returnResponse: v.optional(v.boolean()),
});

export function respondWith(
  payload: JsonValue,
  response?: Response,
): (...args: Array<unknown>) => Promise<never> {
  return (...args) => {
    const config = args.at(-1);

    if (!v.is(callConfigSchema, config)) {
      return Promise.reject(new Error("respondWith: the call passed no validate schema"));
    }

    const returnResponse = config.returnResponse === true;

    return Promise.resolve().then(() => {
      // SAFETY: callConfigSchema checked that `validate` is a Valibot schema (kind "schema").
      const schema = config.validate as v.GenericSchema;
      const data = parseResponse(schema, payload);

      const result = returnResponse
        ? { data, response: response ?? createMockResponse({ body: payload }) }
        : data;

      // SAFETY: the caller's apiClient signature ties this result to its schema's output.
      return result as never;
    });
  };
}
