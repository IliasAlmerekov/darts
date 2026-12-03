/**
 * Returns a promise that rejects with `signal.reason` once the signal aborts, or at once
 * when it already has. The reason passes through as is: request() tells its own timeout
 * apart by TIMEOUT_REASON, and a caller's abort keeps the caller's reason.
 */
export function rejectOnAbort(signal: AbortSignal): Promise<never> {
  return new Promise<never>((_resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);

      return;
    }

    signal.addEventListener(
      "abort",
      () => {
        reject(signal.reason);
      },
      { once: true },
    );
  });
}
