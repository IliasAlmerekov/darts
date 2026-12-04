import { act } from "@testing-library/react";

/**
 * Waits inside `act` until `isSettled` holds, checking it now and on each change that
 * `subscribe` reports. Leaving `act` makes React render and commit right away, however long
 * that takes, so a query after it no longer races a slow render under a loaded CPU.
 */
export async function settleWhen(
  isSettled: () => boolean,
  subscribe: (onChange: () => void) => () => void,
): Promise<void> {
  await act(
    () =>
      new Promise<void>((resolve) => {
        if (isSettled()) {
          resolve();

          return;
        }

        const unsubscribe = subscribe(() => {
          if (isSettled()) {
            unsubscribe();
            resolve();
          }
        });
      }),
  );
}
