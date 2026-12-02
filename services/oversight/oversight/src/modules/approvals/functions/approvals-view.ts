import {
  canViewAccess,
  currentIndex,
  effectiveState,
  fillsStep,
  hasSectionFor,
  mayDecide,
  type ApprovalRule,
  type ApprovalState,
  type EngineActor,
} from "./approvals";
import type { ApprovalRecord } from "../services/approvals-store";

/*
 * What an official sees of an approval, and what the wire says of it (ACA-1539). Pure: the record, the
 * caller, the clock and whether the record's academy is inside the caller's reach go in; the visibility,
 * the `can` answers and the wire shapes come out. Names are not stored here (an official is an id and a
 * role): the reader joins the names it may see, as it does for the audit entries.
 *
 * The wire types are written out, never computed over a const array (Encore reaches them).
 */

/** The calling official, as the rules need them. */
export interface ApprovalCaller {
  userId: string;
  role: string;
}

export interface OfficialRefWire {
  /** The official's user id (`usr_…`). */
  officialId: string;
  role: string;
}

export interface ApprovalActionWire {
  kind: string;
  /** For `issue_case_step`: the ladder step. */
  step?: string;
  /** The governed action the rule is bound to. */
  governs: string;
}

export type ApprovalSubjectWire =
  | { kind: "case"; id: string; academyRef: string | null }
  | { kind: "request"; id: string; academyRef: string | null }
  | { kind: "standard"; id: string }
  | { kind: "pack"; id: string };

export interface ApprovalStepWire {
  index: number;
  approverRole: string;
  state: string;
  decidedBy?: OfficialRefWire;
  decidedAt?: string;
  reason?: string;
  /** The step that waits for a decision now. At most one. */
  current: boolean;
}

export interface ApprovalApplicationWire {
  state: string;
  at: string;
  reason?: string;
}

export interface ApprovalWire {
  approvalId: string;
  action: ApprovalActionWire;
  ruleId: string;
  subject: ApprovalSubjectWire;
  /** One line for the inbox: `oversight.approvalText.<key>` with the record's reference. */
  summary: { key: string; params: Record<string, string> };
  requestedBy: OfficialRefWire;
  requestedAt: string;
  requesterNote?: string;
  steps: ApprovalStepWire[];
  state: string;
  expiresAt: string;
  closedAt?: string;
  application?: ApprovalApplicationWire;
  /** Changes on every decision. Sent back with `decideApproval` and `withdrawApproval`. */
  revision: string;
  /** The server's answers for the caller: never worked out on a client. */
  can: { decide: boolean; withdraw: boolean };
}

const actorOf = (c: ApprovalCaller): EngineActor => ({ id: c.userId, key: c.userId });

/** What the pure rules read of a stored approval. */
export const engineOf = (a: ApprovalRecord) => ({
  byId: a.byId,
  state: a.state,
  expiresAtMs: a.expiresAt.getTime(),
  steps: a.steps.map((s) => ({
    state: s.state,
    ...(s.decidedBy ? { by: s.decidedBy } : {}),
  })),
  ...(a.application ? { application: { state: a.application.state } } : {}),
});

export const stateOf = (a: ApprovalRecord, nowMs: number): ApprovalState =>
  effectiveState(engineOf(a), nowMs);

/**
 * Whether the caller's section and reach cover the record (`reach` is whether its academy is inside the
 * caller's reach: true for a record with no academy).
 */
export const coversRecord = (c: ApprovalCaller, a: ApprovalRecord, reach: boolean): boolean =>
  hasSectionFor(c.role, a.subject.kind) && reach;

/** Whether the caller may decide the approval's current step now (the rule is the engine's). */
export function canDecide(
  c: ApprovalCaller,
  a: ApprovalRecord,
  nowMs: number,
  reach: boolean,
): boolean {
  return mayDecide(engineOf(a), actorOf(c), nowMs, {
    fills: (i) => fillsStep(c.role, a.steps[i]!.role),
    reaches: coversRecord(c, a, reach),
  });
}

/** Whether the caller took part: asked for it, or decided a step. */
const tookPart = (c: ApprovalCaller, a: ApprovalRecord): boolean =>
  a.byId === c.userId || a.steps.some((s) => s.decidedBy === c.userId);

/**
 * Whether the caller may see the approval: they asked for it or decided a step of it; or it waits on a
 * role they fill, in their section and reach; or they hold `viewAccess` and the record is in their section
 * and reach. An approval about an academy outside reach is never shown to someone who only holds a role.
 */
export function canSee(c: ApprovalCaller, a: ApprovalRecord, reach: boolean): boolean {
  if (tookPart(c, a)) return true;
  if (!coversRecord(c, a, reach)) return false;
  if (canViewAccess(c.role)) return true;
  return a.steps.some((s) => fillsStep(c.role, s.role));
}

const iso = (d: Date): string => d.toISOString();

export function viewOf(
  c: ApprovalCaller,
  a: ApprovalRecord,
  nowMs: number,
  reach: boolean,
): ApprovalWire {
  const state = stateOf(a, nowMs);
  const current = state === "pending" ? currentIndex(engineOf(a)) : -1;
  const subject: ApprovalSubjectWire =
    a.subject.kind === "case" || a.subject.kind === "request"
      ? { kind: a.subject.kind, id: a.subject.id, academyRef: a.subject.academyRef }
      : { kind: a.subject.kind, id: a.subject.id };
  return {
    approvalId: a.id,
    action: {
      kind: a.action.kind,
      ...(a.action.step ? { step: a.action.step } : {}),
      governs: a.action.governs,
    },
    ruleId: a.ruleId,
    subject,
    summary: { key: a.action.governs, params: { id: a.subject.id } },
    requestedBy: { officialId: a.byId, role: a.byRole },
    requestedAt: iso(a.at),
    ...(a.note ? { requesterNote: a.note } : {}),
    steps: a.steps.map((s) => ({
      index: s.idx,
      approverRole: s.role,
      state: s.state,
      ...(s.decidedBy && s.decidedRole
        ? { decidedBy: { officialId: s.decidedBy, role: s.decidedRole } }
        : {}),
      ...(s.decidedAt ? { decidedAt: iso(s.decidedAt) } : {}),
      ...(s.reason ? { reason: s.reason } : {}),
      current: s.idx === current,
    })),
    state,
    expiresAt: iso(a.expiresAt),
    ...(a.closedAt
      ? { closedAt: iso(a.closedAt) }
      : state === "expired"
        ? { closedAt: iso(a.expiresAt) }
        : {}),
    ...(a.application
      ? {
          application: {
            state: a.application.state,
            at: iso(a.application.at),
            ...(a.application.reason ? { reason: a.application.reason } : {}),
          },
        }
      : {}),
    revision: String(a.revision),
    can: {
      decide: canDecide(c, a, nowMs, reach),
      withdraw: state === "pending" && a.byId === c.userId,
    },
  };
}

export interface ApprovalRuleWire {
  id: string;
  action: ApprovalActionWire;
  source: { kind: string; chain: string };
  proposer: string;
  approvers: string[];
  differentPeople: number;
  governed: boolean;
}

export const ruleWire = (r: ApprovalRule): ApprovalRuleWire => ({
  id: r.id,
  action: {
    kind: r.action.kind,
    ...(r.action.step ? { step: r.action.step } : {}),
    governs: r.action.governs,
  },
  source: { kind: r.source.kind, chain: r.source.chain },
  proposer: r.proposer,
  approvers: [...r.approvers],
  differentPeople: r.differentPeople,
  governed: r.governed,
});

export interface ApprovalCounts {
  mine: number;
  requested: number;
  pending: number;
  states: {
    pending: number;
    approved: number;
    declined: number;
    withdrawn: number;
    expired: number;
  };
}

/** The tabs' numbers over what the caller sees (`visible`), in the chosen scope. */
export function countsOf(
  c: ApprovalCaller,
  visible: readonly { a: ApprovalRecord; reach: boolean }[],
  inScope: readonly ApprovalRecord[],
  nowMs: number,
): ApprovalCounts {
  const states = { pending: 0, approved: 0, declined: 0, withdrawn: 0, expired: 0 };
  for (const a of inScope) states[stateOf(a, nowMs)] += 1;
  return {
    mine: visible.filter((v) => canDecide(c, v.a, nowMs, v.reach)).length,
    requested: visible.filter((v) => v.a.byId === c.userId && stateOf(v.a, nowMs) === "pending")
      .length,
    pending: canViewAccess(c.role)
      ? visible.filter((v) => stateOf(v.a, nowMs) === "pending").length
      : 0,
    states,
  };
}
