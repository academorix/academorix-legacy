import { zodIssuesToFieldErrors } from "@academorix/forms";
import { APIError } from "encore.dev/api";
import type { z } from "zod";

import { withCode } from "../errors";

/*
 * One input schema per write (platform foundations F20): the declaration's `meta.input` names a
 * zod schema the form uses too (@academorix/forms), and the generated wrapper checks the request
 * with it after the permission check and the app gate, before `prepare` and the replay:
 *
 *   validateInput(createThingInput, req);
 *
 * A refusal is `invalid_argument` with one field error per failing path (the first issue on a
 * path wins, as in the form) and the stable code `invalid_input`, so the form shows the server's
 * message under the same field it would have shown its own. Nothing is coerced: the handler still
 * receives `req` as Encore parsed it; the schema only accepts or refuses.
 */

/** Pure: the field errors for a request, or null when the schema accepts it. */
export function inputFieldErrors(
  schema: z.ZodType,
  req: unknown,
): { field: string; message: string }[] | null {
  const parsed = schema.safeParse(req);
  if (parsed.success) return null;
  return Object.entries(zodIssuesToFieldErrors(parsed.error.issues)).map(([field, message]) => ({
    field,
    message,
  }));
}

/** Throw `invalid_argument` with the field errors unless the schema accepts the request. */
export function validateInput(schema: z.ZodType, req: unknown): void {
  const fields = inputFieldErrors(schema, req);
  if (!fields) return;
  // The coded shape every platform 4xx uses: withCode appends the stable code field after the field errors.
  throw withCode(
    APIError.invalidArgument(fields[0]!.message).withDetails({ fields }),
    "invalid_input",
  );
}
