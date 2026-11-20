/*
 * What a refused write is, for a screen to answer in the right place. One reading for every app
 * (sweep piece D, the toast-on-error helper): the apps' toasts, banners and form errors all start
 * from `writeFailureOf` and keep only their own words. No imports, so a node test can run it as it
 * is: an error is read by its shape, which is what `ApiError` carries.
 *
 * THE AGREED MEANING OF `aborted` (AGENTS.md rule 4): the record changed since it was read, and
 * nothing was written. The answer is always the same, "reload": the screen says so and offers to
 * load the record again (`needsReload`); it never retries the write by itself and never shows the
 * server's text. `isStepUpFailure`, `knownFields` and the kinds below are the rest of the reading:
 *
 *   step_up_declined  the operator was asked for a fresh second factor and declined (`operator_step_up_required`)
 *   step_up       the last proof is older than the window: the step-up sheet opens by itself, the
 *                 person presses again after the code; no toast, nothing was changed
 *   second_factor the realm asks for a second factor and this session has none yet (same sheet)
 *   not_available `principal_not_allowed` / `authority_principal_required`: a plain "Not available"
 *   stale         `aborted` (`stale_revision`): see above; reload
 *   person        `invalid_argument` with `person_in_text`: the fields that held a person
 *   fields        `invalid_argument`: the fields to mark, each with the server's reason when it sent one
 *   refused       `failed_precondition` with a reason a screen translates (`last_holder`, `own_account` ...)
 *   permission    `permission_denied`
 *   limited       `resource_exhausted`: wait (`retryAfterSeconds` when the server said)
 *   offline       the call got no answer
 *   other         anything else (a generic, retry-able message)
 *
 * A cancelled call is not a failure: `writeFailureOf` answers null and the screen says nothing.
 */

export type WriteFailure =
  | { kind: "step_up" }
  | { kind: "step_up_declined" }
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
  /** The stable machine code of `@academorix/api`'s ApiError (`HttpApiError.errorCode`): the reason there. */
  errorCode?: unknown;
  details?: unknown;
  kind?: unknown;
  retryAfterSeconds?: unknown;
}

const asError = (e: unknown): ErrorLike | null =>
  typeof e === "object" && e !== null ? (e as ErrorLike) : null;

/**
 * The machine reason of a refusal: Oversight's contract sends it as `reason`, `@academorix/api`'s
 * ApiError (console, phone app, Ops console) as `errorCode`. Either is the same word.
 */
const reasonOf = (e: ErrorLike): unknown => e.reason ?? e.errorCode;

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
  const reason = reasonOf(e);
  if (reason === "second_factor_required") return { kind: "second_factor" };
  if (reason === "reauth_required") return { kind: "step_up" };
  if (reason === "operator_step_up_required") return { kind: "step_up_declined" };
  if (
    e.code === "not_found" &&
    (reason === "principal_not_allowed" || reason === "authority_principal_required")
  )
    return { kind: "not_available" };
  switch (e.code) {
    case "aborted":
      return { kind: "stale" };
    case "invalid_argument": {
      const details = detailsOf(e);
      if (reason === "person_in_text" || details.some((d) => d.reason === "person_in_text"))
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
      return typeof reason === "string" ? { kind: "refused", reason } : { kind: "other" };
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

/** The one reading of `aborted`: the record changed since it was read, so offer to reload it. */
export const needsReload = (failure: WriteFailure | null): boolean => failure?.kind === "stale";
