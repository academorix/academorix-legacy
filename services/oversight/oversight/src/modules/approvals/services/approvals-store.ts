import type { Em } from "../../oversight/functions/authority-context";
import type {
  ApprovalAction,
  ApprovalActionKind,
  ApprovalState,
  CaseLadderStep,
  ChainStep,
  GovernedAction,
  GovernedMethod,
  StepState,
  SubjectKind,
} from "../functions/approvals";

/*
 * The store of the approvals engine (ACA-1539; approvals.ts holds the rules). Every statement runs inside
 * the caller's `withAuthority` transaction: one authority's approvals only, read and written under RLS on
 * `app.authority_id`. A decision, its audit line and (on the last step) the application of the original
 * action are one transaction, so they land together or not at all. Rows are never deleted.
 */

export interface StepRecord {
  idx: number;
  role: ChainStep;
  state: StepState;
  decidedBy: string | null;
  decidedRole: string | null;
  decidedAt: Date | null;
  reason: string | null;
  /** A hash of the official and the Idempotency-Key that decided it. */
  decidedKey: string | null;
}

export interface ApprovalRecord {
  id: string;
  seq: number;
  ruleId: string;
  action: ApprovalAction;
  subject: { kind: SubjectKind; id: string; academyRef: string | null };
  method: GovernedMethod;
  payload: Record<string, unknown>;
  byId: string;
  byRole: string;
  at: Date;
  expiresAt: Date;
  note: string | null;
  state: ApprovalState;
  closedAt: Date | null;
  application: { state: "applied" | "not_applied"; at: Date; reason: string | null } | null;
  withdrawnKey: string | null;
  revision: number;
  steps: StepRecord[];
}

interface ApprovalSqlRow {
  id: string;
  seq: string | number;
  rule_id: string;
  action_kind: string;
  action_step: string | null;
  governs: string;
  subject_kind: string;
  subject_id: string;
  subject_academy_ref: string | null;
  method: string;
  payload: Record<string, unknown> | string;
  requested_by: string;
  requested_by_role: string;
  requested_at: Date | string;
  expires_at: Date | string;
  requester_note: string | null;
  state: string;
  closed_at: Date | string | null;
  application_state: string | null;
  application_at: Date | string | null;
  application_reason: string | null;
  withdrawn_key: string | null;
  revision: number;
}

interface StepSqlRow {
  approval_id: string;
  idx: number;
  approver_role: string;
  state: string;
  decided_by: string | null;
  decided_role: string | null;
  decided_at: Date | string | null;
  reason: string | null;
  decided_key: string | null;
}

const APPROVAL_COLUMNS = `id, seq, rule_id, action_kind, action_step, governs, subject_kind, subject_id,
  subject_academy_ref, method, payload, requested_by, requested_by_role, requested_at, expires_at,
  requester_note, state, closed_at, application_state, application_at, application_reason, withdrawn_key,
  revision`;

const STEP_COLUMNS = `approval_id, idx, approver_role, state, decided_by, decided_role, decided_at, reason,
  decided_key`;

const date = (v: Date | string): Date => (v instanceof Date ? v : new Date(v));
const dateOrNull = (v: Date | string | null): Date | null => (v === null ? null : date(v));

function stepOf(r: StepSqlRow): StepRecord {
  return {
    idx: r.idx,
    role: r.approver_role as ChainStep,
    state: r.state as StepState,
    decidedBy: r.decided_by,
    decidedRole: r.decided_role,
    decidedAt: dateOrNull(r.decided_at),
    reason: r.reason,
    decidedKey: r.decided_key,
  };
}

function approvalOf(r: ApprovalSqlRow, steps: StepRecord[]): ApprovalRecord {
  return {
    id: r.id,
    seq: Number(r.seq),
    ruleId: r.rule_id,
    action: {
      kind: r.action_kind as ApprovalActionKind,
      ...(r.action_step ? { step: r.action_step as CaseLadderStep } : {}),
      governs: r.governs as GovernedAction,
    },
    subject: {
      kind: r.subject_kind as SubjectKind,
      id: r.subject_id,
      academyRef: r.subject_academy_ref,
    },
    method: r.method as GovernedMethod,
    payload:
      typeof r.payload === "string"
        ? (JSON.parse(r.payload) as Record<string, unknown>)
        : r.payload,
    byId: r.requested_by,
    byRole: r.requested_by_role,
    at: date(r.requested_at),
    expiresAt: date(r.expires_at),
    note: r.requester_note,
    state: r.state as ApprovalState,
    closedAt: dateOrNull(r.closed_at),
    application:
      r.application_state && r.application_at
        ? {
            state: r.application_state as "applied" | "not_applied",
            at: date(r.application_at),
            reason: r.application_reason,
          }
        : null,
    withdrawnKey: r.withdrawn_key,
    revision: r.revision,
    steps,
  };
}

function group(rows: StepSqlRow[]): Map<string, StepRecord[]> {
  const by = new Map<string, StepRecord[]>();
  for (const r of rows) {
    const list = by.get(r.approval_id) ?? [];
    list.push(stepOf(r));
    by.set(r.approval_id, list);
  }
  return by;
}

/** The most approvals one read holds (the newest). An authority's approvals are counted in the hundreds. */
export const MAX_APPROVALS_READ = 2000;

/** The authority's newest approvals with their steps, newest first (RLS: this authority's only). */
export async function loadApprovals(em: Em, limit = MAX_APPROVALS_READ): Promise<ApprovalRecord[]> {
  const rows = await em.execute<ApprovalSqlRow[]>(
    `SELECT ${APPROVAL_COLUMNS} FROM authority_approvals ORDER BY seq DESC LIMIT ?`,
    [limit],
  );
  if (rows.length === 0) return [];
  const steps = await em.execute<StepSqlRow[]>(
    `SELECT ${STEP_COLUMNS} FROM authority_approval_steps
      WHERE approval_id IN (SELECT id FROM authority_approvals ORDER BY seq DESC LIMIT ?)
      ORDER BY approval_id, idx`,
    [limit],
  );
  const by = group(steps);
  return rows.map((r) => approvalOf(r, by.get(r.id) ?? []));
}

/**
 * One approval of the authority, or null. `forUpdate` takes the row's lock, so two decisions on the same
 * approval (two approvers, or a retry racing the first press) take turns and the second sees the first.
 */
export async function loadApproval(
  em: Em,
  id: string,
  forUpdate = false,
): Promise<ApprovalRecord | null> {
  const rows = await em.execute<ApprovalSqlRow[]>(
    `SELECT ${APPROVAL_COLUMNS} FROM authority_approvals WHERE id = ?${forUpdate ? " FOR UPDATE" : ""}`,
    [id],
  );
  const r = rows[0];
  if (!r) return null;
  const steps = await em.execute<StepSqlRow[]>(
    `SELECT ${STEP_COLUMNS} FROM authority_approval_steps WHERE approval_id = ? ORDER BY idx`,
    [id],
  );
  return approvalOf(r, steps.map(stepOf));
}

/** The approval waiting on a record now (its id), or null. */
export async function pendingOn(em: Em, kind: SubjectKind, id: string): Promise<string | null> {
  const rows = await em.execute<{ id: string }[]>(
    `SELECT id FROM authority_approvals WHERE subject_kind = ? AND subject_id = ? AND state = 'pending' LIMIT 1`,
    [kind, id],
  );
  return rows[0]?.id ?? null;
}

/** The next sequence number of the authority, under its advisory lock (taken once per transaction). */
export async function nextSeq(em: Em, authorityId: string): Promise<number> {
  await em.execute("select pg_advisory_xact_lock(hashtextextended(?, 0))", [
    `oversight-approvals:${authorityId}`,
  ]);
  const rows = await em.execute<{ n: string | number }[]>(
    `SELECT coalesce(max(seq), 0) + 1 AS n FROM authority_approvals`,
  );
  return Number(rows[0]?.n ?? 1);
}

export interface NewApproval {
  id: string;
  seq: number;
  ruleId: string;
  action: ApprovalAction;
  subject: { kind: SubjectKind; id: string; academyRef: string | null };
  method: GovernedMethod;
  payload: Record<string, unknown>;
  byId: string;
  byRole: string;
  at: Date;
  expiresAt: Date;
  note: string | null;
  steps: readonly ChainStep[];
}

/** Insert an approval with its waiting steps (inside the caller's transaction). */
export async function insertApproval(em: Em, authorityId: string, a: NewApproval): Promise<void> {
  await em.execute(
    `INSERT INTO authority_approvals (authority_id, ${APPROVAL_COLUMNS})
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?, ?, ?, 'pending', NULL, NULL, NULL, NULL, NULL, 1)`,
    [
      authorityId,
      a.id,
      a.seq,
      a.ruleId,
      a.action.kind,
      a.action.step ?? null,
      a.action.governs,
      a.subject.kind,
      a.subject.id,
      a.subject.academyRef,
      a.method,
      JSON.stringify(a.payload),
      a.byId,
      a.byRole,
      a.at,
      a.expiresAt,
      a.note,
    ],
  );
  for (const [idx, role] of a.steps.entries()) {
    await em.execute(
      `INSERT INTO authority_approval_steps (authority_id, approval_id, idx, approver_role, state)
       VALUES (?, ?, ?, ?, 'waiting')`,
      [authorityId, a.id, idx, role],
    );
  }
}

/** What a decision writes on its step. */
export interface StepDecision {
  state: "approved" | "declined";
  by: string;
  role: string;
  at: Date;
  reason: string | null;
  key: string;
}

export async function decideStep(
  em: Em,
  approvalId: string,
  idx: number,
  d: StepDecision,
): Promise<void> {
  await em.execute(
    `UPDATE authority_approval_steps
        SET state = ?, decided_by = ?, decided_role = ?, decided_at = ?, reason = ?, decided_key = ?
      WHERE approval_id = ? AND idx = ? AND state = 'waiting'`,
    [d.state, d.by, d.role, d.at, d.reason, d.key, approvalId, idx],
  );
}

/** A change to an approval's own row. The revision always moves on. */
export interface ApprovalChange {
  state?: ApprovalState;
  closedAt?: Date;
  application?: { state: "applied" | "not_applied"; at: Date; reason: string | null };
  withdrawnKey?: string;
}

export async function changeApproval(em: Em, id: string, c: ApprovalChange): Promise<void> {
  const sets: string[] = ["revision = revision + 1"];
  const params: unknown[] = [];
  if (c.state !== undefined) {
    sets.push("state = ?");
    params.push(c.state);
  }
  if (c.closedAt !== undefined) {
    sets.push("closed_at = ?");
    params.push(c.closedAt);
  }
  if (c.application !== undefined) {
    sets.push("application_state = ?", "application_at = ?", "application_reason = ?");
    params.push(c.application.state, c.application.at, c.application.reason);
  }
  if (c.withdrawnKey !== undefined) {
    sets.push("withdrawn_key = ?");
    params.push(c.withdrawnKey);
  }
  await em.execute(`UPDATE authority_approvals SET ${sets.join(", ")} WHERE id = ?`, [
    ...params,
    id,
  ]);
}

/** An approval that ran out of time, for its audit line. */
export interface ExpiredApproval {
  id: string;
  governs: GovernedAction;
  academyRef: string | null;
}

/**
 * Close the authority's pending approvals whose time ran out (`expired`, closed at their end time): a
 * write looks first, so the record and the one-waiting-per-record rule are never stale. Reads do not call
 * it (they work the state out with `effectiveState`). The revision does not move: running out of time is
 * not a change a person made, so the revision a screen holds still decides (and answers `approval_expired`).
 */
export async function expirePending(em: Em, now: Date): Promise<ExpiredApproval[]> {
  const rows = await em.execute<
    { id: string; governs: string; subject_academy_ref: string | null }[]
  >(
    `UPDATE authority_approvals
        SET state = 'expired', closed_at = expires_at
      WHERE state = 'pending' AND expires_at <= ?
      RETURNING id, governs, subject_academy_ref`,
    [now],
  );
  return rows.map((r) => ({
    id: r.id,
    governs: r.governs as GovernedAction,
    academyRef: r.subject_academy_ref,
  }));
}
