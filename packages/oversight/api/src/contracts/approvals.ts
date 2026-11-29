import type { ChainAction, ChainStep } from "./access";
import type {
  AcademyRef,
  Idempotent,
  IsoDateTime,
  OfficialRef,
  Page,
  PageQuery,
  Revisioned,
  TextRef,
} from "./common";
import type { CaseLadderStep } from "./cases";

/*
 * THE APPROVALS ENGINE (boards CcApprovalChain, CcApprovals): a governed action does not apply
 * when it is asked for. The write answers `pending_approval` with an `approvalId`, nothing changes
 * in the record it is about, and the action waits for the approvers its chain names. The first and
 * the second approver are different people (and neither is the official who asked). When the last
 * step approves, the server applies the original action **once** (an approval is applied at most
 * one time, whatever is retried) and writes the audit lines; a decline, a withdrawal or the end of
 * the waiting time applies nothing.
 *
 * What is governed: an authority's six built-in chains (warning, fine under or over the threshold,
 * measure, suspension; the pack's publication keeps its own two-step flow) and the chains it
 * adds, each bound to one action it governs (`AddApprovalChainInput.governs`). A write whose
 * action no chain governs applies at once, as before. The server turns governing on for an
 * authority (`ApprovalRulesView.enforced`); the demo has it off until the demo menu turns it on,
 * and a production authority has it on. A screen never decides whether an action is governed: it
 * sends the write and reads the answer (`isPendingApproval`).
 *
 * Every step of a decision is a step-up call (`decideApproval` is in `OVERSIGHT_STEP_UP`).
 * Nothing here is about a child: an approval names an action, a case, a request or a pack, and the
 * words the requester wrote for the academy (screened for a person like every free text).
 */

/** What an approval is for. */
export type ApprovalActionKind =
  | "issue_case_step"
  | "close_case"
  | "approve_request"
  | "change_standard"
  | "publish_pack";

/**
 * What a chain can be bound to. A fine is one action for a chain the authority adds (the two
 * built-in fine chains split it by the amount); a measure and a suspension are two.
 */
export type GovernedAction =
  | "notice"
  | "warning"
  | "fine"
  | "measure"
  | "suspension"
  | "close_case"
  | "approve_request"
  | "change_standard"
  | "publish_pack";

export interface ApprovalAction {
  kind: ApprovalActionKind;
  /** For `issue_case_step`: the ladder step. */
  step?: CaseLadderStep;
  /** The governed action the rule is bound to (a suspension is a measure of kind suspension). */
  governs: GovernedAction;
}

/** The record the action is about. */
export type ApprovalSubject =
  | { kind: "case"; id: string; academy: AcademyRef }
  | { kind: "request"; id: string; academy: AcademyRef }
  | { kind: "standard"; id: string }
  | { kind: "pack"; id: string };

export type ApprovalState = "pending" | "approved" | "declined" | "withdrawn" | "expired";
export type ApprovalStepState = "waiting" | "approved" | "declined";

export interface ApprovalStep {
  /** 0 is the first approval; the official who asked fills the chain's first step and decides none. */
  index: number;
  /** Who may fill it: a role, the appeals committee, or any second approver. */
  approverRole: ChainStep;
  /**
   * An official the requester named for the step (a case's `secondApproverId`): only they can
   * decide it. Absent when any official who fills the role may.
   */
  approver?: OfficialRef;
  state: ApprovalStepState;
  /** Who decided, and when. */
  decidedBy?: OfficialRef;
  decidedAt?: IsoDateTime;
  /** What the approver wrote: needed (20 to 500 characters) to decline, optional to approve. */
  reason?: string;
  /** The step that waits for a decision now. At most one. */
  current: boolean;
}

/** What became of an approved action when it was applied. */
export type ApprovalApplication =
  | { state: "applied"; at: IsoDateTime }
  /** Approved, but the record had moved on (the ladder no longer allows the step): nothing was applied. */
  | { state: "not_applied"; at: IsoDateTime; reason: string };

export interface PendingAction {
  approvalId: string;
  action: ApprovalAction;
  /** The rule that governs it (`ApprovalRule.id`). */
  ruleId: string;
  subject: ApprovalSubject;
  /** One line for the inbox (`oversight.approvalText.<key>`). */
  summary: TextRef;
  requestedBy: OfficialRef;
  requestedAt: IsoDateTime;
  /** What the requester wrote (a case step's reason: the academy reads it word for word). */
  requesterNote?: string;
  steps: readonly ApprovalStep[];
  state: ApprovalState;
  /** After this an undecided approval is `expired` and applies nothing. */
  expiresAt: IsoDateTime;
  /** When it was approved, declined, withdrawn or expired. */
  closedAt?: IsoDateTime;
  /** Set once an approved action was applied (or could not be). */
  application?: ApprovalApplication;
  /** Changes on every decision. Send it back with `decideApproval` and `withdrawApproval`. */
  revision: string;
  /** The server's answers for the caller: never worked out on a client. */
  can: { decide: boolean; withdraw: boolean };
}

/**
 * The answer of a governed write: nothing was applied, the action waits. `approval` is the
 * approval as it now stands (so a screen can show the waiting steps without another read).
 */
export interface PendingApprovalAnswer {
  outcome: "pending_approval";
  approvalId: string;
  approval: PendingAction;
}

/** One rule: an action, the chain that governs it, and who decides. */
export interface ApprovalRule {
  id: string;
  action: ApprovalAction;
  source:
    | { kind: "built_in"; chain: ChainAction }
    | { kind: "added"; chainId: string; name: string };
  /** Whoever fills this step proposes the action; they decide none of the approvals. */
  proposer: ChainStep;
  /** The steps that decide, in order. Never the proposer, never the same person twice. */
  approvers: readonly ChainStep[];
  /** How many different people the chain needs, the proposer included. */
  differentPeople: number;
  /** For the two fine chains: the amount that separates them. */
  threshold?: { amountMinor: number; currency: string };
  /** An action of this rule is held for approval now (`ApprovalRulesView.enforced`). */
  governed: boolean;
}

export interface ApprovalRulesView {
  /** Whether governing is on for this authority. */
  enforced: boolean;
  rules: readonly ApprovalRule[];
  /** Days an undecided approval waits before it expires. */
  expiresAfterDays: number;
}

export type ApprovalScope = "mine" | "requested" | "all";

export interface ApprovalsQuery extends PageQuery {
  /**
   * `mine`: waiting for the caller's decision now (the inbox); `requested`: asked for by the
   * caller; `all`: everything the caller may see (needs `can.viewAccess`). Default `mine`.
   */
  scope?: ApprovalScope;
  /** Absent: every state. */
  state?: ApprovalState;
  /**
   * Only the approvals about one record (the request page asks for its own, a case for its own):
   * `subjectKind` and `subjectId` are sent together (`invalid_argument` for one without the other).
   * The `counts` follow it. An approval the caller may not see is never in the list.
   */
  subjectKind?: ApprovalSubject["kind"];
  subjectId?: string;
}

/** Approvals as a page, newest first, with the counts of the tabs. */
export interface ApprovalsPage extends Page<PendingAction> {
  counts: {
    /** Waiting for the caller's decision now. */
    mine: number;
    /** Asked for by the caller and still pending. */
    requested: number;
    /** Pending in the caller's view. `0` for a caller who may not see `all`. */
    pending: number;
    /**
     * The approvals of the chosen `scope` (and `subject`) by state, whatever `state` the list is
     * narrowed to: the numbers of the state tabs. Every state is present, `0` when none.
     */
    states: Record<ApprovalState, number>;
  };
}

export interface DecideApprovalInput extends Idempotent, Revisioned {
  approvalId: string;
  decision: "approve" | "decline";
  /** 20 to 500 characters to decline; up to 500 to approve. Never a person's name. */
  reason?: string;
}

export interface WithdrawApprovalInput extends Idempotent, Revisioned {
  approvalId: string;
  reason?: string;
}

/** The two demo-only settings of the engine: whether governing is on. A real server has no such call. */
export interface DemoApprovalsState {
  enforced: boolean;
}

export interface ApprovalsEngineApi {
  /** The rules and whether governing is on. Needs the settings section and `viewAccess`. */
  listApprovalRules(): Promise<ApprovalRulesView>;
  /**
   * Approvals in the caller's view. `scope` `all` needs `can.viewAccess` (`permission_denied`
   * without it). An approval the caller may not see is never in a list.
   */
  listApprovals(query?: ApprovalsQuery): Promise<ApprovalsPage>;
  /** One approval. `not_found` for an id the caller may not see (no existence leak). */
  getApproval(query: { approvalId: string }): Promise<PendingAction>;
  /**
   * Decides the current step. The caller must fill it: `permission_denied` (reason `not_your_step`)
   * for a role or an official the step does not name; `failed_precondition` with reason
   * `same_approver` for the official who asked and for one who already decided an earlier step,
   * `approval_closed` for an approval that is no longer pending and `approval_expired` for one
   * whose time ran out; `invalid_argument` (field `reason`) for a decline with no reason, a
   * reason over 500 characters or a person's name; `aborted` with reason `stale_revision` when
   * `revision` is not the approval's current one. Needs a step-up. When the last step approves,
   * the original action is applied once and the answer's `application` says so; a replay of the
   * key answers the first result and applies nothing again. Audited: every decision and the
   * application.
   */
  decideApproval(input: DecideApprovalInput): Promise<PendingAction>;
  /**
   * The official who asked takes the request back while it is pending. `permission_denied` for
   * anyone else; `failed_precondition` `approval_closed`; `aborted` `stale_revision`. Nothing is
   * applied. Audited.
   */
  withdrawApproval(input: WithdrawApprovalInput): Promise<PendingAction>;
}
