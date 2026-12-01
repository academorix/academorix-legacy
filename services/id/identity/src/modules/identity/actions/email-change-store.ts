import { randomBytes } from "node:crypto";

import { normalizeEmail } from "@academorix/identity";
import type { Transaction } from "encore.dev/storage/sqldb";

import { db } from "../../../database/database";
import { changeCodeHash, domainOf } from "./email-change-rule";
import { authSecret } from "../services/secrets.service";
import { forgetAllDevicesIn } from "./trusted-device-store";

/*
 * Change email (ACA-2771): what the database answers, shared by the endpoints (email-change.ts,
 * email-change-proposal.ts), Better Auth's account-creation hook (better-auth.ts) and the sign-up
 * gate (signup-gate.ts). No Better Auth import here, so the hook can read it without a cycle.
 *
 * An address is HELD while a confirmed change's undo window is open (migration 54): it was this
 * account's address a few days ago and "This wasn't me" must be able to put it back, so no other
 * account may be created with it or move to it until the window closes. And while it is a merged
 * account's alias (ACA-2777, migration 56): 90 days after a merge, the address that was not kept.
 */

/**
 * SQL shared by the plain and the in-transaction reads (Encore's `db` is only ever called). ACA-2777:
 * the address a merge did not keep is held the same way while it is the kept account's alias (90
 * days, migration 56): an invite to it reaches that account, and no other account takes it.
 */
const HELD_SQL = `
  SELECT EXISTS (
    SELECT 1 FROM email_changes
    WHERE status = 'confirmed' AND lower(previous_email) = $1 AND undo_until > now()
      AND ($2::text IS NULL OR user_id <> $2::text)
  ) OR EXISTS (
    SELECT 1 FROM email_aliases
    WHERE address = $1 AND expires_at > now()
      AND ($2::text IS NULL OR user_id <> $2::text)) AS held`;
const OWNER_SQL = `SELECT id FROM "user" WHERE email = $1 AND id <> $2`;

/** Whether `email` is held for an account's undo (any account but `exceptUserUuid`). */
export async function addressHeld(
  email: string,
  exceptUserUuid: string | null = null,
  tx: Transaction | null = null,
): Promise<boolean> {
  const e = normalizeEmail(email);
  const row = tx
    ? await tx.rawQueryRow<{ held: boolean }>(HELD_SQL, e, exceptUserUuid)
    : await db.rawQueryRow<{ held: boolean }>(HELD_SQL, e, exceptUserUuid);
  return row?.held === true;
}

/**
 * Whether `email` belongs to an account other than `userUuid` (its address), or is held for another
 * account's undo. Never said to the asker: the answer is the same either way.
 */
export async function addressTaken(
  email: string,
  userUuid: string,
  tx: Transaction | null = null,
): Promise<{ taken: boolean; ownerUuid: string | null }> {
  const e = normalizeEmail(email);
  const owner = tx
    ? await tx.rawQueryRow<{ id: string }>(OWNER_SQL, e, userUuid)
    : await db.rawQueryRow<{ id: string }>(OWNER_SQL, e, userUuid);
  if (owner) return { taken: true, ownerUuid: owner.id };
  return { taken: await addressHeld(e, userUuid, tx), ownerUuid: null };
}

/**
 * Whether an organization's or academy's single sign-on owns the address's domain (a verified domain
 * of a connection that is set up): its identity provider is the source of the address, so it is
 * never changed here.
 */
export async function ssoOwnsAddress(email: string): Promise<boolean> {
  const domain = domainOf(normalizeEmail(email));
  if (!domain) return false;
  const row = await db.queryRow<{ owned: boolean }>`
    SELECT EXISTS (
      SELECT 1 FROM sso_domains d JOIN sso_connections c ON c.id = d.connection_id
      WHERE d.domain = ${domain} AND d.status = 'verified'
        AND c.status IN ('configured', 'failing')) AS owned`;
  return row?.owned === true;
}

/** One change row as the endpoints read it. */
export type EmailChangeRow = {
  id: string;
  userId: string;
  status: "pending" | "confirmed" | "undone" | "cancelled";
  newEmail: string;
  taken: boolean;
  codeHash: string | null;
  attempts: number;
  codeExpiresAt: Date;
  proposedBy: string | null;
  proposedTenantId: string | null;
  createdAt: Date;
  confirmedAt: Date | null;
  previousEmail: string | null;
  undoUntil: Date | null;
};

const COLUMNS = `id::text AS id, user_id AS "userId", status, new_email AS "newEmail", taken,
  code_hash AS "codeHash", attempts, code_expires_at AS "codeExpiresAt", proposed_by AS "proposedBy",
  proposed_tenant_id::text AS "proposedTenantId", created_at AS "createdAt",
  confirmed_at AS "confirmedAt", previous_email AS "previousEmail", undo_until AS "undoUntil"`;

const PENDING_SQL = `SELECT ${COLUMNS} FROM email_changes WHERE user_id = $1 AND status = 'pending'`;

/** The account's pending change, or null; inside a transaction (`tx`), locked FOR UPDATE. */
export async function pendingChangeOf(
  userUuid: string,
  tx: Transaction | null = null,
): Promise<EmailChangeRow | null> {
  return tx
    ? tx.rawQueryRow<EmailChangeRow>(`${PENDING_SQL} FOR UPDATE`, userUuid)
    : db.rawQueryRow<EmailChangeRow>(PENDING_SQL, userUuid);
}

/** The account's latest confirmed change still inside its undo window, or null. */
export async function undoableChangeOf(userUuid: string): Promise<EmailChangeRow | null> {
  return db.rawQueryRow<EmailChangeRow>(
    `SELECT ${COLUMNS} FROM email_changes
      WHERE user_id = $1 AND status = 'confirmed' AND undo_until > now()
      ORDER BY confirmed_at DESC LIMIT 1`,
    userUuid,
  );
}

/** The change an undo token names (by its hash), locked inside the caller's transaction. */
export async function changeByUndoHash(
  tx: Transaction,
  hash: string,
): Promise<EmailChangeRow | null> {
  return tx.rawQueryRow<EmailChangeRow>(
    `SELECT ${COLUMNS} FROM email_changes WHERE undo_token_hash = $1 FOR UPDATE`,
    hash,
  );
}

/**
 * Forget the account's trusted devices (ACA-2770, trusted-device-store.ts): identity's own records
 * and any Better Auth "trust this device" row left from before migration 55, so the next sign-in on
 * every device asks for the second step again. Inside the change's transaction.
 */
export async function forgetTrustedDevices(tx: Transaction, userUuid: string): Promise<number> {
  return forgetAllDevicesIn(tx, userUuid);
}

/**
 * Drop the sign-in links and codes still waiting for an address the account no longer has: a link
 * opened later would otherwise find no account and try to make a new one with that address.
 */
export async function dropLinksFor(tx: Transaction, email: string): Promise<void> {
  const e = normalizeEmail(email);
  await tx.exec`
    DELETE FROM verification
    WHERE (CASE WHEN identifier LIKE 'magic-link:%' AND left(value, 1) = '{'
                THEN lower(value::jsonb ->> 'email') END) = ${e}
       OR identifier IN (${`sign-in-otp-${e}`}, ${`sign-in-code-browser:${e}`})`;
}

// A keyed hash of the code with the change's id in it (a bare SHA-256 of six digits would be guessed
// offline from a leaked row). Without a configured key (local runs, tests) a per-process one.
let localKey: Buffer | null = null;
function hmacKey(): string | Buffer {
  const s = authSecret();
  if (s) return s;
  localKey ??= randomBytes(32);
  return localKey;
}

/** The stored hash of `code` for change `changeId`. */
export const codeHashFor = (changeId: string, code: string): string =>
  changeCodeHash(hmacKey(), changeId, code);
