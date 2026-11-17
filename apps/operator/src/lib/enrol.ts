/*
 * Two-step verification enrolment on `ops.` (pure helpers). The identity endpoints are Better
 * Auth's own (`/auth/two-factor/*`, `/auth/passkey/*`): they need a session, not an academy, so an
 * operator with no academy can use them. The secret and the backup codes only ever live in
 * component state: never storage, a URL, a log or a query key.
 */

/** choose → (scan → codes) → done; the passkey path goes choose → passkey → done. */
export type EnrolStep = "choose" | "scan" | "codes" | "passkey" | "done";

export interface TotpSetup {
  /** The otpauth:// link (what the QR code encodes). */
  uri: string;
  /** The base32 secret, for typing by hand. */
  secret: string;
}

/** The base32 secret in an `otpauth://` link; null when the link is not one or has none. */
export function parseTotpUri(uri: string): TotpSetup | null {
  try {
    const url = new URL(uri);
    if (url.protocol !== "otpauth:") return null;
    const secret = url.searchParams.get("secret");
    return secret ? { uri, secret } : null;
  } catch {
    return null;
  }
}

/** `JBSW Y3DP …`: the key in groups of four, easier to read and type. */
export const groupSecret = (secret: string): string =>
  secret
    .replace(/\s+/g, "")
    .replace(/(.{4})/g, "$1 ")
    .trim();

/** The text of the downloaded backup-codes file. */
export function backupCodesText(codes: readonly string[], date: Date): string {
  return `Academorix Ops backup codes\n${date.toISOString().slice(0, 10)}\n\n${codes.join("\n")}\n`;
}

/**
 * Whether a passkey can be made on this page: the browser has WebAuthn, and the page is a secure
 * context. (The server side is the relying-party id and the allowed origins, which cover `ops.`.)
 */
export function passkeysSupported(env: {
  hasWebAuthn: boolean;
  isSecureContext: boolean;
}): boolean {
  return env.hasWebAuthn && env.isSecureContext;
}

export type EnrolProblem = "closed" | "code" | "rate_limited" | "network" | "generic";

/** An identity error from the enrolment calls → which line to show. */
export function enrolProblem(code: string | undefined, status?: number): EnrolProblem {
  if (status === 0) return "network";
  // The server refuses enrolment outside an invited operator's window (and with no proved factor).
  if (status === 403) return "closed";
  if (code === "invalid_code") return "code";
  if (code === "rate_limited") return "rate_limited";
  if (code === "network") return "network";
  return "generic";
}
