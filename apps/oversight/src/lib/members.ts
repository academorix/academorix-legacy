import type {
  AccessOfficial,
  AccessReach,
  AuthorityReach,
  ListMembersQuery,
  MemberSource,
  MemberStatus,
  OfficialRole,
  SportKey,
  UpdateOfficialInput,
} from "@academorix/oversight-api";

/*
 * The rules of the officials list and form, with no React (the node test runs this file as it is): which
 * rows the server's answer lets a menu offer, what a draft changed, and the reach a form edits. The
 * server decides; this only keeps a form from asking what the contract cannot take.
 *
 * Reach is the wire's own grant (`AuthorityReach`: the whole authority, offices, areas, or sports) and the
 * reach picker (`components/reach-picker.tsx`) turns it into a choice and back with the package's
 * `reachSelectionOf` / `reachWireOf`. An outside reviewer's sport-only reach, public facts and read-only
 * reach are fixed by the invitation: they are shown, not edited (`reachGrantOf` answers `null`).
 */

const WHOLE: AuthorityReach = { allReach: true, officeIds: [], areaIds: [], sports: null };

/** The grant a row's reach stands for, or `null` for a reach the invitation fixed (a reviewer's sport, public facts, read only). */
export function reachGrantOf(reach: AccessReach): AuthorityReach | null {
  const sports = (list: readonly SportKey[] | undefined): readonly SportKey[] | null =>
    list?.length ? [...list] : null;
  switch (reach.kind) {
    case "all":
      return WHOLE;
    case "office":
      return {
        allReach: false,
        officeIds: [reach.officeId],
        areaIds: [],
        sports: sports(reach.sports),
      };
    case "offices":
      return {
        allReach: false,
        officeIds: [...reach.officeIds],
        areaIds: [],
        sports: sports(reach.sports),
      };
    case "areas":
      return {
        allReach: false,
        officeIds: [],
        areaIds: [...reach.areaIds],
        sports: sports(reach.sports),
      };
    case "sports":
      return { allReach: true, officeIds: [], areaIds: [], sports: sports(reach.sports) };
    default:
      return null;
  }
}

const sorted = (values: readonly string[]) => [...new Set(values)].sort();

/** Two grants are the same when they name the same places and sports (order and repeats do not matter). */
export function sameGrant(a: AuthorityReach | null, b: AuthorityReach | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.allReach === b.allReach &&
    sorted(a.officeIds).join("|") === sorted(b.officeIds).join("|") &&
    sorted(a.areaIds).join("|") === sorted(b.areaIds).join("|") &&
    sorted(a.sports ?? []).join("|") === sorted(b.sports ?? []).join("|")
  );
}

/** What a form edits of one member. */
export interface MemberDraft {
  role: OfficialRole;
  admin: boolean;
  /** `null`: a reach the invitation fixed (never edited), or none chosen yet. */
  reach: AuthorityReach | null;
}

export const memberDraftOf = (o: AccessOfficial): MemberDraft => ({
  role: o.role,
  admin: o.admin,
  reach: reachGrantOf(o.reach),
});

export type MemberChange = Omit<UpdateOfficialInput, "officialId" | "idempotencyKey" | "revision">;

/**
 * Only what the draft changed against the member as the person saw them. An empty object means there
 * is nothing to send (the server would answer `nothing_to_change`).
 */
export function changesOf(o: AccessOfficial, draft: MemberDraft): MemberChange {
  const change: MemberChange = {};
  if (draft.role !== o.role) change.role = draft.role;
  if (draft.admin !== o.admin) change.admin = draft.admin;
  if (draft.reach && !sameGrant(draft.reach, reachGrantOf(o.reach))) change.reach = draft.reach;
  return change;
}

export const isChanged = (change: MemberChange): boolean => Object.keys(change).length > 0;

/**
 * The roles a form offers for a change: the ones the invitation offers and the member's own role
 * (a role the invitation form does not offer stays selectable so it is not changed by accident).
 */
export function roleChoices(
  offered: readonly OfficialRole[],
  current: OfficialRole,
): readonly OfficialRole[] {
  return offered.includes(current) ? offered : [current, ...offered];
}

/** What a row of the table can be asked, from the server's answers for it and the caller's. */
export interface RowActions {
  edit: boolean;
  suspend: boolean;
  lift: boolean;
  remind: boolean;
  remove: boolean;
  withdraw: boolean;
  /** Send the invitation's message again. */
  resend: boolean;
  /** An invitation sent too lately to send again: the row says when (`resendAt`) instead of the menu offering it. */
  resendWait: boolean;
}

/**
 * `administrator` is `session.can.administrator`: only an administrator changes a member. `remind`, `remove`
 * and `resend` are the row's own `can`. An invitation that waits for approval is withdrawn or sent again, never
 * edited or suspended; your own account can be neither suspended nor given another role (the server says
 * `own_account`, the menu does not offer it).
 */
export function rowActions(o: AccessOfficial, administrator: boolean): RowActions {
  const waiting = o.status === "waiting_approval";
  const editable = administrator && !waiting && o.status !== "removal_waiting";
  return {
    edit: editable,
    suspend: editable && !o.isYou && o.status === "active",
    lift: administrator && !waiting && o.status === "suspended",
    remind: o.can.remind,
    remove: o.can.remove && !waiting,
    withdraw: o.can.remove && waiting,
    resend: waiting && o.can.resend,
    resendWait: waiting && !o.can.resend && o.resendAt !== undefined,
  };
}

/** `resendWait` is a line of words in the row, not a menu item: it is not an action. */
export const hasActions = (a: RowActions): boolean =>
  a.edit || a.suspend || a.lift || a.remind || a.remove || a.withdraw || a.resend;

/** The states the list can be narrowed to, in the order the filter shows them (`blocked`: no second factor left). */
export const MEMBER_STATES: readonly (MemberStatus | "blocked")[] = [
  "active",
  "waiting_approval",
  "removal_waiting",
  "suspended",
  "blocked",
];

export const MEMBER_SOURCES_SHOWN: readonly MemberSource[] = ["invite", "sso", "scim"];

/** What the list asks the server for: only the filters that are set. */
export function membersQuery(filters: {
  state: string;
  source: string;
  q: string;
}): Omit<ListMembersQuery, "limit" | "cursor"> {
  const q = filters.q.trim();
  return {
    ...(filters.state !== "all" ? { state: filters.state as MemberStatus | "blocked" } : {}),
    ...(filters.source !== "all" ? { source: filters.source as MemberSource } : {}),
    ...(q ? { q: q.slice(0, 80) } : {}),
  };
}
