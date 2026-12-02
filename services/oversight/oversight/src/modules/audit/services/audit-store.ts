import {
  auditDraftProblem,
  sealLine,
  verifyLines,
  type AuditAcademy,
  type AuditActor,
  type AuditChainCheck,
  type AuditChainHead,
  type AuditDraft,
  type AuditKind,
  type AuditLine,
  type AuditParams,
} from "../functions/audit";
import { withAuthority, type Em } from "../../oversight/functions/authority-context";
import { getOrm } from "../../../database/orm";

/*
 * The store of the authority's audit log (ADR 0065; audit.ts holds the rules). Every statement runs
 * inside `withAuthority`: one authority's lines only, read and appended under RLS. A line is appended
 * in the same transaction as the action it records, so the action and its line land together or not
 * at all. Appends to one authority are serialised by a transaction-scoped advisory lock, so two
 * writers never take the same sequence number (the primary key refuses it anyway).
 */

interface LineSqlRow {
  authority_id: string;
  seq: string | number;
  at: Date | string;
  actor_kind: string;
  actor_user_id: string | null;
  actor_role: string | null;
  kind: string;
  what_key: string;
  what_params: AuditParams | string;
  detail_key: string | null;
  detail_params: AuditParams | string;
  academy_kind: string | null;
  academy_ref: string | null;
  reference: string | null;
  prev_hash: string;
  hash: string;
}

const LINE_COLUMNS = `authority_id, seq, at, actor_kind, actor_user_id, actor_role, kind, what_key,
  what_params, detail_key, detail_params, academy_kind, academy_ref, reference, prev_hash, hash`;

const paramsOf = (v: AuditParams | string): AuditParams =>
  typeof v === "string" ? (JSON.parse(v) as AuditParams) : (v ?? {});

function lineOf(r: LineSqlRow): AuditLine {
  const actor: AuditActor =
    r.actor_kind === "official"
      ? { kind: "official", userId: r.actor_user_id ?? "", role: r.actor_role ?? "" }
      : { kind: "system" };
  const academy: AuditAcademy =
    r.academy_kind === "one"
      ? { kind: "one", academyRef: r.academy_ref ?? "" }
      : r.academy_kind === "all"
        ? { kind: "all" }
        : r.academy_kind === "hidden"
          ? { kind: "hidden" }
          : null;
  return {
    authorityId: r.authority_id,
    seq: Number(r.seq),
    at: new Date(r.at).toISOString(),
    actor,
    kind: r.kind as AuditKind,
    what: { key: r.what_key, params: paramsOf(r.what_params) },
    detail: r.detail_key ? { key: r.detail_key, params: paramsOf(r.detail_params) } : null,
    academy,
    reference: r.reference,
    prevHash: r.prev_hash,
    hash: r.hash,
  };
}

/**
 * Append one line for the transaction's authority, inside the caller's `withAuthority` transaction.
 * A draft that breaks the rules throws (a bug in the caller, never a client's input).
 */
export async function appendAuditLine(
  em: Em,
  authorityId: string,
  draft: AuditDraft,
  at: Date = new Date(),
): Promise<AuditLine> {
  const problem = auditDraftProblem(draft);
  if (problem) throw new Error(`oversight audit: bad line (${problem})`);
  await em.execute("select pg_advisory_xact_lock(hashtextextended(?, 0))", [
    `oversight-audit:${authorityId}`,
  ]);
  const last = await em.execute<{ seq: string | number; hash: string }[]>(
    `SELECT seq, hash FROM authority_audit_lines ORDER BY seq DESC LIMIT 1`,
  );
  const head: AuditChainHead | null = last[0]
    ? { seq: Number(last[0].seq), hash: last[0].hash }
    : null;
  const line = sealLine(head, authorityId, draft, at);
  const actor = line.actor;
  const academy = line.academy;
  await em.execute(
    `INSERT INTO authority_audit_lines (${LINE_COLUMNS})
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?::jsonb, ?, ?, ?, ?, ?)`,
    [
      authorityId,
      line.seq,
      new Date(line.at),
      actor.kind,
      actor.kind === "official" ? actor.userId : null,
      actor.kind === "official" ? actor.role : null,
      line.kind,
      line.what.key,
      JSON.stringify(line.what.params),
      line.detail?.key ?? null,
      JSON.stringify(line.detail?.params ?? {}),
      academy?.kind ?? null,
      academy?.kind === "one" ? academy.academyRef : null,
      line.reference ?? null,
      line.prevHash,
      line.hash,
    ],
  );
  return line;
}

/** A filter of the log, already checked by the endpoint. */
export interface AuditLineFilter {
  kind?: AuditKind;
  actorUserId?: string;
  academyRef?: string;
  /** Inclusive days, YYYY-MM-DD, in UTC. */
  from?: string;
  to?: string;
  /** ILIKE pattern over the catalogue key, the reference and the academy reference. */
  qPattern?: string;
  /**
   * The academy references inside the caller's reach; null when the caller sees every academy. A line
   * about one academy outside it is left out; `all`, `hidden` and academy-less lines stay.
   */
  academiesInReach: readonly string[] | null;
  /** Lines with a smaller sequence number than this one (the cursor), newest first. */
  beforeSeq?: number;
  limit: number;
}

function whereOf(f: AuditLineFilter, withCursor: boolean): { sql: string; params: unknown[] } {
  const parts: string[] = [];
  const params: unknown[] = [];
  if (f.kind) {
    parts.push("kind = ?");
    params.push(f.kind);
  }
  if (f.actorUserId) {
    parts.push("actor_user_id = ?");
    params.push(f.actorUserId);
  }
  if (f.academyRef) {
    parts.push("academy_kind = 'one' AND academy_ref = ?");
    params.push(f.academyRef);
  }
  if (f.from) {
    parts.push("at >= (?::date)::timestamp AT TIME ZONE 'UTC'");
    params.push(f.from);
  }
  if (f.to) {
    parts.push("at < ((?::date) + 1)::timestamp AT TIME ZONE 'UTC'");
    params.push(f.to);
  }
  if (f.qPattern) {
    parts.push("(what_key ILIKE ? OR reference ILIKE ? OR academy_ref ILIKE ?)");
    params.push(f.qPattern, f.qPattern, f.qPattern);
  }
  if (f.academiesInReach !== null) {
    parts.push(
      "(academy_kind IS DISTINCT FROM 'one' OR academy_ref = ANY(ARRAY(SELECT jsonb_array_elements_text(?::jsonb))))",
    );
    params.push(JSON.stringify(f.academiesInReach));
  }
  if (withCursor && f.beforeSeq !== undefined) {
    parts.push("seq < ?");
    params.push(f.beforeSeq);
  }
  return { sql: parts.length ? `WHERE ${parts.join(" AND ")}` : "", params };
}

/** One page of the log, newest first, and how many lines the filter keeps across every page. */
export async function listAuditLines(
  em: Em,
  f: AuditLineFilter,
): Promise<{ lines: AuditLine[]; total: number; more: boolean }> {
  const page = whereOf(f, true);
  const rows = await em.execute<LineSqlRow[]>(
    `SELECT ${LINE_COLUMNS} FROM authority_audit_lines ${page.sql} ORDER BY seq DESC LIMIT ?`,
    [...page.params, f.limit + 1],
  );
  const all = whereOf(f, false);
  const counted = await em.execute<{ n: number }[]>(
    `SELECT count(*)::int AS n FROM authority_audit_lines ${all.sql}`,
    all.params,
  );
  return {
    lines: rows.slice(0, f.limit).map(lineOf),
    total: counted[0]?.n ?? 0,
    more: rows.length > f.limit,
  };
}

const VERIFY_BATCH = 1000;

/** Walk one authority's whole chain, a batch at a time, and name the first break. */
export async function verifyAuthorityChain(authorityId: string): Promise<AuditChainCheck> {
  return withAuthority(await getOrm(), authorityId, async (em) => {
    let head: AuditChainHead | null = null;
    let checked = 0;
    for (;;) {
      const rows: LineSqlRow[] = await em.execute<LineSqlRow[]>(
        `SELECT ${LINE_COLUMNS} FROM authority_audit_lines WHERE seq > ? ORDER BY seq LIMIT ?`,
        [head?.seq ?? 0, VERIFY_BATCH],
      );
      const r = verifyLines(authorityId, rows.map(lineOf), head, checked);
      if (!r.ok || rows.length < VERIFY_BATCH) return r;
      head = r.head;
      checked = r.lines;
    }
  });
}
