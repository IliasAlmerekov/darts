import type { QueryClient } from "@tanstack/react-query";
import { settleWhen } from "./settleWhen";

/**
 * Waits inside `act` until no query of `client` is fetching (#552). Call it only when every
 * request the page makes answers.
 */
export async function settleQueries(client: QueryClient): Promise<void> {
  await settleWhen(
    () => client.isFetching() === 0,
    (onChange) => client.getQueryCache().subscribe(onChange),
  );
}
