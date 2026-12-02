import { ApiError } from "@/shared/api";
import { readApiErrorPayload } from "./api-error-payload";

/**
 * True for a 409 `ApiError` whose payload `error` field is `code`, such as `GAME_ROOM_FULL`.
 */
export function isApiErrorCode(cause: unknown, code: string): boolean {
  return (
    cause instanceof ApiError && cause.status === 409 && readApiErrorPayload(cause).error === code
  );
}
