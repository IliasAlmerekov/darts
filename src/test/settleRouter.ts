import { act } from "@testing-library/react";
import type { createMemoryRouter } from "react-router-dom";

type Router = ReturnType<typeof createMemoryRouter>;

function isSettled(router: Router): boolean {
  return router.state.initialized && router.state.navigation.state === "idle";
}

/**
 * Waits inside `act` until the router has run its loaders and has no navigation in flight.
 * Leaving `act` makes React render and commit the page right away, however long that takes,
 * so a `findBy` query after it no longer races a slow first render under a loaded CPU (#532).
 */
export async function settleRouter(router: Router): Promise<void> {
  await act(
    () =>
      new Promise<void>((resolve) => {
        if (isSettled(router)) {
          resolve();

          return;
        }

        const unsubscribe = router.subscribe(() => {
          if (isSettled(router)) {
            unsubscribe();
            resolve();
          }
        });
      }),
  );
}
