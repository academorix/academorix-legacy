/** Stable identity error codes. UI copy is chosen by the app from the code. */
export type IdentityErrorCode =
  /** Wrong password / code / link, or an unknown account — deliberately not distinguished. */
  | "invalid_credentials"
  /** A 2FA code was wrong or expired. */
  | "invalid_code"
  /** The magic link / verification token is used or expired. */
  | "link_expired"
  /** The session is missing or no longer valid. */
  | "unauthenticated"
  /** `switchTenant` named a tenant the caller isn't a member of (no existence leak). */
  | "not_a_member"
  /** A console-only staff account tried to sign in on mobile. */
  | "console_only"
  /** An app-only account (family, coach, athlete) tried to open the console. */
  | "app_only"
  /** The method isn't enabled for this identifier / surface / device. */
  | "method_unavailable"
  /** The user cancelled a passkey / social / biometric prompt. */
  | "cancelled"
  | "rate_limited"
  | "network"
  /** The server answered 5xx (it failed, not the caller): retry, never show its text. */
  | "server"
  | "unknown";

export class IdentityError extends Error {
  readonly code: IdentityErrorCode;
  /** The provider's own error code (e.g. a WebAuthn `ERROR_INVALID_RP_ID`), for diagnostics. */
  readonly detail: string | undefined;
  /** `rate_limited`: seconds until a retry may succeed (the server's Retry-After), when known. */
  readonly retryAfter: number | null;
  constructor(
    code: IdentityErrorCode,
    message?: string,
    detail?: string,
    retryAfter: number | null = null,
  ) {
    super(message ?? code);
    this.name = "IdentityError";
    this.code = code;
    this.detail = detail;
    this.retryAfter = retryAfter;
  }
}

export function isIdentityError(e: unknown, code?: IdentityErrorCode): e is IdentityError {
  return e instanceof IdentityError && (code === undefined || e.code === code);
}
