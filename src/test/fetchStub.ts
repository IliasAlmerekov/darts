import { onTestFinished } from "vitest";
import { createMockResponse } from "@/shared/api/test-utils";
import type { JsonValue } from "@/shared/api/types";

interface StubResponse {
  body?: JsonValue;
  headers?: HeadersInit;
  status?: number;
}

interface FetchRequest {
  method: string;
  path: string;
  init: RequestInit | undefined;
}

interface FetchStub {
  fetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  requests: Array<FetchRequest>;
  respond: (
    method: string,
    path: string,
    response: StubResponse | (() => Promise<Response>),
  ) => void;
  assertNoUnanswered: () => void;
}

export function createFetchStub(): FetchStub {
  const requests: Array<FetchRequest> = [];
  const responses = new Map<string, StubResponse | (() => Promise<Response>)>();
  const unanswered: Array<string> = [];

  function respond(
    method: string,
    path: string,
    response: StubResponse | (() => Promise<Response>),
  ): void {
    responses.set(`${method.toUpperCase()} ${path}`, response);
  }

  async function fetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = new URL(
      input instanceof Request ? input.url : input.toString(),
      "http://localhost",
    );

    const method = (
      init?.method ?? (input instanceof Request ? input.method : "GET")
    ).toUpperCase();

    const path = `${url.pathname}${url.search}`;
    const key = `${method} ${path}`;
    requests.push({ method, path, init });
    const response = responses.get(key);

    if (response === undefined) {
      unanswered.push(key);
      throw new Error(`No response defined for ${key}`);
    }

    if (response instanceof Function) {
      return response();
    }

    const headers = new Headers(response.headers);

    if (!headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }

    return createMockResponse({ ...response, headers });
  }

  function assertNoUnanswered(): void {
    if (unanswered.length > 0) {
      throw new Error(`No response defined for ${unanswered.join(", ")}`);
    }
  }

  onTestFinished(assertNoUnanswered);

  return { fetch, requests, respond, assertNoUnanswered };
}
