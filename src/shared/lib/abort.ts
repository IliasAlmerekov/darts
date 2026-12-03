/**
 * Reads `signal.aborted` at call time.
 *
 * TypeScript keeps a narrowing of `signal.aborted` across an `await`, so after an
 * earlier check it types a second direct read as always false, and
 * `no-unnecessary-condition` flags it. The signal can abort while the await runs;
 * reading the flag through this function keeps the check typed as `boolean`.
 */
export function isAborted(signal: AbortSignal): boolean {
  return signal.aborted;
}
