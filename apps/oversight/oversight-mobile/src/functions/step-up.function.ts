/*
 * The step-up on the phone (M3, ACA-1331), with no React: what a refusal asks for and the code the
 * person types. The server decides when a fresh proof is needed (`OVERSIGHT_STEP_UP`: a decision on
 * an approval, a named record, a sensitive export, a security setting) and answers
 * `permission_denied` with reason `reauth_required` and the purpose in `details`; an authority that
 * asks for a second factor this session has none of answers `second_factor_required`. The app reads
 * the refusal by its shape (`code`, `reason`, `details`), which is what `ApiError` carries, opens the
 * step-up sheet, and after a right code asks the person to do it again: a refused call is never
 * replayed behind their back. The same rules as the web app (`apps/oversight/oversight/src/functions/auth-errors.function.ts`).
 */

export type StepUpWhy =
  | "named_record"
  | "approval"
  | "export_sensitive"
  | "security_setting"
  | "second_factor";

export const STEP_UP_WHYS: readonly StepUpWhy[] = [
  "named_record",
  "approval",
  "export_sensitive",
  "security_setting",
  "second_factor",
];

/** The authenticator's code: six digits. */
export const STEP_UP_CODE_LENGTH = 6;

interface ErrorLike {
  code?: unknown;
  reason?: unknown;
  details?: unknown;
}

const asError = (e: unknown): ErrorLike | null =>
  typeof e === "object" && e !== null ? (e as ErrorLike) : null;

/** Whether a refusal asks for a step-up (a fresh proof, or the authority's second factor). */
export function asksForStepUp(error: unknown): boolean {
  const e = asError(error);
  return e?.reason === "reauth_required" || e?.reason === "second_factor_required";
}

/** Why a step-up is asked for: the purpose the refusal names, or the authority's second factor. */
export function stepUpWhyOf(error: unknown): StepUpWhy {
  const e = asError(error);
  if (e?.reason === "second_factor_required") return "second_factor";
  const details =
    e && Array.isArray(e.details) ? (e.details as { field?: unknown; message?: unknown }[]) : [];
  const purpose = details.find((d) => d?.field === "purpose")?.message;
  return STEP_UP_WHYS.find((w) => w !== "second_factor" && w === purpose) ?? "security_setting";
}

/** A `why` read back from a route's address: anything else is the general case. */
export const stepUpWhyFrom = (value: unknown): StepUpWhy =>
  STEP_UP_WHYS.find((w) => w === value) ?? "security_setting";

/**
 * What the person typed, as the code the server reads: digits only (Arabic-Indic and Persian digits
 * become Latin ones, spaces and dashes go), at most six.
 */
export function cleanStepUpCode(typed: string): string {
  let out = "";
  for (const ch of typed) {
    const c = ch.codePointAt(0) ?? 0;
    if (c >= 0x30 && c <= 0x39) out += ch;
    else if (c >= 0x660 && c <= 0x669) out += String(c - 0x660);
    else if (c >= 0x6f0 && c <= 0x6f9) out += String(c - 0x6f0);
    if (out.length === STEP_UP_CODE_LENGTH) break;
  }
  return out;
}

/** Whole minutes a step-up counts for, from the session's lifetime (never under one). */
export const stepUpMinutes = (seconds: number | null | undefined): number =>
  Math.max(1, Math.round((seconds ?? 600) / 60));
