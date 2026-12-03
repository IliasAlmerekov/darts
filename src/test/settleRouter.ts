import { act } from "@testing-library/react";
import type { createMemoryRouter } from "react-router-dom";

type Router = ReturnType<typeof createMemoryRouter>;

function isSettled(router: Router, pathname: string | undefined): boolean {
  return (
    router.state.initialized &&
    router.state.navigation.state === "idle" &&
    (pathname === undefined || router.state.location.pathname === pathname)
  );
}

/**
 * Waits inside `act` until the router has run its loaders and has no navigation in flight.
 * Leaving `act` makes React render and commit the page right away, however long that takes,
 * so a `findBy` query after it no longer races a slow first render under a loaded CPU (#532).
 * With `pathname`, it also waits until the router has reached that path, for a navigation
 * that an event handler starts after an async call (#552).
 */
export async function settleRouter(router: Router, pathname?: string): Promise<void> {
  await act(
    () =>
      new Promise<void>((resolve) => {
        if (isSettled(router, pathname)) {
          resolve();

          return;
        }

        const unsubscribe = router.subscribe(() => {
          if (isSettled(router, pathname)) {
            unsubscribe();
            resolve();
          }
        });
      }),
  );
}
