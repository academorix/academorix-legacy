import type {
  AccessOfficial,
  AccessReach,
  AuthorityReach,
  OfficialRole,
  UpdateOfficialInput,
} from "@academorix/oversight-api";

/*
 * The rules of the officials form, with no React (the node test runs this file as it is): what the
 * contract accepts as a reach on an invitation or a change, what a draft changed, and which rows a
 * menu may offer. The server decides; this only keeps a form from asking what the contract cannot take.
 *
 * Reach: the contract takes the whole authority or ONE office (`reachTextOf`, spec 7.8.4). An area or a
 * sport limit on an invitation or a change is refused with `invalid_argument` (field `reach`), so the form
 * never offers one and says so. An outside reviewer's sport-only reach, public facts and read-only reach are
 * fixed by the invitation: they are shown, not edited.
 */

export type ReachChoice = { kind: "all" } | { kind: "office"; officeId: string };

/** The reach the form can edit, or `null` for a reach the invitation fixed (sport, public facts, read only). */
export function reachChoiceOf(reach: AccessReach): ReachChoice | null {
  if (reach.kind === "all") return { kind: "all" };
  if (reach.kind === "office") return { kind: "office", officeId: reach.officeId };
  return null;
}

/** The wire reach of a choice. */
export function reachInputOf(choice: ReachChoice): AuthorityReach {
  return choice.kind === "all"
    ? { allReach: true, officeIds: [], areaIds: [], sports: null }
    : { allReach: false, officeIds: [choice.officeId], areaIds: [], sports: null };
}

export function sameReach(a: ReachChoice | null, b: ReachChoice | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind === "all" || b.kind === "all") return a.kind === b.kind;
  return a.officeId === b.officeId;
}

/** What a form edits of one member. */
export interface MemberDraft {
  role: OfficialRole;
  admin: boolean;
  reach: ReachChoice | null;
}

export const memberDraftOf = (o: AccessOfficial): MemberDraft => ({
  role: o.role,
  admin: o.admin,
  reach: reachChoiceOf(o.reach),
});

export type MemberChange = Omit<UpdateOfficialInput, "officialId" | "idempotencyKey">;

/**
 * Only what the draft changed. An empty object means there is nothing to send (the server would
 * answer `nothing_to_change`).
 */
export function changesOf(o: AccessOfficial, draft: MemberDraft): MemberChange {
  const change: MemberChange = {};
  if (draft.role !== o.role) change.role = draft.role;
  if (draft.admin !== o.admin) change.admin = draft.admin;
  if (!sameReach(draft.reach, reachChoiceOf(o.reach)) && draft.reach)
    change.reach = reachInputOf(draft.reach);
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
}

/**
 * `administrator` is the identity service's answer for the caller (`getAuthorityPrincipal`): only an
 * administrator changes a member. `remind` and `remove` are the row's own `can`. An invitation that waits
 * for approval is withdrawn, never edited or suspended; your own account can be neither suspended nor
 * given another role (the server says `own_account`, the menu does not offer it).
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
  };
}

export const hasActions = (a: RowActions): boolean =>
  a.edit || a.suspend || a.lift || a.remind || a.remove || a.withdraw;
