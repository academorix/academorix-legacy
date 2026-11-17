/*
 * Operator sign-in rules (pure). The server decides everything that matters (the roster, the
 * second factor); this keeps the flow's steps and the wording of a failure in one place. There is
 * no password. Nothing here holds, stores or logs a code or a token.
 */

/** email → the six-digit code mailed to it. A passkey is the other way in, from any step. */
export type Step = "email" | "code";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const validEmail = (value: string): boolean =>
  EMAIL.test(value.trim()) && value.trim().length <= 254;

export interface OutcomeLike {
  status: string;
}

/** What a passkey answer leads to: the session, or nothing usable (never a second prompt here). */
export function afterSignIn(outcome: OutcomeLike): "signed_in" | "failed" {
  return outcome.status === "signed_in" ? "signed_in" : "failed";
}

/**
 * A code as typed: six digits (Latin or Arabic-Indic) for an emailed or authenticator code; a
 * backup code is kept as printed.
 */
export function cleanCode(step: "code" | "backup", value: string): string {
  if (step === "backup") return value.trim().slice(0, 32);
  const latin = value.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660));
  return latin.replace(/\D/g, "").slice(0, 6);
}

export const codeComplete = (step: "code" | "backup", value: string): boolean =>
  step === "code" ? /^\d{6}$/.test(value) : value.trim().length >= 6;

/** The wait before "Send a new code" is offered again: the server's cooldown, 45 s if unreadable. */
export function resendWait(resendInSeconds: unknown): number {
  return typeof resendInSeconds === "number" && resendInSeconds > 0
    ? Math.min(Math.ceil(resendInSeconds), 300)
    : 45;
}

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
