/**
 * The fixture adapter's M4 Enrollment & CRM module: leads (kanban pipeline, activities,
 * follow-ups, consent-aware messaging, source attribution), trial bookings, registration
 * requests and their review, per-team waitlists with auto-offers, and offers with an
 * acceptance deadline. It enforces what the Encore `academy/enrollment` sub-domain will:
 *
 * - staff permissions from `@academorix/iam` (`leads.manage`, `leads.message`,
 *   `registrations.review`, `waitlist.manage`); families see only their own requests;
 * - accepting a registration reuses `createAthlete` (eligibility, guardians, first membership
 *   and first invoice); an accepted offer places the child the same way (athletes module's
 *   placement helpers) and its first invoice is the payment link;
 * - a place held by an open offer is never offered twice; the sweep (`runWaitlist`, and on
 *   every read) expires offers past their deadline and offers freed places to the next in line;
 * - every write is idempotent and audited.
 *
 * Ids are stable: `led_001…`, `rgn_001…`, `wle_001…`, `ofr_001…`, `tbk_001…`, `evt_trial_*`.
 */
import { isTeamScopedConsoleRole, roleCan } from "@academorix/iam";
import {
  ageOn,
  checkJoinWaitlist,
  checkLeadMove,
  checkOfferResponse,
  checkRegistrationDecision,
  checkTrialBooking,
  checkTrialOutcome,
  contactBlocker,
  dueForExpiry,
  followUpState,
  freePlaces,
  isEligible,
  isOpenOffer,
  leadMoves,
  LEAD_STAGE_LABELS,
  LOST_REASONS,
  offerCountdown,
  offerState,
  planAutoOffers,
  registrationState,
  registrationStatusAfter,
  sourceAttribution,
  sport,
  toIsoDate,
  TRIAL_SESSION_CAPACITY,
  validateLeadDraft,
  validateOfferDeadline,
  validateRegistrationRequest,
  waitlistOrder,
  waitlistPosition,
  windowRemaining,
  DEFAULT_OFFER_TTL_HOURS,
  type Athlete,
  type Id,
  type Lead,
  type LeadActivity,
  type LeadActivityKind,
  type LeadId,
  type LeadStage,
  type MembershipPlan,
  type Offer,
  type OfferId,
  type Registration,
  type RegistrationChannel,
  type RegistrationId,
  type RegistrationRequestDraft,
  type RegistrationWindow,
  type ScheduledEvent,
  type Team,
  type TrialBooking,
  type TrialBookingId,
  type User,
  type WaitlistEntry,
  type WaitlistEntryId,
  type WaitlistPriority,
} from "@academorix/domain";

import type { AcademorixClient } from "../client";
import type {
  EnrollmentApi,
  FamilyEnrollment,
  LeadActivityView,
  LeadDetail,
  LeadView,
  OfferView,
  PlacementOption,
  RegistrationView,
  TrialBookingView,
  TrialSessionView,
  WaitlistEntryView,
  WaitlistTeamView,
} from "../enrollment";
import { ApiError } from "../errors";
import type { athleteModule } from "./athletes";
import type { RecordAudit } from "./audit";
import type { World } from "./world";

type Placement = ReturnType<typeof athleteModule>["placement"];

export interface EnrollmentModuleContext {
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
  recordAudit?: RecordAudit;
  teamOr404: (id: string) => Team;
  branchName: (scopeId: string) => string;
  userName: (id: string) => string;
  rosterIds: (teamId: string) => string[];
  childIds: (u: User) => Set<string>;
  placement: Placement;
  /** Late-bound `client.createAthlete` — accepting a registration goes through it. */
  createAthlete: AcademorixClient["createAthlete"];
}

type EnrollmentMethods = { [K in keyof EnrollmentApi]: AcademorixClient[K] };

const HOUR = 3_600_000;
const DAY = 86_400_000;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** A trial session this module seeded until Teams → Trials (M3) schedules real ones. */
type TrialSession = Pick<
  ScheduledEvent,
  | "id"
  | "kind"
  | "status"
  | "teamId"
  | "branchScopeId"
  | "sportKey"
  | "title"
  | "startsAt"
  | "endsAt"
  | "venue"
> & { capacity: number };

export function enrollmentModule(ctx: EnrollmentModuleContext) {
  const { world, now, currentUser, run, idempotent } = ctx;
  const nowIso = () => now().toISOString();
  const today = () => toIsoDate(now());
  const bad = (why: string) => new ApiError("failed_precondition", why);
  const invalid = (why: string, details: readonly { field: string; message: string }[] = []) =>
    new ApiError("invalid_argument", why, details);
  const notFound = (what: string) => new ApiError("not_found", `${what} not found`);
  let seeding = true; // the seed is history, not audited writes
  const audit = (input: Parameters<RecordAudit>[0]) => {
    if (!seeding) void ctx.recordAudit?.(input);
  };

  // --- the store --------------------------------------------------------------------------
  const leads: Lead[] = [];
  const activities: LeadActivity[] = [];
  const bookings: TrialBooking[] = [];
  const sessions: TrialSession[] = [];
  const registrations: Registration[] = [];
  const entries: WaitlistEntry[] = [];
  const offers: Offer[] = [];
  const seq = { led: 0, lac: 0, rgn: 0, wle: 0, ofr: 0, tbk: 0 };
  const nextId = <P extends keyof typeof seq>(p: P) =>
    `${p}_${String(++seq[p]).padStart(3, "0")}` as const;

  // --- who ----------------------------------------------------------------------------------
  const roleOf = (u: User) => world.consoleRoles.get(u.id) ?? null;
  const can = (u: User, p: Parameters<typeof roleCan>[1]) => roleCan(roleOf(u), p);
  // The coach console is team-scoped and never reaches the CRM (leads, registrations, offers).
  const isStaff = (u: User) =>
    roleCan(roleOf(u), "console.access") && !isTeamScopedConsoleRole(roleOf(u));
  const isFamily = (u: User) => (world.personas.get(u.id) ?? []).includes("family");
  function requireStaff(u: User) {
    if (!isStaff(u)) throw new ApiError("permission_denied", "Academy staff only");
  }
  function need(u: User, p: Parameters<typeof roleCan>[1], what: string) {
    requireStaff(u);
    if (!can(u, p)) throw new ApiError("permission_denied", `Your role can't ${what}`);
  }
  const tryUser = (): User | null => {
    try {
      return currentUser();
    } catch {
      return null;
    }
  };

  // --- async idempotency (placements call createAthlete, which is itself async) -------------
  const replays = new Map<string, unknown>();
  async function once<T>(method: string, key: string, fn: () => Promise<T>): Promise<T> {
    if (!key) throw invalid("Idempotency-Key is required");
    const k = `${tryUser()?.id ?? "public"}:${method}:${key}`;
    if (replays.has(k)) {
      await run(() => null);
      return clone(replays.get(k) as T);
    }
    const result = await fn();
    replays.set(k, clone(result));
    return clone(result);
  }

  // --- lookups --------------------------------------------------------------------------------
  const leadOr404 = (id: string) =>
    leads.find((l) => l.id === id) ??
    (() => {
      throw notFound("Lead");
    })();
  const registrationOr404 = (id: string) =>
    registrations.find((r) => r.id === id) ??
    (() => {
      throw notFound("Registration");
    })();
  const entryOr404 = (id: string) =>
    entries.find((e) => e.id === id) ??
    (() => {
      throw notFound("Waitlist entry");
    })();
  const offerOr404 = (id: string) =>
    offers.find((o) => o.id === id) ??
    (() => {
      throw notFound("Offer");
    })();
  const userOr404 = (id: string) =>
    world.users.find((u) => u.id === id) ??
    (() => {
      throw notFound("User");
    })();
  const nameOf = (id: string | null) => (id ? ctx.userName(id) : null);
  const childName = (c: { firstName: string; lastName: string }) => `${c.firstName} ${c.lastName}`;
  const activeSeasonIds = () =>
    new Set(
      world.seasons
        .filter((s) => s.status === "active" || s.status === "upcoming")
        .map((s) => s.id as string),
    );
  const openTeams = () =>
    world.teams.filter((t) => t.status === "active" && activeSeasonIds().has(t.seasonId));

  /** The most specific registration window for a team that is open now. */
  function windowFor(team: Team): RegistrationWindow | null {
    const t = now();
    const open = world.windows.filter(
      (w) => w.seasonId === team.seasonId && registrationState(w, t) === "open",
    );
    return (
      open.find((w) => w.scope.kind === "team" && w.scope.teamId === team.id) ??
      open.find((w) => w.scope.kind === "programme" && w.scope.sportKey === team.sportKey) ??
      open.find((w) => w.scope.kind === "season") ??
      null
    );
  }
  function planFor(team: Team, planId?: string | null): MembershipPlan | null {
    if (planId) {
      const p = world.plans.find((x) => x.id === planId);
      if (!p) throw notFound("Membership plan");
      return p;
    }
    return (
      world.plans.find((p) => p.teamId === team.id) ??
      world.plans.find(
        (p) =>
          p.teamId === null &&
          p.name.toLowerCase().startsWith(sport(team.sportKey).name.toLowerCase()),
      ) ??
      null
    );
  }
  const openOffersOf = (teamId: string) =>
    offers.filter((o) => o.teamId === teamId && isOpenOffer(o, now()));
  function places(team: Team) {
    return {
      capacity: team.capacity,
      enrolled: ctx.rosterIds(team.id).length,
      openOffers: openOffersOf(team.id).length,
      windowRemaining: windowRemaining(windowFor(team)),
    };
  }
  const queueOf = (teamId: string) => entries.filter((e) => e.teamId === teamId);
  function ageFit(team: Team, dob: string): { eligible: boolean; note: string | null } {
    const rule = world.ageRules.find(
      (r) => r.seasonId === team.seasonId && r.ageGroup === team.ageGroup,
    );
    if (!rule) return { eligible: true, note: null };
    if (isEligible(dob, rule)) return { eligible: true, note: null };
    return {
      eligible: false,
      note: `Outside ${team.ageGroup} (born ${dob.slice(0, 4)}, cut-off ${rule.cutoff})`,
    };
  }
  const isGuardianOf = (u: User, athleteId: string | null) =>
    !!athleteId && ctx.childIds(u).has(athleteId);
  /** Siblings of enrolled athletes go first; a child who played last season is "returning". */
  function priorityFor(guardianUserId: string, athleteId: string | null): WaitlistPriority {
    if (athleteId && world.enrollments.some((e) => e.athleteId === athleteId)) return "returning";
    const kids = world.guardians
      .filter((g) => g.userId === guardianUserId)
      .map((g) => g.athleteId as string);
    return kids.some((k) => world.enrollments.some((e) => e.athleteId === k && e.endedOn === null))
      ? "sibling"
      : "standard";
  }

  // --- views -----------------------------------------------------------------------------------
  function sessionView(s: TrialSession): TrialSessionView {
    const booked = bookings.filter((b) => b.eventId === s.id && b.status !== "cancelled").length;
    const team = s.teamId ? world.teams.find((t) => t.id === s.teamId) : undefined;
    return {
      id: s.id,
      title: s.title,
      sportKey: s.sportKey,
      teamId: team?.id ?? null,
      teamName: team?.name ?? null,
      branchName: ctx.branchName(s.branchScopeId),
      venue: s.venue,
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      booked,
      capacity: s.capacity,
      blocker: checkTrialBooking(s, booked, now(), s.capacity),
    };
  }
  /** World trial events (Teams → Trials, M3) plus the sessions seeded here. */
  function allSessions(): TrialSession[] {
    const fromWorld = world.events
      .filter((e) => e.kind === "trial")
      .map((e) => ({ ...e, capacity: TRIAL_SESSION_CAPACITY }));
    return [...fromWorld, ...sessions];
  }
  const sessionOr404 = (id: string) =>
    allSessions().find((s) => s.id === id) ??
    (() => {
      throw notFound("Trial session");
    })();
  function bookingView(b: TrialBooking): TrialBookingView {
    const s = sessionView(sessionOr404(b.eventId));
    return {
      ...b,
      session: {
        id: s.id,
        title: s.title,
        startsAt: s.startsAt,
        venue: s.venue,
        teamName: s.teamName,
      },
    };
  }
  function leadView(l: Lead, u: User): LeadView {
    const booking = l.trialBookingId
      ? (bookings.find((b) => b.id === l.trialBookingId) ?? null)
      : null;
    const last = activities
      .filter((a) => a.leadId === l.id)
      .sort((a, b) => b.at.localeCompare(a.at))[0];
    return {
      ...l,
      ownerName: nameOf(l.ownerUserId),
      referredByName: nameOf(l.referredByUserId),
      followUp: followUpState(l, today()),
      trial: booking ? bookingView(booking) : null,
      lastActivityAt: last?.at ?? null,
      moves: leadMoves(l, { trial: booking?.status ?? null }),
      marketingBlocker: contactBlocker(l, "marketing", "email"),
      can: { edit: can(u, "leads.manage"), message: can(u, "leads.message") },
    };
  }
  function offerView(o: Offer, u: User): OfferView {
    const team = ctx.teamOr404(o.teamId);
    const state = offerState(o, now());
    const inv = o.invoiceId ? world.invoices.find((i) => i.id === o.invoiceId) : undefined;
    const plan = o.planId ? world.plans.find((p) => p.id === o.planId) : undefined;
    const staff = can(u, "waitlist.manage");
    const family = o.guardianUserId === u.id || isGuardianOf(u, o.athleteId);
    return {
      ...o,
      state,
      countdown: state === "sent" ? offerCountdown(o.expiresAt, now()) : null,
      teamName: team.name,
      sportKey: team.sportKey,
      guardianName: ctx.userName(o.guardianUserId),
      childName: childName(o.child),
      payLink: inv
        ? {
            invoiceId: inv.id,
            number: inv.number,
            amountDue: inv.amountDue,
            status: inv.status,
            path: `/pay/${inv.id}`,
          }
        : null,
      plan: plan ? { id: plan.id, name: plan.name, price: plan.price } : null,
      can: {
        withdraw: staff && state === "sent",
        extend: staff && state === "sent",
        respond: family && state === "sent",
        respondOnBehalf: staff && state === "sent",
      },
    };
  }
  function entryView(e: WaitlistEntry, u: User): WaitlistEntryView {
    const o = e.offerId ? offers.find((x) => x.id === e.offerId) : undefined;
    return {
      ...e,
      position: waitlistPosition(queueOf(e.teamId), e.id),
      guardianName: ctx.userName(e.guardianUserId),
      age: ageOn(e.child.dateOfBirth, now()),
      offer: o ? offerView(o, u) : null,
    };
  }
  function registrationView(r: Registration, u: User): RegistrationView {
    const preferred = r.preferredTeamId
      ? world.teams.find((t) => t.id === r.preferredTeamId)
      : undefined;
    const resultTeam = r.result?.teamId
      ? world.teams.find((t) => t.id === r.result!.teamId)
      : undefined;
    const entry = r.result?.waitlistEntryId
      ? entries.find((e) => e.id === r.result!.waitlistEntryId)
      : undefined;
    const open = r.status === "submitted" || r.status === "in_review" || r.status === "waitlisted";
    return {
      ...r,
      age: ageOn(r.child.dateOfBirth, now()),
      preferredTeamName: preferred?.name ?? null,
      resultTeamName: resultTeam?.name ?? null,
      waitlistPosition: entry ? waitlistPosition(queueOf(entry.teamId), entry.id) : null,
      can: {
        review: open && can(u, "registrations.review"),
        withdraw: open && r.guardian.userId === u.id,
      },
    };
  }
  function placementOption(team: Team, dob: string): PlacementOption {
    const p = places(team);
    const w = windowFor(team);
    const fit = ageFit(team, dob);
    const plan = planFor(team);
    return {
      teamId: team.id,
      teamName: team.name,
      sportKey: team.sportKey,
      ageGroup: team.ageGroup,
      branchName: ctx.branchName(team.branchScopeId),
      capacity: team.capacity,
      enrolled: p.enrolled,
      openOffers: p.openOffers,
      waiting: waitlistOrder(queueOf(team.id)).length,
      free: freePlaces(p),
      window: w ? { id: w.id, name: w.name, remaining: windowRemaining(w) } : null,
      eligible: fit.eligible,
      ageNote: fit.note,
      plan: plan ? { id: plan.id, name: plan.name, price: plan.price } : null,
    };
  }

  // --- lead helpers --------------------------------------------------------------------------
  function logActivity(
    leadId: LeadId,
    kind: LeadActivityKind,
    body: string,
    by: string | null,
    extra: Partial<LeadActivity> = {},
    at = nowIso(),
  ) {
    const a: LeadActivity = {
      id: nextId("lac"),
      leadId,
      kind,
      body,
      at,
      byUserId: by as Id<"user"> | null,
      ...extra,
    };
    activities.push(a);
    return a;
  }
  function setStage(l: Lead, to: LeadStage, by: string | null, note?: string) {
    if (l.stage === to) return;
    const from = l.stage;
    l.stage = to;
    l.stageChangedAt = nowIso();
    l.updatedAt = l.stageChangedAt;
    if (to !== "lost") l.lostReason = null;
    logActivity(
      l.id,
      "stage",
      `${LEAD_STAGE_LABELS[from]} → ${LEAD_STAGE_LABELS[to]}${note ? ` · ${note}` : ""}`,
      by,
    );
  }
  /** Move a lead forward because something happened elsewhere (never backwards). */
  function advanceLead(leadId: LeadId | null, to: LeadStage, by: string | null, note: string) {
    const l = leadId ? leads.find((x) => x.id === leadId) : undefined;
    if (!l || l.stage === "won" || l.stage === "lost") return;
    const order = ["new", "contacted", "trial_booked", "trial_done", "offer", "won"];
    if (order.indexOf(to) > order.indexOf(l.stage)) setStage(l, to, by, note);
  }

  // --- offers + the sweep ------------------------------------------------------------------------
  function createOffer(
    e: WaitlistEntry,
    origin: Offer["origin"],
    expiresAt: string,
    by: string | null,
    planId?: string | null,
  ) {
    const team = ctx.teamOr404(e.teamId);
    const plan = planFor(team, planId ?? null);
    const o: Offer = {
      id: nextId("ofr") as OfferId,
      teamId: e.teamId,
      waitlistEntryId: e.id,
      registrationId: e.registrationId,
      athleteId: e.athleteId,
      child: { ...e.child },
      guardianUserId: e.guardianUserId,
      origin,
      planId: plan?.id ?? null,
      status: "sent",
      sentAt: nowIso(),
      expiresAt,
      decidedAt: null,
      decidedByUserId: null,
      reason: null,
      invoiceId: null,
      enrollmentId: null,
    };
    offers.push(o);
    e.status = "offered";
    e.offerId = o.id;
    const reg = e.registrationId ? registrations.find((r) => r.id === e.registrationId) : undefined;
    advanceLead(reg?.leadId ?? null, "offer", by, `Place offered on ${team.name}`);
    audit({
      action: "offer.sent",
      target: {
        type: "offer",
        id: o.id,
        label: `${childName(o.child)} · ${team.name}`,
        athleteId: o.athleteId,
      },
      after: { teamId: o.teamId, origin, expiresAt, planId: o.planId },
      scopePath: team.scopePath,
    });
    return o;
  }
  function closeOffer(
    o: Offer,
    status: Offer["status"],
    by: string | null,
    reason: string | null,
    at = nowIso(),
  ) {
    o.status = status;
    o.decidedAt = at;
    o.decidedByUserId = by as Id<"user"> | null;
    o.reason = reason;
    const e = o.waitlistEntryId ? entries.find((x) => x.id === o.waitlistEntryId) : undefined;
    if (e && e.status === "offered")
      e.status =
        status === "accepted"
          ? "placed"
          : status === "declined"
            ? "declined"
            : status === "withdrawn"
              ? "waiting"
              : "lapsed";
    if (e && status === "withdrawn") e.offerId = null;
  }
  /** Expire what's due, then offer every freed place to the next in line. */
  function sweep(teamId?: string): { offered: Offer[]; expired: Offer[] } {
    const expired = dueForExpiry(offers, now()).filter((o) => !teamId || o.teamId === teamId);
    for (const o of expired)
      closeOffer(o, "expired", null, "No answer before the deadline", o.expiresAt);
    const offered: Offer[] = [];
    for (const team of openTeams()) {
      if (teamId && team.id !== teamId) continue;
      const queue = queueOf(team.id);
      if (!queue.some((e) => e.status === "waiting")) continue;
      for (const p of planAutoOffers(queue, places(team), now()))
        offered.push(createOffer(entryOr404(p.entryId), "auto", p.expiresAt, null));
    }
    return { offered, expired };
  }

  /**
   * Place a child from an accepted offer: the athlete (new children get one, with the
   * guardian linked as primary), the enrollment, the first membership and invoice. Rolls
   * back a new athlete if the enrollment is refused.
   */
  function placeFromOffer(o: Offer, by: User) {
    const team = ctx.teamOr404(o.teamId);
    const guardian = userOr404(o.guardianUserId);
    let athlete: Athlete;
    let created = false;
    if (o.athleteId) {
      athlete =
        world.athletes.find((a) => a.id === o.athleteId) ??
        (() => {
          throw notFound("Athlete");
        })();
    } else {
      const reg = o.registrationId
        ? registrations.find((r) => r.id === o.registrationId)
        : undefined;
      athlete = ctx.placement.newAthlete({
        ...o.child,
        gender: o.child.gender ?? reg?.child.gender ?? "male",
        medicalNotes: reg?.child.medicalNotes ?? null,
      });
      created = true;
      const link = ctx.placement.addLink(
        athlete.id,
        guardian,
        { relationship: "guardian", isPrimary: true },
        by,
      );
      ctx.placement.writeLinks(athlete.id, [link]);
    }
    try {
      const enrollment = ctx.placement.enroll(by, athlete, team.id, {});
      const plan = o.planId ? world.plans.find((p) => p.id === o.planId) : planFor(team);
      const billed = plan ? ctx.placement.createMembership(athlete, plan.id, guardian, team) : null;
      const w = windowFor(team);
      if (w) w.registered += 1;
      return { athlete, enrollment, invoice: billed?.invoice ?? null, created };
    } catch (e) {
      if (created) {
        world.athletes = world.athletes.filter((a) => a.id !== athlete.id);
        world.guardians = world.guardians.filter((g) => g.athleteId !== athlete.id);
      }
      throw e;
    }
  }

  // --- seed ---------------------------------------------------------------------------------------
  if (world.demo)
    (function seed() {
      const t0 = now().getTime();
      const at = (h: number) => new Date(t0 + h * HOUR).toISOString();
      const dayAt = (d: number, hourUtc: number) => {
        const x = new Date(t0 + d * DAY);
        x.setUTCHours(hourUtc, 0, 0, 0);
        return x.toISOString();
      };
      const has = (id: string) => world.teams.some((t) => t.id === id);
      const users = new Set(world.users.map((u) => u.id as string));
      const u = (id: string) => (users.has(id) ? (id as Id<"user">) : null);
      const staffId = u("usr_hessa") ?? u("usr_reem");
      const downtown = world.branches[0]?.scopeId;
      if (!downtown) return;
      const marina = world.branches.find((b) => b.scopeId === "scp_marina")?.scopeId ?? downtown;

      // Trial sessions (until Teams → Trials schedules real ones).
      const session = (
        id: string,
        title: string,
        teamId: string,
        branch: Id<"scope">,
        d: number,
        venue: string,
      ) => {
        if (!has(teamId)) return;
        const team = ctx.teamOr404(teamId);
        sessions.push({
          id: id as Id<"event">,
          kind: "trial",
          status: "scheduled",
          teamId: team.id,
          branchScopeId: branch,
          sportKey: team.sportKey,
          title,
          startsAt: dayAt(d, 13),
          endsAt: dayAt(d, 14),
          venue,
          capacity: TRIAL_SESSION_CAPACITY,
        });
      };
      session("evt_trial_fb_past", "Football trial · U10", "tea_u10", downtown, -4, "Pitch 2");
      session("evt_trial_fb_1", "Football trial · U8–U10", "tea_u10", downtown, 3, "Pitch 2");
      session("evt_trial_fb_2", "Football trial · U12 Girls", "tea_u12g", downtown, 6, "Pitch 1");
      session(
        "evt_trial_swim",
        "Swim squad assessment",
        "tea_swim",
        marina,
        5,
        "Main pool · lanes 1–3",
      );

      const consent = (
        marketing: boolean,
        h: number | null,
        via: Lead["consent"]["via"] = "web_form",
      ) => ({
        marketing,
        recordedAt: h === null ? null : at(h),
        via: h === null ? null : via,
      });
      const lead = (
        l: Partial<Lead> & Pick<Lead, "stage" | "source" | "contact">,
        createdH: number,
        firstNote: string,
      ): Lead => {
        const x: Lead = {
          id: nextId("led") as LeadId,
          sourceDetail: null,
          referredByUserId: null,
          child: null,
          sportKey: null,
          branchScopeId: downtown,
          ownerUserId: staffId,
          consent: consent(false, null),
          followUpOn: null,
          lostReason: null,
          trialBookingId: null,
          registrationId: null,
          createdAt: at(createdH),
          updatedAt: at(createdH),
          stageChangedAt: at(Math.min(0, createdH + 24)),
          ...l,
        };
        leads.push(x);
        logActivity(x.id, "system", firstNote, null, {}, at(createdH));
        return x;
      };
      const tday = (d: number) => toIsoDate(new Date(t0 + d * DAY));
      lead(
        {
          stage: "new",
          source: "website",
          sourceDetail: "Football landing page",
          contact: {
            firstName: "Mona",
            lastName: "Saeed",
            email: "mona.saeed@example.com",
            phone: "+971 50 111 2233",
          },
          child: { firstName: "Ali", dateOfBirth: "2018-03-14" },
          sportKey: "football",
          consent: consent(true, -20),
          followUpOn: tday(0),
        },
        -20,
        "Enquiry from the website form",
      );
      lead(
        {
          stage: "new",
          source: "walk_in",
          contact: {
            firstName: "Fatima",
            lastName: "Noor",
            email: null,
            phone: "+971 55 234 9981",
          },
          child: { firstName: "Reem", dateOfBirth: "2015-07-02" },
          sportKey: "tennis",
          followUpOn: tday(1),
        },
        -6,
        "Walked in at reception — asked about tennis",
      );
      lead(
        {
          stage: "new",
          source: "social",
          sourceDetail: "Instagram DM",
          contact: {
            firstName: "Hassan",
            lastName: "Ali",
            email: "hassan.ali@example.com",
            phone: null,
          },
          sportKey: "swimming",
          consent: consent(false, -30, "web_form"),
        },
        -30,
        "Asked about swim lessons on Instagram",
      );
      lead(
        {
          stage: "new",
          source: "event",
          sourceDetail: "Autumn open day",
          contact: {
            firstName: "Priya",
            lastName: "Menon",
            email: "priya.m@example.com",
            phone: "+971 52 887 1010",
          },
          child: { firstName: "Aarav", dateOfBirth: "2017-10-21" },
          sportKey: "football",
          consent: consent(true, -50, "in_person"),
        },
        -50,
        "Signed up at the open day",
      );
      lead(
        {
          stage: "contacted",
          source: "website",
          contact: {
            firstName: "Laila",
            lastName: "Aziz",
            email: "laila.aziz@example.com",
            phone: "+971 50 776 3321",
          },
          child: { firstName: "Yara", dateOfBirth: "2016-01-09" },
          sportKey: "football",
          consent: consent(true, -96),
          followUpOn: tday(-1),
        },
        -96,
        "Enquiry from the website form",
      );
      const dina = lead(
        {
          stage: "contacted",
          source: "referral",
          referredByUserId: u("usr_sara"),
          sourceDetail: "Referred by the Al Mansoori family",
          contact: {
            firstName: "Dina",
            lastName: "Farouk",
            email: "dina.farouk@example.com",
            phone: "+971 56 332 4411",
          },
          child: { firstName: "Adam", dateOfBirth: "2015-05-30" },
          sportKey: "tennis",
          consent: consent(true, -70, "phone"),
          followUpOn: tday(2),
        },
        -70,
        "Referral from Sara Al Mansoori",
      );
      logActivity(
        dina.id,
        "call",
        "Called — interested in the Saturday group; sending times",
        staffId,
        {},
        at(-48),
      );
      lead(
        {
          stage: "contacted",
          source: "phone",
          contact: {
            firstName: "Karim",
            lastName: "Mansour",
            email: "karim.mansour@example.com",
            phone: "+971 50 909 8877",
          },
          sportKey: "swimming",
        },
        -120,
        "Phoned about the swim squad",
      );
      const noura = lead(
        {
          stage: "trial_booked",
          source: "website",
          contact: {
            firstName: "Noura",
            lastName: "Khalil",
            email: "noura.k@example.com",
            phone: "+971 54 212 3434",
          },
          child: { firstName: "Omar", dateOfBirth: "2017-04-18" },
          sportKey: "football",
          consent: consent(true, -150),
        },
        -150,
        "Enquiry from the website form",
      );
      const samira = lead(
        {
          stage: "trial_booked",
          source: "referral",
          referredByUserId: u("usr_omar"),
          sourceDetail: "Referred by the Haddad family",
          contact: {
            firstName: "Samira",
            lastName: "Haddad",
            email: "samira.h@example.com",
            phone: null,
          },
          child: { firstName: "Leen", dateOfBirth: "2015-02-11" },
          sportKey: "football",
        },
        -200,
        "Referral from Omar Haddad",
      );
      const rashid = lead(
        {
          stage: "trial_done",
          source: "walk_in",
          contact: {
            firstName: "Rashid",
            lastName: "Obaid",
            email: "rashid.obaid@example.com",
            phone: "+971 50 443 2121",
          },
          child: { firstName: "Saif", dateOfBirth: "2017-08-25" },
          sportKey: "football",
          consent: consent(false, -260, "in_person"),
          followUpOn: tday(0),
        },
        -260,
        "Walked in with his son after training",
      );
      const rana = lead(
        {
          stage: "offer",
          source: "website",
          sourceDetail: "Swim squad page",
          contact: {
            firstName: "Rana",
            lastName: "Haddad",
            email: "rana.haddad@example.com",
            phone: "+971 52 101 2020",
          },
          child: { firstName: "Mira", dateOfBirth: "2012-05-01" },
          sportKey: "swimming",
          branchScopeId: marina,
          consent: consent(true, -300),
        },
        -300,
        "Enquiry from the website form",
      );
      lead(
        {
          stage: "won",
          source: "referral",
          referredByUserId: u("usr_khalid"),
          contact: {
            firstName: "Yousef",
            lastName: "Karim",
            email: "yousef.karim@example.com",
            phone: "+971 50 555 1212",
          },
          sportKey: "football",
          consent: consent(true, -500),
        },
        -500,
        "Referral from Khalid Al Mansoori",
      );
      lead(
        {
          stage: "won",
          source: "website",
          contact: {
            firstName: "Huda",
            lastName: "Salem",
            email: "huda.salem@example.com",
            phone: null,
          },
          sportKey: "tennis",
          consent: consent(false, -600),
        },
        -600,
        "Enquiry from the website form",
      );
      lead(
        {
          stage: "lost",
          source: "walk_in",
          lostReason: "price",
          contact: {
            firstName: "Bilal",
            lastName: "Qureshi",
            email: null,
            phone: "+971 55 700 8080",
          },
          sportKey: "football",
        },
        -400,
        "Walked in at reception",
      );
      lead(
        {
          stage: "lost",
          source: "social",
          lostReason: "schedule",
          contact: {
            firstName: "Joanna",
            lastName: "Silva",
            email: "joanna.s@example.com",
            phone: null,
          },
          sportKey: "swimming",
          consent: consent(true, -700),
        },
        -700,
        "Facebook enquiry",
      );

      const book = (
        l: Lead,
        sessionId: string,
        status: TrialBooking["status"],
        outcome: TrialBooking["outcome"] = null,
      ) => {
        if (!sessions.some((s) => s.id === sessionId)) return;
        const b: TrialBooking = {
          id: nextId("tbk") as TrialBookingId,
          eventId: sessionId as Id<"event">,
          leadId: l.id,
          registrationId: null,
          childName: `${l.child?.firstName ?? l.contact.firstName} ${l.contact.lastName}`,
          status,
          outcome,
          note: outcome === "recommend" ? "Good first touch, keen — recommend U10" : null,
          bookedAt: at(-72),
          bookedByUserId: staffId,
        };
        bookings.push(b);
        l.trialBookingId = b.id;
        logActivity(
          l.id,
          "trial",
          `Trial booked: ${sessionOr404(sessionId).title}`,
          staffId,
          {},
          at(-72),
        );
      };
      book(noura, "evt_trial_fb_1", "booked");
      book(samira, "evt_trial_fb_2", "booked");
      book(rashid, "evt_trial_fb_past", "attended", "recommend");

      // Registrations.
      const reg = (
        r: Omit<
          Registration,
          | "id"
          | "decidedAt"
          | "decidedByUserId"
          | "declineReason"
          | "result"
          | "athleteId"
          | "message"
          | "leadId"
        > &
          Partial<Registration>,
      ) => {
        const x: Registration = {
          id: nextId("rgn") as RegistrationId,
          athleteId: null,
          message: null,
          leadId: null,
          decidedAt: null,
          decidedByUserId: null,
          declineReason: null,
          result: null,
          ...r,
        };
        registrations.push(x);
        return x;
      };
      const guardianOf = (id: string) => {
        const g = world.users.find((x) => x.id === id);
        return g
          ? {
              userId: g.id,
              firstName: g.firstName,
              lastName: g.lastName,
              email: g.email,
              phone: g.phone,
            }
          : null;
      };
      const nadia = guardianOf("usr_nadia");
      const omar = guardianOf("usr_omar");
      const sara = guardianOf("usr_sara");
      const khalid = guardianOf("usr_khalid");
      if (nadia && has("tea_tennis"))
        reg({
          channel: "family_app",
          status: "submitted",
          submittedAt: at(-26),
          child: {
            firstName: "Lina",
            lastName: "Rahman",
            dateOfBirth: "2016-04-12",
            gender: "female",
          },
          guardian: nadia,
          sportKey: "tennis",
          preferredTeamId: "tea_tennis",
          windowId: "win_cur_tennis",
          marketingConsent: false,
          message: "She's played at school for a year.",
        });
      if (omar && has("tea_u10"))
        reg({
          channel: "family_app",
          status: "in_review",
          submittedAt: at(-50),
          child: {
            firstName: "Sami",
            lastName: "Haddad",
            dateOfBirth: "2017-02-20",
            gender: "male",
          },
          guardian: omar,
          sportKey: "football",
          preferredTeamId: "tea_u10",
          windowId: "win_cur_main",
          marketingConsent: true,
        });
      if (has("tea_swim")) {
        const r = reg({
          channel: "public_link",
          status: "submitted",
          submittedAt: at(-3),
          child: {
            firstName: "Mira",
            lastName: "Haddad",
            dateOfBirth: "2012-05-01",
            gender: "female",
          },
          guardian: {
            userId: null,
            firstName: "Rana",
            lastName: "Haddad",
            email: "rana.haddad@example.com",
            phone: "+971 52 101 2020",
          },
          sportKey: "swimming",
          preferredTeamId: "tea_swim",
          windowId: "win_cur_swim",
          marketingConsent: true,
          leadId: rana.id,
          message: "Swims 50m freestyle in 38s.",
        });
        rana.registrationId = r.id;
      }
      reg({
        channel: "public_link",
        status: "submitted",
        submittedAt: at(-9),
        child: {
          firstName: "Zaid",
          lastName: "Youssef",
          dateOfBirth: "2018-01-15",
          gender: "male",
        },
        guardian: {
          userId: null,
          firstName: "Tamer",
          lastName: "Youssef",
          email: "tamer.youssef@example.com",
          phone: null,
        },
        sportKey: "football",
        preferredTeamId: null,
        windowId: "win_cur_main",
        marketingConsent: false,
      });
      reg({
        channel: "public_link",
        status: "declined",
        submittedAt: at(-240),
        decidedAt: at(-200),
        decidedByUserId: staffId,
        declineReason: "Born 2011 — too old for our U10 squad; we've suggested the U12 trial.",
        child: { firstName: "Faris", lastName: "Jaber", dateOfBirth: "2011-06-06", gender: "male" },
        guardian: {
          userId: null,
          firstName: "Nour",
          lastName: "Jaber",
          email: "nour.jaber@example.com",
          phone: null,
        },
        sportKey: "football",
        preferredTeamId: has("tea_u10") ? "tea_u10" : null,
        windowId: "win_cur_main",
        marketingConsent: false,
      });

      // Waitlists. U10 Boys is full once its two open offers are counted; U12 Girls keeps history.
      const entry = (
        e: Omit<
          WaitlistEntry,
          "id" | "offerId" | "registrationId" | "athleteId" | "windowId" | "note"
        > &
          Partial<WaitlistEntry>,
      ) => {
        if (!has(e.teamId)) return null;
        const x: WaitlistEntry = {
          id: nextId("wle") as WaitlistEntryId,
          offerId: null,
          registrationId: null,
          athleteId: null,
          windowId: null,
          note: null,
          ...e,
        };
        entries.push(x);
        return x;
      };
      const offerFor = (
        e: WaitlistEntry | null,
        sentH: number,
        expiresH: number,
        status: Offer["status"] = "sent",
        reason: string | null = null,
      ) => {
        if (!e) return;
        const o = createOffer(e, "auto", at(expiresH), null);
        o.sentAt = at(sentH);
        if (status !== "sent")
          closeOffer(
            o,
            status,
            status === "declined" ? e.guardianUserId : null,
            reason,
            at(Math.min(-1, expiresH)),
          );
      };
      if (sara) {
        const r = reg({
          channel: "family_app",
          status: "waitlisted",
          submittedAt: at(-120),
          decidedAt: at(-100),
          decidedByUserId: staffId,
          child: {
            firstName: "Hamad",
            lastName: "Al Mansoori",
            dateOfBirth: "2017-06-02",
            gender: "male",
          },
          guardian: sara,
          sportKey: "football",
          preferredTeamId: "tea_u10",
          windowId: "win_cur_main",
          marketingConsent: true,
        });
        const e = entry({
          teamId: "tea_u10",
          registrationId: r.id,
          windowId: "win_cur_main",
          child: {
            firstName: "Hamad",
            lastName: "Al Mansoori",
            dateOfBirth: "2017-06-02",
            gender: "male",
          },
          guardianUserId: sara.userId,
          priority: "sibling",
          status: "waiting",
          joinedAt: at(-100),
        });
        r.result = {
          athleteId: null,
          teamId: "tea_u10",
          enrollmentId: null,
          invoiceId: null,
          waitlistEntryId: e?.id ?? null,
        };
        offerFor(e, -50, 22);
      }
      if (nadia)
        offerFor(
          entry({
            teamId: "tea_u10",
            child: {
              firstName: "Yusuf",
              lastName: "Rahman",
              dateOfBirth: "2017-09-10",
              gender: "male",
            },
            guardianUserId: nadia.userId,
            priority: "standard",
            status: "waiting",
            joinedAt: at(-300),
          }),
          -14,
          58,
        );
      if (omar)
        entry({
          teamId: "tea_u10",
          child: {
            firstName: "Ilyas",
            lastName: "Haddad",
            dateOfBirth: "2017-11-05",
            gender: "male",
          },
          guardianUserId: omar.userId,
          priority: priorityFor(omar.userId, null),
          status: "waiting",
          joinedAt: at(-380),
        });
      if (nadia)
        entry({
          teamId: "tea_u10",
          child: {
            firstName: "Tariq",
            lastName: "Rahman",
            dateOfBirth: "2018-01-20",
            gender: "male",
          },
          guardianUserId: nadia.userId,
          priority: "standard",
          status: "waiting",
          joinedAt: at(-200),
        });
      if (khalid)
        entry({
          teamId: "tea_u10",
          child: {
            firstName: "Rayan",
            lastName: "Karim",
            dateOfBirth: "2017-12-01",
            gender: "male",
          },
          guardianUserId: khalid.userId,
          priority: "standard",
          status: "waiting",
          joinedAt: at(-150),
          note: "Family friend of the Al Mansooris",
        });
      if (nadia)
        offerFor(
          entry({
            teamId: "tea_u12g",
            child: {
              firstName: "Salma",
              lastName: "Rahman",
              dateOfBirth: "2015-03-03",
              gender: "female",
            },
            guardianUserId: nadia.userId,
            priority: "standard",
            status: "waiting",
            joinedAt: at(-400),
          }),
          -190,
          -118,
          "declined",
          "Chose the swim squad instead",
        );
      if (khalid)
        offerFor(
          entry({
            teamId: "tea_u12g",
            child: {
              firstName: "Hind",
              lastName: "Obaid",
              dateOfBirth: "2015-09-19",
              gender: "female",
            },
            guardianUserId: khalid.userId,
            priority: "standard",
            status: "waiting",
            joinedAt: at(-420),
          }),
          -120,
          -48,
          "expired",
          "No answer before the deadline",
        );
    })();
  seeding = false;

  // --- the API ---------------------------------------------------------------------------------------
  const staffRead = <T>(fn: (u: User) => T) =>
    run(() => {
      const u = currentUser();
      requireStaff(u);
      sweep();
      return fn(u);
    });

  const methods: EnrollmentMethods = {
    // leads -------------------------------------------------------------------------------
    adminLeads: (q) =>
      staffRead((u) => {
        const needle = q?.q?.trim().toLowerCase();
        const rows = leads.filter((l) => {
          if (q?.source && l.source !== q.source) return false;
          if (q?.ownerUserId && l.ownerUserId !== q.ownerUserId) return false;
          if (q?.followUp === "due" && !["due", "overdue"].includes(followUpState(l, today())))
            return false;
          if (needle) {
            const hay =
              `${l.contact.firstName} ${l.contact.lastName} ${l.child?.firstName ?? ""} ${l.contact.email ?? ""} ${l.contact.phone ?? ""}`.toLowerCase();
            if (!hay.includes(needle)) return false;
          }
          return true;
        });
        return {
          leads: rows
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
            .map((l) => leadView(l, u)),
          sources: sourceAttribution(leads),
          followUpsDue: leads.filter((l) => ["due", "overdue"].includes(followUpState(l, today())))
            .length,
          can: {
            create: can(u, "leads.manage"),
            edit: can(u, "leads.manage"),
            message: can(u, "leads.message"),
          },
        };
      }),

    adminLead: (id) =>
      staffRead((u): LeadDetail => {
        const l = leadOr404(id);
        const reg = l.registrationId
          ? registrations.find((r) => r.id === l.registrationId)
          : undefined;
        return {
          lead: leadView(l, u),
          activities: activities
            .filter((a) => a.leadId === l.id)
            .sort((a, b) => b.at.localeCompare(a.at))
            .map((a): LeadActivityView => ({ ...a, byName: nameOf(a.byUserId) })),
          registration: reg ? registrationView(reg, u) : null,
        };
      }),

    createLead: (input) =>
      idempotent("createLead", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "leads.manage", "add leads");
        const errors = validateLeadDraft(input);
        if (errors.length) throw invalid(errors[0]!.message, errors);
        if (input.referredByUserId) userOr404(input.referredByUserId);
        const t = nowIso();
        const l: Lead = {
          id: nextId("led") as LeadId,
          stage: "new",
          source: input.source,
          sourceDetail: input.sourceDetail?.trim() || null,
          referredByUserId: input.referredByUserId ?? null,
          contact: {
            firstName: input.contact.firstName.trim(),
            lastName: input.contact.lastName.trim(),
            email: input.contact.email?.trim().toLowerCase() || null,
            phone: input.contact.phone?.trim() || null,
          },
          child: input.child?.firstName
            ? {
                firstName: input.child.firstName.trim(),
                dateOfBirth: input.child.dateOfBirth || null,
              }
            : null,
          sportKey: input.sportKey ?? null,
          branchScopeId: input.branchScopeId ?? null,
          ownerUserId: u.id,
          consent: {
            marketing: input.marketingConsent,
            recordedAt: t,
            via:
              input.source === "website"
                ? "web_form"
                : input.source === "phone"
                  ? "phone"
                  : "in_person",
          },
          followUpOn: input.followUpOn ?? null,
          lostReason: null,
          trialBookingId: null,
          registrationId: null,
          createdAt: t,
          updatedAt: t,
          stageChangedAt: t,
        };
        leads.push(l);
        logActivity(l.id, "system", `Lead added by ${u.firstName}`, u.id);
        if (input.note?.trim()) logActivity(l.id, "note", input.note.trim(), u.id);
        audit({
          action: "lead.created",
          target: { type: "lead", id: l.id, label: `${l.contact.firstName} ${l.contact.lastName}` },
          after: l,
          idempotencyKey: input.idempotencyKey,
        });
        return leadView(l, u);
      }),

    updateLead: (input) =>
      idempotent("updateLead", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "leads.manage", "edit leads");
        const l = leadOr404(input.leadId);
        const before = clone(l);
        const p = input.patch;
        if (p.ownerUserId !== undefined) {
          if (p.ownerUserId) userOr404(p.ownerUserId);
          l.ownerUserId = p.ownerUserId;
        }
        if (p.followUpOn !== undefined) {
          if (p.followUpOn && !/^\d{4}-\d{2}-\d{2}$/.test(p.followUpOn))
            throw invalid("Follow-up must be a date (YYYY-MM-DD)");
          l.followUpOn = p.followUpOn;
        }
        if (p.sourceDetail !== undefined) l.sourceDetail = p.sourceDetail?.trim() || null;
        if (p.sportKey !== undefined) l.sportKey = p.sportKey;
        if (p.contact) {
          const errors = validateLeadDraft({
            source: l.source,
            sourceDetail: l.sourceDetail ?? "x",
            referredByUserId: l.referredByUserId,
            contact: p.contact,
            marketingConsent: l.consent.marketing,
          });
          if (errors.length) throw invalid(errors[0]!.message, errors);
          l.contact = {
            firstName: p.contact.firstName.trim(),
            lastName: p.contact.lastName.trim(),
            email: p.contact.email?.trim() || null,
            phone: p.contact.phone?.trim() || null,
          };
        }
        if (p.marketingConsent !== undefined && p.marketingConsent !== l.consent.marketing) {
          l.consent = { marketing: p.marketingConsent, recordedAt: nowIso(), via: "in_person" };
          logActivity(
            l.id,
            "system",
            p.marketingConsent
              ? `Marketing consent recorded by ${u.firstName}`
              : `Marketing consent withdrawn (recorded by ${u.firstName})`,
            u.id,
          );
        }
        l.updatedAt = nowIso();
        audit({
          action: "lead.updated",
          target: { type: "lead", id: l.id, label: `${l.contact.firstName} ${l.contact.lastName}` },
          before,
          after: l,
          idempotencyKey: input.idempotencyKey,
        });
        return leadView(l, u);
      }),

    moveLead: (input) =>
      idempotent("moveLead", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "leads.manage", "move leads");
        const l = leadOr404(input.leadId);
        if (input.lostReason && !LOST_REASONS.includes(input.lostReason))
          throw invalid("Choose why the lead was lost");
        const booking = l.trialBookingId
          ? bookings.find((b) => b.id === l.trialBookingId)
          : undefined;
        const why = checkLeadMove(l, input.to, {
          trial: booking?.status ?? null,
          lostReason: input.lostReason ?? null,
        });
        if (why) throw bad(why);
        const from = l.stage;
        setStage(l, input.to, u.id, input.note?.trim());
        if (input.to === "lost") l.lostReason = input.lostReason!;
        if (input.to === "new" && from === "lost") l.lostReason = null;
        audit({
          action: "lead.moved",
          target: { type: "lead", id: l.id, label: `${l.contact.firstName} ${l.contact.lastName}` },
          before: { stage: from },
          after: { stage: l.stage, lostReason: l.lostReason },
          idempotencyKey: input.idempotencyKey,
        });
        return leadView(l, u);
      }),

    logLeadActivity: (input) =>
      idempotent("logLeadActivity", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "leads.manage", "log lead activity");
        const l = leadOr404(input.leadId);
        const body = input.body.trim();
        if (!body)
          throw invalid("Write what happened", [{ field: "body", message: "Write what happened" }]);
        if (body.length > 2000) throw invalid("Keep it under 2000 characters");
        logActivity(l.id, input.kind, body, u.id);
        if (input.followUpOn !== undefined) l.followUpOn = input.followUpOn;
        // The first real touch moves a new lead to Contacted.
        if (l.stage === "new" && input.kind !== "note") setStage(l, "contacted", u.id);
        l.updatedAt = nowIso();
        const reg = l.registrationId
          ? registrations.find((r) => r.id === l.registrationId)
          : undefined;
        return {
          lead: leadView(l, u),
          activities: activities
            .filter((a) => a.leadId === l.id)
            .sort((a, b) => b.at.localeCompare(a.at))
            .map((a) => ({ ...a, byName: nameOf(a.byUserId) })),
          registration: reg ? registrationView(reg, u) : null,
        };
      }),

    messageLeads: (input) =>
      idempotent("messageLeads", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "leads.message", "message leads");
        const body = input.body.trim();
        if (!body)
          throw invalid("Write a message", [{ field: "body", message: "Write a message" }]);
        const ids = [...new Set(input.leadIds)];
        if (ids.length === 0) throw invalid("Select at least one lead");
        if (ids.length > 200) throw invalid("At most 200 leads at a time");
        const sent: LeadId[] = [];
        const skipped: { leadId: LeadId; name: string; reason: string }[] = [];
        for (const id of ids) {
          const l = leadOr404(id);
          const why = contactBlocker(l, input.purpose, input.channel);
          if (why) {
            skipped.push({
              leadId: l.id,
              name: `${l.contact.firstName} ${l.contact.lastName}`,
              reason: why,
            });
            continue;
          }
          logActivity(l.id, input.channel === "email" ? "email" : "whatsapp", body, u.id, {
            purpose: input.purpose,
          });
          if (l.stage === "new") setStage(l, "contacted", u.id);
          sent.push(l.id);
        }
        audit({
          action: "lead.messaged",
          target: {
            type: "lead",
            id: sent[0] ?? ids[0]!,
            label: `${sent.length} sent · ${skipped.length} skipped`,
          },
          after: {
            purpose: input.purpose,
            channel: input.channel,
            sent: sent.length,
            skipped: skipped.length,
          },
          idempotencyKey: input.idempotencyKey,
        });
        return { sent, skipped };
      }),

    // trials ------------------------------------------------------------------------------
    trialSessions: () =>
      staffRead(() =>
        allSessions()
          .filter((s) => Date.parse(s.endsAt) > now().getTime() - 7 * DAY)
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
          .map(sessionView),
      ),

    bookTrial: (input) =>
      idempotent("bookTrial", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "leads.manage", "book trials");
        const l = leadOr404(input.leadId);
        if (l.stage === "won" || l.stage === "lost")
          throw bad("Reopen the lead before booking a trial");
        const s = sessionOr404(input.sessionId);
        const booked = bookings.filter(
          (b) => b.eventId === s.id && b.status !== "cancelled",
        ).length;
        const why = checkTrialBooking(s, booked, now(), s.capacity);
        if (why) throw bad(why);
        const prev = l.trialBookingId ? bookings.find((b) => b.id === l.trialBookingId) : undefined;
        if (prev && prev.status === "booked") prev.status = "cancelled";
        const b: TrialBooking = {
          id: nextId("tbk") as TrialBookingId,
          eventId: s.id,
          leadId: l.id,
          registrationId: l.registrationId,
          childName: `${l.child?.firstName ?? l.contact.firstName} ${l.contact.lastName}`,
          status: "booked",
          outcome: null,
          note: null,
          bookedAt: nowIso(),
          bookedByUserId: u.id,
        };
        bookings.push(b);
        l.trialBookingId = b.id;
        logActivity(l.id, "trial", `Trial booked: ${s.title}${prev ? " (rebooked)" : ""}`, u.id);
        if (["new", "contacted", "trial_done"].includes(l.stage)) setStage(l, "trial_booked", u.id);
        l.updatedAt = nowIso();
        audit({
          action: "trial_booking.saved",
          target: {
            type: "trial_booking",
            id: b.id,
            label: `${b.childName} · ${s.title}`,
            parent: { type: "lead", id: l.id },
          },
          after: b,
          idempotencyKey: input.idempotencyKey,
        });
        return leadView(l, u);
      }),

    recordTrial: (input) =>
      idempotent("recordTrial", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "leads.manage", "record trials");
        const b = bookings.find((x) => x.id === input.bookingId);
        if (!b) throw notFound("Trial booking");
        const s = sessionOr404(b.eventId);
        const why = checkTrialOutcome(b, s, now());
        if (why) throw bad(why);
        b.status = input.attended ? "attended" : "no_show";
        b.outcome = input.attended ? (input.outcome ?? null) : null;
        b.note = input.note?.trim() || null;
        const l = b.leadId ? leadOr404(b.leadId) : null;
        if (l) {
          logActivity(
            l.id,
            "trial",
            input.attended
              ? `Attended the trial${b.note ? ` — ${b.note}` : ""}`
              : "Didn't attend the trial",
            u.id,
          );
          if (input.attended && l.stage === "trial_booked") setStage(l, "trial_done", u.id);
          l.updatedAt = nowIso();
        }
        audit({
          action: "trial_booking.saved",
          target: {
            type: "trial_booking",
            id: b.id,
            label: `${b.childName} · ${s.title}`,
            parent: l ? { type: "lead", id: l.id } : null,
          },
          after: b,
          idempotencyKey: input.idempotencyKey,
        });
        if (!l) throw bad("This trial isn't linked to a lead");
        return leadView(l, u);
      }),

    // registrations -----------------------------------------------------------------------
    registrationOptions: () =>
      run(() => {
        const byProgramme = new Map<string, Team[]>();
        for (const team of openTeams().filter(
          (t) => world.seasons.find((s) => s.id === t.seasonId)?.status === "active",
        ))
          byProgramme.set(team.sportKey, [...(byProgramme.get(team.sportKey) ?? []), team]);
        return {
          academyName: world.tenant.name,
          programmes: [...byProgramme.entries()].map(([key, teams]) => {
            const w = windowFor(teams[0]!);
            return {
              sportKey: teams[0]!.sportKey,
              label: sport(key).name,
              window: w ? { id: w.id, name: w.name, closesAt: w.closesAt } : null,
              teams: teams.map((t) => ({
                id: t.id,
                name: t.name,
                ageGroup: t.ageGroup,
                branchName: ctx.branchName(t.branchScopeId),
                full: freePlaces(places(t)) === 0,
              })),
            };
          }),
        };
      }),

    submitRegistration: (input) =>
      idempotent("submitRegistration", input.idempotencyKey, () => {
        const u = currentUser();
        if (!isFamily(u))
          throw new ApiError("permission_denied", "Only a family account can request a place");
        return registrationView(submit(input, "family_app", u), u);
      }),

    submitPublicRegistration: (input) =>
      once("submitPublicRegistration", input.idempotencyKey, async () => {
        await run(() => null);
        // The academy is the link's (`/register/<tenant>`); an unknown one answers not_found.
        if (input.tenantId !== world.tenant.id)
          throw new ApiError("not_found", "This registration link isn't valid");
        const { tenantId: _t, ...draft } = input;
        const r = submit(draft, "public_link", null);
        return { id: r.id };
      }),

    adminRegistrations: (q) =>
      staffRead((u) =>
        registrations
          .filter((r) => {
            if (q?.status === "open")
              return ["submitted", "in_review", "waitlisted"].includes(r.status);
            if (q?.status && r.status !== q.status) return false;
            if (q?.channel && r.channel !== q.channel) return false;
            if (q?.sportKey && r.sportKey !== q.sportKey) return false;
            return true;
          })
          .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
          .map((r) => registrationView(r, u)),
      ),

    adminRegistration: (id) =>
      staffRead((u) => {
        const r = registrationOr404(id);
        const teams = openTeams()
          .filter(
            (t) =>
              t.sportKey === r.sportKey &&
              world.seasons.find((s) => s.id === t.seasonId)?.status === "active",
          )
          .map((t) => placementOption(t, r.child.dateOfBirth))
          .sort(
            (a, b) =>
              Number(b.teamId === r.preferredTeamId) - Number(a.teamId === r.preferredTeamId) ||
              Number(b.eligible) - Number(a.eligible) ||
              b.free - a.free,
          );
        const dup = world.athletes.find(
          (a) =>
            a.firstName.toLowerCase() === r.child.firstName.trim().toLowerCase() &&
            a.lastName.toLowerCase() === r.child.lastName.trim().toLowerCase() &&
            a.dateOfBirth === r.child.dateOfBirth,
        );
        const l = r.leadId ? leads.find((x) => x.id === r.leadId) : undefined;
        return {
          registration: registrationView(r, u),
          placements: teams,
          lead: l ? { id: l.id, stage: l.stage, source: l.source } : null,
          duplicateOf:
            dup && dup.id !== r.athleteId
              ? { id: dup.id, name: `${dup.firstName} ${dup.lastName}` }
              : null,
        };
      }),

    decideRegistration: (input) =>
      once("decideRegistration", input.idempotencyKey, async () => {
        const u = currentUser();
        const r = registrationOr404(input.registrationId);
        if (input.decision === "withdraw") {
          if (r.guardian.userId !== u.id) need(u, "registrations.review", "withdraw registrations");
        } else need(u, "registrations.review", "review registrations");
        sweep();
        const team = input.teamId ? ctx.teamOr404(input.teamId) : null;
        const free = team ? freePlaces(places(team)) : 0;
        const why = checkRegistrationDecision(r, input.decision, {
          teamId: input.teamId,
          reason: input.reason,
          teamFull: team ? free === 0 : undefined,
        });
        if (why) throw bad(why);
        if (team && team.sportKey !== r.sportKey)
          throw bad(`${team.name} isn't a ${sport(r.sportKey).name} team`);
        const before = clone(r);
        const t = nowIso();

        if (input.decision === "accept" && team) {
          const plan = planFor(team, input.planId ?? null);
          const guardian = r.guardian.userId
            ? { userId: r.guardian.userId, relationship: "guardian" as const, isPrimary: true }
            : {
                firstName: r.guardian.firstName,
                lastName: r.guardian.lastName,
                email: r.guardian.email,
                phone: r.guardian.phone,
                relationship: "guardian" as const,
                isPrimary: true,
              };
          let athleteId: Id<"athlete">;
          let enrollmentId: Id<"enrollment"> | null = null;
          let invoiceId: Id<"invoice"> | null = null;
          if (r.athleteId) {
            // A child the academy already knows: enroll + first membership.
            const a = world.athletes.find((x) => x.id === r.athleteId);
            if (!a) throw notFound("Athlete");
            const payer = userOr404(r.guardian.userId ?? "");
            const en = ctx.placement.enroll(u, a, team.id, { ageOverride: input.ageOverride });
            const billed = plan ? ctx.placement.createMembership(a, plan.id, payer, team) : null;
            athleteId = a.id;
            enrollmentId = en.id;
            invoiceId = billed?.invoice.id ?? null;
          } else {
            const res = await ctx.createAthlete({
              idempotencyKey: `registration:${r.id}:${input.idempotencyKey}`,
              athlete: { ...r.child },
              guardians: [guardian],
              documents: [],
              enrollment: { teamId: team.id },
              membership: plan ? { planId: plan.id, payer: 0 } : null,
              ageOverride: input.ageOverride,
            });
            athleteId = res.athlete.id;
            enrollmentId = res.enrollment?.id ?? null;
            invoiceId = res.invoice?.id ?? null;
            if (!r.guardian.userId) {
              const created = world.users.find(
                (x) => x.email.toLowerCase() === r.guardian.email.toLowerCase(),
              );
              if (created) r.guardian = { ...r.guardian, userId: created.id };
            }
          }
          const w = windowFor(team);
          if (w) w.registered += 1;
          Object.assign(r, {
            status: "accepted",
            athleteId,
            decidedAt: t,
            decidedByUserId: u.id,
            result: {
              athleteId,
              teamId: team.id,
              enrollmentId,
              invoiceId,
              waitlistEntryId: r.result?.waitlistEntryId ?? null,
            },
          });
          // A waitlisted child accepted directly leaves the queue (its open offer is withdrawn).
          const e = r.result?.waitlistEntryId
            ? entries.find((x) => x.id === r.result!.waitlistEntryId)
            : undefined;
          if (e && (e.status === "waiting" || e.status === "offered")) {
            const o = e.offerId ? offers.find((x) => x.id === e.offerId) : undefined;
            if (o && o.status === "sent")
              closeOffer(o, "withdrawn", u.id, "Placed directly from the registration");
            e.status = "placed";
            e.athleteId = athleteId;
          }
          advanceLead(r.leadId, "won", u.id, `Registered on ${team.name}`);
        } else if (input.decision === "waitlist" && team) {
          const guardianUser = r.guardian.userId
            ? userOr404(r.guardian.userId)
            : ctx.placement.resolveGuardian({
                firstName: r.guardian.firstName,
                lastName: r.guardian.lastName,
                email: r.guardian.email,
                phone: r.guardian.phone,
              });
          r.guardian = { ...r.guardian, userId: guardianUser.id };
          const clash = checkJoinWaitlist(
            entries,
            { teamId: team.id, child: r.child, athleteId: r.athleteId },
            !!r.athleteId && ctx.rosterIds(team.id).includes(r.athleteId),
          );
          if (clash) throw bad(clash);
          const e: WaitlistEntry = {
            id: nextId("wle") as WaitlistEntryId,
            teamId: team.id,
            windowId: windowFor(team)?.id ?? r.windowId,
            registrationId: r.id,
            athleteId: r.athleteId,
            child: {
              firstName: r.child.firstName,
              lastName: r.child.lastName,
              dateOfBirth: r.child.dateOfBirth,
              gender: r.child.gender,
            },
            guardianUserId: guardianUser.id,
            priority: priorityFor(guardianUser.id, r.athleteId),
            status: "waiting",
            joinedAt: t,
            offerId: null,
            note: null,
          };
          entries.push(e);
          Object.assign(r, {
            status: "waitlisted",
            decidedAt: t,
            decidedByUserId: u.id,
            result: {
              athleteId: r.athleteId,
              teamId: team.id,
              enrollmentId: null,
              invoiceId: null,
              waitlistEntryId: e.id,
            },
          });
          audit({
            action: "waitlist_entry.saved",
            target: {
              type: "waitlist_entry",
              id: e.id,
              label: `${childName(e.child)} · ${team.name}`,
              parent: { type: "registration", id: r.id },
            },
            after: e,
            scopePath: team.scopePath,
          });
        } else {
          if (input.decision === "decline" || input.decision === "withdraw") {
            const e = r.result?.waitlistEntryId
              ? entries.find((x) => x.id === r.result!.waitlistEntryId)
              : undefined;
            if (e && (e.status === "waiting" || e.status === "offered")) {
              const o = e.offerId ? offers.find((x) => x.id === e.offerId) : undefined;
              if (o && o.status === "sent") closeOffer(o, "withdrawn", u.id, "Registration closed");
              e.status = "removed";
            }
          }
          Object.assign(r, {
            status: registrationStatusAfter(input.decision),
            decidedAt: input.decision === "start_review" ? r.decidedAt : t,
            decidedByUserId: input.decision === "start_review" ? r.decidedByUserId : u.id,
            declineReason: input.decision === "decline" ? input.reason!.trim() : r.declineReason,
          });
        }
        audit({
          action: "registration.decided",
          target: {
            type: "registration",
            id: r.id,
            label: childName(r.child),
            athleteId: r.result?.athleteId ?? null,
          },
          before: { status: before.status },
          after: { status: r.status, teamId: r.result?.teamId ?? null },
          reason: input.reason ?? null,
          idempotencyKey: input.idempotencyKey,
          scopePath: team?.scopePath,
        });
        sweep();
        return registrationView(r, u);
      }),

    // waitlist + offers -------------------------------------------------------------------
    adminWaitlist: (q) =>
      staffRead((u) => {
        const teams = openTeams().filter((t) => !q?.teamId || t.id === q.teamId);
        const rows: WaitlistTeamView[] = teams
          .map((team) => {
            const p = places(team);
            const w = windowFor(team);
            const queue = queueOf(team.id);
            const order = waitlistOrder(queue);
            const rest = queue
              .filter((e) => e.status !== "waiting")
              .sort(
                (a, b) =>
                  (b.offerId ?? "").localeCompare(a.offerId ?? "") ||
                  b.joinedAt.localeCompare(a.joinedAt),
              );
            return {
              team: {
                id: team.id,
                name: team.name,
                sportKey: team.sportKey,
                ageGroup: team.ageGroup,
                branchName: ctx.branchName(team.branchScopeId),
              },
              capacity: team.capacity,
              enrolled: p.enrolled,
              openOffers: p.openOffers,
              free: freePlaces(p),
              window: w ? { id: w.id, name: w.name, remaining: windowRemaining(w) } : null,
              waiting: order.length,
              entries: [...order, ...rest].map((e) => entryView(e, u)),
            };
          })
          .sort(
            (a, b) =>
              b.waiting + b.openOffers - (a.waiting + a.openOffers) ||
              a.team.name.localeCompare(b.team.name),
          );
        return { teams: rows, can: { manage: can(u, "waitlist.manage") } };
      }),

    joinWaitlist: (input) =>
      idempotent("joinWaitlist", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "waitlist.manage", "manage waitlists");
        const team = ctx.teamOr404(input.teamId);
        const guardian = userOr404(input.guardianUserId);
        const athlete = input.athleteId
          ? world.athletes.find((a) => a.id === input.athleteId)
          : undefined;
        if (input.athleteId && !athlete) throw notFound("Athlete");
        const child = athlete
          ? {
              firstName: athlete.firstName,
              lastName: athlete.lastName,
              dateOfBirth: athlete.dateOfBirth,
              gender: athlete.gender,
            }
          : input.child;
        if (
          !child?.firstName?.trim() ||
          !child.lastName?.trim() ||
          !/^\d{4}-\d{2}-\d{2}$/.test(child.dateOfBirth ?? "")
        )
          throw invalid("Name and date of birth are required");
        const clash = checkJoinWaitlist(
          entries,
          { teamId: team.id, child, athleteId: athlete?.id ?? null },
          !!athlete && ctx.rosterIds(team.id).includes(athlete.id),
        );
        if (clash) throw bad(clash);
        const e: WaitlistEntry = {
          id: nextId("wle") as WaitlistEntryId,
          teamId: team.id,
          windowId: windowFor(team)?.id ?? null,
          registrationId: null,
          athleteId: athlete?.id ?? null,
          child: { ...child },
          guardianUserId: guardian.id,
          priority: input.priority ?? priorityFor(guardian.id, athlete?.id ?? null),
          status: "waiting",
          joinedAt: nowIso(),
          offerId: null,
          note: input.note?.trim() || null,
        };
        entries.push(e);
        audit({
          action: "waitlist_entry.saved",
          target: {
            type: "waitlist_entry",
            id: e.id,
            label: `${childName(e.child)} · ${team.name}`,
            athleteId: e.athleteId,
          },
          after: e,
          idempotencyKey: input.idempotencyKey,
          scopePath: team.scopePath,
        });
        sweep(team.id);
        return entryView(e, u);
      }),

    removeFromWaitlist: (input) =>
      idempotent("removeFromWaitlist", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "waitlist.manage", "manage waitlists");
        const e = entryOr404(input.entryId);
        if (!input.reason?.trim())
          throw invalid("Give a reason", [{ field: "reason", message: "Give a reason" }]);
        if (e.status !== "waiting" && e.status !== "offered")
          throw bad("This child is no longer on the waitlist");
        const o = e.offerId ? offers.find((x) => x.id === e.offerId) : undefined;
        if (o && o.status === "sent") closeOffer(o, "withdrawn", u.id, input.reason.trim());
        e.status = "removed";
        e.note = input.reason.trim();
        audit({
          action: "waitlist_entry.saved",
          target: {
            type: "waitlist_entry",
            id: e.id,
            label: childName(e.child),
            athleteId: e.athleteId,
          },
          after: { status: e.status },
          reason: input.reason,
          idempotencyKey: input.idempotencyKey,
        });
        sweep(e.teamId);
        return entryView(e, u);
      }),

    sendOffer: (input) =>
      idempotent("sendOffer", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "waitlist.manage", "send offers");
        sweep();
        const e = entryOr404(input.entryId);
        if (e.status !== "waiting") throw bad("Only a waiting child can be offered a place");
        const team = ctx.teamOr404(e.teamId);
        if (freePlaces(places(team)) === 0) throw bad(`${team.name} has no free place to offer`);
        const pos = waitlistPosition(queueOf(team.id), e.id);
        if (pos !== 1 && !input.reason?.trim())
          throw bad(`${e.child.firstName} is #${pos} in line — give a reason to offer out of turn`);
        const expiresAt =
          input.expiresAt ??
          new Date(now().getTime() + DEFAULT_OFFER_TTL_HOURS * HOUR).toISOString();
        const why = validateOfferDeadline(expiresAt, now());
        if (why) throw invalid(why, [{ field: "expiresAt", message: why }]);
        const o = createOffer(e, "manual", expiresAt, u.id, input.planId ?? null);
        if (input.reason?.trim()) o.reason = input.reason.trim();
        return offerView(o, u);
      }),

    runWaitlist: (input) =>
      idempotent("runWaitlist", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "waitlist.manage", "run the waitlist");
        if (input.teamId) ctx.teamOr404(input.teamId);
        const r = sweep(input.teamId);
        return {
          offered: r.offered.map((o) => offerView(o, u)),
          expired: r.expired.map((o) => offerView(o, u)),
        };
      }),

    adminOffers: (q) =>
      staffRead((u) =>
        offers
          .filter(
            (o) =>
              (!q?.teamId || o.teamId === q.teamId) &&
              (!q?.state || offerState(o, now()) === q.state),
          )
          .sort((a, b) => {
            const open = Number(isOpenOffer(b, now())) - Number(isOpenOffer(a, now()));
            return (
              open ||
              (open === 0 && isOpenOffer(a, now())
                ? a.expiresAt.localeCompare(b.expiresAt)
                : b.sentAt.localeCompare(a.sentAt))
            );
          })
          .map((o) => offerView(o, u)),
      ),

    withdrawOffer: (input) =>
      idempotent("withdrawOffer", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "waitlist.manage", "withdraw offers");
        const o = offerOr404(input.offerId);
        if (!input.reason?.trim())
          throw invalid("Give a reason", [{ field: "reason", message: "Give a reason" }]);
        if (offerState(o, now()) !== "sent") throw bad("Only an open offer can be withdrawn");
        closeOffer(o, "withdrawn", u.id, input.reason.trim());
        const e = o.waitlistEntryId ? entries.find((x) => x.id === o.waitlistEntryId) : undefined;
        if (e) e.status = "removed";
        audit({
          action: "offer.decided",
          target: { type: "offer", id: o.id, label: childName(o.child), athleteId: o.athleteId },
          after: { status: o.status },
          reason: input.reason,
          idempotencyKey: input.idempotencyKey,
        });
        sweep(o.teamId);
        return offerView(o, u);
      }),

    extendOffer: (input) =>
      idempotent("extendOffer", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "waitlist.manage", "extend offers");
        const o = offerOr404(input.offerId);
        if (offerState(o, now()) !== "sent") throw bad("Only an open offer can be extended");
        if (Date.parse(input.expiresAt) <= Date.parse(o.expiresAt))
          throw invalid("Pick a later deadline", [
            { field: "expiresAt", message: "Pick a later deadline" },
          ]);
        const why = validateOfferDeadline(input.expiresAt, now());
        if (why) throw invalid(why, [{ field: "expiresAt", message: why }]);
        const before = { expiresAt: o.expiresAt };
        o.expiresAt = input.expiresAt;
        audit({
          action: "offer.decided",
          target: { type: "offer", id: o.id, label: childName(o.child), athleteId: o.athleteId },
          before,
          after: { expiresAt: o.expiresAt },
          idempotencyKey: input.idempotencyKey,
        });
        return offerView(o, u);
      }),

    respondOffer: (input) =>
      once("respondOffer", input.idempotencyKey, async () => {
        await run(() => null);
        const u = currentUser();
        const o = offerOr404(input.offerId);
        const family = o.guardianUserId === u.id || isGuardianOf(u, o.athleteId);
        const onBehalf = !family && can(u, "waitlist.manage");
        if (!family && !onBehalf) throw notFound("Offer"); // never confirm another family's offer exists
        sweep(o.teamId);
        const why = checkOfferResponse(o, now());
        if (why) throw bad(why);
        if (!input.accept && (input.reason?.length ?? 0) > 500)
          throw invalid("Keep the reason under 500 characters");
        const reason =
          [
            input.reason?.trim(),
            onBehalf ? `Recorded by ${u.firstName} on the family's behalf` : null,
          ]
            .filter(Boolean)
            .join(" · ") || null;
        if (input.accept) {
          const placed = placeFromOffer(o, u);
          closeOffer(o, "accepted", u.id, reason);
          o.athleteId = placed.athlete.id;
          o.enrollmentId = placed.enrollment.id;
          o.invoiceId = placed.invoice?.id ?? null;
          const e = o.waitlistEntryId ? entries.find((x) => x.id === o.waitlistEntryId) : undefined;
          if (e) e.athleteId = placed.athlete.id;
          const reg = o.registrationId
            ? registrations.find((r) => r.id === o.registrationId)
            : undefined;
          if (reg) {
            Object.assign(reg, {
              status: "accepted",
              athleteId: placed.athlete.id,
              decidedAt: nowIso(),
              result: {
                athleteId: placed.athlete.id,
                teamId: o.teamId,
                enrollmentId: placed.enrollment.id,
                invoiceId: o.invoiceId,
                waitlistEntryId: o.waitlistEntryId,
              },
            });
            advanceLead(reg.leadId, "won", u.id, "Accepted the place");
          }
          if (placed.created)
            audit({
              action: "athlete.created",
              target: {
                type: "athlete",
                id: placed.athlete.id,
                label: `${placed.athlete.firstName} ${placed.athlete.lastName}`,
                athleteId: placed.athlete.id,
              },
              after: { ...placed.athlete, teamId: o.teamId, via: "offer" },
            });
        } else {
          closeOffer(o, "declined", u.id, reason);
        }
        audit({
          action: "offer.decided",
          target: {
            type: "offer",
            id: o.id,
            label: `${childName(o.child)} · ${ctx.teamOr404(o.teamId).name}`,
            athleteId: o.athleteId,
          },
          before: { status: "sent" },
          after: { status: o.status, invoiceId: o.invoiceId },
          reason,
          idempotencyKey: input.idempotencyKey,
          onBehalfOf: onBehalf
            ? { userId: o.guardianUserId, name: ctx.userName(o.guardianUserId) }
            : null,
        });
        // A declined place goes straight to the next family in line.
        sweep(o.teamId);
        return offerView(o, u);
      }),

    // family --------------------------------------------------------------------------------
    familyEnrollment: () =>
      run((): FamilyEnrollment => {
        const u = currentUser();
        if (!isFamily(u))
          throw new ApiError("permission_denied", "This account has no family access");
        sweep();
        const mine = (guardianUserId: string, athleteId: string | null) =>
          guardianUserId === u.id || isGuardianOf(u, athleteId);
        return {
          registrations: registrations
            .filter((r) => r.guardian.userId === u.id || isGuardianOf(u, r.athleteId))
            .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
            .map((r) => registrationView(r, u)),
          waitlist: entries
            .filter(
              (e) =>
                mine(e.guardianUserId, e.athleteId) &&
                (e.status === "waiting" || e.status === "offered"),
            )
            .map((e) => {
              const team = ctx.teamOr404(e.teamId);
              return {
                entryId: e.id,
                childName: childName(e.child),
                teamName: team.name,
                sportKey: team.sportKey,
                status: e.status,
                priority: e.priority,
                position: waitlistPosition(queueOf(e.teamId), e.id),
                waitingCount: waitlistOrder(queueOf(e.teamId)).length,
                joinedAt: e.joinedAt,
              };
            }),
          offers: offers
            .filter((o) => mine(o.guardianUserId, o.athleteId))
            .sort(
              (a, b) =>
                Number(isOpenOffer(b, now())) - Number(isOpenOffer(a, now())) ||
                b.sentAt.localeCompare(a.sentAt),
            )
            .map((o) => offerView(o, u)),
        };
      }),
  };

  function submit(
    input: RegistrationRequestDraft,
    channel: RegistrationChannel,
    u: User | null,
  ): Registration {
    const errors = validateRegistrationRequest(input, today(), channel);
    if (errors.length) throw invalid(errors[0]!.message, errors);
    if (input.athleteId) {
      if (!u || !isGuardianOf(u, input.athleteId)) throw notFound("Athlete");
    }
    const athlete = input.athleteId
      ? world.athletes.find((a) => a.id === input.athleteId)
      : undefined;
    const child = athlete
      ? {
          firstName: athlete.firstName,
          lastName: athlete.lastName,
          dateOfBirth: athlete.dateOfBirth,
          gender: athlete.gender,
          medicalNotes: null,
        }
      : {
          ...input.child,
          firstName: input.child.firstName.trim(),
          lastName: input.child.lastName.trim(),
          medicalNotes: input.child.medicalNotes?.trim() || null,
        };
    if (input.preferredTeamId) {
      const t = ctx.teamOr404(input.preferredTeamId);
      if (t.sportKey !== input.sportKey)
        throw invalid("That team isn't in the chosen programme", [
          { field: "preferredTeamId", message: "Pick a team in this programme" },
        ]);
    }
    const dup = registrations.find(
      (r) =>
        ["submitted", "in_review", "waitlisted"].includes(r.status) &&
        r.sportKey === input.sportKey &&
        r.child.firstName.toLowerCase() === child.firstName.toLowerCase() &&
        r.child.lastName.toLowerCase() === child.lastName.toLowerCase() &&
        r.child.dateOfBirth === child.dateOfBirth,
    );
    if (dup) throw bad(`A request for ${child.firstName} is already with the academy`);
    const email = input.guardian.email.trim().toLowerCase();
    const lead = leads.find(
      (l) => l.contact.email === email && l.stage !== "won" && l.stage !== "lost",
    );
    const r: Registration = {
      id: nextId("rgn") as RegistrationId,
      channel,
      status: "submitted",
      submittedAt: nowIso(),
      child,
      athleteId: athlete?.id ?? null,
      guardian: {
        userId: u?.id ?? null,
        firstName: (u?.firstName ?? input.guardian.firstName).trim(),
        lastName: (u?.lastName ?? input.guardian.lastName).trim(),
        email: u?.email ?? email,
        phone: input.guardian.phone?.trim() || u?.phone || null,
      },
      sportKey: input.sportKey as Registration["sportKey"],
      preferredTeamId: input.preferredTeamId ?? null,
      windowId: input.windowId ?? null,
      marketingConsent: input.marketingConsent,
      message: input.message?.trim() || null,
      leadId: lead?.id ?? null,
      decidedAt: null,
      decidedByUserId: null,
      declineReason: null,
      result: null,
    };
    registrations.push(r);
    if (lead) {
      lead.registrationId = r.id;
      logActivity(
        lead.id,
        "system",
        `Registration request received (${channel === "public_link" ? "public link" : "family app"})`,
        u?.id ?? null,
      );
      if (input.marketingConsent !== lead.consent.marketing)
        lead.consent = {
          marketing: input.marketingConsent,
          recordedAt: r.submittedAt,
          via: channel === "public_link" ? "web_form" : "family_app",
        };
    }
    audit({
      action: "registration.submitted",
      target: { type: "registration", id: r.id, label: childName(child), athleteId: r.athleteId },
      after: { channel, sportKey: r.sportKey, preferredTeamId: r.preferredTeamId },
    });
    return r;
  }

  return { methods, sweep };
}
