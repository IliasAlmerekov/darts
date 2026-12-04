import * as v from "valibot";
import { ApiError } from "@/shared/api";

export interface UsernameTaken {
  message: string;
  suggestions: Array<string>;
}

/** The body of a 409 `USERNAME_TAKEN` answer to an add guest request. */
const usernameTakenResponseSchema = v.object({
  success: v.literal(false),
  error: v.literal("USERNAME_TAKEN"),
  message: v.string(),
  suggestions: v.exactOptional(v.array(v.string())),
});

/**
 * Reads the server message and name suggestions from a 409 `USERNAME_TAKEN` answer to an add
 * guest request. Returns null for any other error or a payload of another shape.
 */
export function readUsernameTaken(cause: unknown): UsernameTaken | null {
  if (!(cause instanceof ApiError) || cause.status !== 409) {
    return null;
  }

  const parsed = v.safeParse(usernameTakenResponseSchema, cause.data);

  if (!parsed.success) {
    return null;
  }

  return { message: parsed.output.message, suggestions: parsed.output.suggestions ?? [] };
}
