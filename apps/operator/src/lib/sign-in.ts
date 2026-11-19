/*
 * Operator sign-in rules (pure). The server decides everything that matters (password, second
 * factor, the roster); this keeps the flow's steps and the wording of a failure in one place.
 * Nothing here holds, stores or logs a password, code or token.
 */

/** email → password → (code | backup) once the account asks for a second factor. */
export type Step = "email" | "password" | "code" | "backup";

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

/** What a password answer (or a passkey answer) leads to. */
export function afterSignIn(outcome: OutcomeLike): AfterSignIn {
  if (outcome.status === "signed_in") return { kind: "signed_in" };
  if (outcome.status === "two_factor_required") {
    const factors = outcome.factors ?? [];
    const authenticator = factors.length === 0 || factors.some((f) => f === "totp" || f === "otp");
    return { kind: "second_factor", step: authenticator ? "code" : "backup" };
  }
  return { kind: "failed" };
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

/** The reset page: a spent or expired link, from the server's refusal. */
export function resetLinkExpired(e: unknown): boolean {
  if (classify(e).problem === "expired") return true;
  const code = field(e, "code");
  const message = String(field(e, "message") ?? "").toLowerCase();
  return (
    (code === "invalid_argument" || code === "failed_precondition") &&
    (message.includes("expired") || message.includes("invalid"))
  );
}
