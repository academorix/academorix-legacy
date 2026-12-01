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
  /** The session must prove a second factor first (a code from the authenticator app). */
  | "second_factor_required"
  /**
   * The account belongs to an organization that signs in only through its own single sign-on
   * (`realm` names it): every other way in is refused by the server.
   */
  | "sso_required"
  /**
   * A guest of an organization that requires single sign-on (an address off its verified domains)
   * holds an owner or admin role there: refused every way in until an owner changes the role
   * (`realm` names the organization; owner decision option A, FIG-88).
   */
  | "guest_role_refused"
  /**
   * A desktop app's own window tried to sign in in place; it signs in through the system browser
   * instead (identity desktop-window-guard.ts, ACA-2854). Never shown as a wrong password.
   */
  | "use_browser"
  /** The user cancelled a passkey / social / biometric prompt. */
  | "cancelled"
  | "rate_limited"
  | "network"
  | "unknown";

/** The realm a refusal names: an organization and its single sign-on's label ("Microsoft Entra ID"). */
export interface IdentityErrorRealm {
  name: string;
  sso: string | null;
}

export class IdentityError extends Error {
  readonly code: IdentityErrorCode;
  /** The provider's own error code (e.g. a WebAuthn `ERROR_INVALID_RP_ID`), for diagnostics. */
  readonly detail: string | undefined;
  /** `sso_required` / `guest_role_refused`: the organization the refusal is about. */
  readonly realm: IdentityErrorRealm | undefined;
  constructor(
    code: IdentityErrorCode,
    message?: string,
    detail?: string,
    realm?: IdentityErrorRealm,
  ) {
    super(message ?? code);
    this.name = "IdentityError";
    this.code = code;
    this.detail = detail;
    this.realm = realm;
  }
}

export function isIdentityError(e: unknown, code?: IdentityErrorCode): e is IdentityError {
  return e instanceof IdentityError && (code === undefined || e.code === code);
}
