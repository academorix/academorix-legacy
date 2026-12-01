import type { Idempotent } from "../idempotency";
import type { PasskeyFailureReport } from "../platform/passkey-failure";

/*
 * The session lock and the passkey step-up on the existing session (CTO 27 Nov 2026; ui.md "Lock
 * screen (console and Ops)"). The server is the authority: a locked session is refused every
 * endpoint but reading the session, unlocking and locking (`session_locked`); a second factor
 * proved on the SAME session afterwards unlocks it. Unlocking never makes a new session.
 */

/** Why a session was locked. */
export type LockReason = "manual" | "idle";

export interface SessionLockStatus {
  /** This session is locked: only unlocking, signing out and reading the session answer. */
  locked: boolean;
  /** The active academy's idle lock in minutes (the setting `security.idleLock.minutes`, 5 to 60). */
  idleLockMinutes: number;
}

/** PublicKeyCredentialRequestOptionsJSON, as the server sends it (ids and the challenge base64url). */
export interface PasskeyRequestOptions {
  challenge: string;
  rpId?: string;
  timeout?: number;
  userVerification?: string;
  allowCredentials?: { id: string; type: string; transports?: string[] }[];
}

/** AuthenticationResponseJSON, as the browser's assertion is sent back (base64url fields). */
export interface PasskeyAssertion {
  id: string;
  rawId: string;
  type: "public-key";
  authenticatorAttachment?: "platform" | "cross-platform";
  response: {
    clientDataJSON: string;
    authenticatorData: string;
    signature: string;
    userHandle?: string;
  };
}

export interface SessionLockApi {
  /** `GET /identity/me/session-lock` — whether this session is locked, and the academy's idle lock. */
  sessionLock(): Promise<SessionLockStatus>;
  /**
   * `POST /identity/me/session-lock` — lock this session now (Lock, ⌘L, or the idle timer). Every
   * other endpoint then answers `session_locked` until a second factor is proved again.
   */
  lockSession(input: Idempotent & { reason?: LockReason }): Promise<{ locked: boolean }>;
  /**
   * `POST /identity/me/step-up/passkey/options` — the request options for a passkey step-up on this
   * session (this account's passkeys only, a 2-minute ceremony, a single-use challenge).
   */
  passkeyStepUpOptions(): Promise<{ options: PasskeyRequestOptions }>;
  /**
   * `POST /identity/me/step-up/passkey/verify` — prove the factor with one assertion: the session's
   * `secondFactorAt` is stamped (it unlocks a locked session and confirms a sensitive change). The
   * wrong-code limits of the code step-up apply.
   */
  confirmSecondFactorWithPasskey(
    input: Idempotent & { response: PasskeyAssertion },
  ): Promise<{ confirmedAt: string }>;
  /**
   * `POST /identity/passkey/client-failed` — a passkey ceremony failed in the browser (ACA-2765):
   * value-free (the ceremony, the error name read against the shared list, the app; the server adds
   * the host) and recorded as `passkey.client_failed`. This session admits it. Changes nothing.
   */
  reportPasskeyFailure(input: PasskeyFailureReport): Promise<{ recorded: boolean }>;
}
