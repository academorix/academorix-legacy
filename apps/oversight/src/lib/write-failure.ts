/*
 * What a refused write is, for a screen to answer in the right place (no imports: the node test
 * runs this file as it is, so an error is read by its shape, which is what `ApiError` carries).
 *
 *   step_up       the last proof is older than the window: the step-up sheet opens by itself (`StepUpHost`),
 *                 the person presses again after the code; no toast, nothing was changed
 *   second_factor the authority asks for a second factor and this session has none yet (same sheet)
 *   not_available `principal_not_allowed` / `authority_principal_required`: a plain "Not available"
 *   stale         `aborted` (`stale_revision`): someone changed the record since it was read; the screen
 *                 offers to reload it, and nothing was written
 *   person        `invalid_argument` with `person_in_text`: the fields that held a person
 *   fields        `invalid_argument`: the fields to mark, each with the server's reason when it sent one
 *   refused       `failed_precondition` with a reason a screen translates (`last_holder`, `own_account` ...)
 *   permission    `permission_denied`
 *   limited       `resource_exhausted`: wait (`retryAfterSeconds` when the server said)
 *   offline       the call got no answer
 *   other         anything else (a generic, retry-able message)
 */

export type WriteFailure =
  | { kind: "step_up" }
  | { kind: "second_factor" }
  | { kind: "not_available" }
  | { kind: "stale" }
  | { kind: "person"; fields: readonly string[] }
  | { kind: "fields"; fields: readonly string[]; reasons: Readonly<Record<string, string>> }
  | { kind: "refused"; reason: string }
  | { kind: "permission" }
  | { kind: "limited"; retryAfterSeconds?: number }
  | { kind: "offline" }
  | { kind: "other" };

interface ErrorLike {
  code?: unknown;
  reason?: unknown;
  details?: unknown;
  kind?: unknown;
  retryAfterSeconds?: unknown;
}

const asError = (e: unknown): ErrorLike | null =>
  typeof e === "object" && e !== null ? (e as ErrorLike) : null;

const detailsOf = (e: ErrorLike): { field: string; reason?: string }[] =>
  Array.isArray(e.details)
    ? (e.details as { field?: unknown; reason?: unknown }[])
        .filter((d) => typeof d?.field === "string")
        .map((d) => ({
          field: d.field as string,
          ...(typeof d.reason === "string" ? { reason: d.reason } : {}),
        }))
    : [];

export function writeFailureOf(error: unknown): WriteFailure | null {
  const e = asError(error);
  if (!e) return { kind: "other" };
  // A cancelled call is not a failure: nothing to say.
  if (e.kind === "cancelled") return null;
  if (e.reason === "second_factor_required") return { kind: "second_factor" };
  if (e.reason === "reauth_required") return { kind: "step_up" };
  if (
    e.code === "not_found" &&
    (e.reason === "principal_not_allowed" || e.reason === "authority_principal_required")
  )
    return { kind: "not_available" };
  switch (e.code) {
    case "aborted":
      return { kind: "stale" };
    case "invalid_argument": {
      const details = detailsOf(e);
      if (e.reason === "person_in_text" || details.some((d) => d.reason === "person_in_text"))
        return {
          kind: "person",
          fields: details
            .filter((d) => d.reason === "person_in_text" || details.every((x) => !x.reason))
            .map((d) => d.field),
        };
      return {
        kind: "fields",
        fields: details.map((d) => d.field),
        reasons: Object.fromEntries(
          details.filter((d) => d.reason).map((d) => [d.field, d.reason as string]),
        ),
      };
    }
    case "failed_precondition":
      return typeof e.reason === "string"
        ? { kind: "refused", reason: e.reason }
        : { kind: "other" };
    case "permission_denied":
      return { kind: "permission" };
    case "resource_exhausted":
      return {
        kind: "limited",
        ...(typeof e.retryAfterSeconds === "number"
          ? { retryAfterSeconds: e.retryAfterSeconds }
          : {}),
      };
    case "unavailable":
      return e.kind === "network" ? { kind: "offline" } : { kind: "other" };
    default:
      return { kind: "other" };
  }
}

/** Whether the step-up sheet is already asking: the screen then says nothing of its own. */
export const isStepUpFailure = (failure: WriteFailure | null): boolean =>
  failure?.kind === "step_up" || failure?.kind === "second_factor";

/**
 * The field names of an `invalid_argument`, narrowed to the ones a form has. A field the form does
 * not know is dropped here and the form says the generic "some fields need another look".
 */
export function knownFields<F extends string>(
  failure: WriteFailure | null,
  known: readonly F[],
): F[] {
  if (failure?.kind !== "fields" && failure?.kind !== "person") return [];
  return known.filter((f) =>
    failure.fields.some((x) => x === f || x.startsWith(`${f}.`) || x.startsWith(`${f}[`)),
  );
}
