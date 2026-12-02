import { createHash } from "node:crypto";

import { passkeyReportChallenges } from "../../../infra/cache";

/*
 * The sign-in passkey challenges this server issued to someone with no session yet (ACA-2765),
 * remembered by their SHA-256 for 10 minutes so the signed-out page that runs the ceremony may
 * report its failure once (passkey-client-report.ts). Remembered where they are issued: Better
 * Auth's browser options (security-hooks.ts) and the app's native options (passkey-sign-in.ts).
 * No other import, so Better Auth's hooks can use it without a cycle.
 */

/** How long a remembered challenge admits one report. */
export const REPORT_CHALLENGE_TTL_MS = 10 * 60_000;

/** A WebAuthn challenge as issued (base64url); anything else is not one of ours. */
const CHALLENGE_SHAPE = /^[A-Za-z0-9_-]{16,256}$/;

/** The SHA-256 a ceremony's challenge is remembered by (never the challenge itself). */
export const reportChallengeHash = (challenge: string): string =>
  createHash("sha256").update(challenge).digest("base64url");

/**
 * Remember a sign-in challenge the server just issued, so the signed-out page that runs it may
 * report its failure once. Best effort: a cache failure never fails the ceremony.
 */
export async function rememberReportChallenge(challenge: unknown): Promise<void> {
  if (typeof challenge !== "string" || !CHALLENGE_SHAPE.test(challenge)) return;
  await passkeyReportChallenges
    .set({ hash: reportChallengeHash(challenge) }, { issuedAt: Date.now() })
    .catch(() => undefined);
}

/** Spend a remembered challenge: true once, for a challenge this server issued in the window. */
export async function spendReportChallenge(challenge: string | undefined): Promise<boolean> {
  if (!challenge || !CHALLENGE_SHAPE.test(challenge)) return false;
  // Single use, atomically (GETDEL): of two reports racing on one challenge only one finds it.
  const found = await passkeyReportChallenges
    .getAndDelete({ hash: reportChallengeHash(challenge) })
    .catch(() => undefined);
  return found !== undefined && Date.now() - found.issuedAt <= REPORT_CHALLENGE_TTL_MS;
}
