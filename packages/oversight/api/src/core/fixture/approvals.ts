import type { ChainAction, ChainStep, ExtraRole } from "../../contracts/access";
import type {
  ApprovalAction,
  ApprovalRule,
  ApprovalRulesView,
  ApprovalState,
  ApprovalStep,
  ApprovalSubject,
  ApprovalsEngineApi,
  ApprovalsPage,
  GovernedAction,
  PendingAction,
  PendingApprovalAnswer,
} from "../../contracts/approvals";
import type { CaseLadderStep } from "../../contracts/cases";
import {
  approversOf,
  buildSteps,
  currentIndex,
  decisionRefusal,
  effectiveState,
  EXPIRES_AFTER_DAYS,
  expiresAtMsOf,
  mayApply,
  mayDecide,
  transition,
  withdrawRefusal,
  type EngineActor,
} from "../approval-engine";
import { ApiError } from "../errors";
import { refuseAPerson } from "./academy-notes";
import { chainsOf, SAMPLE } from "./access";
import { adminOf, recordAudit } from "./admin-state";
import {
  BASE_ACADEMIES,
  LOCAL_NOW,
  LOCAL_TODAY,
  type AcademyKey,
  type LeafSlot,
  type OfficialKey,
} from "./base";
import { decodeCursor, encodeCursor } from "./paging";
import { addDays, notFound } from "./reach";
import { bumpRevision, checkRevision, revisionOf } from "./revisions";
import type { Caller, FixtureRuntime } from "./runtime";
import type { World, WorldOfficial } from "./world";

/*
 * THE APPROVALS ENGINE on sample data (the state machine itself, with its rules, is the pure module
 * `src/core/approval-engine/`: this file keeps the approvals, applies the governed actions and writes the audit) (`contracts/approvals.ts`). A governed write does not apply:
 * `govern` stores it (the original call's input, never applied) with the chain's steps and answers
 * `pending_approval`. `decideApproval` moves the steps; when the last approves, the engine calls
 * the domain's registered applier **once** with the official who asked as the caller, and writes
 * the audit lines. Governing is off in the demo until `setDemoApprovals`, so every existing flow
 * keeps applying at once; a test (or an authority in production) has it on.
 *
 * The rules, in one place:
 * - The official who asks fills the chain's first step and decides none of the approvals.
 * - The approvals are the chain's steps after the first, cut to `differentPeople - 1` (a chain
 *   that needs 3 different people has 2 approvals): the steps decided by different people.
 * - No official decides two steps of one approval, and none decides their own request.
 * - One approval waits on a subject at a time (`approval_pending`).
 * - An approval waits 7 days; after that it is `expired` and applies nothing.
 */

const REASON = { min: 20, max: 500 } as const;
const SUBJECT_KINDS: readonly ApprovalSubject["kind"][] = ["case", "request", "standard", "pack"];

export type GovernedMethod =
  | "issueCaseStep"
  | "approveRequest"
  | "saveStandardChange"
  | "requestPackPublication";

export interface StoredApprovalStep {
  role: ChainStep;
  /** An official the requester named for the step. */
  approverId?: string;
  state: "waiting" | "approved" | "declined";
  by?: OfficialKey;
  at?: string;
  reason?: string;
}

export interface StoredApproval {
  id: string;
  seq: number;
  ruleId: string;
  action: ApprovalAction;
  subject: {
    kind: ApprovalSubject["kind"];
    id: string;
    academy?: AcademyKey;
    leaf?: LeafSlot;
  };
  method: GovernedMethod;
  /** The original call's input, without its idempotency key. Never applied until approved. */
  payload: unknown;
  by: OfficialKey;
  byId: string;
  /** Local instants of the sample world. */
  at: string;
  expiresAt: string;
  /** The fixture clock, for the expiry. */
  expiresAtMs: number;
  note?: string;
  steps: StoredApprovalStep[];
  state: ApprovalState;
  closedAt?: string;
  application?: { state: "applied" | "not_applied"; at: string; reason?: string };
}

/** What a domain says to have an action governed. */
export interface GovernSpec {
  governs: GovernedAction;
  action: Omit<ApprovalAction, "governs">;
  subject: StoredApproval["subject"];
  method: GovernedMethod;
  payload: object;
  note?: string;
  /** For a case step: the official the requester named as the second approver. */
  approverId?: string;
  /** For a fine: its amount, which picks the small or the large chain. */
  amountMinor?: number;
}

/* ------------------------------------------------------------------------------ switches */

export const approvalsEnforced = (rt: FixtureRuntime): boolean =>
  adminOf(rt).approvals.enforced ?? rt.approvalsDefault;

export function setApprovalsEnforced(rt: FixtureRuntime, on: boolean): void {
  adminOf(rt).approvals.enforced = on;
}

/* ----------------------------------------------------------------------------- appliers */

type Applier = (caller: Caller, payload: never) => unknown;
const APPLIERS = new WeakMap<FixtureRuntime, Map<GovernedMethod, Applier>>();

/** A domain registers what applies its governed write for an official, with no session of its own. */
export function registerApplier<P>(
  rt: FixtureRuntime,
  method: GovernedMethod,
  apply: (caller: Caller, payload: P) => unknown,
): void {
  const map = APPLIERS.get(rt) ?? new Map<GovernedMethod, Applier>();
  map.set(method, apply as Applier);
  APPLIERS.set(rt, map);
}

/* --------------------------------------------------------------------------------- rules */

/** How the chains the six built-in ones name map onto the ladder (the pack's own flow is not here). */
const BUILT_IN: Partial<Record<ChainAction, { step: CaseLadderStep; governs: GovernedAction }>> = {
  warning: { step: "warning", governs: "warning" },
  fine_small: { step: "fine_reference", governs: "fine" },
  fine_large: { step: "fine_reference", governs: "fine" },
  measure: { step: "measure", governs: "measure" },
  suspension: { step: "measure", governs: "suspension" },
};

const CUSTOM_ACTION: Record<GovernedAction, Omit<ApprovalAction, "governs">> = {
  notice: { kind: "issue_case_step", step: "notice" },
  warning: { kind: "issue_case_step", step: "warning" },
  fine: { kind: "issue_case_step", step: "fine_reference" },
  measure: { kind: "issue_case_step", step: "measure" },
  suspension: { kind: "issue_case_step", step: "measure" },
  close_case: { kind: "close_case" },
  approve_request: { kind: "approve_request" },
  change_standard: { kind: "change_standard" },
  publish_pack: { kind: "publish_pack" },
};

export const GOVERNED_ACTIONS = Object.keys(CUSTOM_ACTION) as readonly GovernedAction[];

function rulesOf(rt: FixtureRuntime, world: World): ApprovalRule[] {
  const governed = approvalsEnforced(rt);
  const added = adminOf(rt).customChains.filter((c) => c.governs);
  const replaced = new Set(added.map((c) => c.governs));
  const rules: ApprovalRule[] = [];
  for (const chain of chainsOf(world)) {
    const map = BUILT_IN[chain.action];
    if (!map || replaced.has(map.governs)) continue;
    const approvers = approversOf(chain.steps, chain.differentPeople);
    if (approvers.length === 0) continue;
    rules.push({
      id: `rule_${chain.action}`,
      action: { kind: "issue_case_step", step: map.step, governs: map.governs },
      source: { kind: "built_in", chain: chain.action },
      proposer: chain.steps[0]!,
      approvers,
      differentPeople: chain.differentPeople,
      ...(chain.threshold ? { threshold: chain.threshold } : {}),
      governed,
    });
  }
  for (const c of added) {
    const steps = c.steps as ChainStep[];
    rules.push({
      id: `rule_${c.id}`,
      action: { ...CUSTOM_ACTION[c.governs!], governs: c.governs! },
      source: { kind: "added", chainId: c.id, name: c.name },
      proposer: steps[0]!,
      approvers: steps.slice(1),
      differentPeople: steps.length,
      governed,
    });
  }
  return rules;
}

/** The rule that governs an action now, or `null`: nothing holds it, it applies at once. */
function ruleFor(
  rt: FixtureRuntime,
  world: World,
  governs: GovernedAction,
  amountMinor?: number,
): ApprovalRule | null {
  if (!approvalsEnforced(rt)) return null;
  const matching = rulesOf(rt, world).filter((r) => r.action.governs === governs);
  if (matching.length === 0) return null;
  const added = matching.find((r) => r.source.kind === "added");
  if (added) return added;
  if (governs === "fine" && matching.length > 1) {
    const threshold = matching[0]!.threshold?.amountMinor ?? Infinity;
    const large = matching.find(
      (r) => r.source.kind === "built_in" && r.source.chain === "fine_large",
    );
    const small = matching.find(
      (r) => r.source.kind === "built_in" && r.source.chain === "fine_small",
    );
    return (amountMinor ?? 0) > threshold ? (large ?? matching[0]!) : (small ?? matching[0]!);
  }
  return matching[0]!;
}

/** Whether an official can fill a step of a chain. */
export function fillsStep(official: WorldOfficial, step: ChainStep): boolean {
  const extras: readonly ExtraRole[] = SAMPLE[official.key]?.extra ?? [];
  if (step === "appeals_committee") return official.can.sitOnAppeals;
  if (step === "second_approver")
    return extras.includes("approver") || official.can.approveMeasures;
  return official.role === step || extras.includes(step as ExtraRole);
}

const SECTION: Record<ApprovalSubject["kind"], "cases" | "requests" | "standards"> = {
  case: "cases",
  request: "requests",
  standard: "standards",
  pack: "standards",
};

/** Whether an official can see the record an approval is about (their section and reach). */
function reaches(official: WorldOfficial, a: StoredApproval): boolean {
  if (!official.can.sections.includes(SECTION[a.subject.kind])) return false;
  return a.subject.leaf ? official.leaves.includes(a.subject.leaf) : true;
}

/* ---------------------------------------------------------------------------- the store */

const itemsOf = (rt: FixtureRuntime): StoredApproval[] => adminOf(rt).approvals.items;
const recordOf = (id: string) => `approval:${id}`;

/** The approvals waiting on a record (for a case's `pendingSteps` and the `approval_pending` refusal). */
export function pendingOn(
  state: { admin?: { approvals?: { items: StoredApproval[] } } },
  kind: ApprovalSubject["kind"],
  id: string,
  nowMs?: number,
): StoredApproval[] {
  return (state.admin?.approvals?.items ?? []).filter(
    (a) =>
      a.state === "pending" &&
      a.subject.kind === kind &&
      a.subject.id === id &&
      (nowMs === undefined || nowMs < a.expiresAtMs),
  );
}

/** The id of the approval waiting on a record now, or `null` (the one a list or a page links to). */
export function pendingApprovalIdOf(
  state: { admin?: { approvals?: { items: StoredApproval[] } } },
  kind: ApprovalSubject["kind"],
  id: string,
  nowMs?: number,
): string | null {
  return pendingOn(state, kind, id, nowMs)[0]?.id ?? null;
}

/** Refuses a second write on a record that already has an approval waiting. */
export function requireNoPending(
  rt: FixtureRuntime,
  kind: ApprovalSubject["kind"],
  id: string,
): void {
  sweep(rt);
  if (pendingOn(rt.state, kind, id, rt.nowMs()).length > 0)
    throw new ApiError(
      "failed_precondition",
      "An approval is waiting on this. Decide or withdraw it first.",
      [],
      "approval_pending",
    );
}

const officialByKey = (world: World, key: OfficialKey): WorldOfficial | undefined =>
  world.officials.find((o) => o.key === key);
const callerOf = (world: World, key: OfficialKey): Caller => ({
  world,
  official: officialByKey(world, key)!,
});

const auditAcademy = (a: StoredApproval) => a.subject.academy ?? "all";

function audit(rt: FixtureRuntime, caller: Caller, a: StoredApproval, key: string): void {
  recordAudit(rt, caller, LOCAL_NOW, {
    kind: "decision",
    what: { key, params: { governs: a.action.governs } },
    academy: auditAcademy(a),
    reference: a.id,
  });
}

/** Approvals whose time ran out are closed (and written to the audit log) the next time a write looks. */
function sweep(rt: FixtureRuntime): void {
  const world = rt.world();
  for (const a of itemsOf(rt)) {
    if (a.state !== "pending" || rt.nowMs() < a.expiresAtMs) continue;
    a.state = "expired";
    a.closedAt = a.expiresAt;
    bumpRevision(rt.state, recordOf(a.id));
    if (officialByKey(world, a.by)) audit(rt, callerOf(world, a.by), a, "approval_expired");
  }
}

const stateOf = (rt: FixtureRuntime, a: StoredApproval): ApprovalState =>
  effectiveState(a, rt.nowMs());

const actorOf = (official: WorldOfficial): EngineActor => ({ id: official.id, key: official.key });

/** Whether the caller may decide the approval's current step now (the rule is the pure engine's). */
function canDecide(rt: FixtureRuntime, { official }: Caller, a: StoredApproval): boolean {
  return mayDecide(a, actorOf(official), rt.nowMs(), {
    fills: (i) => fillsStep(official, a.steps[i]!.role),
    reaches: reaches(official, a),
  });
}

const involves = (official: WorldOfficial, a: StoredApproval) =>
  official.id === a.byId ||
  a.steps.some((s) => s.by === official.key) ||
  (a.steps.some((s) =>
    s.approverId ? s.approverId === official.id : fillsStep(official, s.role),
  ) &&
    reaches(official, a));

const canSee = ({ official }: Caller, a: StoredApproval) =>
  involves(official, a) || official.can.viewAccess;

function viewOf(rt: FixtureRuntime, caller: Caller, a: StoredApproval): PendingAction {
  const { world } = caller;
  const state = stateOf(rt, a);
  const ref = (key: OfficialKey) => world.officialRef(key);
  const refById = (id: string) => {
    const o = world.officials.find((x) => x.id === id);
    return o ? world.officialRef(o.key) : undefined;
  };
  const current = state === "pending" ? currentIndex(a) : -1;
  const steps: ApprovalStep[] = a.steps.map((s, index) => ({
    index,
    approverRole: s.role,
    ...(s.approverId && refById(s.approverId) ? { approver: refById(s.approverId)! } : {}),
    state: s.state,
    ...(s.by ? { decidedBy: ref(s.by) } : {}),
    ...(s.at ? { decidedAt: world.at(s.at) } : {}),
    ...(s.reason ? { reason: s.reason } : {}),
    current: index === current,
  }));
  const academy = a.subject.academy ? world.academyRef(a.subject.academy) : undefined;
  const subject: ApprovalSubject =
    a.subject.kind === "case" || a.subject.kind === "request"
      ? { kind: a.subject.kind, id: a.subject.id, academy: academy! }
      : { kind: a.subject.kind, id: a.subject.id };
  return {
    approvalId: a.id,
    action: a.action,
    ruleId: a.ruleId,
    subject,
    summary: { key: a.action.governs, params: { id: a.subject.id } },
    requestedBy: ref(a.by),
    requestedAt: world.at(a.at),
    ...(a.note ? { requesterNote: a.note } : {}),
    steps,
    state,
    expiresAt: world.at(a.expiresAt),
    ...(a.closedAt
      ? { closedAt: world.at(a.closedAt) }
      : state === "expired"
        ? { closedAt: world.at(a.expiresAt) }
        : {}),
    ...(a.application
      ? {
          application:
            a.application.state === "applied"
              ? { state: "applied" as const, at: world.at(a.application.at) }
              : {
                  state: "not_applied" as const,
                  at: world.at(a.application.at),
                  reason: a.application.reason ?? "unknown",
                },
        }
      : {}),
    revision: revisionOf(rt.state, recordOf(a.id)),
    can: {
      decide: canDecide(rt, caller, a),
      withdraw: state === "pending" && caller.official.id === a.byId,
    },
  };
}

/** How many approvals wait for the caller's decision now: the rail badge's count (`counts.approvals`). */
export function approvalsWaitingFor(rt: FixtureRuntime, caller: Caller): number {
  return itemsOf(rt).filter((a) => canSee(caller, a) && canDecide(rt, caller, a)).length;
}

/**
 * The academies with an approval waiting on one of their cases, as the register may say it: only
 * to an official who opens cases and may see that approval (the inbox's rule), and never for a named
 * record request. A flag per academy; what it waits for is the case's page.
 */
export function academiesWithPendingCase(rt: FixtureRuntime, caller: Caller): ReadonlySet<string> {
  const academies = new Set<string>();
  if (!caller.official.can.sections.includes("cases")) return academies;
  for (const a of itemsOf(rt))
    if (
      a.subject.kind === "case" &&
      a.subject.academy &&
      stateOf(rt, a) === "pending" &&
      canSee(caller, a) &&
      reaches(caller.official, a)
    )
      academies.add(a.subject.academy);
  return academies;
}

/** A view for the caller the engine already holds: used by the domains that show pending steps. */
export function approvalView(rt: FixtureRuntime, caller: Caller, a: StoredApproval): PendingAction {
  return viewOf(rt, caller, a);
}

/* -------------------------------------------------------------------------- governing */

/**
 * Holds a governed write for approval, or answers `null` when nothing governs it (it applies at
 * once). Called by the domain after its own checks, never before: a bad request is still refused
 * for what it is. `approval_pending` while the record already has an approval waiting.
 */
export function govern(
  rt: FixtureRuntime,
  caller: Caller,
  spec: GovernSpec,
): PendingApprovalAnswer | null {
  const rule = ruleFor(rt, caller.world, spec.governs, spec.amountMinor);
  if (!rule) return null;
  requireNoPending(rt, spec.subject.kind, spec.subject.id);
  const { world, official } = caller;
  // A named approver (a case's second approver) is the first step's: they must fill its role.
  if (spec.approverId) {
    const named = world.officials.find((o) => o.id === spec.approverId);
    const first = rule.approvers[0]!;
    if (!named || !fillsStep(named, first))
      throw new ApiError(
        "failed_precondition",
        "This official cannot approve the step.",
        [],
        "approver_not_allowed",
      );
  }
  const items = itemsOf(rt);
  const seq = items.length + 1;
  const stored: StoredApproval = {
    id: `apr_${String(seq).padStart(4, "0")}`,
    seq,
    ruleId: rule.id,
    action: { ...spec.action, governs: spec.governs },
    subject: spec.subject,
    method: spec.method,
    payload: JSON.parse(JSON.stringify(spec.payload)),
    by: official.key,
    byId: official.id,
    at: LOCAL_NOW,
    expiresAt: `${addDays(LOCAL_TODAY, EXPIRES_AFTER_DAYS)}${LOCAL_NOW.slice(10)}`,
    expiresAtMs: expiresAtMsOf(rt.nowMs()),
    ...(spec.note ? { note: spec.note } : {}),
    steps: buildSteps(rule.approvers, spec.approverId),
    state: "pending",
  };
  items.push(stored);
  bumpRevision(rt.state, recordOf(stored.id));
  audit(rt, caller, stored, "approval_requested");
  const approval = viewOf(rt, caller, stored);
  return { outcome: "pending_approval", approvalId: stored.id, approval };
}

/* ------------------------------------------------------------------------ the engine */

function find(rt: FixtureRuntime, caller: Caller, approvalId: string): StoredApproval {
  const a = itemsOf(rt).find((x) => x.id === approvalId);
  if (!a || !canSee(caller, a)) throw notFound();
  return a;
}

const invalid = (field: string, message: string) =>
  new ApiError("invalid_argument", "Some fields need another look.", [{ field, message }]);

export function approvalsFixture(rt: FixtureRuntime): ApprovalsEngineApi {
  return {
    listApprovalRules: () =>
      rt.read("listApprovalRules", (): ApprovalRulesView => {
        const caller = rt.caller("settings");
        if (!caller.official.can.viewAccess)
          throw new ApiError("permission_denied", "Your role cannot open approvals.");
        return {
          enforced: approvalsEnforced(rt),
          rules: rulesOf(rt, caller.world),
          expiresAfterDays: EXPIRES_AFTER_DAYS,
        };
      }),

    listApprovals: ({ scope = "mine", state, subjectKind, subjectId, cursor, limit = 25 } = {}) =>
      rt.read("listApprovals", (): ApprovalsPage => {
        const caller = rt.caller();
        if (!["mine", "requested", "all"].includes(scope))
          throw invalid("scope", "Choose mine, requested or all.");
        if (scope === "all" && !caller.official.can.viewAccess)
          throw new ApiError("permission_denied", "Your role cannot see every approval.");
        if (limit < 1 || limit > 100) throw invalid("limit", "The limit is 1 to 100.");
        // A record is named by both its kind and its id, or not at all.
        if ((subjectKind === undefined) !== (subjectId === undefined))
          throw invalid(
            subjectKind === undefined ? "subjectKind" : "subjectId",
            "Name the record by its kind and its id.",
          );
        if (subjectKind !== undefined && !SUBJECT_KINDS.includes(subjectKind))
          throw invalid("subjectKind", "Choose a case, a request, a standard or a pack.");
        const visible = [...itemsOf(rt)]
          .filter((a) => canSee(caller, a))
          .sort((a, b) => b.seq - a.seq);
        const mine = visible.filter((a) => canDecide(rt, caller, a));
        const requested = visible.filter(
          (a) => a.byId === caller.official.id && stateOf(rt, a) === "pending",
        );
        const inScope = visible
          .filter((a) =>
            scope === "mine"
              ? canDecide(rt, caller, a)
              : scope === "requested"
                ? a.byId === caller.official.id
                : true,
          )
          .filter(
            (a) =>
              subjectKind === undefined ||
              (a.subject.kind === subjectKind && a.subject.id === subjectId),
          );
        const states: Record<ApprovalState, number> = {
          pending: 0,
          approved: 0,
          declined: 0,
          withdrawn: 0,
          expired: 0,
        };
        for (const a of inScope) states[stateOf(rt, a)] += 1;
        const picked = inScope.filter((a) => !state || stateOf(rt, a) === state);
        const start = decodeCursor(cursor, picked.length);
        return {
          items: picked.slice(start, start + limit).map((a) => viewOf(rt, caller, a)),
          nextCursor: start + limit < picked.length ? encodeCursor(start + limit) : undefined,
          total: picked.length,
          counts: {
            mine: mine.length,
            requested: requested.length,
            pending: caller.official.can.viewAccess
              ? visible.filter((a) => stateOf(rt, a) === "pending").length
              : 0,
            states,
          },
        };
      }),

    getApproval: ({ approvalId }) =>
      rt.read("getApproval", () => {
        const caller = rt.caller();
        return viewOf(rt, caller, find(rt, caller, approvalId));
      }),

    decideApproval: ({ approvalId, decision, reason, revision, idempotencyKey }) =>
      rt.write("decideApproval", idempotencyKey, () => {
        const caller = rt.caller();
        const { world, official } = caller;
        sweep(rt);
        const a = find(rt, caller, approvalId);
        checkRevision(rt.state, recordOf(a.id), revision);
        const refusal = decisionRefusal(a, actorOf(official), rt.nowMs());
        if (refusal === "same_approver")
          throw new ApiError(
            "failed_precondition",
            "The same official cannot fill two steps.",
            [],
            "same_approver",
          );
        if (refusal)
          throw new ApiError(
            "failed_precondition",
            refusal === "approval_expired"
              ? "This approval ran out of time."
              : "This approval is closed.",
            [],
            refusal,
          );
        const index = currentIndex(a);
        const step = a.steps[index]!;
        if (!canDecide(rt, caller, a))
          throw new ApiError(
            "permission_denied",
            "This step is not yours to decide.",
            [],
            "not_your_step",
          );
        if (decision !== "approve" && decision !== "decline")
          throw invalid("decision", "Approve or decline.");
        const text = reason?.trim() ?? "";
        refuseAPerson("reason", text);
        if (text.length > REASON.max || (decision === "decline" && text.length < REASON.min))
          throw invalid("reason", `${REASON.min} to ${REASON.max} characters.`);

        const next = transition(a, decision);
        step.by = official.key;
        step.at = LOCAL_NOW;
        if (text) step.reason = text;
        step.state = next.step;
        if (next.approval === "declined") {
          a.state = "declined";
          a.closedAt = LOCAL_NOW;
          bumpRevision(rt.state, recordOf(a.id));
          audit(rt, caller, a, "approval_declined");
          return viewOf(rt, caller, a);
        }
        audit(rt, caller, a, "approval_step_approved");
        if (!next.apply) {
          bumpRevision(rt.state, recordOf(a.id));
          return viewOf(rt, caller, a);
        }
        // The last step approved: the original action is applied, once.
        a.state = "approved";
        a.closedAt = LOCAL_NOW;
        const requester = officialByKey(world, a.by);
        const apply = APPLIERS.get(rt)?.get(a.method) as
          | ((c: Caller, p: unknown) => unknown)
          | undefined;
        try {
          if (!mayApply({ state: a.state, application: a.application }))
            throw new ApiError("failed_precondition", "Already applied.", [], "already_applied");
          if (!requester || !apply) throw new ApiError("not_found", "Nothing to apply.");
          apply({ world, official: requester }, a.payload);
          a.application = { state: "applied", at: LOCAL_NOW };
          audit(rt, caller, a, "approval_applied");
        } catch (e) {
          // The record moved on while the approval waited: the approval stands, nothing is applied.
          if (!(e instanceof ApiError)) throw e;
          a.application = { state: "not_applied", at: LOCAL_NOW, reason: e.reason ?? e.code };
          audit(rt, caller, a, "approval_not_applied");
        }
        bumpRevision(rt.state, recordOf(a.id));
        return viewOf(rt, caller, a);
      }),

    withdrawApproval: ({ approvalId, reason, revision, idempotencyKey }) =>
      rt.write("withdrawApproval", idempotencyKey, () => {
        const caller = rt.caller();
        sweep(rt);
        const a = find(rt, caller, approvalId);
        checkRevision(rt.state, recordOf(a.id), revision);
        const refusal = withdrawRefusal(a, actorOf(caller.official), rt.nowMs());
        if (refusal === "not_requester")
          throw new ApiError(
            "permission_denied",
            "Only the official who asked can withdraw it.",
            [],
            "not_requester",
          );
        if (refusal)
          throw new ApiError(
            "failed_precondition",
            refusal === "approval_expired"
              ? "This approval ran out of time."
              : "This approval is closed.",
            [],
            refusal,
          );
        const text = reason?.trim() ?? "";
        refuseAPerson("reason", text);
        if (text.length > REASON.max) throw invalid("reason", `Up to ${REASON.max} characters.`);
        a.state = "withdrawn";
        a.closedAt = LOCAL_NOW;
        bumpRevision(rt.state, recordOf(a.id));
        audit(rt, caller, a, "approval_withdrawn");
        return viewOf(rt, caller, a);
      }),
  };
}

/** The leaf an academy's records sit in, for a subject's reach. */
export const leafOfAcademy = (key: AcademyKey): LeafSlot => BASE_ACADEMIES[key].leaf;
