import * as v from "valibot";
import type { ApiError } from "@/shared/api";

// A field of the wrong type reads as absent, so one odd field does not hide the others.
const optionalText = v.fallback(v.optional(v.string()), undefined);

const apiErrorPayloadSchema = v.object({
  error: optionalText,
  message: optionalText,
  violations: v.fallback(v.optional(v.array(v.unknown())), undefined),
});

export type ApiErrorPayload = v.InferOutput<typeof apiErrorPayloadSchema>;

/** The backend's error body of `error`; a body that is no object reads as an empty payload. */
export function readApiErrorPayload(error: ApiError): ApiErrorPayload {
  const result = v.safeParse(apiErrorPayloadSchema, error.data);

  return result.success ? result.output : {};
}
