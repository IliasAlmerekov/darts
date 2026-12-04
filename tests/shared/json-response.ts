import type { Route } from "@playwright/test";

/** A value `JSON.stringify` writes as is. An `undefined` property is left out. */
export type JsonValue =
  | null
  | boolean
  | number
  | string
  | ReadonlyArray<JsonValue>
  | { readonly [key: string]: JsonValue | undefined };

/** Answers a mocked request with a 200 JSON body. */
export async function fulfillJson(route: Route, body: JsonValue): Promise<void> {
  await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
}
