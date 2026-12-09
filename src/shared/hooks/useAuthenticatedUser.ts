import { useQuery } from "@tanstack/react-query";
import type { AuthenticatedUser } from "@/shared/api/auth";
import { mapAuthErrorMessage } from "@/lib/error/auth-error-handling";
import { authQueries } from "@/shared/query/auth.queries";

interface UseAuthenticatedUserResult {
  user: AuthenticatedUser | null;
  loading: boolean;
  error: string | null;
  /** Runs the session check again, for example after it timed out. */
  retry: () => void;
}

/**
 * Reads the authenticated user from the query cache and exposes loading/error state.
 */
export const useAuthenticatedUser = (): UseAuthenticatedUserResult => {
  const { data, isPending, error, refetch } = useQuery({
    ...authQueries.me(),
    // After a failed check only Retry checks again, as the issue rules out automatic retries.
    retryOnMount: false,
  });

  return {
    user: data ?? null,
    loading: isPending,
    error: error === null ? null : mapAuthErrorMessage({ flow: "login", error }),
    retry: () => void refetch(),
  };
};
