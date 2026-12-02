import * as v from "valibot";

/** Location state the protected routes pass to the login page. */
export const loginLocationStateSchema = v.object({ from: v.exactOptional(v.string()) });
