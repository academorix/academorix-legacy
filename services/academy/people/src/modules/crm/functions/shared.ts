import {
  ageOn,
  contactBlocker,
  dueForExpiry,
  followUpState,
  freePlaces,
  isEligible,
  LEAD_STAGE_LABELS,
  leadMoves,
  offerCountdown,
  offerState,
  planAutoOffers,
  waitlistOrder,
  waitlistPosition,
  windowRemaining,
  type Lead,
  type LeadStage,
  type OfferStatus,
  type TrialBookingStatus,
  type WaitlistEntry,
  type WaitlistPriority,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import type { AuditInput } from "../../../../../../lib/audit";
import type { AuthData } from "../../../../../../lib/auth-data";
import { can } from "../../../../../../lib/authz";
import { recordAudit, recordSystemAudit } from "../../people/functions/audit-publish";
import type { Actor } from "../../athletes/services/core";
import {
  EnrollmentRow,
  GuardianLinkRow,
  LeadActivityRow,
  LeadRow,
  OfferRow,
  RegistrationRow,
  TeamRefRow,
  TrialBookingRow,
  TrialSessionRow,
  WaitlistEntryRow,
  type LeadEntity,
  type OfferEntity,
  type RegistrationEntity,
  type TeamRef,
  type TrialBookingEntity,
  type TrialSessionEntity,
  type WaitlistEntryEntity,
} from "../../../database/entities/entities";
import { offerChanged, type OfferChangedV1 } from "../../../infra/topics";
import type {
  LeadViewWire,
  OfferViewWire,
  PlacementOptionWire,
  RegistrationViewWire,
  TrialBookingViewWire,
  TrialSessionViewWire,
  WaitlistEntryViewWire,
} from "../../people/functions/wire";

/*
 * Shared pieces of the enrollment / CRM pipeline: place counting (team capacity, open offers,
 * the registration window), the lead stage helpers, the offer lifecycle and the sweep, and the
 * read models. Side effects (events, audit) are collected in `Effects` and run after commit.
 */

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
export const childName = (c: { firstName: string; lastName: string }) =>
  `${c.firstName} ${c.lastName}`;

/** Side effects to run once the transaction has committed. */
export class Effects {
  private readonly list: (() => Promise<void>)[] = [];
  constructor(
    readonly tenantId: string,
    private readonly a: AuthData | null,
    private readonly systemName = "Enrollment sweep",
  ) {}
  audit(input: AuditInput): void {
    this.list.push(() =>
      this.a
        ? recordAudit(this.a, this.tenantId, input)
        : recordSystemAudit(this.tenantId, this.systemName, input),
    );
  }
  offer(o: OfferEntity, kind: OfferChangedV1["kind"], teamName: string): void {
    const msg: OfferChangedV1 = {
      version: 1,
      dedupeKey: `offer.${kind}:${o.id}:${o.expiresAt.toISOString()}`,
      tenantId: this.tenantId,
      offerId: o.id,
      kind,
      teamId: o.teamId,
      teamName,
      guardianUserId: o.guardianUserId,
      childFirstName: o.child.firstName,
      expiresAt: o.expiresAt.toISOString(),
      occurredAt: new Date().toISOString(),
    };
    this.list.push(async () => {
      await offerChanged.publish(msg);
    });
  }
  add(fn: () => Promise<void>): void {
    this.list.push(fn);
  }
  async run(): Promise<void> {
    for (const f of this.list) await f();
  }
}

// --- the sweep schedule ------------------------------------------------------------------------

/** Ask the scheduled sweep to visit this tenant at `at` (earliest wins). Global table. */
export async function markSweepDue(em: EntityManager, tenantId: string, at = new Date()) {
  await em.execute(
    `INSERT INTO sweep_schedule (tenant_id, due_at) VALUES (?, ?)
     ON CONFLICT (tenant_id) DO UPDATE SET due_at = LEAST(sweep_schedule.due_at, EXCLUDED.due_at)`,
    [fromPublicId("tenant", tenantId), at],
  );
}

// --- places --------------------------------------------------------------------------------------

export interface Places {
  capacity: number;
  enrolled: number;
  openOffers: number;
  windowRemaining: number | null;
  waiting: number;
  free: number;
}

export async function placesOf(
  em: EntityManager,
  team: TeamRef,
  now = new Date(),
): Promise<Places> {
  const enrolled = await em.count(
    EnrollmentRow,
    { teamId: team.id as never, endedOn: null },
    { filters: { scope: false } },
  );
  const openOffers = await em.count(
    OfferRow,
    { teamId: team.id as never, status: "sent", expiresAt: { $gt: now } },
    { filters: { scope: false } },
  );
  const waiting = await em.count(
    WaitlistEntryRow,
    { teamId: team.id as never, status: "waiting" },
    { filters: { scope: false } },
  );
  const w = team.registrationWindow;
  const p = {
    capacity: team.capacity,
    enrolled,
    openOffers,
    windowRemaining: windowRemaining(w ? { capacity: w.capacity, registered: w.registered } : null),
  };
  return { ...p, waiting, free: freePlaces(p) };
}

export const windowRef = (t: TeamRef) =>
  t.registrationWindow
    ? {
        id: t.registrationWindow.id,
        name: t.registrationWindow.name,
        remaining: windowRemaining({
          capacity: t.registrationWindow.capacity,
          registered: t.registrationWindow.registered,
        }),
      }
    : null;

export const planRef = (t: TeamRef | undefined, planId?: string | null) =>
  t?.plan && (!planId || t.plan.id === planId)
    ? { id: t.plan.id, name: t.plan.name, price: { ...t.plan.price } }
    : null;

export function ageFit(team: TeamRef, dob: string): { eligible: boolean; note: string | null } {
  const rule = team.ageRule;
  if (!rule) return { eligible: true, note: null };
  if (isEligible(dob, rule)) return { eligible: true, note: null };
  return {
    eligible: false,
    note: `Outside ${team.ageGroup} (born ${dob.slice(0, 4)}, cut-off ${rule.cutoff})`,
  };
}

export async function placementOption(
  em: EntityManager,
  team: TeamRef,
  dob: string,
): Promise<PlacementOptionWire> {
  const p = await placesOf(em, team);
  const fit = ageFit(team, dob);
  return {
    teamId: team.id,
    teamName: team.name,
    sportKey: team.sportKey,
    ageGroup: team.ageGroup,
    branchName: team.branchName,
    capacity: team.capacity,
    enrolled: p.enrolled,
    openOffers: p.openOffers,
    waiting: p.waiting,
    free: p.free,
    window: windowRef(team),
    eligible: fit.eligible,
    ageNote: fit.note,
    plan: planRef(team),
  };
}

export async function teamsByIds(em: EntityManager, ids: readonly string[]) {
  const uniq = [...new Set(ids)] as never[];
  const rows = uniq.length
    ? await em.find(TeamRefRow, { id: { $in: uniq } }, { filters: { scope: false } })
    : [];
  return new Map(rows.map((t) => [t.id as string, t]));
}

/** Siblings of enrolled athletes go first; a child who played before is "returning". */
export async function priorityFor(
  em: EntityManager,
  guardianUserId: string,
  athleteId: string | null,
): Promise<WaitlistPriority> {
  if (athleteId) {
    const any = await em.count(
      EnrollmentRow,
      { athleteId: athleteId as never },
      { filters: { scope: false } },
    );
    if (any) return "returning";
  }
  const kids = await em.find(GuardianLinkRow, { userId: guardianUserId as never });
  if (!kids.length) return "standard";
  const active = await em.count(
    EnrollmentRow,
    { athleteId: { $in: kids.map((k) => k.athleteId) as never[] }, endedOn: null },
    { filters: { scope: false } },
  );
  return active ? "sibling" : "standard";
}

// --- leads -------------------------------------------------------------------------------------

export function logActivity(
  em: EntityManager,
  tenantId: string,
  leadId: string,
  kind: string,
  body: string,
  by: Actor | null,
  purpose: string | null = null,
) {
  return em.create(LeadActivityRow, {
    id: newPublicId("leadActivity"),
    tenantId: tenantId as never,
    leadId: leadId as never,
    kind,
    body,
    at: new Date(),
    byUserId: (by?.userId ?? null) as never,
    byName: by?.name ?? null,
    purpose,
  });
}

export function setStage(
  em: EntityManager,
  l: LeadEntity,
  to: LeadStage,
  by: Actor | null,
  note?: string,
) {
  if (l.stage === to) return;
  const from = l.stage as LeadStage;
  l.stage = to;
  l.stageChangedAt = new Date();
  l.updatedAt = l.stageChangedAt;
  if (to !== "lost") l.lostReason = null;
  logActivity(
    em,
    l.tenantId,
    l.id,
    "stage",
    `${LEAD_STAGE_LABELS[from]} → ${LEAD_STAGE_LABELS[to]}${note ? ` · ${note}` : ""}`,
    by,
  );
}

const FORWARD = ["new", "contacted", "trial_booked", "trial_done", "offer", "won"];

/** Move a lead forward because something happened elsewhere (never backwards). */
export async function advanceLead(
  em: EntityManager,
  leadId: string | null,
  to: LeadStage,
  by: Actor | null,
  note: string,
) {
  if (!leadId) return;
  const l = await em.findOne(LeadRow, { id: leadId as never }, { filters: { scope: false } });
  if (!l || l.stage === "won" || l.stage === "lost") return;
  if (FORWARD.indexOf(to) > FORWARD.indexOf(l.stage)) setStage(em, l, to, by, note);
}

export function leadDomain(l: LeadEntity): Lead {
  return {
    id: l.id as never,
    stage: l.stage as LeadStage,
    source: l.source as Lead["source"],
    sourceDetail: l.sourceDetail ?? null,
    referredByUserId: (l.referredByUserId ?? null) as never,
    contact: { ...l.contact },
    child: l.child ? { ...l.child } : null,
    sportKey: (l.sportKey ?? null) as never,
    branchScopeId: (l.branchScopeId ?? null) as never,
    ownerUserId: (l.ownerUserId ?? null) as never,
    consent: { ...l.consent } as Lead["consent"],
    followUpOn: l.followUpOn ?? null,
    lostReason: (l.lostReason ?? null) as never,
    trialBookingId: (l.trialBookingId ?? null) as never,
    registrationId: (l.registrationId ?? null) as never,
    createdAt: l.createdAt.toISOString(),
    updatedAt: l.updatedAt.toISOString(),
    stageChangedAt: l.stageChangedAt.toISOString(),
  };
}

export function sessionView(
  s: TrialSessionEntity,
  booked: number,
  teamName: string | null,
  now = new Date(),
): TrialSessionViewWire {
  const blocker =
    s.status === "cancelled"
      ? "This trial session was cancelled"
      : s.startsAt.getTime() <= now.getTime()
        ? "This trial session has already started"
        : booked >= s.capacity
          ? "This trial session is full"
          : null;
  return {
    id: s.id,
    title: s.title,
    sportKey: s.sportKey,
    teamId: (s.teamId as string | null) ?? null,
    teamName,
    branchName: s.branchName,
    venue: s.venue,
    startsAt: s.startsAt.toISOString(),
    endsAt: s.endsAt.toISOString(),
    booked,
    capacity: s.capacity,
    blocker,
  };
}

export function bookingView(
  b: TrialBookingEntity,
  s: TrialSessionEntity | undefined,
  teamName: string | null,
): TrialBookingViewWire {
  return {
    id: b.id,
    eventId: b.eventId,
    leadId: (b.leadId as string | null) ?? null,
    registrationId: (b.registrationId as string | null) ?? null,
    childName: b.childName,
    status: b.status,
    outcome: b.outcome ?? null,
    note: b.note ?? null,
    bookedAt: b.bookedAt.toISOString(),
    bookedByUserId: (b.bookedByUserId as string | null) ?? null,
    session: {
      id: b.eventId,
      title: s?.title ?? "Trial session",
      startsAt: s ? s.startsAt.toISOString() : b.bookedAt.toISOString(),
      venue: s?.venue ?? "",
      teamName,
    },
  };
}

export async function leadViews(
  em: EntityManager,
  leads: readonly LeadEntity[],
  a: AuthData,
  now = new Date(),
): Promise<LeadViewWire[]> {
  if (!leads.length) return [];
  const bookingIds = leads.flatMap((l) => (l.trialBookingId ? [l.trialBookingId] : [])) as never[];
  const bookings = bookingIds.length
    ? await em.find(TrialBookingRow, { id: { $in: bookingIds } })
    : [];
  const sessionIds = [...new Set(bookings.map((b) => b.eventId))] as never[];
  const sessions = sessionIds.length
    ? await em.find(TrialSessionRow, { id: { $in: sessionIds } }, { filters: { scope: false } })
    : [];
  const teams = await teamsByIds(
    em,
    sessions.flatMap((s) => (s.teamId ? [s.teamId as string] : [])),
  );
  const last = await em.execute<{ lead_id: string; at: Date }[]>(
    `SELECT lead_id, max(at) AS at FROM lead_activities WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND lead_id = ANY (?::uuid[]) GROUP BY lead_id`,
    [`{${leads.map((l) => fromPublicId("lead", l.id)).join(",")}}`],
  );
  const lastBy = new Map(
    last.map((r) => [toPublicId("lead", r.lead_id) as string, new Date(r.at)]),
  );
  const bById = new Map(bookings.map((b) => [b.id as string, b]));
  const sById = new Map(sessions.map((s) => [s.id as string, s]));
  const today = now.toISOString().slice(0, 10);
  return leads.map((l) => {
    const d = leadDomain(l);
    const b = l.trialBookingId ? bById.get(l.trialBookingId) : undefined;
    const s = b ? sById.get(b.eventId) : undefined;
    const teamName = s?.teamId ? (teams.get(s.teamId)?.name ?? null) : null;
    return {
      ...d,
      child: d.child ? { ...d.child } : null,
      contact: { ...d.contact },
      consent: { ...d.consent },
      ownerName: l.ownerName ?? null,
      referredByName: l.referredByName ?? null,
      followUp: followUpState(d, today),
      trial: b ? bookingView(b, s, teamName) : null,
      lastActivityAt: iso(lastBy.get(l.id)),
      moves: leadMoves(d, { trial: (b?.status ?? null) as TrialBookingStatus | null }),
      marketingBlocker: contactBlocker(d, "marketing", "email"),
      can: {
        edit: can(a, "leads.manage", l.scopePath),
        message: can(a, "leads.message", l.scopePath),
      },
    };
  });
}

// --- offers + waitlist -----------------------------------------------------------------------

export function offerView(
  o: OfferEntity,
  team: TeamRef | undefined,
  a: AuthData,
  childIds: ReadonlySet<string>,
  now = new Date(),
): OfferViewWire {
  const state = offerState(
    { status: o.status as OfferStatus, expiresAt: o.expiresAt.toISOString() },
    now,
  );
  const staff = can(a, "waitlist.manage", o.scopePath);
  const family = o.guardianUserId === a.userID || (!!o.athleteId && childIds.has(o.athleteId));
  return {
    id: o.id,
    teamId: o.teamId,
    waitlistEntryId: (o.waitlistEntryId as string | null) ?? null,
    registrationId: (o.registrationId as string | null) ?? null,
    athleteId: (o.athleteId as string | null) ?? null,
    child: { ...o.child },
    guardianUserId: o.guardianUserId,
    origin: o.origin,
    planId: (o.planId as string | null) ?? null,
    status: o.status,
    sentAt: o.sentAt.toISOString(),
    expiresAt: o.expiresAt.toISOString(),
    decidedAt: iso(o.decidedAt),
    decidedByUserId: (o.decidedByUserId as string | null) ?? null,
    reason: o.reason ?? null,
    invoiceId: (o.invoiceId as string | null) ?? null,
    enrollmentId: (o.enrollmentId as string | null) ?? null,
    state,
    countdown: state === "sent" ? offerCountdown(o.expiresAt.toISOString(), now) : null,
    teamName: team?.name ?? "Unknown team",
    sportKey: team?.sportKey ?? "generic",
    guardianName: o.guardianName,
    childName: childName(o.child),
    // The first invoice comes from commerce (athlete-registered → invoice-issued-for-registration).
    payLink: o.payLink ? { ...o.payLink, amountDue: { ...o.payLink.amountDue } } : null,
    plan: planRef(team, o.planId as string | null),
    can: {
      withdraw: staff && state === "sent",
      extend: staff && state === "sent",
      respond: family && state === "sent",
      respondOnBehalf: staff && state === "sent",
    },
  };
}

const entryDomain = (e: WaitlistEntryEntity) =>
  ({
    id: e.id,
    priority: e.priority as WaitlistPriority,
    joinedAt: e.joinedAt.toISOString(),
    status: e.status as WaitlistEntry["status"],
  }) as Pick<WaitlistEntry, "id" | "priority" | "joinedAt" | "status">;

export function positionIn(queue: readonly WaitlistEntryEntity[], id: string): number | null {
  return waitlistPosition(queue.map(entryDomain), id);
}

export function entryView(
  e: WaitlistEntryEntity,
  queue: readonly WaitlistEntryEntity[],
  offer: OfferViewWire | null,
  now = new Date(),
): WaitlistEntryViewWire {
  return {
    id: e.id,
    teamId: e.teamId,
    windowId: e.windowId ?? null,
    registrationId: (e.registrationId as string | null) ?? null,
    athleteId: (e.athleteId as string | null) ?? null,
    child: { ...e.child },
    guardianUserId: e.guardianUserId,
    priority: e.priority,
    status: e.status,
    joinedAt: e.joinedAt.toISOString(),
    offerId: (e.offerId as string | null) ?? null,
    note: e.note ?? null,
    position: positionIn(queue, e.id),
    guardianName: e.guardianName,
    age: ageOn(e.child.dateOfBirth, now),
    offer,
  };
}

export const orderQueue = (queue: readonly WaitlistEntryEntity[]) => {
  const byId = new Map(queue.map((e) => [e.id as string, e]));
  return waitlistOrder(queue.map(entryDomain)).map((d) => byId.get(d.id)!);
};

export async function registrationViews(
  em: EntityManager,
  regs: readonly RegistrationEntity[],
  a: AuthData,
  now = new Date(),
): Promise<RegistrationViewWire[]> {
  const teams = await teamsByIds(
    em,
    regs.flatMap((r) => [r.preferredTeamId, r.result?.teamId].filter((x): x is string => !!x)),
  );
  const entryIds = regs.flatMap((r) =>
    r.result?.waitlistEntryId ? [r.result.waitlistEntryId] : [],
  );
  const entries = entryIds.length
    ? await em.find(
        WaitlistEntryRow,
        { id: { $in: entryIds as never[] } },
        { filters: { scope: false } },
      )
    : [];
  const queues = new Map<string, WaitlistEntryEntity[]>();
  for (const teamId of new Set(entries.map((e) => e.teamId as string)))
    queues.set(
      teamId,
      await em.find(WaitlistEntryRow, { teamId: teamId as never }, { filters: { scope: false } }),
    );
  return regs.map((r) => {
    const open = r.status === "submitted" || r.status === "in_review" || r.status === "waitlisted";
    const entry = r.result?.waitlistEntryId
      ? entries.find((e) => e.id === r.result!.waitlistEntryId)
      : undefined;
    return {
      id: r.id,
      channel: r.channel,
      status: r.status,
      submittedAt: r.submittedAt.toISOString(),
      // The note the guardian typed on the form is special category: it goes back to that
      // guardian, and to staff only with the restricted `medical.profile.read` (never through
      // `registrations.review` or `leads.manage`, which the desk and branch managers hold).
      child: {
        ...r.child,
        medicalNotes:
          r.guardian.userId === a.userID || can(a, "medical.profile.read", r.scopePath)
            ? (r.child.medicalNotes ?? null)
            : null,
      },
      athleteId: (r.athleteId as string | null) ?? null,
      guardian: { ...r.guardian },
      sportKey: r.sportKey,
      preferredTeamId: (r.preferredTeamId as string | null) ?? null,
      windowId: r.windowId ?? null,
      marketingConsent: r.marketingConsent,
      message: r.message ?? null,
      leadId: (r.leadId as string | null) ?? null,
      decidedAt: iso(r.decidedAt),
      decidedByUserId: (r.decidedByUserId as string | null) ?? null,
      declineReason: r.declineReason ?? null,
      result: r.result ? { ...r.result } : null,
      age: ageOn(r.child.dateOfBirth, now),
      preferredTeamName: r.preferredTeamId ? (teams.get(r.preferredTeamId)?.name ?? null) : null,
      resultTeamName: r.result?.teamId ? (teams.get(r.result.teamId)?.name ?? null) : null,
      waitlistPosition: entry ? positionIn(queues.get(entry.teamId) ?? [], entry.id) : null,
      can: {
        review: open && can(a, "registrations.review", r.scopePath),
        withdraw: open && r.guardian.userId === a.userID,
      },
      form:
        r.formKey && r.formVersion
          ? { key: r.formKey, version: r.formVersion, answers: r.formAnswers ?? {} }
          : null,
    };
  });
}

// --- the offer lifecycle -----------------------------------------------------------------------

export function createOffer(
  em: EntityManager,
  fx: Effects,
  e: WaitlistEntryEntity,
  team: TeamRef,
  origin: "auto" | "manual",
  expiresAt: Date,
  by: Actor | null,
  planId?: string | null,
): OfferEntity {
  const plan = planRef(team, planId ?? null);
  const now = new Date();
  const o = em.create(OfferRow, {
    id: newPublicId("offer"),
    tenantId: e.tenantId,
    scopeId: team.scopeId as never,
    scopePath: team.scopePath,
    teamId: team.id as never,
    waitlistEntryId: e.id as never,
    registrationId: e.registrationId ?? null,
    athleteId: e.athleteId ?? null,
    child: { ...e.child },
    guardianUserId: e.guardianUserId,
    guardianName: e.guardianName,
    origin,
    planId: ((planId ?? plan?.id) || null) as never,
    status: "sent",
    sentAt: now,
    expiresAt,
    decidedAt: null,
    decidedByUserId: null,
    reason: null,
    invoiceId: null,
    enrollmentId: null,
    payLink: null,
  });
  e.status = "offered";
  e.offerId = o.id as never;
  e.updatedAt = now;
  fx.offer(o, "sent", team.name);
  fx.audit({
    action: "offer.sent",
    scopePath: team.scopePath,
    target: {
      type: "offer",
      id: o.id,
      label: `${childName(o.child)} · ${team.name}`,
      athleteId: o.athleteId ?? null,
    },
    changes: [
      { field: "teamId", after: o.teamId, class: "public" },
      { field: "origin", after: origin, class: "public" },
      { field: "expiresAt", after: expiresAt.toISOString(), class: "public" },
    ],
  });
  return o;
}

/** Close an offer and move its waitlist entry on. */
export async function closeOffer(
  em: EntityManager,
  o: OfferEntity,
  status: OfferStatus,
  by: Actor | null,
  reason: string | null,
  at = new Date(),
) {
  o.status = status;
  o.decidedAt = at;
  o.decidedByUserId = (by?.userId ?? null) as never;
  o.reason = reason;
  const e = o.waitlistEntryId
    ? await em.findOne(
        WaitlistEntryRow,
        { id: o.waitlistEntryId as never },
        { filters: { scope: false } },
      )
    : null;
  if (e && e.status === "offered") {
    e.status =
      status === "accepted"
        ? "placed"
        : status === "declined"
          ? "declined"
          : status === "withdrawn"
            ? "waiting"
            : "lapsed";
    if (status === "withdrawn") e.offerId = null;
    e.updatedAt = at;
  }
}

/**
 * Expire what's due, then offer every free place to the next in line (per team, or one team).
 * `autoOffer: false` only expires (before a manual offer, an answer or a review, so the sweep
 * doesn't take the place the caller is about to act on). Returns the offers it touched.
 */
export async function sweepOffers(
  em: EntityManager,
  fx: Effects,
  tenantId: string,
  teamId?: string,
  now = new Date(),
  opts: { autoOffer?: boolean } = {},
): Promise<{ offered: OfferEntity[]; expired: OfferEntity[] }> {
  const sent = await em.find(
    OfferRow,
    { status: "sent", ...(teamId ? { teamId: teamId as never } : {}) },
    { filters: { scope: false } },
  );
  const due = dueForExpiry(
    sent.map((o) => ({ o, status: o.status as OfferStatus, expiresAt: o.expiresAt.toISOString() })),
    now,
  ).map((x) => x.o);
  const teams = await teamsByIds(
    em,
    due.map((o) => o.teamId as string),
  );
  for (const o of due) {
    await closeOffer(em, o, "expired", null, "No answer before the deadline", o.expiresAt);
    fx.offer(o, "expired", teams.get(o.teamId)?.name ?? "");
    fx.audit({
      action: "offer.decided",
      scopePath: o.scopePath,
      target: {
        type: "offer",
        id: o.id,
        label: childName(o.child),
        athleteId: o.athleteId ?? null,
      },
      changes: [{ field: "status", before: "sent", after: "expired", class: "public" }],
      reason: "No answer before the deadline",
    });
  }
  await em.flush();
  if (opts.autoOffer === false) return { offered: [], expired: due };
  const waiting = await em.find(
    WaitlistEntryRow,
    { status: "waiting", ...(teamId ? { teamId: teamId as never } : {}) },
    { filters: { scope: false } },
  );
  const offered: OfferEntity[] = [];
  const teamIds = [...new Set(waiting.map((e) => e.teamId as string))];
  const allTeams = await teamsByIds(em, teamIds);
  for (const id of teamIds) {
    const team = allTeams.get(id);
    if (!team || team.status !== "active" || ["closed", "archived"].includes(team.seasonStatus))
      continue;
    const queue = await em.find(
      WaitlistEntryRow,
      { teamId: id as never },
      { filters: { scope: false } },
    );
    const p = await placesOf(em, team, now);
    const plan = planAutoOffers(
      queue.map((e) => ({ ...entryDomain(e), teamId: e.teamId }) as unknown as WaitlistEntry),
      p,
      now,
    );
    for (const x of plan) {
      const e = queue.find((q) => q.id === x.entryId)!;
      offered.push(createOffer(em, fx, e, team, "auto", new Date(x.expiresAt), null));
      await advanceFromEntry(em, e, team);
      await markSweepDue(em, tenantId, new Date(x.expiresAt));
    }
  }
  await em.flush();
  return { offered, expired: due };
}

async function advanceFromEntry(em: EntityManager, e: WaitlistEntryEntity, team: TeamRef) {
  if (!e.registrationId) return;
  const r = await em.findOne(
    RegistrationRow,
    { id: e.registrationId as never },
    { filters: { scope: false } },
  );
  await advanceLead(em, r?.leadId ?? null, "offer", null, `Place offered on ${team.name}`);
}

export { advanceFromEntry };
