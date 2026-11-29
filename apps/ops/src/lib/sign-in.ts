/*
 * Operator sign-in rules (pure). The server decides everything that matters (the emailed code,
 * the second factor, the roster); this keeps the flow's steps and the wording of a failure in one
 * place. Ops is passwordless: the server refuses a password from this origin
 * (`OPS_IS_PASSWORDLESS`). Nothing here holds, stores or logs a code or token.
 */

/**
 * email → emailCode (the six-digit code from the sign-in email), or a passkey at any step. The
 * authenticator steps (code | backup) stay for a sign-in that answers "second factor required".
 */
export type Step = "email" | "emailCode" | "code" | "backup";

export type StepEvent =
  /** The sign-in email was asked for: type the code it carries. */
  | { type: "code_requested" }
  /** "Change email" / "Back": start again from the address. */
  | { type: "restart" }
  /** A sign-in answered "second factor required". */
  | { type: "second_factor"; step: "code" | "backup" }
  /** "Use a backup code instead" / "Use the authenticator app". */
  | { type: "switch_factor" };

/** The step machine: where an event leads from a step. An event that does not apply keeps it. */
export function nextStep(step: Step, event: StepEvent): Step {
  switch (event.type) {
    case "code_requested":
      return step === "email" || step === "emailCode" ? "emailCode" : step;
    case "restart":
      return "email";
    case "second_factor":
      return event.step;
    case "switch_factor":
      return step === "code" || step === "backup" ? otherFactor(step) : step;
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const validEmail = (value: string): boolean =>
  EMAIL.test(value.trim()) && value.trim().length <= 254;

export interface OutcomeLike {
  status: string;
  factors?: readonly string[];
}

export type AfterSignIn =
  | { kind: "signed_in" }
  | { kind: "second_factor"; step: "code" | "backup" }
  | { kind: "failed" };

/** What a sign-in answer (a passkey, today) leads to. */
export function afterSignIn(outcome: OutcomeLike): AfterSignIn {
  if (outcome.status === "signed_in") return { kind: "signed_in" };
  if (outcome.status === "two_factor_required") {
    const factors = outcome.factors ?? [];
    const authenticator = factors.length === 0 || factors.some((f) => f === "totp" || f === "otp");
    return { kind: "second_factor", step: authenticator ? "code" : "backup" };
  }
  return { kind: "failed" };
}

/**
 * The passkey prompt was closed (or no passkey was picked) on the sign-in: fall back to the
 * emailed code. With an address already typed the code is asked for at once; without one the
 * address field takes focus with a line saying so.
 */
export const passkeyFallback = (email: string): "send_code" | "ask_email" =>
  validEmail(email) ? "send_code" : "ask_email";

/** The neutral line a closed passkey prompt leaves on the sign-in (never the danger line). */
export type PasskeyCancelLine =
  | "ops.signIn.passkeyFallback"
  | "ops.confirm.passkeyCancelledCode"
  | "auth.signIn.error.passkeyCancelled";

export type PasskeyCancelNext =
  /** The address is typed: the emailed code is the other way in, sent at once (ACA-2432). */
  | { kind: "send_code" }
  /** Stay on the step the person was on, with ONE neutral line; `focusEmail` on the address step. */
  | { kind: "notice"; line: PasskeyCancelLine; focusEmail: boolean };

/**
 * The person closed, cancelled or let time out the passkey prompt (`isPasskeyCancel` in
 * `@academorix/identity`, ui.md 5g.8 "A closed system prompt is not an error"): nothing turns red
 * and no error name shows. The sign-in goes back to where the person was: the address step sends
 * the emailed code (or asks for the address with one neutral line); the authenticator step points
 * to the app's code; any other step says the prompt closed and leaves its own way in.
 */
export function afterPasskeyCancel(step: Step, email: string): PasskeyCancelNext {
  if (step === "email")
    return passkeyFallback(email) === "send_code"
      ? { kind: "send_code" }
      : { kind: "notice", line: "ops.signIn.passkeyFallback", focusEmail: true };
  if (step === "code")
    return { kind: "notice", line: "ops.confirm.passkeyCancelledCode", focusEmail: false };
  return { kind: "notice", line: "auth.signIn.error.passkeyCancelled", focusEmail: false };
}

/** The second-factor step the person can switch to. */
export const otherFactor = (step: "code" | "backup"): "code" | "backup" =>
  step === "code" ? "backup" : "code";

/** The digit blocks a keyboard may type: Arabic-Indic, Persian (Extended Arabic-Indic), full-width. */
const DIGIT_ZEROS = [0x0660, 0x06f0, 0xff10] as const;

/** Any of those digits as its Latin digit (SI35); everything else is left as typed. */
export function latinDigits(value: string): string {
  return value.replace(/[\u0660-\u0669\u06F0-\u06F9\uFF10-\uFF19]/g, (d) => {
    const code = d.charCodeAt(0);
    const zero = DIGIT_ZEROS.find((z) => code >= z && code <= z + 9)!;
    return String(code - zero);
  });
}

/**
 * The code field accepts these characters while typing, so a non-Latin digit reaches the
 * normaliser instead of being dropped by the field (normalise first, then validate).
 */
export const CODE_INPUT_PATTERN = "^[0-9\u0660-\u0669\u06F0-\u06F9\uFF10-\uFF19]*$";

/**
 * A code as typed: an authenticator code is six digits, typed as Latin, Arabic-Indic (٠-٩),
 * Persian (۰-۹) or full-width (０-９) digits, normalised to Latin; a backup code is kept as
 * printed.
 */
export function cleanCode(step: "code" | "backup", value: string): string {
  if (step === "backup") return value.trim().slice(0, 32);
  return latinDigits(value).replace(/\D/g, "").slice(0, 6);
}

export const codeComplete = (step: "code" | "backup", value: string): boolean =>
  step === "code" ? /^\d{6}$/.test(value) : value.trim().length >= 6;

export type Problem =
  | "credentials"
  | "invalid_code"
  | "rate_limited"
  | "network"
  | "expired"
  | "cancelled"
  | "generic";

export interface Classified {
  problem: Problem;
  /** The server's own words for a failure we have no better line for (shown as is). */
  detail: string | null;
}

const field = (e: unknown, key: string): unknown =>
  e !== null && typeof e === "object" ? (e as Record<string, unknown>)[key] : undefined;

/** An identity (Better Auth) or API error → which problem line to show. Never throws. */
export function classify(e: unknown): Classified {
  const code = field(e, "code");
  const status = field(e, "status");
  const message = field(e, "message");
  const detail =
    typeof message === "string" && message.trim() ? message.trim().slice(0, 200) : null;
  const named = field(e, "name") === "IdentityError";
  if (e instanceof TypeError || status === 0 || (named && code === "network"))
    return { problem: "network", detail: null };
  if (code === "invalid_credentials") return { problem: "credentials", detail: null };
  if (code === "invalid_code") return { problem: "invalid_code", detail: null };
  if (code === "rate_limited" || code === "resource_exhausted")
    return { problem: "rate_limited", detail: null };
  if (code === "link_expired") return { problem: "expired", detail: null };
  if (code === "cancelled") return { problem: "cancelled", detail: null };
  return { problem: "generic", detail };
}
