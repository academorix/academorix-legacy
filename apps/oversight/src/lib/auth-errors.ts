/*
 * What an auth error is, for the states the sign-in session's rules produce. No imports: the node test
 * runs this file as it is, so an error is read by its shape (`code`, `reason`, `details`), which is
 * what `@academorix/oversight-api`'s `ApiError` carries.
 *
 *   second_factor_required  `realm_second_factor_required`: the authority asks for a second factor and this
 *                           session has none yet; only personal calls answer until a step-up
 *   step_up_required        `step_up_required`: the last proof is older than the window, for a named
 *                           record, an approval, an export or a security setting (`details.purpose`)
 *   sso_step_up_required    `sso_step_up_required`: a record that names a person needs a fresh
 *                           confirmation through the authority's single sign-on (board
 *                           AuthRealmStates F; `details.provider` names its connection)
 *   not_available           `principal_not_allowed` / `authority_principal_required`: a plain `not_found`
 *                           that says nothing of why (no existence leak): the screen says "not available"
 */

export type AuthRefusal =
  | "second_factor_required"
  | "step_up_required"
  | "sso_step_up_required"
  | "not_available";

export type StepUpWhy =
  | "named_record"
  | "approval"
  | "export_sensitive"
  | "security_setting"
  | "second_factor";

interface ErrorLike {
  code?: unknown;
  reason?: unknown;
  details?: unknown;
}

const asError = (e: unknown): ErrorLike | null =>
  typeof e === "object" && e !== null ? (e as ErrorLike) : null;

export function authRefusalOf(error: unknown): AuthRefusal | null {
  const e = asError(error);
  if (!e) return null;
  if (e.reason === "second_factor_required") return "second_factor_required";
  if (e.reason === "reauth_required") return "step_up_required";
  if (e.reason === "sso_reauth_required") return "sso_step_up_required";
  if (
    e.code === "not_found" &&
    (e.reason === "principal_not_allowed" || e.reason === "authority_principal_required")
  )
    return "not_available";
  return null;
}

const PURPOSES: readonly StepUpWhy[] = [
  "named_record",
  "approval",
  "export_sensitive",
  "security_setting",
];

/** Why a step-up is asked for: the purpose the answer names, or the realm's second factor. */
export function stepUpWhyOf(error: unknown): StepUpWhy {
  const e = asError(error);
  if (e?.reason === "second_factor_required") return "second_factor";
  const details =
    e && Array.isArray(e.details) ? (e.details as { field?: unknown; message?: unknown }[]) : [];
  const purpose = details.find((d) => d.field === "purpose")?.message;
  return PURPOSES.find((p) => p === purpose) ?? "security_setting";
}

/** The provider an `sso_step_up_required` refusal names (its `provider` detail), or null. */
export function ssoProviderOf(error: unknown): string | null {
  const e = asError(error);
  if (e?.reason !== "sso_reauth_required") return null;
  const details: readonly unknown[] = Array.isArray(e.details) ? e.details : [];
  for (const d of details)
    if (typeof d === "object" && d !== null && "field" in d && d.field === "provider")
      return "message" in d && typeof d.message === "string" && d.message.trim()
        ? d.message.trim()
        : null;
  return null;
}

/*
 * The single sign-on step-up comes back from the provider to `/sso-confirmed` in the tab it opened,
 * with the outcome in the fragment (`#sso_step_up=confirmed` or `failed&reason=…`). That page tells
 * the tab that asked on this channel, so its dialog closes and the record is asked again.
 */
export const SSO_STEP_UP_CHANNEL = "academorix-oversight-sso-step-up";
export const SSO_STEP_UP_RETURN_PATH = "/sso-confirmed";

export type SsoStepUpOutcome =
  | { outcome: "confirmed" }
  | { outcome: "failed"; reason: string | null };

/** The outcome a provider's return carries in the fragment, or null when there is none. */
export function ssoStepUpOutcomeOf(hash: string): SsoStepUpOutcome | null {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const outcome = params.get("sso_step_up");
  if (outcome === "confirmed") return { outcome: "confirmed" };
  if (outcome !== "failed") return null;
  const reason = params.get("reason");
  return { outcome: "failed", reason: reason && /^[a-z_]{1,40}$/.test(reason) ? reason : null };
}

export type EndReason = "session_expired" | "session_idle" | "session_revoked";

/**
 * The words for a session that ended. The identity service says only `session_expired` (the realm's
 * policy ended it) or nothing (the session is gone: signed out, ended from another device, past its
 * last day): with nothing, a page that had a session says "no longer valid" and one that never had
 * says nothing.
 */
export function endedKey(
  reason: EndReason | null | undefined,
  hadSession: boolean,
): "expired" | "idle" | "revoked" | "gone" | null {
  if (reason === "session_idle") return "idle";
  if (reason === "session_revoked") return "revoked";
  if (reason === "session_expired") return "expired";
  return hadSession ? "gone" : null;
}
