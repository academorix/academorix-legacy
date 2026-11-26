/*
 * Passwordless sign-in to Ops, the page's rules (pure; the browser APIs are passed in). The
 * server decides everything that matters: who gets an email, whether a link or a code is good,
 * and that the session it makes opens nothing until a second factor is proved.
 *
 * The page keeps one thing between asking and finishing: a random verifier, in this tab's
 * session storage for ten minutes, next to the address that was typed. The server only ever sees
 * its SHA-256 (the "challenge") until the code is used; that is what makes the emailed code work
 * only where it was asked for. Neither the link's token nor the code is ever stored here.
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
export const newVerifier = (
  random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer>,
): string => toBase64Url(random(new Uint8Array(32)));

/** The challenge the server stores: SHA-256 of the verifier, base64url. */
export async function challengeOf(
  verifier: string,
  digest: (data: Uint8Array<ArrayBuffer>) => Promise<ArrayBuffer>,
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

/** Where the emailed link lands (`<ops>/sign-in/link#t=…`, identity operator-sign-in.ts). */
export const LINK_PATH = "/sign-in/link";
/** Where the page goes once the link's fragment is read: the plain sign-in address. */
export const SIGN_IN_PATH = "/sign-in";

/** The link page's address, with or without a trailing slash (`/sign-in/link/`). */
export const isLinkPath = (pathname: string): boolean => pathname.replace(/\/+$/, "") === LINK_PATH;

/**
 * Take the emailed link's fragment out of the address before anything else runs (ACA-2432): the
 * page loads, the session is read, and a failure there (an error screen) must not leave the token
 * in the address bar or the history. On the link page only; returns the fragment it took ("" when
 * none). The path stays, so the page still knows it was opened from the link.
 */
export function takeLinkFragment(
  location: { pathname: string; hash: string },
  history: { state: unknown; replaceState(state: unknown, unused: string, url: string): void },
): string {
  if (!isLinkPath(location.pathname) || !location.hash) return "";
  const hash = location.hash;
  history.replaceState(history.state, "", LINK_PATH);
  return hash;
}

export type LinkPlan =
  /** No usable token in the address: the ordinary sign-in. */
  | { kind: "none" }
  /** This tab has no live request (another browser, another tab, or it lapsed): use the code. */
  | { kind: "other_browser" }
  /** Finish the sign-in with the token and this tab's verifier. */
  | { kind: "redeem"; token: string; verifier: string };

/**
 * The emailed link opened in this tab: what to do with it. The token alone is not enough: the
 * server also wants the verifier this tab kept when it asked, so a link forwarded or opened in
 * another browser cannot sign anyone in (the code, typed in the asking tab, still works).
 */
export function linkPlan(hash: string, pendingRaw: string | null, now: number): LinkPlan {
  const token = tokenFromHash(hash);
  if (!token) return { kind: "none" };
  const pending = readPending(pendingRaw, now);
  return pending
    ? { kind: "redeem", token, verifier: pending.verifier }
    : { kind: "other_browser" };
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

export type CodeRefusal =
  /** A wrong code (or a used one). */
  | "invalid"
  /** The request's ten minutes are over: send a new code. */
  | "expired"
  /** Five wrong codes voided the request: send a new code. */
  | "too_many"
  /** The code was asked for elsewhere (another browser, or this tab lost its verifier). */
  | "other_browser"
  | "rate_limited"
  | "network"
  | "generic";

/**
 * Before the code is sent, what this tab can already tell (null = send it). Without the verifier
 * the server cannot match the code to a request: either the request lapsed or it was made
 * elsewhere (or, by another tab of this browser, for another address).
 */
export function codeBlocked(
  pending: Pending | null,
  email: string,
  expiresAt: number,
  now: number,
): CodeRefusal | null {
  if (now >= expiresAt) return "expired";
  if (!pending || pending.email.trim().toLowerCase() !== email.trim().toLowerCase())
    return "other_browser";
  return null;
}

/**
 * The server's refusal of a code → what to say. The server answers a lapsed request the same as a
 * wrong code (`OPERATOR_SIGN_IN_INVALID_CODE`), so the page's own clock tells "expired" apart.
 */
export function codeRefusal(e: unknown, expiresAt: number, now: number): CodeRefusal {
  const p = emailSignInProblem(e);
  if (p === "void") return "too_many";
  if (p === "invalid") return now >= expiresAt ? "expired" : "invalid";
  return p;
}

/** The line each refusal shows (message keys). */
export const CODE_REFUSAL_COPY = {
  invalid: "ops.signIn.codeRefused",
  expired: "ops.signIn.codeExpired",
  too_many: "ops.signIn.codeVoid",
  other_browser: "ops.signIn.otherBrowser",
  rate_limited: "auth.field.rateLimited",
  network: "auth.error.network",
  generic: "auth.signIn.error.generic",
} as const satisfies Record<CodeRefusal, string>;

/** A refused request for the email → its line (message key). The answer never names the address. */
export function requestProblemCopy(
  e: unknown,
): "auth.field.rateLimited" | "auth.error.network" | "ops.signIn.requestFailed" {
  const p = emailSignInProblem(e);
  return p === "rate_limited"
    ? "auth.field.rateLimited"
    : p === "network"
      ? "auth.error.network"
      : "ops.signIn.requestFailed";
}
