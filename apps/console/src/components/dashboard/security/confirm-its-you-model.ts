import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

/*
 * Pure rules for the "Confirm it's you" dialog (R1-79). The server's step-up (`POST
 * /identity/me/step-up`, identity/step-up.ts) takes one code: an authenticator-app code or a
 * backup code, 1 to 64 characters. It answers with stable codes; this file turns the code the
 * person typed into a check and a refusal into the words to show. Nothing is stored.
 */

export const STEP_UP_CODE_MAX = 64;

export type CodeProblem = "empty" | "too_long";

/** The typed code, trimmed (spaces in "123 456" are the person's, the server trims the ends only). */
export function cleanCode(raw: string): string {
  return raw.trim();
}

export function codeProblem(raw: string): CodeProblem | null {
  const code = cleanCode(raw);
  if (!code) return "empty";
  if (code.length > STEP_UP_CODE_MAX) return "too_long";
  return null;
}

export type ConfirmRefusal = "no_factor" | "bad_code" | "sign_in_again" | "rate_limited" | "other";

/** What a refusal means for the person; `code` is the stable error code of the failed request. */
export function confirmRefusal(code: string | undefined): ConfirmRefusal {
  switch (code) {
    case "identity_step_up_no_factor":
      return "no_factor";
    case "identity_step_up_bad_code":
      return "bad_code";
    case "identity_sign_in_again_to_confirm":
    case "identity_session_has_ended_sign_in_again":
      return "sign_in_again";
    case "rate_limited":
      return "rate_limited";
    default:
      return "other";
  }
}

const REFUSAL_KEYS: Readonly<Record<ConfirmRefusal, AcademorixMessageKey>> = {
  no_factor: "console.security.confirm.noFactor",
  bad_code: "console.security.confirm.badCode",
  sign_in_again: "console.security.confirm.signInAgain",
  rate_limited: "console.security.confirm.rateLimited",
  other: "console.security.confirm.failed",
};

export const refusalKey = (r: ConfirmRefusal): AcademorixMessageKey => REFUSAL_KEYS[r];

export const problemKey = (p: CodeProblem): AcademorixMessageKey =>
  p === "empty" ? "console.security.confirm.empty" : "console.security.confirm.tooLong";

/**
 * ACA-2437: identity refuses adding or removing a passkey from a session that proved no second
 * factor while the account already has one (Better Auth answers `SECOND_FACTOR_REQUIRED`). The
 * identity client maps it to `second_factor_required` (ACA-2432); the raw code in `detail` is read
 * too, so the dialog opens whichever client mapping is in place.
 */
export function needsFactor(e: unknown): boolean {
  if (typeof e !== "object" || e === null) return false;
  const x = e as { name?: unknown; code?: unknown; detail?: unknown };
  if (x.name !== "IdentityError") return false;
  return (
    x.code === "second_factor_required" ||
    (typeof x.detail === "string" && x.detail.toUpperCase() === "SECOND_FACTOR_REQUIRED")
  );
}
