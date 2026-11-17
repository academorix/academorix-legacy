/*
 * Passwordless sign-in to Ops, the page's rules (pure; the browser APIs are passed in). The
 * server decides everything that matters: who gets an email, whether a link or a code is good,
 * and that the session it makes opens nothing until a second factor is proved.
 *
 * The page keeps one thing between asking and finishing: a random verifier, in this browser's
 * local storage for ten minutes, next to the address that was typed. The server only ever sees
 * its SHA-256 (the "challenge") until the link or the code is used; that is what makes the
 * emailed link and code work only in the browser that asked. Neither the link's token nor the
 * code is ever stored here.
 */

export const PENDING_KEY = "academorix.ops.signin";
/** How long the emailed link and code live (the server enforces it; this only tidies up). */
export const PENDING_TTL_MS = 10 * 60_000;

export interface Pending {
  verifier: string;
  email: string;
  /** When the email was asked for (ms). */
  at: number;
}

const toBase64Url = (bytes: Uint8Array): string => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

/** A fresh verifier: 32 random bytes, base64url. */
export const newVerifier = (random: (bytes: Uint8Array) => Uint8Array): string =>
  toBase64Url(random(new Uint8Array(32)));

/** The challenge the server stores: SHA-256 of the verifier, base64url. */
export async function challengeOf(
  verifier: string,
  digest: (data: Uint8Array) => Promise<ArrayBuffer>,
): Promise<string> {
  return toBase64Url(new Uint8Array(await digest(new TextEncoder().encode(verifier))));
}

/** The stored request, or null when there is none, it is malformed, or it is too old to work. */
export function readPending(raw: string | null, now: number): Pending | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<Pending>;
    if (
      typeof p.verifier !== "string" ||
      !/^[A-Za-z0-9_-]{43}$/.test(p.verifier) ||
      typeof p.email !== "string" ||
      typeof p.at !== "number" ||
      now - p.at > PENDING_TTL_MS ||
      p.at > now + 60_000
    )
      return null;
    return { verifier: p.verifier, email: p.email, at: p.at };
  } catch {
    return null;
  }
}

/** The token in the emailed link's fragment (`#t=…`), or null. It never leaves the page. */
export function tokenFromHash(hash: string): string | null {
  const t = new URLSearchParams(hash.replace(/^#/, "")).get("t");
  return t && /^[A-Za-z0-9_-]{20,128}$/.test(t) ? t : null;
}

/** Seconds left before "Resend email" may be pressed again (0 = now). */
export function resendLeft(sentAt: number, now: number, cooldownSeconds: number): number {
  return Math.max(0, Math.ceil(cooldownSeconds - (now - sentAt) / 1000));
}

/** The emailed code as typed or pasted: digits only, six at most ("123 456" pastes fine). */
export const cleanEmailCode = (value: string): string => value.replace(/\D/g, "").slice(0, 6);
export const emailCodeComplete = (value: string): boolean => /^\d{6}$/.test(value);

const field = (e: unknown, key: string): unknown =>
  e !== null && typeof e === "object" ? (e as Record<string, unknown>)[key] : undefined;

export type EmailSignInProblem =
  /** The link was opened in a browser that did not ask for it. */
  | "other_browser"
  /** Five wrong codes: this request is void, ask for a new email. */
  | "void"
  /** A wrong, used or expired link or code. */
  | "invalid"
  | "rate_limited"
  | "network"
  | "generic";

/** An identity error from the request, link or code call → which line to show. Never throws. */
export function emailSignInProblem(e: unknown): EmailSignInProblem {
  const code = field(e, "code");
  const detail = String(field(e, "detail") ?? "");
  if (e instanceof TypeError || code === "network") return "network";
  if (code === "rate_limited") return "rate_limited";
  if (detail === "OPERATOR_LINK_OTHER_BROWSER") return "other_browser";
  if (detail === "OPERATOR_SIGN_IN_VOID") return "void";
  if (code === "invalid_code" || code === "link_expired" || detail.startsWith("OPERATOR_SIGN_IN"))
    return "invalid";
  return "generic";
}

export type PasskeyProblem =
  /** Nothing was chosen: no passkey for Ops on this device, or the prompt was closed. */
  "none_used" | "unsupported" | "network" | "generic";

/**
 * A failed passkey sign-in → what to say. The browser does not tell a page whether the device
 * has a passkey (by design), so "closed the prompt" and "there is none here" are one message
 * that names the other way in.
 */
export function passkeyProblem(e: unknown, errorName: string): PasskeyProblem {
  const code = field(e, "code");
  if (e instanceof TypeError || code === "network") return "network";
  if (code === "cancelled" || errorName === "NotAllowedError" || errorName === "AbortError")
    return "none_used";
  if (errorName === "NotSupportedError" || errorName === "SecurityError") return "unsupported";
  return "generic";
}

/** Whether an enrolment call was refused because the operator is not in the invited state. */
export const enrolmentNotInvited = (e: unknown): boolean =>
  String(field(e, "detail") ?? "") === "OPERATOR_ENROLMENT_NOT_INVITED";
