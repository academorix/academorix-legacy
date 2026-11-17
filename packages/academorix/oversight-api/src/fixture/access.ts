import { deliveriesOf, invitationPlan, maskAddress, queueDeliveries } from "./deliveries";
import type {
  AccessAbility,
  AccessApi,
  ListMembersQuery,
  MemberSource,
  AccessCell,
  AccessMatrixGroup,
  AccessOfficial,
  AccessReach,
  AccessRole,
  AccessView,
  ApprovalChain,
  ApprovalsView,
  Delegation,
  DelegationScope,
  ExtraRole,
  RecentApproval,
} from "../contracts/access";
import { MEMBER_SOURCES, MEMBER_STATUSES } from "../contracts/access";
import type { OfficialRef, Page } from "../contracts/common";
import type { AuthorityReach, OfficialRole } from "../contracts/session";
import { ApiError, type ApiFieldError } from "../core/errors";
import { refuseAPerson } from "./academy-notes";
import { adminOf, recordAudit, type StoredDelegation, type StoredMember } from "./admin-state";
import {
  BASE_ACADEMIES,
  LOCAL_NOW,
  LOCAL_TODAY,
  OFFICES,
  type AcademyKey,
  type OfficialKey,
} from "./base";
import { OFFICE_FIGURES } from "./figures";
import { decodeCursor, encodeCursor } from "./paging";
import { addDays, notFound } from "./reach";
import { accessReachOf, reachAllowed, reachOptionsOf, reachTextOfGrant } from "./reach-options";
import { bumpRevision, checkRevision, revisionOf } from "./revisions";
import type { Caller, FixtureRuntime } from "./runtime";
import type { World, WorldOfficial } from "./world";

/*
 * ACCESS domain on sample data (boards CcRoles and CcApprovalChain): the sample officials with
 * the roles they hold beside their main one, the invited reviewer of another organisation, the
 * matrix of what each role may do, the approval chains and who covers for whom.
 *
 * The chains read the authority's own rule for a second approver (`def.secondApproverFor`): the
 * same value the cases enforce when a step is issued. A named record request is never approved
 * by whoever asked for it (REQUESTS). One place, shown here.
 */

/** The roles the matrix shows, in its order. */
const MATRIX_ROLES: readonly AccessRole[] = [
  "chairman",
  "head_of_licensing",
  "inspector",
  "safeguarding_lead",
  "analyst",
  "technical_director",
  "call_centre",
  "auditor",
  "reviewer",
  "approver",
];

/** The main roles an invitation may give (the federation's reviewer is invited another way). */
const INVITE_ROLES: readonly OfficialRole[] = [
  "inspector",
  "analyst",
  "call_centre",
  "head_of_licensing",
  "safeguarding_lead",
  "chairman",
  "auditor",
];

/** Roles the authority needs one holder of at all times. */
const NEEDED_ROLES: readonly OfficialRole[] = [
  "head_of_licensing",
  "chairman",
  "safeguarding_lead",
];

const INVITE_DAYS = 7;
/** An invitation's message may go again this long after the last one (milliseconds, the fixture's clock). */
const RESEND_WAIT_MS = 10 * 60 * 1000;
const MAX_DELEGATION_DAYS = 30;
/** The outside reviewer's own id: a person of the list who cannot be signed in as in the demo. */
const OUTSIDE_ID = "ofc_outside";

/** What the boards say about each sample official beside their role. */
export const SAMPLE: Record<
  OfficialKey,
  {
    extra: readonly ExtraRole[];
    directory: boolean;
    passkey: boolean;
    lastActive: string;
    /** How the account came about: the directory's sign-in, SCIM, or an invitation. */
    source: MemberSource;
  }
> = {
  chair: {
    extra: ["approver"],
    directory: true,
    passkey: false,
    lastActive: "2026-11-14T12:10:00",
    source: "invite",
  },
  licensing: {
    extra: ["reviewer", "approver"],
    directory: true,
    passkey: true,
    lastActive: LOCAL_NOW,
    source: "invite",
  },
  inspector_b: {
    extra: ["reviewer"],
    directory: true,
    passkey: false,
    lastActive: "2026-11-14T16:31:00",
    source: "scim",
  },
  inspector_c: {
    extra: ["reviewer"],
    directory: true,
    passkey: true,
    lastActive: "2026-11-14T16:05:00",
    source: "scim",
  },
  safeguarding: {
    extra: [],
    directory: false,
    passkey: true,
    lastActive: "2026-11-14T13:52:00",
    source: "invite",
  },
  analyst: {
    extra: [],
    directory: false,
    passkey: true,
    lastActive: "2026-11-14T11:22:00",
    source: "invite",
  },
  call_centre: {
    extra: [],
    directory: false,
    passkey: true,
    lastActive: "2026-11-14T16:38:00",
    source: "invite",
  },
  auditor: {
    extra: [],
    directory: true,
    passkey: false,
    lastActive: "2026-11-14T15:58:00",
    source: "sso",
  },
};

/** The outside reviewer removed her only passkey today: no second factor is left. */
const OUTSIDE_BLOCKED_SINCE = "2026-11-14T15:02:00";
const OUTSIDE_LAST_ACTIVE = "2026-11-14T14:48:00";

const yes: AccessCell = { kind: "yes" };
const no: AccessCell = { kind: "no" };
const limited = (limit: Extract<AccessCell, { kind: "limited" }>["limit"]): AccessCell => ({
  kind: "limited",
  limit,
});

/** A row of the matrix: every role says no unless it is named. */
function row(
  ability: AccessAbility,
  cells: Partial<Record<AccessRole, AccessCell>>,
): AccessMatrixGroup["rows"][number] {
  const all = Object.fromEntries(MATRIX_ROLES.map((r) => [r, cells[r] ?? no])) as Record<
    AccessRole,
    AccessCell
  >;
  return { ability, cells: all };
}

/** The matrix of board CcRoles. A sport cell is the outside reviewer's own sport. */
function matrixOf(world: World): AccessMatrixGroup[] {
  const sport: AccessCell = { kind: "sport", sport: world.def.access.outside.sport };
  return [
    {
      key: "command",
      rows: [
        row("see_overview", {
          chairman: yes,
          head_of_licensing: yes,
          inspector: limited("own_office"),
          safeguarding_lead: yes,
          analyst: yes,
          technical_director: sport,
          auditor: yes,
        }),
        row("open_academy", {
          chairman: yes,
          head_of_licensing: yes,
          inspector: limited("own_office"),
          safeguarding_lead: yes,
          analyst: limited("status_only"),
          technical_director: sport,
          call_centre: limited("public_facts"),
          auditor: yes,
        }),
      ],
    },
    {
      key: "evidence",
      rows: [
        row("review_evidence", { reviewer: yes }),
        row("plan_inspections", { head_of_licensing: yes, inspector: limited("own_office") }),
        row("record_findings", { inspector: yes }),
      ],
    },
    {
      key: "cases",
      rows: [
        row("issue_case_steps", { head_of_licensing: yes, inspector: limited("open_only") }),
        row("approve_measures", { chairman: yes, approver: yes }),
      ],
    },
    {
      key: "requests",
      rows: [
        row("ask_record", { head_of_licensing: yes, inspector: limited("own_office") }),
        row("approve_request", { chairman: yes, approver: yes }),
        row("approve_identity", { chairman: yes }),
      ],
    },
    { key: "safeguarding", rows: [row("safeguarding_by_academy", { safeguarding_lead: yes })] },
    {
      key: "insight",
      rows: [
        row("export_tables", {
          chairman: yes,
          head_of_licensing: yes,
          analyst: yes,
          technical_director: sport,
        }),
        row("log_complaint", { head_of_licensing: yes, call_centre: yes }),
      ],
    },
    {
      key: "access",
      rows: [
        row("read_audit", { chairman: yes, auditor: yes }),
        row("manage_officials", { chairman: limited("approves"), head_of_licensing: yes }),
      ],
    },
  ];
}

const refOf = (o: WorldOfficial): OfficialRef => ({
  id: o.id,
  name: o.name,
  initials: o.initials,
  picture: o.picture,
});

function reachOf(o: WorldOfficial): AccessReach {
  if (o.role === "call_centre") return { kind: "public_facts" };
  if (o.role === "auditor") return { kind: "read_only" };
  return o.all ? { kind: "all" } : { kind: "office", officeId: o.officeIds[0]! };
}

function outsideRef(world: World): OfficialRef {
  const { name, initials } = world.def.access.outside;
  return { id: OUTSIDE_ID, name, initials, picture: world.pictureOf(name) };
}

/** An address is written without capitals; a name gives the part before the at-sign. */
const nameOfEmail = (email: string) =>
  email
    .split("@")[0]!
    .split(/[._-]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");

/** What an administrator changed about a member: nothing, unless `updateOfficial` was called. */
export const memberOf = (rt: FixtureRuntime, officialId: string): StoredMember =>
  adminOf(rt).members[officialId] ?? {};

/**
 * Whether a sample official administers the authority's sign-in and members: the sample's own rule
 * (whoever may change settings), unless an administrator changed it (`updateOfficial`). Single
 * sign-on, SCIM and a sync never decide it.
 */
export const isAdministrator = (rt: FixtureRuntime, official: WorldOfficial): boolean =>
  memberOf(rt, official.id).admin ?? official.can.manageSettings;

/** Whether an administrator suspended the member (no sign-in; no sync lifts it). */
export const isSuspended = (rt: FixtureRuntime, officialId: string): boolean =>
  memberOf(rt, officialId).suspended === true;

const reachFromText = (text: string, world: World): AccessReach => {
  if (text === "all") return { kind: "all" };
  return world.profile.organisation.offices.some((o) => o.id === text)
    ? { kind: "office", officeId: text }
    : { kind: "all" };
};

/** A member's revision: it moves on every write to the member (`updateOfficial`). */
const revisionKey = (officialId: string) => `member:${officialId}`;

function officialsOf(caller: Caller, rt: FixtureRuntime): AccessOfficial[] {
  const { world, official: me } = caller;
  const admin = adminOf(rt);
  const manage = me.can.manageAccess;
  const directoryKey = world.profile.signInMethods[0]?.key;

  const sample: AccessOfficial[] = world.officials.map((o) => {
    const s = SAMPLE[o.key];
    const changed = memberOf(rt, o.id);
    return {
      official: refOf(o),
      role: changed.role ?? o.role,
      extraRoles: s.extra,
      reach: changed.grant
        ? accessReachOf(changed.grant)
        : changed.reach !== undefined
          ? reachFromText(changed.reach, world)
          : reachOf(o),
      signIn: { methods: s.directory && directoryKey ? [directoryKey] : [], passkey: s.passkey },
      blocked: false,
      lastActiveAt: world.at(o.id === me.id ? LOCAL_NOW : s.lastActive),
      isYou: o.id === me.id,
      admin: isAdministrator(rt, o),
      status: changed.suspended ? "suspended" : admin.removals[o.id] ? "removal_waiting" : "active",
      source: s.source,
      revision: revisionOf(rt.state, revisionKey(o.id)),
      can: { remind: false, remove: manage && !admin.removals[o.id], resend: false },
      remindedToday: false,
    };
  });

  const outside = world.def.access.outside;
  const reminded = admin.reminders[OUTSIDE_ID] === LOCAL_TODAY;
  sample.splice(sample.length - 2, 0, {
    official: outsideRef(world),
    role: "technical_director",
    extraRoles: [],
    reach: { kind: "sport", sport: outside.sport, organisation: outside.organisation },
    signIn: { methods: [], passkey: false },
    blocked: true,
    lastActiveAt: world.at(OUTSIDE_LAST_ACTIVE),
    isYou: false,
    admin: false,
    status: admin.removals[OUTSIDE_ID] ? "removal_waiting" : "active",
    source: "invite",
    revision: revisionOf(rt.state, revisionKey(OUTSIDE_ID)),
    can: {
      remind: manage && !reminded,
      remove: manage && !admin.removals[OUTSIDE_ID],
      resend: false,
    },
    remindedToday: reminded,
  });

  const invited: AccessOfficial[] = admin.invites.map((i) => {
    const name = nameOfEmail(i.email);
    // Sent again too lately: when it may go again.
    const lastSent = admin.resends[i.id];
    const waitMs = lastSent === undefined ? 0 : lastSent + RESEND_WAIT_MS - rt.now();
    return {
      official: {
        id: i.id,
        name: { en: name },
        initials: name
          .split(" ")
          .map((w) => w[0])
          .join("")
          .slice(0, 2)
          .toUpperCase(),
      },
      role: i.role,
      extraRoles: i.extraRoles,
      reach: i.grant
        ? accessReachOf(i.grant)
        : i.reach === "all"
          ? { kind: "all" }
          : { kind: "office", officeId: i.reach },
      signIn: { methods: [], passkey: false },
      blocked: false,
      lastActiveAt: null,
      isYou: false,
      admin: i.admin === true,
      status: "waiting_approval",
      source: "invite",
      revision: revisionOf(rt.state, revisionKey(i.id)),
      email: i.email,
      can: { remind: false, remove: manage, resend: manage && waitMs <= 0 },
      ...(waitMs > 0 && lastSent !== undefined
        ? { resendAt: new Date(lastSent + RESEND_WAIT_MS).toISOString() }
        : {}),
      remindedToday: false,
      deliveries: deliveriesOf(rt, "invitation", i.id),
    };
  });

  return [...sample, ...invited];
}

function view(caller: Caller, rt: FixtureRuntime): AccessView {
  const { world, official } = caller;
  const officials = officialsOf(caller, rt);
  const active = officials.filter((o) => o.status !== "waiting_approval");
  const outside = officials.find((o) => o.blocked);
  return {
    offices: OFFICES.length,
    approver: world.officialRef("chair"),
    attention: outside
      ? {
          official: outside.official,
          since: world.at(OUTSIDE_BLOCKED_SINCE),
          reminded: outside.remindedToday,
        }
      : null,
    roles: MATRIX_ROLES.map((role) => ({
      role,
      people: active.filter(
        (o) => o.role === role || (o.extraRoles as readonly string[]).includes(role),
      ).length,
    })),
    matrix: matrixOf(world),
    invite: {
      emailDomains: world.def.access.emailDomains,
      roles: INVITE_ROLES,
      validDays: INVITE_DAYS,
      offices: OFFICES.map((slot) => ({
        officeId: world.officeOf[slot].id,
        academies: OFFICE_FIGURES[slot].academies,
      })),
    },
    can: { invite: official.can.manageAccess, export: official.can.viewAccess },
  };
}

/**
 * The approval chains. A warning needs a second person only where the authority's law asks for
 * one (`def.secondApproverFor`, which the cases enforce); a fine and a measure always do.
 */
export function chainsOf(world: World): ApprovalChain[] {
  const second = world.def.secondApproverFor;
  const threshold = {
    amountMinor: world.def.access.fineThresholdMinor,
    currency: world.profile.fineCurrency,
  };
  const chain = (
    action: ApprovalChain["action"],
    steps: ApprovalChain["steps"],
    differentPeople: number,
    withThreshold = false,
  ): ApprovalChain => ({
    action,
    steps,
    differentPeople,
    ...(withThreshold ? { threshold } : {}),
  });
  return [
    second.includes("warning")
      ? chain("warning", ["inspector", "head_of_licensing"], 2)
      : chain("warning", ["inspector"], 1),
    chain("fine_small", ["head_of_licensing", "reviewer", "chairman"], 2, true),
    chain("fine_large", ["head_of_licensing", "reviewer", "chairman", "second_approver"], 3, true),
    chain("measure", ["head_of_licensing", "chairman"], 2),
    chain("suspension", ["head_of_licensing", "appeals_committee", "chairman"], 3),
    chain("pack_publish", ["analyst", "head_of_licensing", "chairman"], 3),
  ];
}

const delegationStatus = (starts: string, ends: string): Delegation["status"] =>
  LOCAL_TODAY < starts ? "upcoming" : LOCAL_TODAY > ends ? "ended" : "active";

/** The covering the boards draw. The chairman's delegation is made in the demo, not seeded. */
function sampleDelegations(world: World): Delegation[] {
  const of = (key: OfficialKey) => world.official(key);
  const make = (
    id: string,
    delegate: OfficialKey,
    from: OfficialKey,
    what: Delegation["what"],
    starts: string,
    ends: string,
  ): Delegation => ({
    id,
    delegate: world.officialRef(delegate),
    delegateRole: of(delegate).role,
    from: world.officialRef(from),
    fromRole: of(from).role,
    what,
    starts,
    ends,
    status: delegationStatus(starts, ends),
  });
  return [
    make(
      "dlg_1",
      "inspector_c",
      "inspector_b",
      { kind: "inspections" },
      "2026-11-23",
      "2026-11-27",
    ),
    make("dlg_2", "analyst", "licensing", { kind: "evidence_reviews" }, "2026-11-02", "2026-11-06"),
  ];
}

function storedDelegation(world: World, d: StoredDelegation): Delegation | null {
  const delegate = world.officials.find((o) => o.id === d.to);
  const from = world.officials.find((o) => o.id === d.from);
  if (!delegate || !from) return null;
  return {
    id: d.id,
    delegate: refOf(delegate),
    delegateRole: delegate.role,
    from: refOf(from),
    fromRole: from.role,
    what: { kind: "approvals", scopes: d.scopes },
    starts: d.starts,
    ends: d.ends,
    status: delegationStatus(d.starts, d.ends),
    reason: d.reason,
  };
}

/** The two approvals the board lists, cut to the academies the caller may see. */
function recentOf({ world, official }: Caller): RecentApproval[] {
  const inReach = (key: AcademyKey) => official.leaves.includes(BASE_ACADEMIES[key].leaf);
  const all: (RecentApproval & { key: AcademyKey })[] = [
    {
      key: "karate",
      at: world.at("2026-11-04T10:15:00"),
      kind: "measure",
      academy: world.academyRef("karate"),
      until: "2027-02-14",
      proposedBy: world.officialRef("licensing"),
      approvedBy: world.officialRef("chair"),
    },
    {
      key: "trail",
      at: world.at("2026-11-03T14:02:00"),
      kind: "reviewed",
      academy: world.academyRef("trail"),
      proposedBy: world.officialRef("licensing"),
      approvedBy: world.officialRef("analyst"),
      coveringFor: {
        official: world.officialRef("licensing"),
        from: "2026-11-02",
        to: "2026-11-06",
      },
    },
  ];
  return all.filter((a) => inReach(a.key)).map(({ key: _key, ...a }) => a);
}

const isApprover = (o: WorldOfficial) => SAMPLE[o.key].extra.includes("approver");

/** What an approver may hand over: never a suspension, and not what the other already has. */
function scopesFor(to: WorldOfficial | null): NonNullable<ApprovalsView["delegate"]>["scopes"] {
  const theirs = to?.role === "head_of_licensing";
  return [
    { scope: "fine_small", state: "can" },
    { scope: "warning", state: theirs ? "already_theirs" : "can" },
    { scope: "measure", state: "can" },
    { scope: "suspension", state: "never" },
  ];
}

function approvals(caller: Caller, rt: FixtureRuntime): ApprovalsView {
  const { world, official } = caller;
  const stored = adminOf(rt)
    .delegations.map((d) => storedDelegation(world, d))
    .filter((d): d is Delegation => d !== null);
  const others = world.officials.filter((o) => isApprover(o) && o.id !== official.id);
  return {
    chains: chainsOf(world),
    multiRole: world.officials
      .filter((o) => SAMPLE[o.key].extra.length > 0)
      .map((o) => ({ official: refOf(o), role: o.role, extraRoles: SAMPLE[o.key].extra })),
    recent: recentOf(caller),
    delegations: [...stored.reverse(), ...sampleDelegations(world)],
    delegate:
      official.can.delegateApprovals && isApprover(official)
        ? {
            to: others.map((o) => ({ official: refOf(o), role: o.role })),
            scopes: scopesFor(others[0] ?? null),
            maxDays: MAX_DELEGATION_DAYS,
            told: [{ official: world.officialRef("auditor"), role: "auditor" }],
          }
        : null,
  };
}

const invalid = (details: ApiFieldError[]) =>
  new ApiError("invalid_argument", "Some fields need another look.", details);

const refused = (message: string, reason: string) =>
  new ApiError("failed_precondition", message, [], reason);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Every member, a hundred rows at a time (an export, a test: a screen reads a page at a time). */
export async function collectMembers(
  api: Pick<AccessApi, "listMembers">,
  query: Omit<ListMembersQuery, "cursor" | "limit"> = {},
): Promise<AccessOfficial[]> {
  const all: AccessOfficial[] = [];
  let cursor: string | undefined;
  do {
    const page = await api.listMembers({ ...query, limit: 100, ...(cursor ? { cursor } : {}) });
    all.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return all;
}

export function accessFixture(rt: FixtureRuntime): AccessApi {
  const reader = (): Caller => {
    const caller = rt.caller("settings");
    if (!caller.official.can.viewAccess)
      throw new ApiError("permission_denied", "Your role cannot open officials and roles.");
    return caller;
  };
  const manager = (): Caller => {
    const caller = reader();
    if (!caller.official.can.manageAccess)
      throw new ApiError("permission_denied", "Your role cannot change officials.");
    return caller;
  };

  return {
    getAccess: () => rt.read("getAccess", () => view(reader(), rt)),

    inviteOfficial: ({ idempotencyKey, ...input }) =>
      rt.write("inviteOfficial", idempotencyKey, () => {
        const caller = manager();
        const { world } = caller;
        const admin = adminOf(rt);
        const email = String(input.email ?? "")
          .trim()
          .toLowerCase();
        const details: ApiFieldError[] = [];
        const domain = email.split("@")[1] ?? "";
        if (!/^[^@\s]+@[^@\s]+$/.test(email) || !world.def.access.emailDomains.includes(domain))
          details.push({ field: "email", message: "Use a work address of the authority." });
        if (!INVITE_ROLES.includes(input.role))
          details.push({ field: "role", message: "Choose a role." });
        reachAllowed(world, caller.official, input.reach, details);
        if (input.admin === true && !isAdministrator(rt, caller.official))
          details.push({ field: "admin", message: "Only an administrator can make one." });
        const extraRoles = (input.extraRoles ?? []).filter(
          (r): r is ExtraRole => r === "reviewer" || r === "approver",
        );
        if (details.length) throw invalid(details);
        if (admin.invites.some((i) => i.email === email))
          throw refused("This address already has an invitation.", "already_invited");
        const id = `inv_${admin.invites.length + 1}`;
        admin.invites.push({
          id,
          email,
          role: input.role,
          reach: details.length ? "all" : reachTextOfGrant(input.reach),
          grant: structuredClone(input.reach),
          extraRoles: [...new Set(extraRoles)],
          admin: input.admin === true,
          by: caller.official.key,
          at: LOCAL_NOW,
        });
        // The invitation's message: an address that bounces or fails shows it on the invitation.
        queueDeliveries(rt, caller, "invitation", id, [
          { to: { kind: "address", masked: maskAddress(email) }, plan: invitationPlan(email) },
        ]);
        admin.resends[id] = rt.now();
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: { key: "invited_official", params: { role: input.role } },
          detail: { key: "waiting_for_approver" },
          academy: "all",
        });
        return officialsOf(caller, rt).find((o) => o.official.id === id)!;
      }),

    listMembers: (query = {}) =>
      rt.read("listMembers", (): Page<AccessOfficial> => {
        const caller = reader();
        const { cursor, limit = 25, state, source, q } = query as ListMembersQuery;
        const details: ApiFieldError[] = [];
        if (!Number.isInteger(limit) || limit < 1 || limit > 100)
          details.push({ field: "limit", message: "1 to 100" });
        if (state !== undefined && ![...MEMBER_STATUSES, "blocked"].includes(state))
          details.push({ field: "state", message: "Choose a state." });
        if (source !== undefined && !MEMBER_SOURCES.includes(source))
          details.push({ field: "source", message: "Choose how the member came about." });
        const needle = (q ?? "").trim().toLowerCase();
        if (needle.length > 80) details.push({ field: "q", message: "1 to 80 characters." });
        if (details.length) throw invalid(details);
        const rows = officialsOf(caller, rt).filter(
          (o) =>
            (state === undefined || (state === "blocked" ? o.blocked : o.status === state)) &&
            (source === undefined || o.source === source) &&
            (needle === "" ||
              Object.values(o.official.name).some((n) => n.toLowerCase().includes(needle)) ||
              (o.email ?? "").toLowerCase().includes(needle)),
        );
        const start = decodeCursor(cursor, rows.length);
        return {
          items: rows.slice(start, start + limit),
          total: rows.length,
          ...(start + limit < rows.length ? { nextCursor: encodeCursor(start + limit) } : {}),
        };
      }),

    getMember: ({ officialId }) =>
      rt.read("getMember", () => {
        const found = officialsOf(reader(), rt).find((o) => o.official.id === officialId);
        if (!found) throw notFound();
        return found;
      }),

    getReachOptions: () =>
      rt.read("getReachOptions", () => {
        const caller = rt.caller("settings");
        if (!caller.official.can.manageAccess && !caller.official.can.manageSettings)
          throw new ApiError("permission_denied", "Your role cannot give a reach.");
        return reachOptionsOf(caller.world, caller.official);
      }),

    resendInvitation: ({ officialId, idempotencyKey }) =>
      rt.write("resendInvitation", idempotencyKey, () => {
        const caller = manager();
        const admin = adminOf(rt);
        const known = officialsOf(caller, rt).some((o) => o.official.id === officialId);
        const invite = admin.invites.find((i) => i.id === officialId);
        if (!invite) {
          if (!known) throw notFound();
          throw refused("This person has already accepted their invitation.", "not_an_invitation");
        }
        const last = admin.resends[invite.id];
        const waitMs = last === undefined ? 0 : last + RESEND_WAIT_MS - rt.now();
        if (waitMs > 0)
          throw new ApiError(
            "resource_exhausted",
            "An invitation can be sent again ten minutes after the last one.",
            [],
            "resend_too_soon",
            undefined,
            Math.ceil(waitMs / 1000),
          );
        queueDeliveries(rt, caller, "invitation", invite.id, [
          {
            to: { kind: "address", masked: maskAddress(invite.email) },
            plan: invitationPlan(invite.email),
          },
        ]);
        admin.resends[invite.id] = rt.now();
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: { key: "resent_invitation" },
          academy: "all",
        });
        return officialsOf(caller, rt).find((o) => o.official.id === officialId)!;
      }),

    remindOfficial: ({ officialId, idempotencyKey }) =>
      rt.write("remindOfficial", idempotencyKey, () => {
        const caller = manager();
        const admin = adminOf(rt);
        const target = officialsOf(caller, rt).find((o) => o.official.id === officialId);
        if (!target) throw notFound();
        if (!target.blocked) throw refused("This official can sign in.", "not_blocked");
        if (admin.reminders[officialId] === LOCAL_TODAY)
          throw refused("A reminder was already sent today.", "already_reminded");
        admin.reminders[officialId] = LOCAL_TODAY;
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: { key: "reminded_official" },
          academy: "all",
        });
        return officialsOf(caller, rt).find((o) => o.official.id === officialId)!;
      }),

    removeOfficial: ({ officialId, idempotencyKey }) =>
      rt.write("removeOfficial", idempotencyKey, () => {
        const caller = manager();
        const admin = adminOf(rt);
        const all = officialsOf(caller, rt);
        const target = all.find((o) => o.official.id === officialId);
        if (!target) throw notFound();
        if (target.status === "waiting_approval") {
          // An invitation nobody accepted yet is simply withdrawn.
          admin.invites = admin.invites.filter((i) => i.id !== officialId);
          delete admin.resends[officialId];
          recordAudit(rt, caller, LOCAL_NOW, {
            kind: "settings",
            what: { key: "withdrew_invitation" },
            academy: "all",
          });
          return view(caller, rt);
        }
        const holders = all.filter((o) => o.status === "active" && o.role === target.role);
        if (NEEDED_ROLES.includes(target.role) && holders.length <= 1)
          throw refused("The authority needs one holder of this role at all times.", "last_holder");
        if (target.isYou) throw refused("You cannot remove your own account.", "own_account");
        if (admin.removals[officialId])
          throw refused("This removal is already waiting for approval.", "already_waiting");
        admin.removals[officialId] = { by: caller.official.key, on: LOCAL_TODAY };
        bumpRevision(rt.state, revisionKey(officialId));
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: { key: "removal_requested" },
          detail: { key: "waiting_for_approver" },
          academy: "all",
        });
        return view(caller, rt);
      }),

    updateOfficial: ({ idempotencyKey, officialId, revision, ...change }) =>
      rt.write("updateOfficial", idempotencyKey, () => {
        const caller = manager();
        const { world } = caller;
        if (!isAdministrator(rt, caller.official))
          throw new ApiError("permission_denied", "Only an administrator can change a member.");
        const target = world.officials.find((o) => o.id === officialId);
        if (!target) throw notFound();
        checkRevision(rt.state, revisionKey(target.id), revision);
        const details: ApiFieldError[] = [];
        const next: StoredMember = { ...memberOf(rt, target.id) };
        const asked = [change.role, change.admin, change.reach, change.suspended].filter(
          (v) => v !== undefined,
        );
        if (!asked.length) throw refused("Nothing was asked to change.", "nothing_to_change");
        if (change.role !== undefined) {
          if (!INVITE_ROLES.includes(change.role) && change.role !== target.role)
            details.push({ field: "role", message: "Choose a role." });
          else next.role = change.role;
        }
        if (
          change.reach !== undefined &&
          reachAllowed(world, caller.official, change.reach, details)
        ) {
          next.grant = structuredClone(change.reach);
          next.reach = reachTextOfGrant(change.reach);
        }
        if (details.length) throw invalid(details);
        const me = target.id === caller.official.id;
        // Your own administration, role and suspension are another administrator's to change.
        if (
          me &&
          (change.admin === false || change.suspended === true || change.role !== undefined)
        )
          throw refused("You cannot change your own account.", "own_account");
        if (change.admin !== undefined) {
          if (change.admin === false && isAdministrator(rt, target)) {
            const left = world.officials.filter(
              (o) => o.id !== target.id && isAdministrator(rt, o) && !isSuspended(rt, o.id),
            );
            if (!left.length)
              throw refused("The authority needs one administrator at all times.", "last_holder");
          }
          next.admin = change.admin;
        }
        if (change.suspended !== undefined) {
          if (change.suspended && isAdministrator(rt, target)) {
            const left = world.officials.filter(
              (o) => o.id !== target.id && isAdministrator(rt, o) && !isSuspended(rt, o.id),
            );
            if (!left.length)
              throw refused("The authority needs one administrator at all times.", "last_holder");
          }
          next.suspended = change.suspended;
        }
        adminOf(rt).members[target.id] = next;
        bumpRevision(rt.state, revisionKey(target.id));
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: {
            key:
              change.suspended === true
                ? "suspended_official"
                : change.suspended === false
                  ? "lifted_suspension"
                  : "changed_official",
          },
          academy: "all",
        });
        return officialsOf(caller, rt).find((o) => o.official.id === target.id)!;
      }),

    getApprovals: () => rt.read("getApprovals", () => approvals(reader(), rt)),

    delegateApprovals: ({ idempotencyKey, ...input }) =>
      rt.write("delegateApprovals", idempotencyKey, () => {
        const caller = reader();
        const { world, official } = caller;
        if (!official.can.delegateApprovals || !isApprover(official))
          throw new ApiError("permission_denied", "Only an approver can delegate approvals.");
        const admin = adminOf(rt);
        const details: ApiFieldError[] = [];
        const reason = String(input.reason ?? "").trim();
        refuseAPerson("reason", reason);
        const scopes = [...new Set(input.scopes ?? [])];
        if (!input.toOfficialId)
          details.push({ field: "toOfficialId", message: "Choose who acts." });
        if (!scopes.length) details.push({ field: "scopes", message: "Choose what is approved." });
        if (!DAY.test(input.starts ?? "") || input.starts < LOCAL_TODAY)
          details.push({ field: "starts", message: "Choose a day from today on." });
        if (!DAY.test(input.ends ?? "") || input.ends < input.starts)
          details.push({ field: "ends", message: "Choose a day on or after the start." });
        if (reason.length < 3) details.push({ field: "reason", message: "Say why." });
        if (details.length) throw invalid(details);
        const to = world.officials.find((o) => o.id === input.toOfficialId);
        if (!to) throw notFound();
        if (to.id === official.id) throw refused("Choose another official.", "own_account");
        if (!isApprover(to))
          throw refused(
            "Only an official with the approver role can be chosen.",
            "not_an_approver",
          );
        const allowed = scopesFor(to);
        const bad = scopes.some((s) => allowed.find((a) => a.scope === s)?.state !== "can");
        if (bad) throw refused("One of these approvals cannot be delegated.", "scope_not_allowed");
        if (input.ends > addDays(input.starts, MAX_DELEGATION_DAYS - 1))
          throw refused("A delegation lasts 30 days at most.", "too_long");
        const stored: StoredDelegation = {
          id: `dlg_demo_${admin.delegations.length + 1}`,
          to: to.id,
          from: official.id,
          scopes: scopes as DelegationScope[],
          starts: input.starts,
          ends: input.ends,
          reason,
        };
        admin.delegations.push(stored);
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: { key: "delegated_approvals", params: { from: input.starts, to: input.ends } },
          academy: "all",
        });
        return storedDelegation(world, stored)!;
      }),
  };
}
