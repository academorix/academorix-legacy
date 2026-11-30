import { fromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import { getOrm } from "../../../database/orm";
import {
  CODE_TTL_MINUTES,
  codeMatches,
  MAX_SENDS_PER_HOUR,
  newCode,
  nextSendAt,
  replyToState,
  sendsInWindow,
  type ReplyToRow,
} from "../functions/reply-to-rules.function";

/*
 * Spec 057 §4.3 (V.7): the `reply_to_verifications` row of an academy (one per academy, RLS).
 * Every statement runs under withTenant for the tenant the caller's AuthData (or the settings
 * event) names; the tenant is never client input. The code is hashed before it is stored.
 */

const SELECT = `SELECT address, status, code_hash, code_salt, expires_at, attempts, last_sent_at,
  sends_window_start, sends_in_window, verified_at FROM reply_to_verifications`;

const one = async (em: EntityManager, tenantUuid: string, lock = false) => {
  const [row] = await em.execute<ReplyToRow[]>(
    `${SELECT} WHERE tenant_id = ?::uuid${lock ? " FOR UPDATE" : ""}`,
    [tenantUuid],
  );
  return row ?? null;
};

/** The academy's verification row, or null when it never had one. */
export async function replyToRow(tenantId: string): Promise<ReplyToRow | null> {
  const tenantUuid = fromPublicId("tenant", tenantId);
  return withTenant(await getOrm(), { tenantID: tenantId }, (em) => one(em, tenantUuid));
}

export type IssueResult =
  /** A new code is stored for `address`; mail `code` to it. */
  | { kind: "issued"; code: string; salt: string }
  /** `save` only: the row is already for this address (a redelivered event, a re-save). */
  | { kind: "unchanged" }
  /** The address is already verified. */
  | { kind: "verified" }
  /** The 60 s wait or the hourly cap; nothing was sent. `save` still records the new address. */
  | { kind: "wait"; until: Date };

/**
 * Store a fresh code for `address`.
 *
 *   save    the setting changed: a no-op when the row is already for this address; otherwise
 *           the row moves to the new address as `pending` (the old verification is dropped) and
 *           a code is issued unless the academy's hourly cap is used up.
 *   manual  a member asked for a code: refused while the address is verified, inside the 60 s
 *           wait, or over the hourly cap.
 */
export async function issueReplyToCode(
  tenantId: string,
  address: string,
  mode: "save" | "manual",
  by: string | null,
  now = new Date(),
): Promise<IssueResult> {
  const tenantUuid = fromPublicId("tenant", tenantId);
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    // One issuer per academy at a time: the settings-changed subscription and a direct save (or a
    // Pub/Sub redelivery) can run together, and before the first code there is no row to lock, so
    // both would insert and the second would replace the first's code. The second now waits, sees
    // the pending row for the same address and answers `unchanged`.
    await em.execute("SELECT pg_advisory_xact_lock(hashtext(?))", [`reply-to:${tenantUuid}`]);
    const row = await one(em, tenantUuid, true);
    const same = row?.address === address;
    if (mode === "save" && same) return { kind: "unchanged" };
    if (same && row?.status === "verified") return { kind: "verified" };
    const sent = sendsInWindow(row, now);
    const capped = sent >= MAX_SENDS_PER_HOUR;
    const until = mode === "manual" ? nextSendAt(row, now) : capped ? nextSendAt(row, now) : null;
    if (until && mode === "manual") return { kind: "wait", until };
    const windowStart = sent > 0 && row?.sends_window_start ? row.sends_window_start : now;
    const issued = until ? null : newCode();
    await em.execute(
      `INSERT INTO reply_to_verifications (tenant_id, address, status, code_hash, code_salt,
         expires_at, attempts, last_sent_at, sends_window_start, sends_in_window, verified_at,
         verified_by, requested_by, updated_at)
       VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, 'pending', ?, ?, ?, 0,
         ?, ?, ?, NULL, NULL, ?, now())
       ON CONFLICT (tenant_id) DO UPDATE SET
         address = EXCLUDED.address, status = 'pending', code_hash = EXCLUDED.code_hash,
         code_salt = EXCLUDED.code_salt, expires_at = EXCLUDED.expires_at, attempts = 0,
         last_sent_at = EXCLUDED.last_sent_at, sends_window_start = EXCLUDED.sends_window_start,
         sends_in_window = EXCLUDED.sends_in_window, verified_at = NULL, verified_by = NULL,
         requested_by = EXCLUDED.requested_by, updated_at = now()`,
      [
        address,
        issued?.hash ?? null,
        issued?.salt ?? null,
        issued ? new Date(now.getTime() + CODE_TTL_MINUTES * 60_000) : null,
        issued ? now : (row?.last_sent_at ?? null),
        issued ? windowStart : (row?.sends_window_start ?? null),
        issued ? sent + 1 : (row?.sends_in_window ?? 0),
        by,
      ],
    );
    return issued
      ? { kind: "issued", code: issued.code, salt: issued.salt }
      : { kind: "wait", until: until! };
  });
}

/**
 * The setting was cleared: forget the address, its code and its verification. The row stays for
 * the hourly send counter only. Answers whether anything changed.
 */
export async function clearReplyTo(tenantId: string): Promise<boolean> {
  const tenantUuid = fromPublicId("tenant", tenantId);
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const rows = await em.execute<{ tenant_id: string }[]>(
      `UPDATE reply_to_verifications SET address = '', status = 'pending', code_hash = NULL,
         code_salt = NULL, expires_at = NULL, attempts = 0, verified_at = NULL, verified_by = NULL,
         requested_by = NULL, updated_at = now()
       WHERE tenant_id = ?::uuid AND address <> '' RETURNING tenant_id`,
      [tenantUuid],
    );
    return rows.length > 0;
  });
}

export type ConfirmResult =
  | { kind: "verified"; first: boolean }
  /** No row for this address: nothing is waiting for a code. */
  | { kind: "nothing" }
  /** The code ran out, or its wrong-code allowance is used up: a new code is needed. */
  | { kind: "expired" }
  | { kind: "mismatch"; attemptsLeft: number };

/**
 * Check a typed code against the academy's pending row for `address`. A wrong code is counted
 * (the count is committed before the caller refuses); the right one marks the row verified and
 * drops the code so it works once.
 */
export async function confirmReplyToCode(
  tenantId: string,
  address: string,
  code: string,
  by: string,
  now = new Date(),
): Promise<ConfirmResult> {
  const tenantUuid = fromPublicId("tenant", tenantId);
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const row = await one(em, tenantUuid, true);
    if (!row || row.address !== address) return { kind: "nothing" };
    if (row.status === "verified") return { kind: "verified", first: false };
    const state = replyToState(address, row, now);
    if (!state.codeUsable) return { kind: "expired" };
    if (!codeMatches(row, code)) {
      await em.execute(
        `UPDATE reply_to_verifications SET attempts = attempts + 1, updated_at = now()
         WHERE tenant_id = ?::uuid`,
        [tenantUuid],
      );
      return { kind: "mismatch", attemptsLeft: state.attemptsLeft - 1 };
    }
    await em.execute(
      `UPDATE reply_to_verifications SET status = 'verified', verified_at = ?, verified_by = ?,
         code_hash = NULL, code_salt = NULL, expires_at = NULL, attempts = 0, updated_at = now()
       WHERE tenant_id = ?::uuid`,
      [now, by, tenantUuid],
    );
    return { kind: "verified", first: true };
  });
}
