import { toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import type { AuditRecordedV1 } from "../audit/src/infra/topics";
import { systemAuditMessage } from "./system-audit";

/*
 * ACA-2777: the shared core of every service's `identity.account-merged` subscriber (the same
 * fan-out as `account-erased`). Identity has merged account B (`mergedUserId`) into account A
 * (`keptUserId`): B is closed and can't sign in. Each service then moves what it keeps keyed on B
 * to A, academy by academy, inside `withTenant` (RLS ENABLE + FORCE) and with an explicit tenant
 * predicate on every statement, so a role that bypasses RLS still touches one academy.
 *
 * One move is two statements, both on author-written table and column names (never input):
 *
 *   drop   where the table has a unique key that holds the user, B's row is deleted when A already
 *          holds one with the same key (A's row wins: it is the same person's, already there);
 *   move   every other row of B becomes A's.
 *
 * Arrays of user ids get B replaced by A (once, no duplicate). Ids of who DID something (a
 * `created_by`, an `actor_id` on an append-only record) are history and stay on B: B's account row
 * lives on, closed, and names A as what it was merged into (identity `user.merged_into`). Each service
 * says in its own file which columns it moves and why the others stay.
 *
 * Idempotent by construction: a redelivery finds no row of B and changes nothing. Counts only are
 * returned and audited, never a value.
 */

/** The two accounts of a merge, each as its uuid and its public id (`usr_…`). */
export interface MergedPair {
  /** B: the account that was merged and closed. */
  from: { uuid: string; id: string };
  /** A: the account that was kept. */
  to: { uuid: string; id: string };
}

/** What the subscribers read from `identity.account-merged` v1 (identity/events.ts). */
export interface AccountMergedFacts {
  version: number;
  mergeId: string;
  keptUserId: string;
  mergedUserId: string;
  tenantIds: readonly string[];
}

/** How a column holds the user. */
export type MoveHolds = "uuid" | "public" | "uuid_array" | "public_array";

export interface MoveSpec {
  table: string;
  column: string;
  /** Default `uuid`; `public` for a `usr_…` text column; the arrays for a list of them. */
  holds?: MoveHolds;
  /**
   * The other columns of a unique key that holds the user (`[]`: the user alone, within the academy).
   * Absent: no unique key holds it, so every row simply moves.
   */
  unique?: readonly string[];
  /** A partial unique index's predicate, written over the row alias it is given (both rows). */
  uniqueWhere?: (alias: string) => string;
  /** A table of the service with no `tenant_id` (global, ids only). */
  global?: boolean;
}

export interface MoveCount {
  moved: number;
  dropped: number;
}

const IDENT = /^[a-z_][a-z0-9_]*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TENANT = (alias: string | null) =>
  `${alias ? `${alias}.` : ""}tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`;

function ident(name: string): string {
  if (!IDENT.test(name)) throw new Error(`account merge: not a plain identifier: ${name}`);
  return name;
}

/** Pure: the SQL of one move (see the header). Throws for a name that is not a plain identifier. */
export function moveStatements(spec: MoveSpec): { drop: string | null; move: string } {
  const table = ident(spec.table);
  const col = ident(spec.column);
  const holds = spec.holds ?? "uuid";
  const cast = holds === "uuid" || holds === "uuid_array" ? "::uuid" : "";
  const scoped = (alias: string | null) => (spec.global ? "true" : TENANT(alias));
  if (holds === "uuid_array" || holds === "public_array") {
    const move = `WITH d AS (UPDATE ${table}
        SET ${col} = (SELECT coalesce(array_agg(DISTINCT x), '{}') FROM unnest(array_replace(${col}, ?${cast}, ?${cast})) AS x)
      WHERE ${scoped(null)} AND ?${cast} = ANY(${col}) RETURNING 1)
      SELECT count(*)::int AS n FROM d`;
    return { drop: null, move };
  }
  const move = `WITH d AS (UPDATE ${table} SET ${col} = ?${cast}
      WHERE ${scoped(null)} AND ${col} = ?${cast} RETURNING 1)
      SELECT count(*)::int AS n FROM d`;
  if (!spec.unique) return { drop: null, move };
  const keys = spec.unique.map(ident);
  const where = spec.uniqueWhere;
  const same = [
    ...keys.map((k) => `a.${k} IS NOT DISTINCT FROM b.${k}`),
    ...(spec.global ? [] : ["a.tenant_id = b.tenant_id"]),
    ...(where ? [`(${where("a")})`] : []),
  ].join(" AND ");
  const drop = `WITH d AS (DELETE FROM ${table} AS b
      WHERE ${scoped("b")} AND b.${col} = ?${cast}${where ? ` AND (${where("b")})` : ""}
        AND EXISTS (SELECT 1 FROM ${table} AS a WHERE a.${col} = ?${cast} AND ${same})
      RETURNING 1)
      SELECT count(*)::int AS n FROM d`;
  return { drop, move };
}

/** Pure: the values of one move's statements, in their placeholders' order. */
export function moveParams(spec: MoveSpec, pair: MergedPair): { drop: unknown[]; move: unknown[] } {
  const holds = spec.holds ?? "uuid";
  const v = (side: MergedPair["from"]) =>
    holds === "uuid" || holds === "uuid_array" ? side.uuid : side.id;
  if (holds === "uuid_array" || holds === "public_array")
    return { drop: [], move: [v(pair.from), v(pair.to), v(pair.from)] };
  return { drop: [v(pair.from), v(pair.to)], move: [v(pair.to), v(pair.from)] };
}

async function countOf(em: EntityManager, sql: string, params: unknown[]): Promise<number> {
  const rows = await em.execute<{ n: number }[]>(sql, params);
  return rows[0]?.n ?? 0;
}

/** Run one move in the current transaction (inside `withTenant` unless the table is global). */
export async function moveRows(
  em: EntityManager,
  spec: MoveSpec,
  pair: MergedPair,
): Promise<MoveCount> {
  const sql = moveStatements(spec);
  const params = moveParams(spec, pair);
  const dropped = sql.drop ? await countOf(em, sql.drop, params.drop) : 0;
  const moved = await countOf(em, sql.move, params.move);
  return { moved, dropped };
}

/** Run every move in order; the counts summed. */
export async function moveAll(
  em: EntityManager,
  specs: readonly MoveSpec[],
  pair: MergedPair,
): Promise<MoveCount> {
  const total: MoveCount = { moved: 0, dropped: 0 };
  for (const spec of specs) {
    const c = await moveRows(em, spec, pair);
    total.moved += c.moved;
    total.dropped += c.dropped;
  }
  return total;
}

/** Pure: the two accounts of a message, or null for a message that names no valid pair. */
export function mergedPairOf(msg: AccountMergedFacts): MergedPair | null {
  if (msg.version !== 1) return null;
  const from = tryFromPublicId("user", msg.mergedUserId);
  const to = tryFromPublicId("user", msg.keptUserId);
  if (!from || !to || from === to) return null;
  return {
    from: { uuid: from, id: toPublicId("user", from) },
    to: { uuid: to, id: toPublicId("user", to) },
  };
}

/**
 * Pure: the academies to visit, as public ids (`tnt_…`): those the message names (every academy
 * the merged account was a member of, in any state) and those the service found itself, once each.
 * Anything that is not a tenant id is dropped.
 */
export function mergeTenantsOf(msg: AccountMergedFacts, found: readonly string[] = []): string[] {
  const out = new Set<string>();
  for (const raw of [...msg.tenantIds, ...found]) {
    const uuid = tryFromPublicId("tenant", raw) ?? (UUID.test(raw) ? raw : null);
    if (uuid) out.add(toPublicId("tenant", uuid));
  }
  return [...out].sort();
}

/** The audit action every service writes for its own part of a merge, in each academy. */
export const RECORDS_MERGED_ACTION = "member.records_merged";

/**
 * Pure: one service's audit line in one academy: the kept account as the target, the merged one and
 * the counts as the changes. Never a name, an address or a value. The dedupe key is stable per
 * merge, service and academy, so a redelivery that publishes again is deduplicated.
 */
export function mergeAuditMessage(
  tenantId: string,
  service: string,
  msg: AccountMergedFacts,
  count: MoveCount,
): AuditRecordedV1 {
  return systemAuditMessage(tenantId, "Account merge", {
    action: RECORDS_MERGED_ACTION,
    scopePath: "academy",
    target: { type: "user", id: msg.keptUserId, label: service },
    changes: [
      { field: "mergedUserId", after: msg.mergedUserId, class: "internal" },
      { field: "rowsMoved", after: count.moved, class: "internal" },
      { field: "rowsDropped", after: count.dropped, class: "internal" },
    ],
    dedupeKey: `${service}.merged:${tenantId}:${msg.mergeId}`,
  });
}

/** Pure: whether a count changed anything (an academy with nothing of B gets no audit line). */
export const changedAny = (c: MoveCount): boolean => c.moved + c.dropped > 0;

/** The ORM a service hands to `withTenant`. */
export type MergeOrm = Parameters<typeof withTenant>[0];

/** One service's subscriber, as `mergeAcademies` runs it. */
export interface MergeAcademiesRun {
  /** The service's short name: the audit line's label and dedupe key. */
  service: string;
  orm: MergeOrm;
  msg: AccountMergedFacts;
  /** Academies the service found itself (its own `*_tenants_of_user`), public ids or uuids. */
  found?: readonly string[];
  /** One academy's part (`tenantId`: `tnt_…`), inside `withTenant` (default: `moveAll` of `moves`). */
  inAcademy?: (em: EntityManager, pair: MergedPair, tenantId: string) => Promise<MoveCount>;
  moves?: readonly MoveSpec[];
  /** Publishes the academy's audit line inside its transaction (a failure rolls it back). */
  publish: (m: AuditRecordedV1) => Promise<unknown>;
}

/**
 * The common subscriber: each academy of the message (and those the service found) in its own
 * `withTenant` transaction; one audit line where something changed, published before the commit.
 * A failure in one academy throws (naming the service and academy id), so Pub/Sub redelivers
 * (every move is idempotent). Counts only.
 */
export async function mergeAcademies(
  run: MergeAcademiesRun,
): Promise<{ tenants: number; rows: number }> {
  const pair = mergedPairOf(run.msg);
  if (!pair) return { tenants: 0, rows: 0 };
  const step =
    run.inAcademy ?? ((em: EntityManager, p: MergedPair) => moveAll(em, run.moves ?? [], p));
  let tenants = 0;
  let rows = 0;
  for (const tenantID of mergeTenantsOf(run.msg, run.found)) {
    let c: MoveCount;
    try {
      c = await withTenant(run.orm, { tenantID }, async (em) => {
        const done = await step(em, pair, tenantID);
        if (changedAny(done))
          await run.publish(mergeAuditMessage(tenantID, run.service, run.msg, done));
        return done;
      });
    } catch (e) {
      // Ids only in the message; Pub/Sub logs it and redelivers.
      throw new Error(
        `account merge (${run.service}): academy ${tenantID} not moved; redelivered`,
        {
          cause: e,
        },
      );
    }
    if (!changedAny(c)) continue;
    tenants += 1;
    rows += c.moved + c.dropped;
  }
  return { tenants, rows };
}

/** Run one statement that ends in `RETURNING 1`-able SQL and count the rows it touched. */
export async function countRows(
  em: EntityManager,
  sql: string,
  params: unknown[],
): Promise<number> {
  const rows = await em.execute<{ n: number }[]>(
    `WITH d AS (${sql} RETURNING 1) SELECT count(*)::int AS n FROM d`,
    params,
  );
  return rows[0]?.n ?? 0;
}

/** The tenant predicate every statement of a subscriber carries (an explicit check beside RLS). */
export const TENANT_SCOPE = TENANT(null);
