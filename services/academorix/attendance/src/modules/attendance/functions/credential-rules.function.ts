// Academorix file contract:
// Purpose: credential rules function, part of the attendance module.
// Boundary: what credential-rules.function declares and nothing the rest of the attendance module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { createHash } from "node:crypto";

/*
 * Access credentials (blueprint §13.7): a wristband / card / QR a member taps at a gate.
 * The UID is not a secret — anyone with a reader can read it — so it is hashed only to keep
 * a stable lookup key that never shows the raw value; the last 4 are kept for the desk.
 */

export const CREDENTIAL_KINDS = ["nfc", "qr"] as const;
export const HOLDER_KINDS = ["athlete", "staff"] as const;
export type CredentialStatus = "issued" | "active" | "lost" | "revoked" | "replaced";
export type CredentialAction = "activate" | "reportLost" | "revoke" | "replace";

/** issued → active → lost / revoked → replaced. */
const TRANSITIONS: Record<CredentialAction, { from: CredentialStatus[]; to: CredentialStatus }> = {
  activate: { from: ["issued"], to: "active" },
  reportLost: { from: ["issued", "active"], to: "lost" },
  revoke: { from: ["issued", "active", "lost"], to: "revoked" },
  replace: { from: ["active", "lost", "revoked"], to: "replaced" },
};

/**
 * The status after `action`, `"same"` when already there (an idempotent no-op), or null when
 * the move is not allowed from `current`.
 */
export function nextCredentialStatus(
  current: string,
  action: CredentialAction,
): CredentialStatus | "same" | null {
  const t = TRANSITIONS[action];
  if (current === t.to) return "same";
  return (t.from as string[]).includes(current) ? t.to : null;
}

/** Upper-case hex / alphanumerics without separators (`04:a2:…` and `04A2…` are one band). */
export function normaliseUid(uid: string): string | null {
  const n = uid.replace(/[\s:-]/g, "").toUpperCase();
  return /^[A-Z0-9]{4,64}$/.test(n) ? n : null;
}

export function uidHash(normalised: string): string {
  return createHash("sha256").update(normalised).digest("hex");
}

/** A tap opens the register window: 30 min before the start until the end. */
export const CHECKIN_OPENS_BEFORE_MS = 30 * 60_000;

export function inCheckinWindow(
  s: { startsAt: string; endsAt: string; status: string },
  now: number,
): boolean {
  return (
    s.status !== "cancelled" &&
    Date.parse(s.startsAt) - CHECKIN_OPENS_BEFORE_MS <= now &&
    now < Date.parse(s.endsAt)
  );
}

/**
 * The mark a check-in tap gives (spec 057 V.27): present, or late once `lateAfterMinutes` have
 * passed since the start (minutes late counted from the start, capped at the mark's 600).
 */
export function checkInMark(
  startsAt: string,
  now: number,
  lateAfterMinutes: number,
): { status: "present" } | { status: "late"; minutesLate: number } {
  const minutes = Math.floor((now - Date.parse(startsAt)) / 60_000);
  return minutes > lateAfterMinutes && minutes >= 1
    ? { status: "late", minutesLate: Math.min(600, minutes) }
    : { status: "present" };
}
