/*
 * Backup codes as the apps show them (ACA-2764). The server keeps the codes (hashed) and decides
 * everything; this only turns its answer (`GET /identity/me/security`: passkeys, two-step, unused
 * codes) into what Sign-in and security shows in the console, Ops and the mobile app, so the three
 * say the same thing: "6 of 10 left", a nudge at 2 or fewer, and "make new codes" when none are
 * left. The numbers match the server's (services/id/identity/src/modules/identity/actions/backup-code-rule.ts).
 */

/** How many codes one set holds. */
export const BACKUP_CODE_COUNT = 10;
/** At this many unused codes or fewer the apps nudge the person to make new ones. */
export const BACKUP_CODES_LOW = 2;

export interface BackupCodesStatusInput {
  passkeys: number;
  totp: boolean;
  /** The server's count; null when the account has no factor or it could not be counted. */
  backupCodesRemaining: number | null | undefined;
}

export interface BackupCodesView {
  /** The account has a passkey or an authenticator app (codes exist only beside one). */
  hasFactor: boolean;
  /** Unused codes, or null when unknown. */
  left: number | null;
  /** ≤ BACKUP_CODES_LOW left: nudge ("Only 2 left"). */
  low: boolean;
  /** None left: make new ones now. */
  none: boolean;
}

/** Pure: the backup-codes row's state from the server's answer. */
export function backupCodesView(s: BackupCodesStatusInput): BackupCodesView {
  const hasFactor = s.passkeys > 0 || s.totp === true;
  const left =
    hasFactor && typeof s.backupCodesRemaining === "number" && s.backupCodesRemaining >= 0
      ? s.backupCodesRemaining
      : null;
  return {
    hasFactor,
    left,
    low: left !== null && left <= BACKUP_CODES_LOW,
    none: left === 0,
  };
}
