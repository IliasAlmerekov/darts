import type { createMemoryRouter } from "react-router-dom";
import { settleWhen } from "./settleWhen";

type Router = ReturnType<typeof createMemoryRouter>;

function isSettled(router: Router, pathname: string | undefined): boolean {
  return (
    router.state.initialized &&
    router.state.navigation.state === "idle" &&
    (pathname === undefined || router.state.location.pathname === pathname)
  );
}

/**
 * Waits inside `act` until the router has run its loaders and has no navigation in flight
 * (#532). With `pathname`, it also waits until the router has reached that path, for a
 * navigation that an event handler starts after an async call (#552).
 */
export async function settleRouter(router: Router, pathname?: string): Promise<void> {
  await settleWhen(
    () => isSettled(router, pathname),
    (onChange) => router.subscribe(onChange),
  );
}
