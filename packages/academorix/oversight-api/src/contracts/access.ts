import type {
  AcademyRef,
  Idempotent,
  IsoDate,
  IsoDateTime,
  LocalizedText,
  OfficialRef,
  Page,
  PageQuery,
  Revisioned,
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
  /** One office, with the sports it is limited to (absent: every sport). */
  | { kind: "office"; officeId: string; sports?: readonly SportKey[] }
  /** Two offices or more. */
  | { kind: "offices"; officeIds: readonly string[]; sports?: readonly SportKey[] }
  /** Areas granted directly, each with everything under it. */
  | { kind: "areas"; areaIds: readonly string[]; sports?: readonly SportKey[] }
  /** The whole authority, only for these sports. */
  | { kind: "sports"; sports: readonly SportKey[] }
  /** An invited reviewer of another organisation: one sport, read only. */
  | { kind: "sport"; sport: SportKey; organisation: LocalizedText }
  | { kind: "public_facts" }
  | { kind: "read_only" };

/** The ways a member's reach can be given (the options read says which the caller may use). */
export type ReachKind = "all" | "offices" | "areas" | "sports";

/**
 * A reach as a form chooses it and as `reachWireOf` / `reachSelectionOf` (`@academorix/oversight-api`) turn it
 * into the wire's `AuthorityReach` and back: the whole authority, some offices, some areas (each with
 * everything under it) or the whole authority for some sports. Offices and areas may carry a sports
 * limit too. Never an id the caller may not give: `getReachOptions` lists what may be.
 */
export type ReachSelection =
  | { kind: "all" }
  | { kind: "offices"; officeIds: readonly string[]; sports?: readonly SportKey[] }
  | { kind: "areas"; areaIds: readonly string[]; sports?: readonly SportKey[] }
  | { kind: "sports"; sports: readonly SportKey[] };

/** How a member came to have an account: an invitation, the directory's single sign-on, or SCIM. */
export type MemberSource = "invite" | "sso" | "scim";
export const MEMBER_SOURCES: readonly MemberSource[] = ["invite", "sso", "scim"];

export type MemberStatus = "active" | "waiting_approval" | "removal_waiting" | "suspended";
export const MEMBER_STATUSES: readonly MemberStatus[] = [
  "active",
  "waiting_approval",
  "removal_waiting",
  "suspended",
];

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
  status: MemberStatus;
  /** How the account came about. A member the directory or SCIM made is changed there, never made an administrator here. */
  source: MemberSource;
  /** Changes on every write to the member. Send it back with `updateOfficial`. */
  revision: string;
  /** The address an invitation went to (invitations only). */
  email?: string;
  /** The server's answers for this row. */
  can: { remind: boolean; remove: boolean; resend: boolean };
  /** An invitation sent too lately to send again: when it may be (`resendInvitation` answers `resend_too_soon` before). */
  resendAt?: IsoDateTime;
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
  /** How many of the authority's offices exist. (The members are `listMembers`, a page at a time.) */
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
   * The reach the member will have, as the sign-in session's member carries it (`allReach`, or
   * `officeIds`, or `areaIds`, and a `sports` limit: `reachWireOf` makes it from a `ReachSelection`).
   * Only what the caller may give (`getReachOptions`); anything else is refused with
   * `invalid_argument` (field `reach`).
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
export interface UpdateOfficialInput extends Idempotent, Revisioned {
  officialId: string;
  role?: OfficialRole;
  admin?: boolean;
  reach?: AuthorityReach;
  /** `true` suspends, `false` lifts a suspension (only an administrator, never a sync). */
  suspended?: boolean;
}

/** The members of the authority, read a cursor page at a time (`listMembers`). */
export interface ListMembersQuery extends PageQuery {
  /** Only members in this state (`blocked`: cannot sign in until they add a second factor). */
  state?: MemberStatus | "blocked";
  /** Only members that came about this way. */
  source?: MemberSource;
  /** A word of the person's name or of the address an invitation went to (adults only). */
  q?: string;
}

/**
 * What a reach picker may offer the caller: the offices and areas the caller may give (inside the caller's
 * own reach) and the sports, with the kinds the server accepts. Ids only, with each place's own name.
 */
export interface ReachOptions {
  kinds: readonly ReachKind[];
  offices: readonly {
    officeId: string;
    name: LocalizedText;
    /** How many areas it covers. */
    areas: number;
    /** How many academies it oversees. */
    academies: number;
  }[];
  areas: readonly {
    areaId: string;
    name: LocalizedText;
    /** The level of the profile's geography (1 is the widest). */
    level: number;
    parentId: string | null;
    /** The office that covers it, `null` when none does. */
    officeId: string | null;
  }[];
  /** The sports a reach can be limited to (the domain's named sports, never `generic`). */
  sports: readonly SportKey[];
  /** The most a selection may hold. */
  max: { offices: number; areas: number; sports: number };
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
  /** The roles, the matrix, the attention row and what the invite form offers. `permission_denied` without `can.viewAccess`. */
  getAccess(): Promise<AccessView>;
  /**
   * The members of the authority, newest invitations last, a cursor page of `AccessOfficial` with the
   * server's `total` for the query. Narrowed by the server: `state`, `source` and a word of the name
   * or address (`q`). `permission_denied` without `can.viewAccess`; `invalid_argument` for a limit
   * outside 1 to 100, a cursor that is not the last page's or a state, source or search that is not
   * one (a search is 1 to 80 characters).
   */
  listMembers(query?: ListMembersQuery): Promise<Page<AccessOfficial>>;
  /**
   * One member as the list shows them, with the `revision` an edit sends back (identity: `GET
   * /authority/members/:officialId`). `permission_denied` without `can.viewAccess`; `not_found` for an id
   * that is not on the list.
   */
  getMember(query: { officialId: string }): Promise<AccessOfficial>;
  /**
   * The offices, areas and sports a reach can be made of (identity: `GET /authority/reach-options`),
   * for the invite sheet, the edit sheet and the sign-in groups. `permission_denied` without
   * `can.manageAccess` or `can.manageSettings`.
   */
  getReachOptions(): Promise<ReachOptions>;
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
   * Sends an invitation's message again (identity: `POST /authority/invitations/:officialId/resend`).
   * `permission_denied` without `can.manageAccess`; `not_found` for an id that is not on the list;
   * `failed_precondition` with reason `not_an_invitation` for a member who has accepted;
   * `resource_exhausted` with reason `resend_too_soon` (and `retryAfterSeconds`) when the last
   * message went less than ten minutes ago. Audited.
   */
  resendInvitation(input: { officialId: string } & Idempotent): Promise<AccessOfficial>;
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
   * reason `own_account`, `last_holder` or `nothing_to_change`; `aborted` with reason
   * `stale_revision` when the member changed since the read the `revision` came from. Audited.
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
