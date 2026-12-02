import { api } from "encore.dev/api";
import { info } from "encore.dev/log";

import { db } from "../../../infra/database";
import { codeBrowserIdentifier, codeIdentifier } from "../functions/sign-in-code-rule.function";

/*
 * Sign-in residue (ACA-1450, ID-D12 follow-ups 13, 108, 122, 128, 131).
 *
 * Better Auth keeps its one-time values in `verification` and deletes a row only when it is read
 * again or replaced, so a link or code nobody uses stays for good. Those rows can carry a person:
 *   - `magic-link:<token>`        value = JSON `{ type, email, name }` (the plain address);
 *   - `reset-password:<token>`    value = the user id;
 *   - `delete-account-<token>`    value = the user id;
 *   - `phone-number-otp-<number>` the number in the identifier;
 *   - `sign-in-otp-<email>` and `sign-in-code-browser:<email>` (the typed code and its browser
 *     binding, sign-in-code.ts) the plain address in the identifier;
 *   - two-factor trust / attempt rows keyed by user id.
 * The Ops request rows (`operator_sign_in_requests`, migration 27: user id, link hash, code hash,
 * challenge) are swept only when the same flow writes again, and the account erase anonymises the
 * user row instead of deleting it, so the `ON DELETE CASCADE` never fires.
 *
 * Two fixes, both in identity's own database:
 *   1. `purgeSignInResidue` (daily cron, jobs.ts): every `verification` row and every Ops request
 *      row whose expiry passed more than an hour ago is deleted. Nothing reads an expired row:
 *      Better Auth and `password-policy.ts` both filter on the expiry.
 *   2. `eraseSignInResidue` (inside the account erase transaction): the erased account's live
 *      rows go at once, so its address, number or id is not left behind for up to their lifetime.
 *   3. ACA-2771: the same sweep ends email changes whose code ran out, deletes change rows 30 days
 *      after their window, and keeps the personal sign-in history to its 90 days.
 *   4. ACA-2770: the sweep deletes trusted devices whose time ran out (nothing accepts one), and the
 *      erase deletes the account's trusted devices (labels and times).
 */

/**
 * How long after its expiry a row is kept (in-flight requests finish against the live row). Sent as
 * text and cast in SQL (`::text::interval`): the Encore runtime cannot bind a parameter typed `interval`.
 */
export const RESIDUE_GRACE = "1 hour";

/**
 * ACA-2772: how long an account change's claim (`account_changes`, account-change.ts) is kept. It
 * only stops a retried hook or request from telling one change twice, which happens within minutes.
 */
export const ACCOUNT_CHANGE_KEEP = "30 days";

/**
 * ACA-2771: how long an email change's row is kept after its window ends (the code's time, the undo
 * window, or when it was withdrawn or undone): long enough to answer a support question, then gone.
 */
export const EMAIL_CHANGE_KEEP = "30 days";

/** ACA-2771: the personal sign-in history shows and keeps the last 90 days (sign-in-history-rule.ts). */
export const SIGN_IN_HISTORY_KEEP = "90 days";

/** `POST /internal/identity/purge-sign-in-residue` — the daily sweep (cron only). */
export const purgeSignInResidue = api(
  { expose: false, method: "POST", path: "/internal/identity/purge-sign-in-residue" },
  async (): Promise<{
    verification: number;
    operatorRequests: number;
    accountChanges: number;
    emailChanges: number;
    signInEvents: number;
    trustedDevices: number;
  }> => {
    const verification = await db.queryRow<{ n: number }>`
      WITH gone AS (
        DELETE FROM verification
        WHERE "expiresAt" < now() - ${RESIDUE_GRACE}::text::interval
        RETURNING 1)
      SELECT count(*)::int AS n FROM gone`;
    const operatorRequests = await db.queryRow<{ n: number }>`
      WITH gone AS (
        DELETE FROM operator_sign_in_requests
        WHERE expires_at < now() - ${RESIDUE_GRACE}::text::interval
        RETURNING 1)
      SELECT count(*)::int AS n FROM gone`;
    const accountChanges = await db.queryRow<{ n: number }>`
      WITH gone AS (
        DELETE FROM account_changes
        WHERE at < now() - ${ACCOUNT_CHANGE_KEEP}::text::interval
        RETURNING 1)
      SELECT count(*)::int AS n FROM gone`;
    const emailChanges = await db.queryRow<{ n: number }>`
      WITH gone AS (
        DELETE FROM email_changes
        WHERE status <> 'pending'
          AND GREATEST(code_expires_at, undo_until, ended_at) < now() - ${EMAIL_CHANGE_KEEP}::text::interval
        RETURNING 1)
      SELECT count(*)::int AS n FROM gone`;
    // A pending change whose code ran out long ago: withdrawn by time.
    await db.exec`
      UPDATE email_changes SET status = 'cancelled', ended_at = now()
      WHERE status = 'pending' AND code_expires_at < now() - ${RESIDUE_GRACE}::text::interval`;
    const signInEvents = await db.queryRow<{ n: number }>`
      WITH gone AS (
        DELETE FROM sign_in_events
        WHERE occurred_at < now() - ${SIGN_IN_HISTORY_KEEP}::text::interval
        RETURNING 1)
      SELECT count(*)::int AS n FROM gone`;
    const trustedDevices = await db.queryRow<{ n: number }>`
      WITH gone AS (
        DELETE FROM trusted_devices
        WHERE expires_at < now() - ${RESIDUE_GRACE}::text::interval
        RETURNING 1)
      SELECT count(*)::int AS n FROM gone`;
    const out = {
      verification: verification?.n ?? 0,
      operatorRequests: operatorRequests?.n ?? 0,
      accountChanges: accountChanges?.n ?? 0,
      emailChanges: emailChanges?.n ?? 0,
      signInEvents: signInEvents?.n ?? 0,
      trustedDevices: trustedDevices?.n ?? 0,
    };
    // Counts only: never an identifier, address or id.
    info("sign-in residue purged", out);
    return out;
  },
);

type Tx = Awaited<ReturnType<typeof db.begin>>;

/** What the erase job read about the account before anonymising it. */
export interface ResidueOwner {
  /** The internal user id (`user.id`, the value Better Auth writes into its rows). */
  id: string;
  /** The address the account had (magic-link rows hold it as typed, so it is compared lower-cased). */
  email: string | null;
  /** The account's phone number, if it had one (E.164). */
  phoneNumber: string | null;
}

/**
 * Delete the account's sign-in residue inside the erase transaction `tx`: `verification` rows that
 * carry its id (reset, delete-account, two-factor trust), its address (magic links, the typed code
 * and the code's browser binding) or its number (phone codes), and its Ops request rows. A
 * magic-link value is JSON written by Better Auth; the CASE keeps the cast away from every other
 * row's value (and from a magic-link value that is not an object).
 */
export async function eraseSignInResidue(tx: Tx, owner: ResidueOwner): Promise<void> {
  const email = owner.email?.trim().toLowerCase() || null;
  const phoneIdentifier = owner.phoneNumber ? `phone-number-otp-${owner.phoneNumber}` : null;
  const codeRow = email ? codeIdentifier(email) : null;
  const codeBrowserRow = email ? codeBrowserIdentifier(email) : null;
  await tx.exec`
    DELETE FROM verification
    WHERE value = ${owner.id}
       OR (${email}::text IS NOT NULL
           AND CASE WHEN identifier LIKE 'magic-link:%' AND left(value, 1) = '{'
                    THEN lower(value::jsonb ->> 'email') END = ${email}::text)
       OR (${codeRow}::text IS NOT NULL
           AND identifier IN (${codeRow}::text, ${codeBrowserRow}::text))
       OR (${phoneIdentifier}::text IS NOT NULL AND identifier = ${phoneIdentifier}::text)`;
  await tx.exec`DELETE FROM operator_sign_in_requests WHERE user_id = ${owner.id}`;
  // ACA-2772: the account's told changes and the countries it signed in from (hashes only).
  await tx.exec`DELETE FROM account_changes WHERE user_id = ${owner.id}`;
  await tx.exec`DELETE FROM known_countries WHERE user_id = ${owner.id}`;
  // ACA-2771: the account's address changes (its addresses, old and new) and its sign-in history
  // (device labels, countries): the erase anonymises the user row, so no cascade removes them.
  await tx.exec`DELETE FROM email_changes WHERE user_id = ${owner.id}`;
  await tx.exec`DELETE FROM sign_in_events WHERE user_id = ${owner.id}`;
  // ACA-2770: the account's trusted devices (coarse labels and times; the tokens are only hashes).
  await tx.exec`DELETE FROM trusted_devices WHERE user_id = ${owner.id}`;
}
