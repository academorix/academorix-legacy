import type {
  AcademyRef,
  Idempotent,
  IsoDate,
  IsoDateTime,
  LocalizedText,
  OfficialRef,
  SportKey,
} from "./common";
import type { Delivery } from "./deliveries";
import type { AuthorityReach, OfficialRole } from "./session";

/*
 * ACCESS domain (design canvas, boards CcRoles and CcApprovalChain): who signs in to the
 * authority's Oversight, what each role may do, who approves what, and who covers for whom.
 *
 * Level B at most: adults who work for the authority, by name, on their own authority's screens.
 * Nothing here is about a child. An official's sign-in is a list of method keys of the profile
 * and whether a passkey exists: never a credential, a national identity number or a device.
 *
 * The approval chains are the one place the "two different people" rules are read from: a case
 * step and a named record request enforce the same rules (CASES and REQUESTS), and this domain
 * shows them.
 */

/** A main role, or one of the two extra roles a person may hold beside it. */
export type AccessRole = OfficialRole | "reviewer" | "approver";
export type ExtraRole = "reviewer" | "approver";

/** What an official may see, in the matrix's own words. */
export type AccessReach =
  | { kind: "all" }
  | { kind: "office"; officeId: string }
  /** An invited reviewer of another organisation: one sport, read only. */
  | { kind: "sport"; sport: SportKey; organisation: LocalizedText }
  | { kind: "public_facts" }
  | { kind: "read_only" };

export interface AccessOfficial {
  official: OfficialRef;
  role: OfficialRole;
  extraRoles: readonly ExtraRole[];
  reach: AccessReach;
  /** Keys of the profile's sign-in methods this person uses, and whether they hold a passkey. */
  signIn: { methods: readonly string[]; passkey: boolean };
  /** No second factor is left: the person cannot open Oversight until they add one. */
  blocked: boolean;
  /** `null` for a person who has not signed in yet (an invitation). */
  lastActiveAt: IsoDateTime | null;
  isYou: boolean;
  /**
   * An administrator of the authority's sign-in and members. Never made, changed or removed by single
   * sign-on, SCIM or a directory sync: only another administrator does it (`updateOfficial`).
   */
  admin: boolean;
  /**
   * `active`; `waiting_approval` for an invitation the approver has not answered;
   * `removal_waiting` for a removal sent for approval; `suspended` for a member an administrator
   * suspended: no sign-in, and no sync lifts it.
   */
  status: "active" | "waiting_approval" | "removal_waiting" | "suspended";
  /** The address an invitation went to (invitations only). */
  email?: string;
  /** The server's answers for this row. */
  can: { remind: boolean; remove: boolean };
  /** A reminder was sent to this person today. */
  remindedToday: boolean;
  /** What became of the invitation's message (an invitation only). */
  deliveries?: readonly Delivery[];
}

/** One cell of the matrix: yes, no, or yes within a limit. */
export type AccessCell =
  | { kind: "yes" }
  | { kind: "no" }
  | {
      kind: "limited";
      limit: "own_office" | "status_only" | "public_facts" | "open_only" | "approves";
    }
  | { kind: "sport"; sport: SportKey };

export type AccessAbility =
  | "see_overview"
  | "open_academy"
  | "review_evidence"
  | "plan_inspections"
  | "record_findings"
  | "issue_case_steps"
  | "approve_measures"
  | "ask_record"
  | "approve_request"
  | "approve_identity"
  | "safeguarding_by_academy"
  | "export_tables"
  | "log_complaint"
  | "read_audit"
  | "manage_officials";

export interface AccessMatrixGroup {
  key: "command" | "evidence" | "cases" | "requests" | "safeguarding" | "insight" | "access";
  rows: readonly { ability: AccessAbility; cells: Readonly<Record<AccessRole, AccessCell>> }[];
}

export interface AccessView {
  officials: readonly AccessOfficial[];
  /** How many of the authority's offices exist. */
  offices: number;
  /** Who approves a new official, a change of role and a removal. */
  approver: OfficialRef;
  /** The one thing that needs someone now: an official who cannot sign in. `null` when none. */
  attention: { official: OfficialRef; since: IsoDateTime; reminded: boolean } | null;
  /** The roles in the matrix's order, with how many people hold each. */
  roles: readonly { role: AccessRole; people: number }[];
  matrix: readonly AccessMatrixGroup[];
  invite: {
    /** Only addresses at these domains can be invited. */
    emailDomains: readonly string[];
    roles: readonly OfficialRole[];
    /** How many days an invitation works. */
    validDays: number;
    /** Academies each office oversees, so the form can say what a reach means. */
    offices: readonly { officeId: string; academies: number }[];
  };
  can: { invite: boolean; export: boolean };
}

export interface InviteOfficialInput extends Idempotent {
  email: string;
  role: OfficialRole;
  /** Makes the invited person an administrator. Only an administrator may ask. */
  admin: boolean;
  /**
   * The reach the member will have, as the sign-in session's member carries it. The sample offers
   * the whole authority (`allReach`) or one office (`officeIds` of one id); an area or a sport
   * limit on an invitation is refused with `invalid_argument` (field `reach`).
   */
  reach: AuthorityReach;
  /** Oversight's own extra roles beside the main one (the member table has no field for them). */
  extraRoles: readonly ExtraRole[];
}

/**
 * A change an administrator makes to a member (`PATCH /authority/members/:userId`). At least one
 * field. An administrator's own administration, role and suspension are not theirs to change
 * (`own_account`), and the last administrator stays one (`last_holder`).
 */
export interface UpdateOfficialInput extends Idempotent {
  officialId: string;
  role?: OfficialRole;
  admin?: boolean;
  reach?: AuthorityReach;
  /** `true` suspends, `false` lifts a suspension (only an administrator, never a sync). */
  suspended?: boolean;
}

/** One action an approval chain governs. */
export type ChainAction =
  | "warning"
  | "fine_small"
  | "fine_large"
  | "measure"
  | "suspension"
  | "pack_publish";

/** Who fills a step of a chain: a role, the appeals committee, or a second approver. */
export type ChainStep = AccessRole | "appeals_committee" | "second_approver";

export interface ApprovalChain {
  action: ChainAction;
  steps: readonly ChainStep[];
  /** How many different people the chain needs: the same person never fills two steps. */
  differentPeople: number;
  /** For the two fine chains: the amount that separates them, in minor units of the currency. */
  threshold?: { amountMinor: number; currency: string };
}

export type DelegationScope = "fine_small" | "warning" | "measure";

export interface Delegation {
  id: string;
  /** Who acts. */
  delegate: OfficialRef;
  delegateRole: OfficialRole;
  /** For whom. */
  from: OfficialRef;
  fromRole: OfficialRole;
  what:
    | { kind: "approvals"; scopes: readonly DelegationScope[] }
    | { kind: "inspections" }
    | { kind: "evidence_reviews" };
  starts: IsoDate;
  ends: IsoDate;
  status: "upcoming" | "active" | "ended";
  /** The reason typed for it, when one was (delegations made by the caller's authority). */
  reason?: string;
}

export interface RecentApproval {
  at: IsoDateTime;
  kind: "measure" | "reviewed";
  academy: AcademyRef;
  /** The date a measure runs to, when it has one. */
  until?: IsoDate;
  proposedBy: OfficialRef;
  approvedBy: OfficialRef;
  /** Set when the approver acted for someone else under a delegation. */
  coveringFor?: { official: OfficialRef; from: IsoDate; to: IsoDate };
}

export interface ApprovalsView {
  chains: readonly ApprovalChain[];
  /** People who hold more than one role: the chain skips whoever proposed the step. */
  multiRole: readonly {
    official: OfficialRef;
    role: OfficialRole;
    extraRoles: readonly ExtraRole[];
  }[];
  recent: readonly RecentApproval[];
  delegations: readonly Delegation[];
  /** What the caller may hand over, and to whom. `null` when the caller holds no approver role. */
  delegate: {
    /** Officials who already hold the approver role, the caller left out. */
    to: readonly { official: OfficialRef; role: OfficialRole }[];
    scopes: readonly {
      scope: DelegationScope | "suspension";
      /** `already_theirs` and `never` cannot be chosen. */
      state: "can" | "already_theirs" | "never";
    }[];
    maxDays: number;
    /** Who is told, besides the delegate. */
    told: readonly { official: OfficialRef; role: OfficialRole }[];
  } | null;
}

export interface DelegateApprovalsInput extends Idempotent {
  toOfficialId: string;
  scopes: readonly DelegationScope[];
  starts: IsoDate;
  ends: IsoDate;
  reason: string;
}

export interface AccessApi {
  /** Officials, roles and the matrix. `permission_denied` without `can.viewAccess`. */
  getAccess(): Promise<AccessView>;
  /**
   * Sends an invitation for approval. `permission_denied` without `can.manageAccess`;
   * `invalid_argument` (fields `email`, `role`, `reach`) for an address outside the authority's
   * domains, a role that is not offered or a reach that is not an office;
   * `failed_precondition` with reason `already_invited` for an address already on the list.
   */
  inviteOfficial(input: InviteOfficialInput): Promise<AccessOfficial>;
  /**
   * Reminds an official who cannot sign in to add a second factor. One a day:
   * `failed_precondition` with reason `already_reminded`, or `not_blocked`.
   */
  remindOfficial(input: { officialId: string } & Idempotent): Promise<AccessOfficial>;
  /**
   * Withdraws an invitation, or sends a removal for approval. `failed_precondition` with reason
   * `last_holder` when the person is the only one with a role the authority needs at all times,
   * `own_account` for the caller, `already_waiting` for a removal already sent.
   */
  removeOfficial(input: { officialId: string } & Idempotent): Promise<AccessView>;
  /**
   * Changes a member's role, administration, reach or suspension (identity: `PATCH
   * /authority/members/:userId`). `permission_denied` unless the caller is an administrator with
   * `can.manageAccess`; `invalid_argument` (fields `role`, `reach`); `failed_precondition` with
   * reason `own_account`, `last_holder` or `nothing_to_change`. Audited.
   */
  updateOfficial(input: UpdateOfficialInput): Promise<AccessOfficial>;
  /** Chains, people with more than one role, recent approvals, covering and delegations. */
  getApprovals(): Promise<ApprovalsView>;
  /**
   * Hands some of the caller's approvals to another approver for a time. `permission_denied`
   * without `can.delegateApprovals`; `invalid_argument` (fields `toOfficialId`, `scopes`,
   * `starts`, `ends`, `reason`); `failed_precondition` with reason `not_an_approver`,
   * `own_account`, `scope_not_allowed` or `too_long`.
   */
  delegateApprovals(input: DelegateApprovalsInput): Promise<Delegation>;
}
