import { createHash } from "node:crypto";

import { uuidv7 } from "@academorix/db";

import { coded } from "../../../../../../platform/service-kit/errors";
import { ACADEMY_REF } from "../../audit/functions/audit";
import type { AuditActor } from "../../audit/functions/audit";
import { appendAuditLine } from "../../audit/services/audit-store";
import type { Em } from "../../oversight/functions/authority-context";
import { cellInReach, type FiguresReach } from "../../oversight/functions/figures";
import {
  ACTION_OF,
  canViewAccess,
  currentIndex,
  decisionRefusal,
  expiresAtMsOf,
  mayApply,
  reasonProblem,
  ruleFor,
  transition,
  withdrawRefusal,
  buildSteps,
  type ApprovalState,
  type GovernedAction,
  type GovernedMethod,
  type SubjectKind,
  SUBJECT_KINDS,
} from "../functions/approvals";
import {
  canDecide,
  canSee,
  countsOf,
  engineOf,
  stateOf,
  viewOf,
  type ApprovalCaller,
  type ApprovalCounts,
  type ApprovalWire,
} from "../functions/approvals-view";
import { holdsAPerson } from "../functions/text-guard";
import {
  changeApproval,
  decideStep,
  expirePending,
  insertApproval,
  loadApproval,
  loadApprovals,
  nextSeq,
  pendingOn,
  type ApprovalRecord,
} from "./approvals-store";

/*
 * The approvals engine over the store (ACA-1539, OV-P6; contract `ApprovalsEngineApi`, spec 9; HIGH, flag
 * `oversightApprovals`, off in production). Everything here runs inside the caller's `withAuthority`
 * transaction: a decision, its audit lines and the application of the original action land together or
 * not at all.
 *
 *   holdForApproval   a domain's governed write calls it after its own checks: the approval is held and
 *                     the write answers `pending_approval`, or `null` (nothing governs it: apply at once).
 *   decide / withdraw / list / get   the five routes of approvals-api.ts.
 *   registerApplier   a domain registers what applies its governed write for the official who asked.
 *
 * The authority, the official and the reach come from the session (the caller's AuthData), never from
 * a request. An approval the caller may not see is `not_found`, the same as one that does not exist.
 */

/* ------------------------------------------------------------------------- appliers */

/** What an applier is told: the authority, the official who asked (as a caller) and the approval. */
export interface ApplyContext {
  authorityId: string;
  requester: ApprovalCaller;
  approvalId: string;
}

/**
 * A domain's applier refuses with this when the record moved on while the approval waited (the ladder no
 * longer allows the step): the approval stands, nothing is applied, and the reason (a code word) is kept.
 * An applier must check first and write after: any other error rolls the whole decision back.
 */
export class ApplyRefused extends Error {
  constructor(readonly reason: string) {
    super(`approval not applied: ${reason}`);
    this.name = "ApplyRefused";
  }
}

export type Applier = (
  em: Em,
  ctx: ApplyContext,
  payload: Record<string, unknown>,
) => Promise<void>;

const APPLIERS = new Map<GovernedMethod, Applier>();

/** A domain registers what applies its governed write for an official, with no session of its own. */
export function registerApplier(method: GovernedMethod, apply: Applier): void {
  APPLIERS.set(method, apply);
}

/** For tests: forget every applier. */
export function clearAppliers(): void {
  APPLIERS.clear();
}

/* ---------------------------------------------------------------------------- shared */

const APPROVAL_ID = /^apr_[0-9a-f]{32}$/;
const SUBJECT_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,95}$/;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_.:-]{8,128}$/;
const REASON_CODE = /^[a-z0-9_]{1,60}$/;

const notFound = () => coded.notFound("oversight_not_found", "not found");

/** A hash of the official and the client's Idempotency-Key: a replay by the same official only. */
export function keyHash(userId: string, key: string): string {
  if (!IDEMPOTENCY_KEY.test(key)) throw coded.invalidArgument("invalid_input", "Idempotency-Key");
  return createHash("sha256").update(`${userId}\u0000${key}`).digest("hex");
}

const newApprovalId = (): string => `apr_${uuidv7().replaceAll("-", "")}`;

const actorOf = (c: ApprovalCaller): AuditActor => ({
  kind: "official",
  userId: c.userId,
  role: c.role,
});

async function audit(
  em: Em,
  authorityId: string,
  actor: AuditActor,
  a: { id: string; governs: GovernedAction; academyRef: string | null },
  key:
    | "approval_requested"
    | "approval_step_approved"
    | "approval_declined"
    | "approval_withdrawn"
    | "approval_applied"
    | "approval_not_applied"
    | "approval_expired",
  at: Date,
): Promise<void> {
  await appendAuditLine(
    em,
    authorityId,
    {
      actor,
      kind: "decision",
      what: { key: `oversight.audit.text.${key}`, params: { governs: a.governs } },
      academy: a.academyRef ? { kind: "one", academyRef: a.academyRef } : { kind: "all" },
      reference: a.id,
    },
    at,
  );
}

/** Close the authority's approvals whose time ran out and write one system line for each. */
export async function sweepExpired(em: Em, authorityId: string, now: Date): Promise<number> {
  const expired = await expirePending(em, now);
  for (const e of expired)
    await audit(em, authorityId, { kind: "system" }, e, "approval_expired", now);
  return expired.length;
}

/**
 * Whether each academy's register reference is inside the caller's reach. A caller who sees every academy
 * (the whole jurisdiction and every sport) reaches all of them; an academy no longer on the register is
 * outside a limited reach. A record with no academy (a standard, a pack) is always inside.
 */
export async function reachFor(
  em: Em,
  reach: FiguresReach,
  refs: readonly (string | null)[],
): Promise<(ref: string | null) => boolean> {
  if (reach.allReach && reach.sports === null) return () => true;
  const wanted = [...new Set(refs.filter((r): r is string => r !== null))];
  const inReach = new Set<string>();
  if (wanted.length > 0) {
    const rows = await em.execute<
      { academy_ref: string; office_ids: string[]; area_paths: string[]; sports: string[] }[]
    >(
      `SELECT academy_ref, office_ids, area_paths, sports FROM academy_register
        WHERE academy_ref = ANY(ARRAY(SELECT jsonb_array_elements_text(?::jsonb)))`,
      [JSON.stringify(wanted)],
    );
    for (const r of rows)
      if (
        cellInReach({ officeIds: r.office_ids, areaPaths: r.area_paths, sports: r.sports }, reach)
      )
        inReach.add(r.academy_ref);
  }
  return (ref) => ref === null || inReach.has(ref);
}

/* ------------------------------------------------------------------------ governing */

/** What a domain says to have an action governed. */
export interface GovernSpec {
  governs: GovernedAction;
  method: GovernedMethod;
  subject: { kind: SubjectKind; id: string; academyRef?: string | null };
  /** The original call's input, ids and codes only, never applied until the last step approves. */
  payload: Record<string, unknown>;
  /** What the requester wrote (the academy reads it word for word): screened for a person. */
  note?: string;
}

/** The answer of a governed write: nothing was applied, the action waits. */
export interface PendingApprovalWire {
  outcome: "pending_approval";
  approvalId: string;
  approval: ApprovalWire;
}

/**
 * Holds a governed write for approval, or answers `null` when nothing governs it (it applies at once):
 * the flag is off, or no rule governs the action. Called by the domain after its own checks, never
 * before. `approval_pending` while the record already has an approval waiting.
 */
export async function holdForApproval(
  em: Em,
  authorityId: string,
  caller: ApprovalCaller,
  governedOn: boolean,
  spec: GovernSpec,
  now: Date = new Date(),
): Promise<PendingApprovalWire | null> {
  const rule = ruleFor(governedOn, spec.governs);
  if (!rule) return null;
  const academyRef = spec.subject.academyRef ?? null;
  if (!SUBJECT_KINDS.includes(spec.subject.kind) || !SUBJECT_ID.test(spec.subject.id))
    throw coded.invalidArgument("invalid_input", "subject");
  if (academyRef !== null && !ACADEMY_REF.test(academyRef))
    throw coded.invalidArgument("invalid_input", "subject");
  const note = spec.note?.trim() || null;
  if (note !== null) {
    if (reasonProblem(note, "note"))
      throw coded.invalidArgument("invalid_input", "note: up to 500 characters");
    if (holdsAPerson(note))
      throw coded.invalidArgument("oversight_person_in_text", "note: words never hold a person");
  }

  await sweepExpired(em, authorityId, now);
  if ((await pendingOn(em, spec.subject.kind, spec.subject.id)) !== null)
    throw coded.failedPrecondition(
      "oversight_approval_pending",
      "an approval is waiting on this; decide or withdraw it first",
    );

  const id = newApprovalId();
  await insertApproval(em, authorityId, {
    id,
    seq: await nextSeq(em, authorityId),
    ruleId: rule.id,
    action: { ...ACTION_OF[spec.governs], governs: spec.governs },
    subject: { kind: spec.subject.kind, id: spec.subject.id, academyRef },
    method: spec.method,
    payload: JSON.parse(JSON.stringify(spec.payload)) as Record<string, unknown>,
    byId: caller.userId,
    byRole: caller.role,
    at: now,
    expiresAt: new Date(expiresAtMsOf(now.getTime())),
    note,
    steps: buildSteps(rule.approvers).map((s) => s.role),
  });
  await audit(
    em,
    authorityId,
    actorOf(caller),
    { id, governs: spec.governs, academyRef },
    "approval_requested",
    now,
  );
  const a = (await loadApproval(em, id))!;
  return {
    outcome: "pending_approval",
    approvalId: id,
    approval: viewOf(caller, a, now.getTime(), true),
  };
}

/* ----------------------------------------------------------------------------- reads */

export type ApprovalScopeWord = "mine" | "requested" | "all";

export interface ListApprovalsInput {
  scope: ApprovalScopeWord;
  state?: ApprovalState;
  subjectKind?: SubjectKind;
  subjectId?: string;
  /** The sequence number the page starts below (decoded cursor). */
  beforeSeq?: number;
  limit: number;
}

export interface ApprovalsPageWire {
  items: ApprovalWire[];
  nextCursorSeq: number | null;
  total: number;
  counts: ApprovalCounts;
}

/** Approvals in the caller's view, newest first, with the counts of the tabs. */
export async function listApprovalsIn(
  em: Em,
  caller: ApprovalCaller,
  reach: FiguresReach,
  input: ListApprovalsInput,
  now: Date,
): Promise<ApprovalsPageWire> {
  if (input.scope === "all" && !canViewAccess(caller.role))
    throw coded.permissionDenied("missing_permission", "your role cannot see every approval");
  const nowMs = now.getTime();
  const all = await loadApprovals(em);
  const reachOf = await reachFor(
    em,
    reach,
    all.map((a) => a.subject.academyRef),
  );
  const visible = all
    .map((a) => ({ a, reach: reachOf(a.subject.academyRef) }))
    .filter((v) => canSee(caller, v.a, v.reach));
  const inScope = visible
    .filter((v) =>
      input.scope === "mine"
        ? canDecide(caller, v.a, nowMs, v.reach)
        : input.scope === "requested"
          ? v.a.byId === caller.userId
          : true,
    )
    .filter(
      (v) =>
        input.subjectKind === undefined ||
        (v.a.subject.kind === input.subjectKind && v.a.subject.id === input.subjectId),
    );
  const picked = inScope.filter((v) => !input.state || stateOf(v.a, nowMs) === input.state);
  const after = picked.filter((v) => input.beforeSeq === undefined || v.a.seq < input.beforeSeq);
  const page = after.slice(0, input.limit);
  const last = page[page.length - 1];
  return {
    items: page.map((v) => viewOf(caller, v.a, nowMs, v.reach)),
    nextCursorSeq: page.length < after.length && last ? last.a.seq : null,
    total: picked.length,
    counts: countsOf(
      caller,
      visible,
      inScope.map((v) => v.a),
      nowMs,
    ),
  };
}

/** One approval, or `not_found` for one the caller may not see (no existence leak). */
export async function getApprovalIn(
  em: Em,
  caller: ApprovalCaller,
  reach: FiguresReach,
  approvalId: string,
  now: Date,
): Promise<ApprovalWire> {
  if (!APPROVAL_ID.test(approvalId)) throw notFound();
  const a = await loadApproval(em, approvalId);
  if (!a) throw notFound();
  const r = (await reachFor(em, reach, [a.subject.academyRef]))(a.subject.academyRef);
  if (!canSee(caller, a, r)) throw notFound();
  return viewOf(caller, a, now.getTime(), r);
}

/* ---------------------------------------------------------------------------- writes */

export interface DecideInput {
  approvalId: string;
  decision: string;
  reason?: string;
  revision: string;
  idempotencyKey: string;
}

async function lockedFor(
  em: Em,
  caller: ApprovalCaller,
  reach: FiguresReach,
  approvalId: string,
): Promise<{ a: ApprovalRecord; reach: boolean }> {
  if (!APPROVAL_ID.test(approvalId)) throw notFound();
  const a = await loadApproval(em, approvalId, true);
  if (!a) throw notFound();
  const r = (await reachFor(em, reach, [a.subject.academyRef]))(a.subject.academyRef);
  if (!canSee(caller, a, r)) throw notFound();
  return { a, reach: r };
}

const checkRevision = (a: ApprovalRecord, revision: string) => {
  if (typeof revision !== "string" || revision === "")
    throw coded.invalidArgument("invalid_input", "revision");
  if (revision !== String(a.revision))
    throw coded.aborted("oversight_stale_revision", "this approval changed; reload it");
};

/**
 * Decide the current step. The caller must fill it (`not_your_step`); the official who asked and one who
 * already decided an earlier step are `same_approver`; a closed approval is `approval_closed`, one whose
 * time ran out `approval_expired`; a stale revision is `stale_revision`. When the last step approves the
 * original action is applied once (a replay of the key answers the first result and applies nothing).
 * The caller has already proved a step-up and holds the section (approvals-api.ts).
 */
export async function decideApprovalIn(
  em: Em,
  authorityId: string,
  caller: ApprovalCaller,
  reach: FiguresReach,
  input: DecideInput,
  now: Date,
): Promise<ApprovalWire> {
  const hash = keyHash(caller.userId, input.idempotencyKey);
  const nowMs = now.getTime();
  await sweepExpired(em, authorityId, now);
  const { a, reach: inReach } = await lockedFor(em, caller, reach, input.approvalId);

  // A replay of the key answers the first result and does nothing again.
  if (a.steps.some((s) => s.decidedKey === hash)) return viewOf(caller, a, nowMs, inReach);

  checkRevision(a, input.revision);
  const refusal = decisionRefusal(engineOf(a), { id: caller.userId, key: caller.userId }, nowMs);
  if (refusal === "same_approver")
    throw coded.failedPrecondition(
      "oversight_same_approver",
      "the same official cannot fill two steps",
    );
  if (refusal === "approval_expired")
    throw coded.failedPrecondition("oversight_approval_expired", "this approval ran out of time");
  if (refusal)
    throw coded.failedPrecondition("oversight_approval_closed", "this approval is closed");
  if (!canDecide(caller, a, nowMs, inReach))
    throw coded.permissionDenied("oversight_not_your_step", "this step is not yours to decide");
  if (input.decision !== "approve" && input.decision !== "decline")
    throw coded.invalidArgument("invalid_input", "decision");
  const text = input.reason?.trim() ?? "";
  const problem = reasonProblem(text, input.decision === "decline" ? "decline" : "approve");
  if (problem) throw coded.invalidArgument("invalid_input", `reason: ${problem}`);
  if (holdsAPerson(text))
    throw coded.invalidArgument("oversight_person_in_text", "reason: words never hold a person");

  const engine = engineOf(a);
  const index = currentIndex(engine);
  const next = transition(engine, input.decision);
  await decideStep(em, a.id, index, {
    state: next.step,
    by: caller.userId,
    role: caller.role,
    at: now,
    reason: text || null,
    key: hash,
  });
  const about = { id: a.id, governs: a.action.governs, academyRef: a.subject.academyRef };
  const actor = actorOf(caller);

  if (next.approval === "declined") {
    await changeApproval(em, a.id, { state: "declined", closedAt: now });
    await audit(em, authorityId, actor, about, "approval_declined", now);
  } else {
    await audit(em, authorityId, actor, about, "approval_step_approved", now);
    if (!next.apply) {
      await changeApproval(em, a.id, {});
    } else {
      // The last step approved: the original action is applied, once.
      const application = await applyOnce(em, authorityId, a, now);
      await changeApproval(em, a.id, { state: "approved", closedAt: now, application });
      await audit(
        em,
        authorityId,
        actor,
        about,
        application.state === "applied" ? "approval_applied" : "approval_not_applied",
        now,
      );
    }
  }
  const fresh = (await loadApproval(em, a.id))!;
  return viewOf(caller, fresh, nowMs, inReach);
}

async function applyOnce(
  em: Em,
  authorityId: string,
  a: ApprovalRecord,
  now: Date,
): Promise<{ state: "applied" | "not_applied"; at: Date; reason: string | null }> {
  if (
    !mayApply({
      state: "approved",
      application: a.application ? { state: a.application.state } : undefined,
    })
  )
    return { state: "not_applied", at: now, reason: "already_applied" };
  const apply = APPLIERS.get(a.method);
  if (!apply) return { state: "not_applied", at: now, reason: "no_applier" };
  try {
    await apply(
      em,
      { authorityId, requester: { userId: a.byId, role: a.byRole }, approvalId: a.id },
      a.payload,
    );
    return { state: "applied", at: now, reason: null };
  } catch (e) {
    if (!(e instanceof ApplyRefused)) throw e;
    return {
      state: "not_applied",
      at: now,
      reason: REASON_CODE.test(e.reason) ? e.reason : "refused",
    };
  }
}

export interface WithdrawInput {
  approvalId: string;
  reason?: string;
  revision: string;
  idempotencyKey: string;
}

/**
 * The official who asked takes the request back while it is pending; nothing is applied. `not_requester`
 * for anyone else; `approval_closed` / `approval_expired`; `stale_revision`. The words are screened and
 * length-checked but never stored: the audit line carries the action and the approval's reference only.
 */
export async function withdrawApprovalIn(
  em: Em,
  authorityId: string,
  caller: ApprovalCaller,
  reach: FiguresReach,
  input: WithdrawInput,
  now: Date,
): Promise<ApprovalWire> {
  const hash = keyHash(caller.userId, input.idempotencyKey);
  const nowMs = now.getTime();
  await sweepExpired(em, authorityId, now);
  const { a, reach: inReach } = await lockedFor(em, caller, reach, input.approvalId);
  if (a.withdrawnKey === hash) return viewOf(caller, a, nowMs, inReach);

  checkRevision(a, input.revision);
  const refusal = withdrawRefusal(engineOf(a), { id: caller.userId, key: caller.userId }, nowMs);
  if (refusal === "not_requester")
    throw coded.permissionDenied(
      "oversight_not_requester",
      "only the official who asked can withdraw it",
    );
  if (refusal === "approval_expired")
    throw coded.failedPrecondition("oversight_approval_expired", "this approval ran out of time");
  if (refusal)
    throw coded.failedPrecondition("oversight_approval_closed", "this approval is closed");
  const text = input.reason?.trim() ?? "";
  if (reasonProblem(text, "withdraw"))
    throw coded.invalidArgument("invalid_input", "reason: up to 500 characters");
  if (holdsAPerson(text))
    throw coded.invalidArgument("oversight_person_in_text", "reason: words never hold a person");

  await changeApproval(em, a.id, { state: "withdrawn", closedAt: now, withdrawnKey: hash });
  await audit(
    em,
    authorityId,
    actorOf(caller),
    { id: a.id, governs: a.action.governs, academyRef: a.subject.academyRef },
    "approval_withdrawn",
    now,
  );
  const fresh = (await loadApproval(em, a.id))!;
  return viewOf(caller, fresh, nowMs, inReach);
}
