import type { Location } from "react-router-dom";
import * as v from "valibot";

/** The route state `schema` accepts, or `null` when the navigation carried none or another. */
export function parseLocationState<TSchema extends v.GenericSchema>(
  location: Location,
  schema: TSchema,
): v.InferOutput<TSchema> | null {
  const result = v.safeParse(schema, location.state);

  return result.success ? result.output : null;
}
