import { queryOptions } from "@tanstack/react-query";
import { TimeoutError } from "@/shared/api";
import { getAuthenticatedUser } from "@/shared/api/auth";
import { clientLogger } from "@/shared/services/browser/clientLogger";
import { applySessionCheckCurrentGame } from "@/shared/query/postAuthCurrentGame";

const AUTHENTICATED_USER_TIMEOUT_MS = 5000;

function isAbortError(cause: unknown): boolean {
  return cause instanceof Error && cause.name === "AbortError";
}

export const authQueries = {
  /** The authenticated user, or null when there is no session. A timeout fails the query. */
  me: () =>
    queryOptions({
      queryKey: ["auth", "me"] as const,
      // The session check ran once per session before; 401 and logout clear the cache.
      staleTime: Infinity,
      // The login page waits on this check. Offline the default mode would pause it before
      // the request starts, so its 5 s timeout never fires and the spinner stays up.
      networkMode: "always",
      queryFn: async ({ signal }) => {
        try {
          const user = await getAuthenticatedUser({
            signal,
            timeoutMs: AUTHENTICATED_USER_TIMEOUT_MS,
          });

          // The query writes the cache itself; this only follows a game id in the answer. A
          // guest (null) and an answer without a game keep the stored current game.
          if (!signal.aborted && user !== null) {
            applySessionCheckCurrentGame(user);
          }

          return user;
        } catch (error: unknown) {
          if (signal.aborted) {
            throw error;
          }

          // A timeout says nothing about the session, so it must not be cached as "no
          // session": the query fails and the route guard offers Retry instead.
          if (error instanceof TimeoutError || isAbortError(error)) {
            throw error;
          }

          clientLogger.error("auth.bootstrap.failed", {
            context: { timeoutMs: AUTHENTICATED_USER_TIMEOUT_MS },
            error,
          });
          throw error;
        }
      },
    }),
};
