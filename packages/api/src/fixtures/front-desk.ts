/*
 * Front desk (M9) — the in-memory reception, visitor log, day passes and approvals inbox.
 *
 * Nothing here owns another module's data. Check-in and pickup go through safety's session
 * timeline + pickup rules (`advanceSession`, `verifyPickup`, `sessionSafety`); a day pass
 * is a commerce order (`createOrder`); the approvals inbox reads each module's own queue
 * (`adminRefunds`, `adminTransfers`, documents) and decides through that module's API
 * (`decideRefunds`, `decideTransfer`, `verifyDocument`, `enrollAthlete`). The client is
 * late-bound so each call runs the owning module's permission checks and audit.
 *
 * The one local store beyond visitors and passes: requests whose module has no request
 * API yet — playing-up overrides (M2 has the override, not the request), discount
 * requests (M7) and staff leave (M8). They move to their modules when those ship; the
 * inbox's row shape doesn't change.
 */
import {
  APPROVAL_KINDS,
  APPROVAL_KIND_ORDER,
  DOCUMENT_TYPES,
  REFUND_REASONS,
  approvalId,
  arrivalState,
  checkApprovalDecision,
  checkDayPassSale,
  checkDayPassUse,
  checkVisitorCheckOut,
  countApprovals,
  countArrivals,
  dayPassRemaining,
  formatMoney,
  isApprovalOverdue,
  isDeskStage,
  isPastRetention,
  nextBadge,
  parseApprovalId,
  purposeNearMinors,
  redactVisitor,
  sessionPhase,
  sortApprovals,
  validateVisitorDraft,
  visitorFlags,
  visitorRetainUntil,
  walkInLookup,
  VISITOR_RETENTION_DAYS,
  type Approval,
  type ApprovalKind,
  type ArrivalCounts,
  type DayPass,
  type DayPassId,
  type DayPassVenue,
  type Id,
  type Iso,
  type IsoDate,
  type LookupCandidate,
  type Money,
  type ScheduledEvent,
  type User,
  type VisitorEntry,
  type VisitorId,
} from "@academorix/domain";
import { roleCan, type AcademorixPermission } from "@academorix/iam";

import type { AcademorixClient } from "../client";
import { ApiError } from "../errors";
import type {
  ApprovalInbox,
  ArrivalRow,
  DayPassSale,
  DayPassVenueView,
  DayPassView,
  DecideApprovalResult,
  FrontDeskApi,
  ReceptionBoard,
  ReceptionSession,
  VisitorLog,
  VisitorView,
  WalkInMatch,
} from "../front-desk";
import type { RecordAudit } from "./audit";
import type { World } from "./world";

export interface FrontDeskModuleDeps {
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
  recordAudit?: RecordAudit;
  /** The whole client, late-bound: every cross-module call runs that module's own rules. */
  client: () => AcademorixClient;
}

/** The desk's POS account for walk-ins with no family account (commerce needs a payer). */
export const WALK_IN_PAYER_ID = "usr_walkin" as Id<"user">;

type InterimKind = Extract<ApprovalKind, "playing_up" | "discount" | "leave">;

/** A request whose owning module has no request API yet (see the header). */
interface InterimRequest {
  id: string;
  kind: InterimKind;
  requestedBy: Id<"user">;
  requestedAt: Iso;
  status: "pending" | "approved" | "declined";
  decidedBy: Id<"user"> | null;
  decidedAt: Iso | null;
  note: string | null;
  reason: string;
  athleteId: Id<"athlete"> | null;
  /** playing_up: the older team. */
  teamId: Id<"team"> | null;
  /** discount: the amount off. */
  amount: Money | null;
  /** discount: the family asking. */
  payerUserId: Id<"user"> | null;
  /** leave: the staff member + dates. */
  staffName: string | null;
  from: IsoDate | null;
  until: IsoDate | null;
}

/** Who decides each kind — the owning module's permission. */
const DECIDE_PERMISSION: Record<ApprovalKind, AcademorixPermission> = {
  refund: "invoices.refund",
  transfer: "transfers.approve",
  playing_up: "athletes.override_age",
  discount: "discounts.manage",
  document: "documents.manage",
  leave: "leave.approve",
};
const DECIDER_COPY: Record<ApprovalKind, string> = {
  refund: "Finance, owners and admins approve refunds",
  transfer: "Owners, admins and branch managers approve transfers",
  playing_up: "Only owners and admins can let an athlete play up",
  discount: "Finance, owners and admins decide discounts",
  document: "Your role can't verify documents",
  leave: "Owners, admins and branch managers approve leave",
};

const DAY = 86_400_000;

export function frontDeskModule(deps: FrontDeskModuleDeps) {
  const { world, now, currentUser, run, idempotent } = deps;
  const audit = (input: Parameters<RecordAudit>[0]) => void deps.recordAudit?.(input);
  const nowIso = () => now().toISOString();
  const localDay = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const today = () => localDay(now());
  const t0 = now().getTime();
  const at = (days: number, hour: number, minute = 0) => {
    const d = new Date(t0 + days * DAY);
    d.setHours(hour, minute, 0, 0);
    return d.toISOString();
  };
  const reporting = world.tenant.reportingCurrency;

  // --- who may do what ----------------------------------------------------------------------
  const consoleRole = (u: User) => world.consoleRoles.get(u.id) ?? null;
  const can = (u: User, p: AcademorixPermission) => roleCan(consoleRole(u), p);
  const staffOf = (u: User) => world.staff.find((s) => s.userId === u.id) ?? null;
  const headCoachTeams = (u: User): Set<string> => {
    const s = staffOf(u);
    return new Set(
      s
        ? world.assignments
            .filter((a) => a.staffId === s.id && a.endedOn === null && a.role === "head_coach")
            .map((a) => a.teamId)
        : [],
    );
  };
  /** Desk roles work every door; head coaches their own teams' (reception.checkin, iam). */
  const canCheckIn = (u: User, teamId: string) =>
    can(u, "reception.checkin") || headCoachTeams(u).has(teamId);
  const need = (u: User, p: AcademorixPermission, what: string) => {
    if (!consoleRole(u))
      throw new ApiError("permission_denied", "This account has no console access");
    if (!can(u, p)) throw new ApiError("permission_denied", `Your role can't ${what}`);
  };

  // --- lookups ------------------------------------------------------------------------------
  const userName = (id: string | null) => {
    const u = id ? world.users.find((x) => x.id === id) : null;
    return u ? `${u.firstName} ${u.lastName}` : "Someone";
  };
  const athleteName = (id: string) => {
    const a = world.athletes.find((x) => x.id === id);
    return a ? `${a.firstName} ${a.lastName}` : "Unknown athlete";
  };
  const team = (id: string) => world.teams.find((t) => t.id === id) ?? null;
  const branchName = (scopeId: string) =>
    world.branches.find((b) => b.scopeId === scopeId)?.name ?? "Academy";
  const activeTeamIds = (athleteId: string) =>
    world.enrollments
      .filter((e) => e.athleteId === athleteId && e.endedOn === null)
      .map((e) => e.teamId);
  const eventsOn = (date: IsoDate) =>
    world.events
      .filter((e) => localDay(new Date(e.startsAt)) === date)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const payerOf = (athleteId: string): Id<"user"> | null =>
    world.memberships.find((m) => m.athleteId === athleteId && m.status !== "cancelled")
      ?.payerUserId ??
    world.guardians.find((g) => g.athleteId === athleteId && g.isPrimary)?.userId ??
    null;
  const OPEN_INVOICE = new Set(["issued", "partially_paid", "overdue"]);

  // --- reception ----------------------------------------------------------------------------
  async function sessionRow(u: User, ev: ScheduledEvent): Promise<ReceptionSession> {
    const view = await deps.client().sessionSafety(ev.id);
    const arrivals: ArrivalRow[] = view.roster.map((r) => ({
      athleteId: r.athleteId,
      name: r.name,
      photoUrl: r.photoUrl,
      state: arrivalState(r.stage, r.declined),
      pickedUpBy: r.pickedUpBy,
      hasMedicalAlert: r.hasMedicalAlert,
      pickupList: r.pickupList
        .filter((p) => p.state === "active")
        .map((p) => ({
          authorisationId: p.authorisationId,
          name: p.name,
          relationship: p.relationship,
          isGuardian: p.isGuardian,
        })),
    }));
    const t = team(ev.teamId);
    return {
      eventId: ev.id,
      title: ev.title,
      teamName: t?.name ?? "Team",
      sportKey: ev.sportKey,
      venue: ev.venue,
      branchName: branchName(ev.branchScopeId),
      startsAt: ev.startsAt,
      endsAt: ev.endsAt,
      meetAt: ev.meetAt,
      phase: sessionPhase(ev, now()),
      cancelled: ev.status === "cancelled",
      counts: countArrivals(arrivals.map((a) => a.state)),
      arrivals,
      canCheckIn: ev.status !== "cancelled" && canCheckIn(u, ev.teamId),
    };
  }

  /** Today's sessions this caller may see at the desk. */
  const boardEvents = (u: User, date: IsoDate) => {
    if (can(u, "reception.use")) return eventsOn(date);
    const mine = headCoachTeams(u);
    if (mine.size) return eventsOn(date).filter((e) => mine.has(e.teamId));
    throw new ApiError("permission_denied", "Your role can't use the front desk");
  };

  const eventOr404 = (u: User, eventId: string) => {
    const ev = world.events.find((e) => e.id === eventId);
    if (!ev || !(can(u, "reception.use") || canCheckIn(u, ev.teamId)))
      throw new ApiError("not_found", "Session not found");
    return ev;
  };

  // --- visitors -----------------------------------------------------------------------------
  let seq = 0;
  const nid = <P extends string>(p: P) =>
    `${p}_${(++seq).toString(36).padStart(4, "0")}` as `${P}_${string}`;
  const visitors: VisitorEntry[] = [];
  const hessa = world.users.some((x) => x.id === "usr_hessa")
    ? "usr_hessa"
    : (world.users[0]?.id ?? "usr_system");
  const escortOptions = () => {
    const seen = new Map<string, string>();
    for (const [id] of world.consoleRoles) seen.set(id, userName(id));
    for (const s of world.staff) seen.set(s.userId, s.displayName);
    return [...seen]
      .map(([userId, name]) => ({ userId: userId as Id<"user">, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  };
  const seedVisitor = (
    v: Omit<VisitorEntry, "id" | "checkedInBy" | "redactedAt" | "escortName">,
  ) => {
    visitors.push({
      ...v,
      id: nid("vis") as VisitorId,
      checkedInBy: hessa,
      redactedAt: null,
      escortName: v.escortUserId ? userName(v.escortUserId) : null,
    });
  };
  seedVisitor({
    name: "Ahmed K.",
    company: "CoolAir Maintenance",
    purpose: "contractor",
    hostName: "Facilities",
    hostUserId: null,
    badge: "V-001",
    area: "Pool deck — plant room",
    nearMinors: true,
    escortUserId: null,
    inAt: at(0, 9, 5),
    outAt: null,
  });
  seedVisitor({
    name: "Julia M.",
    company: "Dubai Sports Council",
    purpose: "meeting",
    hostName: "Reem Aziz",
    hostUserId: "usr_reem" as Id<"user">,
    badge: "V-002",
    area: "Office",
    nearMinors: false,
    escortUserId: null,
    inAt: at(0, 10, 30),
    outAt: null,
  });
  seedVisitor({
    name: "Courier",
    company: "Aramex",
    purpose: "delivery",
    hostName: "Front desk",
    hostUserId: null,
    badge: "V-003",
    area: "Reception",
    nearMinors: false,
    escortUserId: null,
    inAt: at(0, 8, 40),
    outAt: at(0, 8, 50),
  });
  seedVisitor({
    name: "Mark T.",
    company: null,
    purpose: "tour",
    hostName: "Hessa Al Suwaidi",
    hostUserId: hessa as Id<"user">,
    badge: "V-004",
    area: "Pitches",
    nearMinors: true,
    escortUserId: hessa as Id<"user">,
    inAt: at(-6, 16),
    outAt: at(-6, 17),
  });
  seedVisitor({
    name: "Old visitor",
    company: "Printers LLC",
    purpose: "delivery",
    hostName: "Front desk",
    hostUserId: null,
    badge: "V-001",
    area: "Reception",
    nearMinors: false,
    escortUserId: null,
    inAt: at(-45, 11),
    outAt: at(-45, 11, 20),
  });

  /** Redacts every entry past retention (the service runs this as a daily job). */
  const sweep = (record: boolean) => {
    const n = now();
    for (let i = 0; i < visitors.length; i++) {
      const v = visitors[i]!;
      if (!v.redactedAt && isPastRetention(v, n)) {
        visitors[i] = redactVisitor(v, n.toISOString());
        if (record)
          audit({
            action: "visitor.redacted",
            target: { type: "visitor", id: v.id, label: v.badge, parent: null },
            reason: `Retention: ${VISITOR_RETENTION_DAYS} days after sign-out`,
          });
      }
    }
  };
  sweep(false);

  const visitorView = (v: VisitorEntry): VisitorView => ({
    ...v,
    flags: visitorFlags(v, now()),
    retainUntil: visitorRetainUntil(v),
    checkedInByName: userName(v.checkedInBy),
  });
  const visitorOr404 = (id: string) => {
    const i = visitors.findIndex((v) => v.id === id);
    if (i < 0) throw new ApiError("not_found", "Visitor not found");
    return i;
  };
  // Audit payloads carry the badge and the purpose, never the visitor's name.
  const visitorAuditTarget = (v: VisitorEntry) => ({
    type: "visitor" as const,
    id: v.id,
    label: v.badge,
    parent: null,
  });

  // --- day passes ---------------------------------------------------------------------------
  const branchNames = world.branches.map((b) => b.name);
  const venues: DayPassVenue[] = [
    {
      id: "dpv_pool",
      name: "Leisure pool — open swim",
      branchName: branchNames[0] ?? "Main campus",
      dailyCapacity: 30,
      price: { amountMinor: 4500, currency: reporting },
      minUnaccompaniedAge: 16,
    },
    {
      id: "dpv_gym",
      name: "Strength & conditioning gym",
      branchName: branchNames[0] ?? "Main campus",
      dailyCapacity: 12,
      price: { amountMinor: 6000, currency: reporting },
      minUnaccompaniedAge: 16,
    },
    {
      id: "dpv_courts",
      name: "Tennis courts — casual play",
      branchName: branchNames[1] ?? branchNames[0] ?? "Main campus",
      dailyCapacity: 4,
      price: { amountMinor: 7500, currency: reporting },
      minUnaccompaniedAge: 12,
    },
  ];
  const passes: (DayPass & { orderNumber: string | null })[] = [];
  // A nearly-full courts day so the capacity rule shows in the demo.
  for (let i = 0; i < 3; i++)
    passes.push({
      id: nid("dps") as DayPassId,
      venueId: "dpv_courts",
      validOn: today(),
      holderName: ["Priya S.", "Tom W.", "Hamad A."][i]!,
      orderId: "ord_seed",
      orderNumber: null,
      status: i === 0 ? "used" : "valid",
      soldAt: at(0, 8, 15 + i),
      soldBy: hessa,
      usedAt: i === 0 ? at(0, 9) : null,
    });
  const venueOr404 = (id: string) => {
    const v = venues.find((x) => x.id === id);
    if (!v) throw new ApiError("not_found", "Venue not found");
    return v;
  };
  const passView = (p: (typeof passes)[number]): DayPassView => ({
    ...p,
    venueName: venueOr404(p.venueId).name,
    soldByName: userName(p.soldBy),
  });
  const ensureWalkInPayer = () => {
    if (!world.users.some((x) => x.id === WALK_IN_PAYER_ID))
      world.users.push({
        id: WALK_IN_PAYER_ID,
        firstName: "Walk-in",
        lastName: "customer",
        email: "walk-in@desk.invalid",
        phone: null,
        avatarUrl: null,
        locale: "en",
      });
    return WALK_IN_PAYER_ID;
  };

  // --- interim requests (M2 playing-up, M7 discounts, M8 leave) ----------------------------
  const requests: InterimRequest[] = [];
  const blank = {
    status: "pending" as const,
    decidedBy: null,
    decidedAt: null,
    note: null,
    athleteId: null,
    teamId: null,
    amount: null,
    payerUserId: null,
    staffName: null,
    from: null,
    until: null,
  };
  const ageNum = (g: string) => Number(/\d+/.exec(g)?.[0] ?? NaN);
  // Playing up: the first athlete whose sport has an older active team in the same branch.
  outer: for (const en of world.enrollments.filter((e) => e.endedOn === null)) {
    const from = team(en.teamId);
    if (!from || !Number.isFinite(ageNum(from.ageGroup))) continue;
    for (const to of world.teams) {
      if (
        to.status === "active" &&
        to.id !== from.id &&
        to.sportKey === from.sportKey &&
        to.branchScopeId === from.branchScopeId &&
        to.seasonId === from.seasonId &&
        ageNum(to.ageGroup) > ageNum(from.ageGroup) &&
        !activeTeamIds(en.athleteId).includes(to.id)
      ) {
        const coach = world.staff.find((s) =>
          world.assignments.some(
            (a) => a.staffId === s.id && a.teamId === from.id && a.endedOn === null,
          ),
        );
        requests.push({
          ...blank,
          id: "req_pu1",
          kind: "playing_up",
          requestedBy: (coach?.userId ?? hessa) as Id<"user">,
          requestedAt: at(-1, 17),
          reason: `Ready for ${to.ageGroup} — top scorer in training, coach recommends a trial block`,
          athleteId: en.athleteId,
          teamId: to.id,
        });
        break outer;
      }
    }
  }
  const aPayer = world.memberships[0]?.payerUserId ?? null;
  if (aPayer)
    requests.push({
      ...blank,
      id: "req_dc1",
      kind: "discount",
      requestedBy: hessa as Id<"user">,
      requestedAt: at(-3, 12),
      reason: "Third child joining next month — family asks for the sibling rate early",
      payerUserId: aPayer,
      amount: { amountMinor: 15000, currency: reporting },
    });
  const coachStaff = world.staff.slice(0, 2);
  coachStaff.forEach((s, i) =>
    requests.push({
      ...blank,
      id: `req_lv${i + 1}`,
      kind: "leave",
      requestedBy: s.userId,
      requestedAt: at(-(i + 1), 9),
      reason: i === 0 ? "Annual leave — family wedding" : "Coaching course (UEFA C, module 2)",
      staffName: s.displayName,
      from: localDay(new Date(t0 + (10 + i * 7) * DAY)),
      until: localDay(new Date(t0 + (14 + i * 7) * DAY)),
    }),
  );
  const returnedDocs = new Map<string, string>();

  // --- approvals: read each module's queue -------------------------------------------------
  const decideCan = (u: User, kind: ApprovalKind) =>
    can(u, DECIDE_PERMISSION[kind])
      ? { decide: true, blocker: null }
      : { decide: false, blocker: DECIDER_COPY[kind] };

  async function collectApprovals(u: User) {
    const rows: Approval[] = [];
    const hidden: ApprovalKind[] = [];
    const n = now();
    const row = (a: Omit<Approval, "id" | "overdue">): Approval => ({
      ...a,
      id: approvalId(a.kind, a.sourceId),
      overdue: isApprovalOverdue(a.kind, a.requestedAt, n),
    });
    const c = deps.client();

    // Refunds (M6): the commerce queue, with commerce's own four-eyes verdict per row.
    if (can(u, "refunds.request")) {
      for (const r of await c.adminRefunds({ status: "pending_approval" }))
        rows.push(
          row({
            kind: "refund",
            sourceId: r.id,
            title: `Refund ${formatMoney(r.amount)} · ${r.orderNumber ?? r.invoiceNumber ?? "payment"}`,
            summary: `${r.payer.name} · ${REFUND_REASONS.find((x) => x.code === r.reason)?.label ?? r.reason}${r.overThreshold ? " · over threshold" : ""}`,
            requestedByName: r.requestedByName,
            requestedAt: r.requestedAt,
            amount: r.amount,
            athlete: null,
            href: "/refunds",
            priority: r.overThreshold ? "high" : "normal",
            can: r.can.decide
              ? { decide: true, blocker: null }
              : { decide: false, blocker: r.can.blocker ?? DECIDER_COPY.refund },
            noteRequiredToReject: true,
          }),
        );
    } else hidden.push("refund");

    // Transfers (M2): requested ones wait for a decision (approved ones wait for the date).
    for (const t of await c.adminTransfers({ status: "requested" }))
      rows.push(
        row({
          kind: "transfer",
          sourceId: t.id,
          title: `Transfer · ${t.athleteName}`,
          summary: `${t.fromTeam.name} → ${t.toTeam.name}${t.fromBranchName !== t.toBranchName ? ` (${t.toBranchName})` : ""} · from ${t.effectiveOn}`,
          requestedByName: t.requestedByName,
          requestedAt: t.requestedAt,
          amount: null,
          athlete: { id: t.athleteId, name: t.athleteName },
          href: `/athletes/${t.athleteId}`,
          priority: t.effectiveOn <= localDay(new Date(n.getTime() + 7 * DAY)) ? "high" : "normal",
          can: t.canDecide
            ? { decide: true, blocker: null }
            : { decide: false, blocker: DECIDER_COPY.transfer },
          noteRequiredToReject: true,
        }),
      );

    // Document verification (M2): records staff haven't checked yet.
    if (can(u, "athletes.view")) {
      for (const d of world.documents) {
        if (d.verifiedAt || d.rejection || returnedDocs.has(d.id)) continue;
        const a = world.athletes.find((x) => x.id === d.athleteId);
        if (!a || a.status === "archived") continue;
        const type = DOCUMENT_TYPES[d.type]?.label ?? "Document";
        rows.push(
          row({
            kind: "document",
            sourceId: d.id,
            title: `Verify ${type.toLowerCase()} · ${a.firstName} ${a.lastName}`,
            summary: `${d.label ?? type}${d.expiresOn ? ` · expires ${d.expiresOn}` : ""} · added by ${userName(d.uploadedBy)}`,
            requestedByName: userName(d.uploadedBy),
            requestedAt: d.uploadedAt,
            amount: null,
            athlete: { id: a.id, name: `${a.firstName} ${a.lastName}` },
            href: `/athletes/${a.id}`,
            // A medical form gates eligibility — it goes to the top.
            priority: d.type === "medical_form" ? "high" : "normal",
            can: decideCan(u, "document"),
            noteRequiredToReject: true,
          }),
        );
      }
    } else hidden.push("document");

    // Interim requests.
    for (const r of requests) {
      if (r.status !== "pending") continue;
      if (r.kind === "playing_up" && r.athleteId && r.teamId) {
        const to = team(r.teamId);
        const from = world.enrollments.find(
          (e) =>
            e.athleteId === r.athleteId &&
            e.endedOn === null &&
            team(e.teamId)?.sportKey === to?.sportKey,
        );
        rows.push(
          row({
            kind: "playing_up",
            sourceId: r.id,
            title: `Play up · ${athleteName(r.athleteId)}`,
            summary: `${team(from?.teamId ?? "")?.name ?? "Current team"} → ${to?.name ?? "older team"} · ${r.reason}`,
            requestedByName: userName(r.requestedBy),
            requestedAt: r.requestedAt,
            amount: null,
            athlete: { id: r.athleteId, name: athleteName(r.athleteId) },
            href: `/athletes/${r.athleteId}`,
            priority: "normal",
            can: decideCan(u, "playing_up"),
            noteRequiredToReject: true,
          }),
        );
      } else if (r.kind === "discount") {
        if (!can(u, "orders.manage") && !can(u, "discounts.manage")) continue;
        rows.push(
          row({
            kind: "discount",
            sourceId: r.id,
            title:
              `Discount ${r.amount ? formatMoney(r.amount) : ""} · ${userName(r.payerUserId)}`.trim(),
            summary: r.reason,
            requestedByName: userName(r.requestedBy),
            requestedAt: r.requestedAt,
            amount: r.amount,
            athlete: null,
            href: "/discounts",
            priority: "normal",
            can: decideCan(u, "discount"),
            noteRequiredToReject: true,
          }),
        );
      } else if (r.kind === "leave") {
        if (!can(u, "leave.approve") && !can(u, "reception.use")) continue;
        rows.push(
          row({
            kind: "leave",
            sourceId: r.id,
            title: `Leave · ${r.staffName ?? userName(r.requestedBy)}`,
            summary: `${r.from} → ${r.until} · ${r.reason}`,
            requestedByName: userName(r.requestedBy),
            requestedAt: r.requestedAt,
            amount: null,
            athlete: null,
            href: "/staff",
            priority: "normal",
            can: decideCan(u, "leave"),
            noteRequiredToReject: false,
          }),
        );
      }
    }
    if (!can(u, "orders.manage") && !can(u, "discounts.manage")) hidden.push("discount");
    if (!can(u, "leave.approve") && !can(u, "reception.use")) hidden.push("leave");
    return { rows: sortApprovals(rows), hidden };
  }

  async function decideOne(
    u: User,
    id: string,
    approve: boolean,
    note: string | null,
    key: string,
  ) {
    const parsed = parseApprovalId(id);
    if (!parsed) throw new ApiError("invalid_argument", "Unknown approval");
    const { rows } = await collectApprovals(u);
    const a = rows.find((r) => r.id === id);
    if (!a) throw new ApiError("not_found", "This request was already decided or withdrawn");
    const why = checkApprovalDecision(a, approve, note);
    if (why) throw new ApiError(a.can.decide ? "invalid_argument" : "permission_denied", why);
    const c = deps.client();
    const k = `${key}:${id}`;
    switch (parsed.kind) {
      case "refund": {
        const r = await c.decideRefunds({
          idempotencyKey: k,
          refundIds: [parsed.sourceId as never],
          approve,
          note,
        });
        if (r.failed.length) throw new ApiError("failed_precondition", r.failed[0]!.message);
        return;
      }
      case "transfer":
        await c.decideTransfer({
          idempotencyKey: k,
          transferId: parsed.sourceId as Id<"transfer">,
          decision: approve ? "approve" : "reject",
          ...(note ? { note } : {}),
        });
        return;
      case "document":
        if (approve)
          await c.verifyDocument({
            idempotencyKey: k,
            documentId: parsed.sourceId as Id<"document">,
          });
        else {
          // Documents' `rejectDocument` (agent-care): the record is returned to the family
          // with the note as the reason (audited as document.rejected there); the desk's
          // decision is recorded here too.
          await c.rejectDocument({
            idempotencyKey: k,
            documentId: parsed.sourceId as Id<"document">,
            reason: note?.trim() || "Returned by the front desk — please upload a new copy",
          });
          returnedDocs.set(parsed.sourceId, note ?? "");
          audit({
            action: "approval_request.decided",
            target: { type: "document", id: parsed.sourceId, label: null, parent: null },
            after: { outcome: "returned" },
            reason: note,
            idempotencyKey: key,
          });
        }
        return;
      default: {
        const r = requests.find((x) => x.id === parsed.sourceId);
        if (!r || r.status !== "pending") throw new ApiError("not_found", "Request not found");
        if (r.kind === "playing_up" && approve && r.athleteId && r.teamId)
          // The M2 override itself: owner/admin only, checked again by athletes.
          await c.enrollAthlete({
            idempotencyKey: k,
            athleteId: r.athleteId,
            teamId: r.teamId,
            ageOverride: true,
          });
        const before = { status: r.status };
        r.status = approve ? "approved" : "declined";
        r.decidedBy = u.id;
        r.decidedAt = nowIso();
        r.note = note;
        audit({
          action: "approval_request.decided",
          target: {
            type: "approval_request",
            id: r.id,
            label: APPROVAL_KINDS[r.kind].label,
            parent: null,
          },
          before,
          after: { status: r.status, kind: r.kind },
          reason: note,
          idempotencyKey: key,
        });
      }
    }
  }

  // Async flows (the sale, bulk decisions) replay per caller + key like `idempotent`.
  const replays = new Map<string, unknown>();
  async function once<T>(method: string, key: string, fn: () => Promise<T>): Promise<T> {
    if (!key) throw new ApiError("invalid_argument", "Idempotency-Key is required");
    const k = `${currentUser().id}:${method}:${key}`;
    if (replays.has(k)) return JSON.parse(JSON.stringify(replays.get(k))) as T;
    const out = await fn();
    replays.set(k, out);
    return JSON.parse(JSON.stringify(out)) as T;
  }

  const methods: FrontDeskApi = {
    // --- reception --------------------------------------------------------------------------
    receptionBoard: async (q) => {
      const u = currentUser();
      const date = q?.date ?? today();
      const events = await run(() => boardEvents(u, date).map((e) => e.id));
      const sessions = await Promise.all(
        events.map((id) =>
          sessionRow(
            u,
            world.events.find((e) => e.id === id)!,
          ),
        ),
      );
      const totals: ArrivalCounts = { expected: 0, here: 0, notComing: 0, pickedUp: 0, total: 0 };
      for (const s of sessions.filter((x) => !x.cancelled))
        for (const k of Object.keys(totals) as (keyof ArrivalCounts)[]) totals[k] += s.counts[k];
      sweep(true);
      const onSite = visitors.filter((v) => !v.outAt);
      let approvalsWaiting = 0;
      if (can(u, "approvals.view")) approvalsWaiting = (await collectApprovals(u)).rows.length;
      return {
        date,
        sessions,
        totals,
        visitorsOnSite: can(u, "reception.use") ? onSite.length : 0,
        visitorAlerts: can(u, "reception.use")
          ? onSite.filter((v) => visitorFlags(v, now()).includes("unescorted_with_minors")).length
          : 0,
        approvalsWaiting,
        can: {
          checkIn: sessions.some((s) => s.canCheckIn),
          visitors: can(u, "visitors.manage"),
          approvals: can(u, "approvals.view"),
          takePayment: can(u, "orders.manage"),
        },
      } satisfies ReceptionBoard;
    },

    deskCheckIn: async (input) => {
      const u = currentUser();
      const ev = eventOr404(u, input.eventId);
      if (!canCheckIn(u, ev.teamId))
        throw new ApiError("permission_denied", "Your role can't check athletes in");
      if (!isDeskStage(input.stage))
        throw new ApiError("invalid_argument", "The desk records Arrived and Checked in only");
      if (!input.athleteIds.length) throw new ApiError("invalid_argument", "Choose who's here");
      // Safety's own write: its timeline rules, its notifications to guardians, its replay.
      await deps.client().advanceSession({
        idempotencyKey: `desk:${input.idempotencyKey}`,
        eventId: ev.id,
        athleteIds: input.athleteIds,
        stage: input.stage,
      });
      return sessionRow(u, ev);
    },

    deskVerifyPickup: async (input) => {
      const u = currentUser();
      const ev = eventOr404(u, input.eventId);
      if (!canCheckIn(u, ev.teamId))
        throw new ApiError("permission_denied", "Your role can't release athletes at pickup");
      return deps
        .client()
        .verifyPickup({ ...input, idempotencyKey: `desk:${input.idempotencyKey}` });
    },

    walkInLookup: async ({ q }) => {
      const u = currentUser();
      const date = today();
      const found = await run(() => {
        need(u, "reception.use", "use the front desk");
        const candidates: (LookupCandidate & { ref: string })[] = [];
        for (const a of world.athletes) {
          if (a.status === "archived") continue;
          const teams = activeTeamIds(a.id).map((t) => team(t)?.name ?? "");
          candidates.push({
            id: a.id,
            ref: a.id,
            kind: "athlete",
            name: `${a.firstName} ${a.lastName}`,
            terms: teams,
            phoneDigits: null,
          });
        }
        const guardianIds = new Set(world.guardians.map((g) => g.userId));
        for (const id of guardianIds) {
          const g = world.users.find((x) => x.id === id);
          if (!g) continue;
          const kids = world.guardians
            .filter((x) => x.userId === id)
            .map((x) => athleteName(x.athleteId));
          candidates.push({
            id,
            ref: id,
            kind: "guardian",
            name: `${g.firstName} ${g.lastName}`,
            terms: [...kids, g.email],
            phoneDigits: g.phone?.replace(/\D/g, "") ?? null,
          });
        }
        return walkInLookup(candidates, q, 10);
      });
      const todays = eventsOn(date);
      const out: WalkInMatch[] = [];
      for (const c of found) {
        const payer = c.kind === "guardian" ? (c.id as Id<"user">) : payerOf(c.id);
        const open = payer
          ? world.invoices.filter((i) => i.payerUserId === payer && OPEN_INVOICE.has(i.status))
          : [];
        const due = open.reduce((s, i) => s + i.amountDue.amountMinor, 0);
        let todaySession: WalkInMatch["todaySession"] = null;
        if (c.kind === "athlete") {
          const ev = todays.find(
            (e) => activeTeamIds(c.id).includes(e.teamId) && e.status !== "cancelled",
          );
          if (ev) {
            const r = (await sessionRow(u, ev)).arrivals.find((x) => x.athleteId === c.id);
            todaySession = { eventId: ev.id, title: ev.title, state: r?.state ?? "expected" };
          }
        }
        const children =
          c.kind === "guardian"
            ? world.guardians
                .filter((g) => g.userId === c.id)
                .map((g) => ({ id: g.athleteId, name: athleteName(g.athleteId) }))
            : [];
        out.push({
          kind: c.kind,
          id: c.id,
          name: c.name,
          detail:
            c.kind === "athlete"
              ? c.terms.filter(Boolean).join(" · ") || "Not on a team"
              : `Parent of ${children.map((k) => k.name.split(" ")[0]).join(", ")}`,
          payerUserId: payer,
          todaySession,
          children,
          openInvoices: open.length,
          amountDue: open.length
            ? { amountMinor: due, currency: open[0]!.amountDue.currency }
            : null,
        });
      }
      return out;
    },

    // --- visitors ---------------------------------------------------------------------------
    visitorLog: (q) =>
      run((): VisitorLog => {
        const u = currentUser();
        if (!can(u, "reception.use") && !can(u, "visitors.manage"))
          throw new ApiError("permission_denied", "Your role can't see the visitor log");
        sweep(true);
        const date = q?.date ?? today();
        const onSite = visitors.filter((v) => !v.outAt);
        const byNewest = (a: VisitorEntry, b: VisitorEntry) => b.inAt.localeCompare(a.inAt);
        return {
          date,
          onSite: onSite.sort(byNewest).map(visitorView),
          today: visitors
            .filter((v) => localDay(new Date(v.inAt)) === date)
            .sort(byNewest)
            .map(visitorView),
          recent: visitors
            .filter((v) => localDay(new Date(v.inAt)) < date)
            .sort(byNewest)
            .map(visitorView),
          escorts: escortOptions(),
          nextBadge: nextBadge(onSite),
          retentionDays: VISITOR_RETENTION_DAYS,
        };
      }),

    checkInVisitor: (input) =>
      idempotent("checkInVisitor", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "visitors.manage", "log visitors");
        const errors = validateVisitorDraft(input);
        if (Object.keys(errors).length)
          throw new ApiError(
            "invalid_argument",
            Object.values(errors)[0]!,
            Object.entries(errors).map(([field, message]) => ({ field, message })),
          );
        const escort = input.escortUserId ?? null;
        if (escort && !escortOptions().some((e) => e.userId === escort))
          throw new ApiError("invalid_argument", "Choose a staff member to escort");
        const onSite = visitors.filter((v) => !v.outAt);
        const v: VisitorEntry = {
          id: nid("vis") as VisitorId,
          name: input.name.trim(),
          company: input.company?.trim() || null,
          purpose: input.purpose,
          hostName: input.hostName.trim(),
          hostUserId: input.hostUserId ?? null,
          badge: nextBadge(onSite),
          area: input.area.trim(),
          nearMinors: input.nearMinors ?? purposeNearMinors(input.purpose),
          escortUserId: escort,
          escortName: escort ? userName(escort) : null,
          inAt: nowIso(),
          outAt: null,
          checkedInBy: u.id,
          redactedAt: null,
        };
        visitors.push(v);
        audit({
          action: "visitor.checked_in",
          target: visitorAuditTarget(v),
          after: {
            badge: v.badge,
            purpose: v.purpose,
            area: v.area,
            nearMinors: v.nearMinors,
            escortUserId: v.escortUserId,
          },
          idempotencyKey: input.idempotencyKey,
        });
        return visitorView(v);
      }),

    checkOutVisitor: (input) =>
      idempotent("checkOutVisitor", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "visitors.manage", "sign visitors out");
        const i = visitorOr404(input.visitorId);
        const v = visitors[i]!;
        const why = checkVisitorCheckOut(v, nowIso());
        if (why) throw new ApiError("failed_precondition", why);
        visitors[i] = { ...v, outAt: nowIso() };
        audit({
          action: "visitor.checked_out",
          target: visitorAuditTarget(v),
          before: { outAt: null },
          after: { outAt: visitors[i]!.outAt },
          idempotencyKey: input.idempotencyKey,
        });
        return visitorView(visitors[i]!);
      }),

    assignVisitorEscort: (input) =>
      idempotent("assignVisitorEscort", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "visitors.manage", "assign escorts");
        const i = visitorOr404(input.visitorId);
        const v = visitors[i]!;
        if (v.outAt)
          throw new ApiError("failed_precondition", "This visitor has already signed out");
        if (input.escortUserId && !escortOptions().some((e) => e.userId === input.escortUserId))
          throw new ApiError("invalid_argument", "Choose a staff member to escort");
        visitors[i] = {
          ...v,
          escortUserId: input.escortUserId,
          escortName: input.escortUserId ? userName(input.escortUserId) : null,
        };
        audit({
          action: "visitor.escorted",
          target: visitorAuditTarget(v),
          before: { escortUserId: v.escortUserId },
          after: { escortUserId: input.escortUserId },
          idempotencyKey: input.idempotencyKey,
        });
        return visitorView(visitors[i]!);
      }),

    // --- day passes -------------------------------------------------------------------------
    dayPassVenues: (q) =>
      run(() => {
        const u = currentUser();
        if (!can(u, "reception.use") && !can(u, "visitors.manage"))
          throw new ApiError("permission_denied", "Your role can't sell day passes");
        const date = q?.date ?? today();
        return venues.map((v): DayPassVenueView => ({
          ...v,
          date,
          remaining: dayPassRemaining(v, passes, date),
          sold: v.dailyCapacity - dayPassRemaining(v, passes, date),
        }));
      }),

    dayPasses: (q) =>
      run(() => {
        const u = currentUser();
        if (!can(u, "reception.use") && !can(u, "visitors.manage"))
          throw new ApiError("permission_denied", "Your role can't see day passes");
        const date = q?.date ?? today();
        return passes
          .filter((p) => p.validOn === date)
          .sort((a, b) => b.soldAt.localeCompare(a.soldAt))
          .map(passView);
      }),

    sellDayPass: (input) =>
      once("sellDayPass", input.idempotencyKey, async (): Promise<DayPassSale> => {
        const u = currentUser();
        need(u, "visitors.manage", "sell day passes");
        const venue = venueOr404(input.venueId);
        const names = input.holderNames.map((n) => n.trim());
        if (names.some((n) => !n))
          throw new ApiError("invalid_argument", "Give every pass a holder name");
        if (names.some((n) => /\d{5,}/.test(n.replace(/\s/g, ""))))
          throw new ApiError("invalid_argument", "Just the holder's name — no phone or ID numbers");
        const why = checkDayPassSale({
          venue,
          passes,
          on: input.validOn,
          quantity: names.length,
          today: today(),
        });
        if (why) throw new ApiError("failed_precondition", why);
        const payer = input.payerUserId ?? ensureWalkInPayer();
        // Commerce owns the money: one order, invoiced at once (its tax, its ledger, its audit).
        const order = await deps.client().createOrder({
          idempotencyKey: `${input.idempotencyKey}:order`,
          payerUserId: payer,
          lines: [
            {
              productId: null,
              kind: "event",
              description: `Day pass — ${venue.name} — ${input.validOn}`,
              unitMinor: venue.price.amountMinor,
              quantity: names.length,
            },
          ],
          note: "Front desk day pass",
          submit: true,
        });
        // Capacity is re-checked after the order: nothing else can sell in between here,
        // the service holds a row lock on the venue-day.
        const sold = names.map((holderName) => {
          const p = {
            id: nid("dps") as DayPassId,
            venueId: venue.id,
            validOn: input.validOn,
            holderName,
            orderId: order.id,
            orderNumber: order.number,
            status: "valid" as const,
            soldAt: nowIso(),
            soldBy: u.id,
            usedAt: null,
          };
          passes.push(p);
          audit({
            action: "day_pass.sold",
            target: {
              type: "day_pass",
              id: p.id,
              label: venue.name,
              parent: { type: "order", id: order.id },
            },
            after: { venueId: venue.id, validOn: p.validOn, orderId: order.id, price: venue.price },
            idempotencyKey: input.idempotencyKey,
          });
          return passView(p);
        });
        return { passes: sold, orderId: order.id, orderNumber: order.number, total: order.total };
      }),

    redeemDayPass: (input) =>
      idempotent("redeemDayPass", input.idempotencyKey, () => {
        const u = currentUser();
        if (!can(u, "reception.use") && !can(u, "visitors.manage"))
          throw new ApiError("permission_denied", "Your role can't scan day passes");
        const p = passes.find((x) => x.id === input.passId);
        if (!p) throw new ApiError("not_found", "Pass not found");
        const why = checkDayPassUse(p, today());
        if (why) throw new ApiError("failed_precondition", why);
        p.status = "used";
        p.usedAt = nowIso();
        audit({
          action: "day_pass.redeemed",
          target: { type: "day_pass", id: p.id, label: venueOr404(p.venueId).name, parent: null },
          before: { status: "valid" },
          after: { status: "used" },
          idempotencyKey: input.idempotencyKey,
        });
        return passView(p);
      }),

    // --- approvals --------------------------------------------------------------------------
    approvals: async (q) => {
      const u = currentUser();
      await run(() => {
        need(u, "approvals.view", "see the approvals inbox");
        return true;
      });
      const { rows, hidden } = await collectApprovals(u);
      const shown = q?.kind ? rows.filter((r) => r.kind === q.kind) : rows;
      return {
        rows: shown,
        counts: countApprovals(rows),
        hiddenKinds: APPROVAL_KIND_ORDER.filter((k) => hidden.includes(k)),
      } satisfies ApprovalInbox;
    },

    decideApprovals: (input) =>
      once("decideApprovals", input.idempotencyKey, async (): Promise<DecideApprovalResult> => {
        const u = currentUser();
        need(u, "approvals.view", "decide approvals");
        if (!input.approvalIds.length)
          throw new ApiError("invalid_argument", "Select at least one request");
        if (input.approvalIds.length > 50)
          throw new ApiError("invalid_argument", "At most 50 at a time");
        const ok: string[] = [];
        const failed: { id: string; message: string }[] = [];
        for (const id of input.approvalIds) {
          try {
            await decideOne(u, id, input.approve, input.note?.trim() || null, input.idempotencyKey);
            ok.push(id);
          } catch (e) {
            failed.push({ id, message: e instanceof Error ? e.message : String(e) });
          }
        }
        return { ok, failed };
      }),
  };

  return {
    methods,
    /** Test hook: the interim request store. */
    requests: () => requests as readonly InterimRequest[],
  };
}

export type FrontDeskModule = ReturnType<typeof frontDeskModule>;
