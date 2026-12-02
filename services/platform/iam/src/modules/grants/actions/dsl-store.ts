/**
 * @file dsl-store.ts
 * @description The stored facts behind naming and giving the safeguarding lead role (ACA-2881,
 * ACA-2885), read and written inside the caller's tenant transaction (`withTenant`, RLS): the
 * requests to be the lead (`dsl_nominations`), the `dsl` grants given directly (the lineage the
 * round-trip rule walks), the confirmation requests of the 90-day rule (`dsl_grant_confirmations`)
 * and the academy-wide owners and admins. Shared by dsl-nominations.ts, dsl-confirmations.ts,
 * dsl-nomination-sweep.ts and `createGrant` (endpoints.ts), so each reads the same facts the same way.
 *
 * Purpose: SQL for the safeguarding-lead tables and the facts the pure rules read.
 * Boundary: no endpoint here; every query runs on an `EntityManager` already bound to one academy
 * (the tables are RLS ENABLE + FORCE); user ids only, never a name or a case.
 * Runtime: Encore service (iam).
 * ACA-2886 adds each request's position (lead or deputy), the grant its acceptance gave, and the
 * holders' `dsl` facts the drawer reads to say who holds each position now.
 * ACA-2894 adds who gave each `owner` grant and when (`academyOwnership`), for the self-made owner
 * rule of the 90-day confirmation.
 * ACA-2910: a holder is an academy-wide, unconditioned `dsl` grant in force (`dslHolders`), and every
 * grant fact carries its node and conditions so the lead checks can tell.
 * Governing contract: Linear ACA-2881, ACA-2885, ACA-2886, ACA-2894, ACA-2910;
 * services/platform/iam/AGENTS.md.
 */
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";
import { identity } from "~encore/clients";

import {
  academyWide,
  DSL_ROLE,
  isDslHolderGrant,
  isRotaLeadGrant,
  type ConfirmationFact,
  type ConfirmationStatus,
  type ConfirmationVia,
  type DslGrantEdge,
  type DslPosition,
  type GrantFact,
  type HeldGrantFact,
  type NominationFact,
  type NominationStatus,
  type OwnerGrantFact,
} from "./dsl-nominations-rules";
import { getOrm } from "../../../database/orm";

/** One stored request to be the lead. */
export interface NominationRow {
  id: string;
  nominee_user_id: string;
  nominated_by: string;
  status: NominationStatus;
  created_at: Date;
  expires_at: Date;
  decided_at: Date | null;
  decided_by: string | null;
  /** lead | deputy (ACA-2886). */
  position: DslPosition;
  /** The `dsl` grant the acceptance gave, or null. */
  grant_id: string | null;
  /** The holder's grant the acceptance took back (Change, ACA-2886), or null. */
  replaced_grant_id: string | null;
}

/** The columns every request query returns (ids as text). */
export const COLS = `id::text AS id, nominee_user_id::text AS nominee_user_id,
  nominated_by::text AS nominated_by, status, created_at, expires_at, decided_at,
  decided_by::text AS decided_by, position, grant_id::text AS grant_id,
  replaced_grant_id::text AS replaced_grant_id`;

/** A date as ISO text, or null. */
export const iso = (d: Date | null): string | null => (d ? new Date(d).toISOString() : null);

/** A stored row as the rules read it (public ids). */
export const factOf = (r: NominationRow): NominationFact => ({
  id: toPublicId("dslNomination", r.id),
  nominatedBy: toPublicId("user", r.nominated_by),
  nomineeUserId: toPublicId("user", r.nominee_user_id),
  position: r.position,
  grantId: r.grant_id ? toPublicId("grant", r.grant_id) : null,
  status: r.status,
  createdAt: new Date(r.created_at),
  expiresAt: new Date(r.expires_at),
  decidedBy: r.decided_by ? toPublicId("user", r.decided_by) : null,
  decidedAt: r.decided_at ? new Date(r.decided_at) : null,
});

/** Every offer of the academy `em` is bound to (RLS), newest first. */
export async function loadRows(em: EntityManager): Promise<NominationRow[]> {
  return em.execute<NominationRow[]>(
    `SELECT ${COLS} FROM dsl_nominations ORDER BY created_at DESC, id DESC`,
  );
}

/** Close the offers that ran out (still `pending` in storage) as `expired`, at their end. */
export async function closeExpired(em: EntityManager): Promise<NominationRow[]> {
  return em.execute<NominationRow[]>(
    `UPDATE dsl_nominations SET status = 'expired', decided_at = expires_at
      WHERE status = 'pending' AND expires_at <= now()
      RETURNING ${COLS}`,
  );
}

/** One academy's offers and confirmations are written one at a time (transaction-scoped lock). */
export async function lockAcademy(em: EntityManager, tenantUuid: string): Promise<void> {
  await em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
    `dsl-nominations:${tenantUuid}`,
  ]);
}

/** One stored grant (ids as text). */
export interface GrantSqlRow {
  id: string;
  subject_user_id: string;
  role: string | null;
  permission: string | null;
  scope_path: string;
  conditions: string[];
  starts_at: Date | null;
  expires_at: Date | null;
  revoked_at: Date | null;
}

const GRANT_COLS = `id::text AS id, subject_user_id::text AS subject_user_id, role, permission,
  scope_path::text AS scope_path, conditions, starts_at, expires_at, revoked_at`;

/** A user's grants in the academy `em` is bound to (revoked ones too, for the facts). */
export async function grantsOf(em: EntityManager, userId: string): Promise<GrantSqlRow[]> {
  return em.execute<GrantSqlRow[]>(
    `SELECT ${GRANT_COLS} FROM grants WHERE subject_user_id = ?::uuid`,
    [fromPublicId("user", userId)],
  );
}

/** Every role grant not revoked in the academy `em` is bound to (the drawer's staff facts). */
export async function roleGrants(em: EntityManager): Promise<GrantSqlRow[]> {
  return em.execute<GrantSqlRow[]>(
    `SELECT ${GRANT_COLS} FROM grants WHERE role IS NOT NULL AND revoked_at IS NULL`,
  );
}

/**
 * Everyone holding the safeguarding lead role in the academy `em` is bound to (ACA-2886: who holds
 * the lead and deputy positions is read against this): a `dsl` grant on the academy root, in force
 * and without conditions (ACA-2910, `isDslHolderGrant`). A conditioned or branch `dsl` grant is
 * never a holder.
 */
export async function dslHolders(
  em: EntityManager,
  rootPath: string,
  now: Date,
): Promise<Set<string>> {
  const rows = await em.execute<GrantSqlRow[]>(
    `SELECT ${GRANT_COLS} FROM grants WHERE role = ? AND revoked_at IS NULL`,
    [DSL_ROLE],
  );
  return new Set(
    rows
      .map(heldFact)
      .flatMap((g) => (isDslHolderGrant(g, { scopePath: rootPath }, now) ? [g.userId] : [])),
  );
}

/**
 * The academy's safeguarding lead rota as iam sees it (ACA-3088): everyone whose `dsl` grant leads
 * some node of the academy, decided at that grant's own node by the shared lead rule
 * (`isRotaLeadGrant`). A root lead and a branch lead are both on it; a conditioned grant (no case to
 * test its conditions against) or one not in force is not. Safety's rota check compares its
 * `dsl_rota` with this set.
 */
export async function rotaLeads(em: EntityManager, now: Date): Promise<Set<string>> {
  const rows = await em.execute<GrantSqlRow[]>(
    `SELECT ${GRANT_COLS} FROM grants WHERE role = ? AND revoked_at IS NULL`,
    [DSL_ROLE],
  );
  return new Set(rows.map(heldFact).flatMap((g) => (isRotaLeadGrant(g, now) ? [g.userId] : [])));
}

/** A stored grant as the staff and lead checks read it (its node and conditions too, ACA-2910). */
export const grantFact = (g: GrantSqlRow): GrantFact => ({
  role: g.role,
  startsAt: g.starts_at ? new Date(g.starts_at) : null,
  expiresAt: g.expires_at ? new Date(g.expires_at) : null,
  revokedAt: g.revoked_at ? new Date(g.revoked_at) : null,
  scopePath: g.scope_path,
  conditions: g.conditions,
});

/** A stored grant with its holder and node (public user id). */
export const heldFact = (g: GrantSqlRow): HeldGrantFact => ({
  ...grantFact(g),
  userId: toPublicId("user", g.subject_user_id),
});

/**
 * Every `dsl` grant given directly in the academy, revoked or not (the lineage of who handed the
 * role to whom): its giver (`created_by`) and its holder. An acceptance's grant is recorded as
 * given by the person who asked, so it repeats that offer's link, which changes nothing.
 */
export async function dslGrantEdges(em: EntityManager): Promise<DslGrantEdge[]> {
  const rows = await em.execute<{ given_by: string; subject: string }[]>(
    `SELECT created_by::text AS given_by, subject_user_id::text AS subject FROM grants
      WHERE (role = ? OR permission = 'safeguarding.cases.read') AND created_by IS NOT NULL`,
    [DSL_ROLE],
  );
  return rows.map((r) => ({
    givenBy: toPublicId("user", r.given_by),
    subject: toPublicId("user", r.subject),
  }));
}

/** Identity's answer to "who of these is an ACTIVE member of this academy" (at most 500 ids). */
const ACTIVE_MEMBERS_MAX = 500;

/**
 * The ids among `ids` who are ACTIVE members of the caller's academy (ACA-2911): identity's
 * membership is the source of truth for who belongs, so a removed or suspended member whose grant is
 * still in force is not one. Ids past the answer's limit are left out (fail closed). Throws when
 * identity can't be read: the caller decides whether that fails the call or just the notice.
 */
export async function activeMemberIds(ids: readonly string[]): Promise<Set<string>> {
  const unique = [...new Set(ids)].slice(0, ACTIVE_MEMBERS_MAX);
  if (unique.length === 0) return new Set();
  const { members } = await identity.activeMembers({ userIds: unique });
  return new Set(members.map((m) => m.userId));
}

/**
 * Owners and admins on the academy root itself, in force, unconditioned, and still active members
 * of the academy (ACA-2911): who hears about the lead (never a branch admin, never a removed
 * member). Notices are best effort: identity unreachable answers nobody, with ids never logged.
 */
export async function academyNoticeRecipients(
  em: EntityManager,
  rootPath: string,
  now: Date,
): Promise<string[]> {
  const rows = await em.execute<GrantSqlRow[]>(
    `SELECT ${GRANT_COLS} FROM grants WHERE role IN ('owner', 'admin') AND revoked_at IS NULL`,
  );
  const wide = academyWide(rows.map(heldFact), ["owner", "admin"], rootPath, now);
  try {
    const active = await activeMemberIds(wide);
    return wide.filter((id) => active.has(id));
  } catch (e: unknown) {
    warn("iam: membership not read for a dsl notice", {
      error: e instanceof Error ? e.name : "unknown",
    });
    return [];
  }
}

/**
 * Owners on the academy root itself, in force and without conditions: who may confirm a `dsl`
 * grant (90-day rule). A conditioned `owner` grant never counts (ACA-2885 B1).
 */
export async function academyOwners(
  em: EntityManager,
  rootPath: string,
  now: Date,
): Promise<Set<string>> {
  return (await academyOwnership(em, rootPath, now)).owners;
}

/**
 * The academy-wide owners and every `owner` grant not revoked, with who gave it and when
 * (ACA-2894: an owner made by someone in a `dsl` grant in the last 90 days is not a different
 * owner, `selfMadeOwners`). One read, inside the academy's transaction (RLS).
 */
export async function academyOwnership(
  em: EntityManager,
  rootPath: string,
  now: Date,
): Promise<{ owners: Set<string>; ownerGrants: OwnerGrantFact[] }> {
  const rows = await em.execute<(GrantSqlRow & { created_by: string | null; created_at: Date })[]>(
    `SELECT ${GRANT_COLS}, created_by::text AS created_by, created_at
       FROM grants WHERE role = 'owner' AND revoked_at IS NULL`,
  );
  const ownerGrants = rows.map((r): OwnerGrantFact => ({
    ...heldFact(r),
    createdBy: r.created_by ? toPublicId("user", r.created_by) : null,
    createdAt: new Date(r.created_at),
  }));
  // ACA-2911: an owner is an active member too. Identity unreachable throws (an owner set read
  // as empty would hand a one-owner academy to Ops), so the call fails instead of guessing.
  const wide = academyWide(ownerGrants, ["owner"], rootPath, now);
  const active = await activeMemberIds([...wide, ...ownerGrants.map((g) => g.userId)]);
  return {
    owners: new Set(wide.filter((id) => active.has(id))),
    ownerGrants: ownerGrants.filter((g) => active.has(g.userId)),
  };
}

/** One stored confirmation request (ids as text). */
export interface ConfirmationRow {
  id: string;
  subject_user_id: string;
  grantor_user_id: string;
  requested_by: string;
  via: ConfirmationVia;
  nomination_id: string | null;
  status: ConfirmationStatus;
  created_at: Date;
  expires_at: Date;
  confirmed_by: string | null;
  confirmed_at: Date | null;
}

/** The columns every confirmation query returns (ids as text). */
export const CONF_COLS = `id::text AS id, subject_user_id::text AS subject_user_id,
  grantor_user_id::text AS grantor_user_id, requested_by::text AS requested_by, via,
  nomination_id::text AS nomination_id, status, created_at, expires_at,
  confirmed_by::text AS confirmed_by, confirmed_at`;

/** A stored confirmation as the rules read it (public ids). */
export const confirmationFact = (r: ConfirmationRow): ConfirmationFact => ({
  id: toPublicId("dslConfirmation", r.id),
  subject: toPublicId("user", r.subject_user_id),
  grantor: toPublicId("user", r.grantor_user_id),
  via: r.via,
  nominationId: r.nomination_id ? toPublicId("dslNomination", r.nomination_id) : null,
  status: r.status,
  expiresAt: new Date(r.expires_at),
  confirmedBy: r.confirmed_by ? toPublicId("user", r.confirmed_by) : null,
});

/** Confirmation requests of the academy, newest first (for one grantee when `subject` is given). */
export async function loadConfirmations(
  em: EntityManager,
  subject?: string,
): Promise<ConfirmationRow[]> {
  return subject
    ? em.execute<ConfirmationRow[]>(
        `SELECT ${CONF_COLS} FROM dsl_grant_confirmations WHERE subject_user_id = ?::uuid
          ORDER BY created_at DESC, id DESC`,
        [fromPublicId("user", subject)],
      )
    : em.execute<ConfirmationRow[]>(
        `SELECT ${CONF_COLS} FROM dsl_grant_confirmations ORDER BY created_at DESC, id DESC`,
      );
}

/** What the round-trip and 90-day rules read for one grantee, in one academy transaction. */
export interface DslFacts {
  nominations: NominationFact[];
  dslGrants: DslGrantEdge[];
  confirmations: ConfirmationFact[];
  owners: Set<string>;
  /** Every `owner` grant not revoked, with its giver and date (ACA-2894, `selfMadeOwners`). */
  ownerGrants: OwnerGrantFact[];
}

/** Read the facts for a `dsl` grant to `subject` inside `em` (bound to the academy). */
export async function dslFactsIn(
  em: EntityManager,
  subject: string,
  rootPath: string,
  now: Date,
): Promise<DslFacts> {
  const { owners, ownerGrants } = await academyOwnership(em, rootPath, now);
  return {
    nominations: (await loadRows(em)).map(factOf),
    dslGrants: await dslGrantEdges(em),
    confirmations: (await loadConfirmations(em, subject)).map(confirmationFact),
    owners,
    ownerGrants,
  };
}

/** The same facts in their own read transaction (createGrant reads them before it writes). */
export async function dslFacts(
  a: { tenantID: string },
  subject: string,
  rootPath: string,
  now: Date,
): Promise<DslFacts> {
  return withTenant(await getOrm(), a, (em) => dslFactsIn(em, subject, rootPath, now));
}
