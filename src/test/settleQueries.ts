import { act } from "@testing-library/react";
import type { QueryClient } from "@tanstack/react-query";

/**
 * Waits inside `act` until no query of `client` is fetching. Leaving `act` makes React render
 * the answers right away, however long that takes, so a query after it no longer races a slow
 * render under a loaded CPU (#552). Call it only when every request the page makes answers.
 */
export async function settleQueries(client: QueryClient): Promise<void> {
  await act(
    () =>
      new Promise<void>((resolve) => {
        if (client.isFetching() === 0) {
          resolve();

          return;
        }

        const unsubscribe = client.getQueryCache().subscribe(() => {
          if (client.isFetching() === 0) {
            unsubscribe();
            resolve();
          }
        });
      }),
  );
}
