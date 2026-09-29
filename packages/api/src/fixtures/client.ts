import { isTeamScopedConsoleRole } from "@academorix/iam";
import {
  ageOn,
  canTransitionRsvp,
  businessType,
  checkRollover,
  checkSeasonTransition,
  checkSportDisable,
  isEligible,
  isSportEnabled,
  nextSeasonStatuses,
  normalizeTerminologyOverrides,
  planRollover,
  REGISTRY_SPORTS,
  registrationSpan,
  registrationState,
  scopeLabel,
  terminology as resolveTerminology,
  validateAgeRule,
  validateBranch,
  validateRegistrationWindow,
  validateSeason,
  validateTerminologyOverrides,
  type AgeRule,
  type Branch,
  type RegistrationState,
  type RegistrationWindow,
  type Season,
  type SportKey,
  type TenantSport,
  sport,
  summarizeRsvps,
  money,
  type AttendanceMark,
  type AttendanceSheet,
  type Athlete,
  type AttributeValues,
  type CoachRole,
  type Grant,
  type Id,
  type Me,
  type Persona,
  type ScheduledEvent,
  type Staff,
  type Team,
  type User,
  DEFAULT_RATIO_RULES,
  safetyRatioGuard,
  type RatioRule,
} from "@academorix/domain";

import type {
  AcademorixClient,
  AthleteDetail,
  ChildSummary,
  EventDetail,
  EventQuery,
  EventSummary,
  TeamRef,
  AdminAthleteRow,
  AdminInvoiceRow,
  AdminOverview,
  AdminStaffRow,
  AdminTeamRow,
  AdminSeasonDetail,
  AdminSeasonList,
  AdminSeasonRow,
  AdminSportRow,
  AdminSports,
  AdminStructure,
  RolloverPreview,
  StructureBranch,
  StructureTeam,
} from "../client";
import { ARCHIVE_REASON_REQUIRED, isArchivable } from "../archive";
import { CONSOLE_ROLES, STRUCTURE_ADMIN_ROLES } from "../client";
import { ApiError } from "../errors";
import { auditModule, auditSnapshot } from "./audit";
import { athleteModule } from "./athletes";
import { wearablesModule } from "./wearables";
import { schedulingModule } from "./scheduling";
import { notificationModule } from "./notifications";
import { commerceModule } from "./commerce";
import { financeModule } from "./finance";
import { safetyModule } from "./safety";
import { frontDeskModule } from "./front-desk";
import { reportsModule } from "./reports";
import { enrollmentModule } from "./enrollment";
import { facilitiesModule } from "./facilities";
import { personLinksModule } from "./person-links";
import { consolePagesModule } from "./console-pages";
import { accessModule } from "./access";
import { assistantModule } from "./assistant";
import { studioModule } from "./studio";
import { developmentModule } from "./development";
import { goalsModule } from "./goals";
import { sharesModule } from "./shares";
import { competitionModule } from "./competition";
import { messagingModule } from "./messaging";
import { documentsModule } from "./documents";
import { medicalModule } from "./medical";
import { playerCardModule } from "./player-card";
import type { InjuryStatusView } from "@academorix/domain";
import { settingsModule } from "./settings";
import { levelTerminology, tenancyModule } from "./tenancy";
import { assertPlanRoom, makeBlankAcademy, signupModule, type FixtureAcademySpec } from "./signup";
import { buildWorld, rsvpKey, type World } from "./world";

export interface FixtureClientOptions {
  /** Simulated network latency in ms (jittered ±40%). Default 280. */
  latencyMs?: number;
  /** Fixed "now" for deterministic tests. */
  now?: Date;
  /**
   * Start from a self-served academy (a blank world: the academy, its branch, the owner)
   * instead of the demo academy — what `createAcademy` handed `onAcademyCreated`.
   */
  academy?: FixtureAcademySpec;
  /** Called when sign-up creates an academy, so the app can persist it and rebuild on it. */
  onAcademyCreated?: (spec: FixtureAcademySpec) => void;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const TOKEN_PREFIX = "demo.";
const DAY = 86_400_000;

/**
 * In-memory implementation of {@link AcademorixClient}. It enforces the same
 * rules the Encore services will — persona scoping, payer-only billing,
 * coach-only attendance, RSVP transitions, optimistic locking, idempotency —
 * so screens built against it behave identically against the live API.
 */
export function createFixtureClient(
  options: FixtureClientOptions = {},
): AcademorixClient & { world: World } {
  const world = options.academy
    ? makeBlankAcademy(buildWorld(options.now), options.academy)
    : buildWorld(options.now);
  const latency = options.latencyMs ?? 280;
  const now = () => (options.now ? options.now : new Date());
  let token: string | null = null;
  const replays = new Map<string, unknown>();

  const delay = async () => {
    if (latency <= 0) return;
    await new Promise((r) => setTimeout(r, latency * (0.6 + Math.random() * 0.8)));
  };

  async function run<T>(fn: () => T): Promise<T> {
    await delay();
    return clone(fn());
  }

  async function idempotent<T>(method: string, key: string, fn: () => T): Promise<T> {
    await delay();
    if (!key) throw new ApiError("invalid_argument", "Idempotency-Key is required");
    const k = `${currentUser().id}:${method}:${key}`;
    if (replays.has(k)) return clone(replays.get(k) as T);
    const result = fn();
    replays.set(k, result);
    return clone(result);
  }

  // --- session & scoping -------------------------------------------------------
  function currentUser(): User {
    if (!token?.startsWith(TOKEN_PREFIX)) throw new ApiError("unauthenticated", "Not signed in");
    const u = world.users.find((x) => x.id === token!.slice(TOKEN_PREFIX.length));
    if (!u) throw new ApiError("unauthenticated", "Session expired");
    return u;
  }
  const personasOf = (u: User): Persona[] => world.personas.get(u.id) ?? [];
  const staffOf = (u: User): Staff | null => world.staff.find((s) => s.userId === u.id) ?? null;
  const coachRole = (u: User, teamId: string): CoachRole | null => {
    const s = staffOf(u);
    return s
      ? (world.assignments.find(
          (a) => a.staffId === s.id && a.teamId === teamId && a.endedOn === null,
        )?.role ?? null)
      : null;
  };
  const coachedTeamIds = (u: User): Set<string> => {
    const s = staffOf(u);
    return new Set(
      s
        ? world.assignments
            .filter((a) => a.staffId === s.id && a.endedOn === null)
            .map((a) => a.teamId)
        : [],
    );
  };
  const childIds = (u: User): Set<string> =>
    new Set(world.guardians.filter((g) => g.userId === u.id).map((g) => g.athleteId));
  const selfAthleteId = (u: User): string | null => world.athleteLogins.get(u.id) ?? null;
  const activeEnrollments = (athleteId: string) =>
    world.enrollments.filter((e) => e.athleteId === athleteId && e.endedOn === null);
  const teamsOfAthletes = (ids: Iterable<string>): Set<string> => {
    const out = new Set<string>();
    for (const id of ids) for (const e of activeEnrollments(id)) out.add(e.teamId);
    return out;
  };
  /** Athletes whose data this user may see in a given persona. */
  const ownAthletes = (u: User, view: Persona): Set<string> => {
    if (view === "family") return childIds(u);
    if (view === "athlete") {
      const self = selfAthleteId(u);
      return new Set(self ? [self] : []);
    }
    return new Set();
  };
  const teamsFor = (u: User, view: Persona): Set<string> =>
    view === "coach" ? coachedTeamIds(u) : teamsOfAthletes(ownAthletes(u, view));
  const requirePersona = (u: User, p: Persona) => {
    if (!personasOf(u).includes(p))
      throw new ApiError("permission_denied", `This account has no ${p} access`);
  };

  /** Elite grants, derived from staff assignments, guardian links and console roles. */
  function eliteGrants(u: User): Grant[] {
    const personas = personasOf(u);
    const grants: Grant[] = [];
    const s = staffOf(u);
    if (s)
      for (const a of world.assignments.filter((x) => x.staffId === s.id && x.endedOn === null))
        grants.push({
          role: a.role === "head_coach" ? "head_coach" : "coach",
          scopePath: teamOr404(a.teamId).scopePath,
          expiresAt: null,
        });
    if (personas.includes("family"))
      grants.push({ role: "parent_guardian", scopePath: world.tenant.slug, expiresAt: null });
    const consoleRole = world.consoleRoles.get(u.id) ?? null;
    // A coach's console access is their team grants (above) — never tenant-wide.
    if (consoleRole && !isTeamScopedConsoleRole(consoleRole))
      grants.push({ role: consoleRole, scopePath: world.tenant.slug, expiresAt: null });
    const self = selfAthleteId(u);
    if (self)
      for (const e of activeEnrollments(self))
        grants.push({
          role: "athlete",
          scopePath: teamOr404(e.teamId).scopePath,
          expiresAt: null,
        });
    return grants;
  }

  const teamOr404 = (id: string): Team => {
    const t = world.teams.find((x) => x.id === id);
    if (!t) throw new ApiError("not_found", "Team not found");
    return t;
  };
  const eventOr404 = (id: string): ScheduledEvent => {
    const e = world.events.find((x) => x.id === id);
    if (!e) throw new ApiError("not_found", "Event not found");
    return e;
  };
  const athleteOr404 = (id: string): Athlete => {
    const a = world.athletes.find((x) => x.id === id);
    if (!a) throw new ApiError("not_found", "Athlete not found");
    return a;
  };
  const teamRef = (t: Team): TeamRef => ({
    id: t.id,
    name: t.name,
    sportKey: t.sportKey,
    ageGroup: t.ageGroup,
    level: t.level,
  });
  const branchName = (scopeId: string) =>
    world.branches.find((b) => b.scopeId === scopeId)?.name ?? "";
  const athleteRef = (a: Athlete) => ({
    id: a.id,
    firstName: a.firstName,
    lastName: a.lastName,
    photoUrl: a.photoUrl,
  });
  const rosterIds = (teamId: string) =>
    world.enrollments
      .filter((e) => e.teamId === teamId && e.endedOn === null)
      .map((e) => e.athleteId);
  const eventRsvps = (eventId: string, athleteIds: readonly string[]) =>
    athleteIds
      .map((id) => world.rsvps.get(rsvpKey(eventId, id)))
      .filter((r): r is NonNullable<typeof r> => !!r);

  function summarize(e: ScheduledEvent, mineIds: ReadonlySet<string>): EventSummary {
    const team = teamOr404(e.teamId);
    const all = eventRsvps(e.id, rosterIds(e.teamId));
    return {
      event: e,
      team: teamRef(team),
      branchName: branchName(e.branchScopeId),
      rsvp: summarizeRsvps(all),
      mine: all
        .filter((r) => mineIds.has(r.athleteId))
        .map((r) => ({ ...r, athlete: athleteRef(athleteOr404(r.athleteId)) })),
      ...sched.annotate(e, viewerOrNull()),
    };
  }
  const viewerOrNull = (): User | null => {
    try {
      return currentUser();
    } catch {
      return null;
    }
  };

  const attendanceRate = (athleteId: string): number | null => {
    let seen = 0;
    let present = 0;
    for (const sheet of world.attendance.values()) {
      if (sheet.state !== "confirmed") continue;
      const m = sheet.marks.find((x) => x.athleteId === athleteId);
      if (!m || m.status === "excused") continue;
      seen++;
      if (m.status === "present" || m.status === "late") present++;
    }
    return seen === 0 ? null : Math.round((present / seen) * 100);
  };

  const canSeeEvent = (u: User, e: ScheduledEvent): Persona | null => {
    for (const p of personasOf(u)) if (teamsFor(u, p).has(e.teamId)) return p;
    return null;
  };

  function nextEventFor(
    teamIds: ReadonlySet<string>,
    mineIds: ReadonlySet<string>,
  ): EventSummary | null {
    const t = now().getTime();
    const e = world.events.find(
      (x) => teamIds.has(x.teamId) && x.status === "scheduled" && new Date(x.endsAt).getTime() > t,
    );
    return e ? summarize(e, mineIds) : null;
  }

  function prefillSheet(e: ScheduledEvent): AttendanceSheet {
    const marks: AttendanceMark[] = rosterIds(e.teamId).map((athleteId) => {
      const r = world.rsvps.get(rsvpKey(e.id, athleteId));
      return {
        athleteId: athleteId as Id<"athlete">,
        status:
          r?.status === "declined" || r?.status === "cancelled"
            ? "excused"
            : r?.status === "confirmed"
              ? "present"
              : "absent",
        method: "manual",
        note: null,
      };
    });
    return {
      eventId: e.id,
      state: "draft",
      marks,
      submittedBy: null,
      submittedAt: null,
      confirmedBy: null,
      version: 0,
    };
  }

  function validateAttributes(sportKey: Team["sportKey"], values: AttributeValues) {
    const defs = sport(sportKey).attributeSet.attributes;
    for (const [key, value] of Object.entries(values)) {
      const def = defs.find((d) => d.key === key);
      if (!def)
        throw new ApiError("invalid_argument", `Unknown attribute "${key}" for ${sportKey}`);
      if (def.type === "rating" || def.type === "number" || def.type === "duration") {
        if (typeof value !== "number" || Number.isNaN(value))
          throw new ApiError("invalid_argument", `${def.label} must be a number`);
        if (def.min !== undefined && value < def.min)
          throw new ApiError("invalid_argument", `${def.label} must be ≥ ${def.min}`);
        if (def.max !== undefined && value > def.max)
          throw new ApiError("invalid_argument", `${def.label} must be ≤ ${def.max}`);
      } else if (def.type === "select") {
        if (typeof value !== "string" || !def.options?.includes(value))
          throw new ApiError(
            "invalid_argument",
            `${def.label} must be one of ${def.options?.join(", ")}`,
          );
      } else if (typeof value !== "boolean")
        throw new ApiError("invalid_argument", `${def.label} must be true/false`);
    }
  }

  const requireConsole = (u: User) => {
    const role = world.consoleRoles.get(u.id);
    if (!role || !(CONSOLE_ROLES as readonly string[]).includes(role))
      throw new ApiError("permission_denied", "This account has no console access");
  };
  /** A coach's console reads stop at their teams: the team ids, or null (whole workspace). */
  const coachScope = (u: User): Set<string> | null =>
    isTeamScopedConsoleRole(world.consoleRoles.get(u.id)) ? coachedTeamIds(u) : null;
  /** Console reads a coach may make too — scoped to their teams by the caller. */
  const requireConsoleOrCoach = (u: User) => {
    if (!coachScope(u)) requireConsole(u);
  };
  /** Academy-wide reads (KPIs, invoices, staff, structure): not for a team-scoped coach. */
  const requireWorkspace = (u: User) => requireConsole(u);
  const canManageStructure = (u: User) =>
    (STRUCTURE_ADMIN_ROLES as readonly string[]).includes(world.consoleRoles.get(u.id) ?? "");
  const requireStructureAdmin = (u: User) => {
    requireConsole(u);
    if (!canManageStructure(u))
      throw new ApiError(
        "permission_denied",
        "Only the owner or an admin can change structure and seasons",
      );
  };
  const isArchivedScope = (id: string) =>
    world.scopes.find((x) => x.id === id)?.status === "archived";
  const activeSeasonIds = () =>
    new Set(world.seasons.filter((s) => s.status === "active").map((s) => s.id as string));
  const seasonOr404 = (id: string): Season => {
    const s = world.seasons.find((x) => x.id === id);
    if (!s) throw new ApiError("not_found", "Season not found");
    return s;
  };
  const isDefaultOrg = (scopeId: string) =>
    world.organizations.some((o) => o.scopeId === scopeId && o.isDefault);
  const orgName = (scopeId: string) =>
    world.organizations.find((o) => o.scopeId === scopeId)?.name ?? "";
  const headCoachName = (teamId: string) => {
    const head = world.assignments.find(
      (a) => a.teamId === teamId && a.role === "head_coach" && a.endedOn === null,
    );
    return head ? (world.staff.find((s) => s.id === head.staffId)?.displayName ?? null) : null;
  };
  const athletesInSeason = (seasonId: string) =>
    new Set(
      world.enrollments
        .filter((e) => e.seasonId === seasonId && e.endedOn === null)
        .map((e) => e.athleteId),
    );
  const REG_RANK: Record<RegistrationState, number> = { open: 3, full: 2, scheduled: 1, closed: 0 };
  const seasonRow = (s: Season): AdminSeasonRow => {
    const windows = world.windows.filter((w) => w.seasonId === s.id);
    const states = windows.map((w) => registrationState(w, now()));
    return {
      season: s,
      organizationName: orgName(s.organizationScopeId),
      teamCount: world.teams.filter((t) => t.seasonId === s.id).length,
      athleteCount: athletesInSeason(s.id).size,
      windowCount: windows.length,
      registration: states.length
        ? states.reduce((best, st) => (REG_RANK[st] > REG_RANK[best] ? st : best))
        : null,
      transitions: nextSeasonStatuses(s.status).map((to) => ({
        to,
        blockedReason: checkSeasonTransition(s, to, world.seasons),
      })),
    };
  };
  const syncSeasonSpan = (seasonId: string) => {
    const s = seasonOr404(seasonId);
    const span = registrationSpan(world.windows.filter((w) => w.seasonId === seasonId));
    s.registrationOpensAt = span.opensAt;
    s.registrationClosesAt = span.closesAt;
  };
  const windowScopeLabel = (w: RegistrationWindow): string => {
    switch (w.scope.kind) {
      case "season":
        return "Whole season";
      case "programme":
        return sport(w.scope.sportKey).name;
      case "team": {
        const id = w.scope.teamId;
        return world.teams.find((t) => t.id === id)?.name ?? "Team";
      }
    }
  };
  const activeEnrollmentsForSport = (key: SportKey) =>
    world.enrollments.filter((e) => e.sportKey === key && e.endedOn === null).length;
  const setOverlay = (row: TenantSport) => {
    const rest = world.tenant.sports.filter((o) => o.sportKey !== row.sportKey);
    world.tenant = { ...world.tenant, sports: [...rest, row] };
    return row;
  };
  function rolloverItems(fromId: string, toId: string) {
    const from = seasonOr404(fromId);
    const to = seasonOr404(toId);
    const why = checkRollover(from, to);
    if (why) throw new ApiError("failed_precondition", why);
    const plan = planRollover(
      world.teams,
      from,
      to,
      world.teams.filter((t) => t.seasonId === to.id),
    );
    return { from, to, plan };
  }
  const userName = (id: string) => {
    const u = world.users.find((x) => x.id === id);
    return u ? `${u.firstName} ${u.lastName}` : "Unknown";
  };
  const adminInvoiceRow = (i: (typeof world.invoices)[number]): AdminInvoiceRow => {
    const en = activeEnrollments(i.athleteId)[0];
    return {
      ...i,
      athleteName: userNameOfAthlete(i.athleteId),
      payerName: userName(i.payerUserId),
      teamName: en ? teamOr404(en.teamId).name : null,
    };
  };
  const userNameOfAthlete = (id: string) => {
    const a = world.athletes.find((x) => x.id === id);
    return a ? `${a.firstName} ${a.lastName}` : "Unknown";
  };

  // --- athletes (M2) ---------------------------------------------------------------
  // --- audit: one recordAudit() for every write path (hash-chained, redacted on read) ---
  const audit = auditModule({ world, now, currentUser, run, idempotent });
  const { recordAudit } = audit;

  const m2 = athleteModule({
    recordAudit,
    world,
    now,
    currentUser,
    run,
    idempotent,
    teamRef,
    teamOr404,
    athleteOr404,
    branchName,
    userName,
    attendanceRate,
    childIds,
    coachedTeamIds,
    selfAthleteId,
    activeEnrollments,
    rosterIds,
  });

  // --- scheduling (agenda, recurrence, conflicts, ICS feeds, calendar sync) ----------
  // Safety owns the ratio rules; scheduling asks through `RatioGuard`. Late-bound: the
  // safety module is built below (it needs the notification center).
  let ratioRules: () => readonly RatioRule[] = () => DEFAULT_RATIO_RULES;
  // Facilities (built after commerce) hand scheduling their bookings + blocks. Late-bound.
  let facilitySlots: NonNullable<Parameters<typeof schedulingModule>[0]["externalSlots"]> = () => ({
    slots: [],
    rosters: {},
  });
  const sched = schedulingModule({
    externalSlots: () => facilitySlots(),
    ratioGuard: safetyRatioGuard({
      rules: () => ratioRules(),
      ageGroupOf: (teamId) => world.teams.find((t) => t.id === teamId)?.ageGroup ?? null,
      athletesOf: (teamId) =>
        rosterIds(teamId).flatMap((id) => {
          const a = world.athletes.find((x) => x.id === id);
          return a ? [{ dateOfBirth: a.dateOfBirth }] : [];
        }),
    }),
    world,
    now,
    currentUser,
    run,
    idempotent,
    teamOr404,
    branchName,
    rosterIds,
    rsvpSummary: (e) => summarizeRsvps(eventRsvps(e.id, rosterIds(e.teamId))),
    childIds,
    coachedTeamIds,
    selfAthleteId,
  });

  // --- the client --------------------------------------------------------------
  // --- notification center ------------------------------------------------------------
  const notify = notificationModule({
    world,
    now,
    currentUser,
    run,
    idempotent,
    childIds,
    // Late-bound so inline "Going" goes through the schedule rules.
    respondRsvp: (input) => client.respondRsvp(input),
  });

  // --- tenancy: memberships, active tenant, scope tree ------------------------------
  const tenancy = tenancyModule({
    world,
    currentUser,
    run,
    idempotent,
    elite: {
      personas: personasOf,
      consoleRole: (u) => world.consoleRoles.get(u.id) ?? null,
      grants: eliteGrants,
    },
  });

  // --- guardian safety & compliance ------------------------------------------------
  const safety = safetyModule({
    world,
    now,
    currentUser,
    run,
    idempotent,
    emit: notify.emit,
    recordAudit,
  });
  ratioRules = safety.ratioRules;

  // --- Coach Studio: boards, drills, session plans, lineups ------------------------
  // Late-bound: the medical module (built further down) feeds Studio's injury status.
  let medicalStatusOf: ((athleteId: string) => InjuryStatusView) | null = null;
  const studio = studioModule({
    world,
    now,
    currentUser,
    run,
    idempotent,
    medicalStatus: (athleteId) => medicalStatusOf?.(athleteId) ?? null,
    teamRef,
    coachedTeamIds,
    childIds,
    selfAthleteId,
    rosterIds,
    eligibilityOf: (athleteId) => {
      const a = world.athletes.find((x) => x.id === athleteId);
      if (!a || !token) return null; // seeding runs before anyone signs in
      return m2.athleteExtras(currentUser(), a).eligibility.status;
    },
  });

  // --- commerce: wallet, orders, refunds, returns, disputes, cases, tax ------------
  // --- account settings: the ONE business-entity store (commerce reads the same array) ---
  const settings = settingsModule({
    world,
    currentUser,
    run,
    idempotent,
    active: tenancy.active,
    recordAudit,
  });

  const commerce = commerceModule({
    recordAudit,
    world,
    now,
    currentUser,
    run,
    idempotent,
    childIds,
    emit: notify.emit,
    entities: settings.entities,
  });

  // --- finance ops: expenses, payroll, P&L — posts into commerce's ONE ledger ------------
  const finance = financeModule({
    world,
    now,
    currentUser,
    run,
    idempotent,
    recordAudit,
    ledger: { post: commerce.postLedger, txns: commerce.ledger, sync: commerce.syncLedger },
  });

  // --- wearables: Footbar connections, sessions, load, suggestions, EPTS ------------
  const wearables = wearablesModule({
    world,
    now,
    currentUser,
    run,
    idempotent,
    userName,
    childIds,
    coachedTeamIds,
    selfAthleteId,
    activeEnrollments,
    rosterIds,
    instantEpts: latency <= 0,
  });

  // --- front desk (M9): reception, visitors, day passes, approvals inbox --------------
  // Late-bound client: check-in, pickup, day-pass orders and decisions run through the
  // owning modules' own methods (safety, commerce, athletes) and their rules.
  const frontDesk = frontDeskModule({
    world,
    now,
    currentUser,
    run,
    idempotent,
    recordAudit,
    client: () => client,
  });

  // --- reports & analytics: derived at read time from registers, the ledger, enrolments, leads ---
  const reports = reportsModule({
    world,
    now,
    currentUser,
    run,
    idempotent,
    recordAudit,
    ledger: { txns: commerce.ledger, sync: commerce.syncLedger },
    client: () => client,
  });

  // --- M4 enrollment & CRM: leads, trials, registrations, waitlists, offers ---------------
  const enrollment = enrollmentModule({
    world,
    now,
    currentUser,
    run,
    idempotent,
    recordAudit,
    teamOr404,
    branchName,
    userName,
    rosterIds,
    childIds,
    placement: m2.placement,
    // Late-bound: accepting a registration goes through the real createAthlete.
    createAthlete: (input) => client.createAthlete(input),
  });

  // --- M11 facilities & bookings: hours, pricing, sub-divisions, blocks, holds, hires ----
  const facilities = facilitiesModule({
    world,
    now,
    currentUser,
    run,
    idempotent,
    recordAudit,
    schedule: sched.state,
    rosterIds,
    childIds,
    selfAthleteId,
    userName,
    commerce: {
      placeOrder: commerce.placeOrder,
      cancelUnpaidOrder: commerce.cancelUnpaidOrder,
      orderOf: (id) => commerce.orders().find((o) => o.id === id),
    },
  });
  facilitySlots = facilities.scheduleSlots;

  // --- Academorix ID: cross-academy person links (stand-in for a platform registry) ------
  const personLinks = personLinksModule({
    world,
    now,
    currentUser,
    run,
    idempotent,
    recordAudit,
    active: tenancy.active,
    userName,
  });

  // --- console pages: regions, rosters, trials, private sessions, registers, memberships ----
  const consolePages = consolePagesModule({
    world,
    now,
    currentUser,
    run,
    idempotent,
    recordAudit,
    client: () => client,
    commerce: {
      placeOrder: commerce.placeOrder,
      cancelUnpaidOrder: commerce.cancelUnpaidOrder,
      orderOf: (id) => commerce.orders().find((o) => o.id === id),
    },
  });

  // --- development (tests, pathways, scouting, awards) + competition (fixtures, standings) ---
  // Late-bound client: promotions open a real transfer; trial invites create a CRM lead.
  const development = developmentModule({
    world,
    now,
    currentUser,
    run,
    idempotent,
    recordAudit,
    teamRef,
    teamOr404,
    userName,
    childIds,
    coachedTeamIds,
    selfAthleteId,
    activeEnrollments,
    rosterIds,
    attendanceRate,
    client: () => client,
  });
  const competition = competitionModule({
    world,
    now,
    currentUser,
    run,
    idempotent,
    recordAudit,
    teamRef,
    teamOr404,
    childIds,
    coachedTeamIds,
    selfAthleteId,
    activeEnrollments,
    rosterIds,
    recordGalaTimes: development.recordGalaTimes,
  });

  // --- agent-care: messaging (M10), documents & e-signature, medical (M11) ------------------
  // Late-bound client: reports go through safety's raiseConcern, verification through M2.
  const messaging = messagingModule({
    world,
    now,
    currentUser,
    run,
    idempotent,
    recordAudit,
    emit: notify.emit,
    userName,
    childIds,
    coachedTeamIds,
    selfAthleteId,
    rosterIds,
    client: () => client,
  });
  const documents = documentsModule({
    world,
    now,
    currentUser,
    run,
    idempotent,
    recordAudit,
    emit: notify.emit,
    userName,
    childIds,
    client: () => client,
  });
  const medical = medicalModule({
    world,
    now,
    currentUser,
    run,
    idempotent,
    recordAudit,
    userName,
    childIds,
    coachedTeamIds,
    selfAthleteId,
    rosterIds,
    safety,
  });
  medicalStatusOf = medical.statusOf;
  const playerCard = playerCardModule({
    world,
    now,
    currentUser,
    run,
    idempotent,
    userName,
    childIds,
    coachedTeamIds,
    selfAthleteId,
    activeEnrollments,
  });

  const goalsFx = goalsModule({
    world,
    now,
    currentUser,
    run,
    idempotent,
    recordAudit,
    teamRef,
    userName,
    childIds,
    coachedTeamIds,
    selfAthleteId,
    activeEnrollments,
    cardSettings: playerCard.cardSettings,
    resultsOf: development.resultsOf,
    grantGoalAward: development.grantGoalAward,
  });

  // --- share links: public snapshots of a card / award / goal (demo tokens for the landing) ---
  const shares = sharesModule({
    world,
    now,
    currentUser,
    run,
    recordAudit,
    childIds,
    coachedTeamIds,
    selfAthleteId,
    activeEnrollments,
    cardSettings: playerCard.cardSettings,
    client: () => client,
  });

  // --- the Academorix Assistant: interest capture only (no engine yet) ---------------
  const assistant = assistantModule({ now, currentUser, run, idempotent });
  const access = accessModule({ world, now, currentUser, run, idempotent });

  // --- self-serve sign-up + the academy's Academorix plan ------------------------------
  const signup = signupModule({
    world,
    currentUser,
    run,
    idempotent,
    signInAs: (u) => {
      token = `${TOKEN_PREFIX}${u.id}`;
      return token;
    },
    onAcademyCreated: options.onAcademyCreated,
  });

  const client: AcademorixClient & { world: World } = {
    world,
    ...signup.methods,
    ...access.methods,
    ...assistant.methods,
    ...development.methods,
    ...goalsFx.methods,
    ...shares.methods,
    ...playerCard.methods,
    ...competition.methods,
    ...m2.methods,
    ...sched.methods,
    ...notify.methods,
    ...safety.methods,
    ...studio.methods,
    ...tenancy.methods,
    ...settings.methods,
    ...commerce.methods,
    ...finance.methods,
    ...wearables.methods,
    ...audit.methods,
    ...frontDesk.methods,
    ...enrollment.methods,
    ...facilities.methods,
    ...personLinks.methods,
    ...consolePages.methods,
    ...reports.methods,
    ...messaging.methods,
    ...documents.methods,
    ...medical.methods,

    // --- archive: the console's only "delete" (see ../archive.ts) --------------------
    async archiveRecords({ idempotencyKey, resource, ids, reason }) {
      if (!isArchivable(resource))
        throw new ApiError("invalid_argument", `${resource} can't be archived`);
      if (ids.length === 0) throw new ApiError("invalid_argument", "Select at least one record");
      if (ids.length > 200) throw new ApiError("invalid_argument", "At most 200 records at a time");
      if (ARCHIVE_REASON_REQUIRED.has(resource) && !reason?.trim())
        throw new ApiError("invalid_argument", "Give a reason for archiving");
      const u = currentUser();
      const key = `archive:${resource}:${idempotencyKey}`;

      if (resource === "athletes") {
        const r = await client.bulkUpdateAthletes({
          idempotencyKey: key,
          athleteIds: ids as Id<"athlete">[],
          action: { kind: "status", action: "archive", reason: reason!.trim() },
        });
        return {
          archived: r.updated,
          failed: r.failed.map((f) => ({ id: f.athleteId, reason: f.reason })),
        };
      }

      // Per-record calls through the owning endpoint, each with a derived key (retry-safe).
      const each = async (fn: (id: string, k: string) => Promise<unknown>) => {
        const archived: string[] = [];
        const failed: { id: string; reason: string }[] = [];
        for (const id of ids) {
          try {
            await fn(id, `${key}:${id}`);
            archived.push(id);
          } catch (e) {
            if (e instanceof ApiError && e.code === "permission_denied") throw e;
            failed.push({ id, reason: e instanceof Error ? e.message : String(e) });
          }
        }
        return { archived, failed };
      };
      if (resource === "business-entities")
        return each((id, k) =>
          client.setBusinessEntityStatus({
            idempotencyKey: k,
            id: id as Id<"entity">,
            status: "archived",
          }),
        );
      if (resource === "seasons")
        return each((id, k) =>
          world.seasons.find((x) => x.id === id)?.status === "archived"
            ? Promise.resolve()
            : client.updateSeasonStatus({
                idempotencyKey: k,
                seasonId: id as Id<"season">,
                status: "archived",
              }),
        );

      // teams / branches — structure admins; refuse while something live still hangs off them.
      return idempotent("archiveRecords", key, () => {
        requireStructureAdmin(u);
        const archived: string[] = [];
        const failed: { id: string; reason: string }[] = [];
        const archiveScope = (scopeId: string) => {
          const n = world.scopes.find((x) => x.id === scopeId);
          if (n) n.status = "archived";
        };
        for (const id of ids) {
          if (resource === "teams") {
            const t = world.teams.find((x) => x.id === id);
            if (!t) {
              failed.push({ id, reason: "Team not found" });
              continue;
            }
            const enrolled = world.enrollments.filter(
              (e) => e.teamId === id && e.endedOn === null,
            ).length;
            if (enrolled > 0) {
              failed.push({
                id,
                reason: `${t.name} has ${enrolled} athlete${enrolled === 1 ? "" : "s"} enrolled — transfer them first`,
              });
              continue;
            }
            t.status = "archived";
            archiveScope(t.scopeId);
          } else {
            const b = world.branches.find((x) => x.scopeId === id);
            if (!b) {
              failed.push({ id, reason: "Branch not found" });
              continue;
            }
            const live = world.teams.filter(
              (t) => t.branchScopeId === id && t.status === "active",
            ).length;
            if (live > 0) {
              failed.push({
                id,
                reason: `${b.name} still has ${live} active team${live === 1 ? "" : "s"} — archive or move them first`,
              });
              continue;
            }
            archiveScope(id);
          }
          archived.push(id);
        }
        return { archived, failed };
      });
    },

    setToken(t) {
      token = t;
    },

    async signIn({ email }) {
      await delay();
      const u = world.users.find((x) => x.email.toLowerCase() === email.trim().toLowerCase());
      if (!u || (personasOf(u).length === 0 && !world.consoleRoles.has(u.id)))
        throw new ApiError("unauthenticated", "No account with that email");
      token = `${TOKEN_PREFIX}${u.id}`;
      return { token };
    },

    async signOut() {
      token = null;
    },

    demoAccounts: () => run(() => world.demoAccounts),

    me: () =>
      run((): Me => {
        const u = currentUser();
        const personas = personasOf(u);
        const grants = eliteGrants(u);
        const consoleRole = world.consoleRoles.get(u.id) ?? null;
        const self = selfAthleteId(u);
        const s = staffOf(u);
        return {
          user: u,
          memberships: tenancy.memberships(u),
          activeTenantId: tenancy.activeTenantId(u),
          personas,
          grants,
          athleteId: self as Id<"athlete"> | null,
          staffId: s?.id ?? null,
          consoleRole,
        };
      }),

    tenantContext: () =>
      run(() => {
        currentUser();
        return {
          tenant: world.tenant,
          regions: world.regions,
          branches: world.branches,
          seasons: world.seasons,
          activeSeasonId: world.seasons.find((s) => s.status === "active")?.id ?? null,
        };
      }),

    announcements: () =>
      run(() => {
        currentUser();
        return [...world.announcements].sort(
          (a, b) =>
            Number(b.pinned) - Number(a.pinned) || b.publishedAt.localeCompare(a.publishedAt),
        );
      }),

    events: (q: EventQuery) =>
      run(() => {
        const u = currentUser();
        requirePersona(u, q.view);
        const own = ownAthletes(u, q.view);
        let teamIds = teamsFor(u, q.view);
        if (q.athleteId) {
          if (q.view !== "coach" && !own.has(q.athleteId))
            throw new ApiError("not_found", "Athlete not found");
          const theirs = teamsOfAthletes([q.athleteId]);
          teamIds = new Set([...teamIds].filter((t) => theirs.has(t)));
        }
        if (q.teamId) teamIds = new Set(teamIds.has(q.teamId) ? [q.teamId] : []);
        const from = new Date(q.from).getTime();
        const to = new Date(q.to).getTime();
        return world.events
          .filter(
            (e) =>
              teamIds.has(e.teamId) &&
              new Date(e.endsAt).getTime() >= from &&
              new Date(e.startsAt).getTime() <= to,
          )
          .map((e) => summarize(e, own));
      }),

    event: (id) =>
      run((): EventDetail => {
        const u = currentUser();
        const e = eventOr404(id);
        const view = canSeeEvent(u, e);
        if (!view) throw new ApiError("not_found", "Event not found");
        const manage = coachedTeamIds(u).has(e.teamId);
        const own = manage ? new Set<string>() : ownAthletes(u, view);
        const base = summarize(e, own);
        const visibleIds = manage ? rosterIds(e.teamId) : [...own];
        const coaches = world.assignments
          .filter((a) => a.teamId === e.teamId && a.endedOn === null)
          .map((a) => ({ ...world.staff.find((s) => s.id === a.staffId)!, role: a.role }));
        return {
          ...base,
          coaches,
          rsvps: eventRsvps(e.id, visibleIds).map((r) => ({
            ...r,
            athlete: athleteRef(athleteOr404(r.athleteId)),
          })),
          attendance: manage ? (world.attendance.get(e.id) ?? null) : null,
          canManage: manage,
          lastChasedAt: manage ? (world.chasedAt.get(e.id) ?? null) : null,
        };
      }),

    respondRsvp: (input) =>
      idempotent("respondRsvp", input.idempotencyKey, () => {
        const u = currentUser();
        const e = eventOr404(input.eventId);
        const mayAnswer = childIds(u).has(input.athleteId) || selfAthleteId(u) === input.athleteId;
        if (!mayAnswer)
          throw new ApiError("permission_denied", "You can only respond for your own children");
        // Graduated autonomy: an athlete answers for themselves only from the region's self-RSVP age.
        const selfBlocked = !childIds(u).has(input.athleteId)
          ? safety.selfRsvpBlocked(input.athleteId)
          : null;
        if (selfBlocked) throw new ApiError("permission_denied", selfBlocked);
        if (e.status !== "scheduled")
          throw new ApiError("failed_precondition", "This event is no longer open for RSVPs");
        if (new Date(e.startsAt) <= now())
          throw new ApiError("failed_precondition", "This event has already started");
        const key = rsvpKey(e.id, input.athleteId);
        const current = world.rsvps.get(key);
        if (!current) throw new ApiError("not_found", "No invitation for this athlete");
        if (current.status === input.status) return current;
        if (!canTransitionRsvp(current.status, input.status))
          throw new ApiError(
            "failed_precondition",
            `Can't change an RSVP from ${current.status} to ${input.status}`,
          );
        if (input.status === "cancelled" && !input.note?.trim())
          throw new ApiError("invalid_argument", "A reason is required to cancel");
        const next = {
          ...current,
          status: input.status,
          note: input.note?.trim() || null,
          respondedBy: u.id,
          respondedAt: now().toISOString(),
        };
        world.rsvps.set(key, next);
        return next;
      }),

    chaseRsvps: (input) =>
      idempotent("chaseRsvps", input.idempotencyKey, () => {
        const u = currentUser();
        const e = eventOr404(input.eventId);
        if (!coachedTeamIds(u).has(e.teamId))
          throw new ApiError("permission_denied", "Only this team's coaches can send reminders");
        const last = world.chasedAt.get(e.id);
        if (last && now().getTime() - new Date(last).getTime() < DAY)
          throw new ApiError(
            "resource_exhausted",
            "Reminders were already sent in the last 24 hours",
          );
        const pending = eventRsvps(e.id, rosterIds(e.teamId)).filter(
          (r) => r.status === "pending",
        ).length;
        world.chasedAt.set(e.id, now().toISOString());
        return { chased: pending };
      }),

    cancelEvent: (input) =>
      idempotent("cancelEvent", input.idempotencyKey, () => {
        const u = currentUser();
        const e = eventOr404(input.eventId);
        if (coachRole(u, e.teamId) !== "head_coach")
          throw new ApiError("permission_denied", "Only the head coach can cancel");
        if (e.status !== "scheduled")
          throw new ApiError("failed_precondition", "Only scheduled events can be cancelled");
        if (!input.reason.trim()) throw new ApiError("invalid_argument", "A reason is required");
        e.status = "cancelled";
        e.cancelReason = input.reason.trim();
        return e;
      }),

    coachToday: () =>
      run(() => {
        const u = currentUser();
        requirePersona(u, "coach");
        const teams = coachedTeamIds(u);
        const n = now();
        const start = new Date(n);
        start.setHours(0, 0, 0, 0);
        const end = new Date(start.getTime() + DAY);
        const mine = world.events.filter((e) => teams.has(e.teamId));
        const none = new Set<string>();
        const today = mine
          .filter((e) => new Date(e.startsAt) >= start && new Date(e.startsAt) < end)
          .map((e) => summarize(e, none));
        const upcoming = mine
          .filter(
            (e) =>
              new Date(e.startsAt) >= end &&
              new Date(e.startsAt) < new Date(end.getTime() + 7 * DAY) &&
              e.status === "scheduled",
          )
          .map((e) => summarize(e, none));
        const attendanceDue = mine
          .filter(
            (e) =>
              e.status !== "cancelled" &&
              new Date(e.startsAt) <= n &&
              new Date(e.startsAt) > new Date(n.getTime() - 7 * DAY),
          )
          .filter((e) => {
            const s = world.attendance.get(e.id);
            return !s || s.state === "draft" || s.state === "rejected";
          })
          .map((e) => summarize(e, none));
        const pendingRsvps = [...today, ...upcoming]
          .filter((s) => s.event.status === "scheduled")
          .reduce((sum, s) => sum + s.rsvp.pending, 0);
        return { today, upcoming, attendanceDue, pendingRsvps };
      }),

    myTeams: () =>
      run(() => {
        const u = currentUser();
        requirePersona(u, "coach");
        const s = staffOf(u)!;
        return world.assignments
          .filter((a) => a.staffId === s.id && a.endedOn === null)
          .map((a) => {
            const t = teamOr404(a.teamId);
            return {
              team: t,
              branchName: branchName(t.branchScopeId),
              role: a.role,
              athleteCount: rosterIds(t.id).length,
              nextEvent: nextEventFor(new Set([t.id]), new Set()),
            };
          });
      }),

    team: (id) =>
      run(() => {
        const u = currentUser();
        const t = teamOr404(id);
        const manage = coachedTeamIds(u).has(t.id);
        const member = [...personasOf(u)].some((p) => p !== "coach" && teamsFor(u, p).has(t.id));
        if (!manage && !member) throw new ApiError("not_found", "Team not found");
        const n = now().getTime();
        return {
          team: t,
          branchName: branchName(t.branchScopeId),
          seasonName: world.seasons.find((s) => s.id === t.seasonId)?.name ?? "",
          coaches: world.assignments
            .filter((a) => a.teamId === t.id && a.endedOn === null)
            .map((a) => ({ ...world.staff.find((s) => s.id === a.staffId)!, role: a.role })),
          roster: manage
            ? world.enrollments
                .filter((e) => e.teamId === t.id && e.endedOn === null)
                .map((en) => {
                  const a = athleteOr404(en.athleteId);
                  return {
                    athlete: a,
                    enrollment: en,
                    age: ageOn(a.dateOfBirth, now()),
                    attendanceRate: attendanceRate(a.id),
                  };
                })
                .sort((x, y) => x.athlete.firstName.localeCompare(y.athlete.firstName))
            : [],
          upcoming: world.events
            .filter((e) => e.teamId === t.id && new Date(e.endsAt).getTime() > n)
            .slice(0, 6)
            .map((e) => summarize(e, manage ? new Set() : ownAthletes(u, "family"))),
          canManage: manage,
        };
      }),

    athlete: (id) =>
      run((): AthleteDetail => {
        const u = currentUser();
        const a = athleteOr404(id);
        const teamIds = teamsOfAthletes([a.id]);
        const coach = [...teamIds].some((t) => coachedTeamIds(u).has(t));
        const guardian = childIds(u).has(a.id);
        const self = selfAthleteId(u) === a.id;
        if (!coach && !guardian && !self) throw new ApiError("not_found", "Athlete not found");
        const n = now().getTime();
        const recent = world.events
          .filter(
            (e) =>
              teamIds.has(e.teamId) && e.status === "completed" && new Date(e.endsAt).getTime() < n,
          )
          .slice(-8)
          .reverse()
          .map((e) => ({
            ...summarize(e, new Set([a.id])),
            attendance:
              world.attendance.get(e.id)?.marks.find((m) => m.athleteId === a.id)?.status ?? null,
          }));
        return {
          athlete: a,
          age: ageOn(a.dateOfBirth, now()),
          enrollments: activeEnrollments(a.id).map((en) => ({
            ...en,
            team: teamRef(teamOr404(en.teamId)),
          })),
          attendanceRate: attendanceRate(a.id),
          recent,
          canEditAttributes: coach,
          ...m2.athleteExtras(u, a),
        };
      }),

    attendance: (eventId) =>
      run(() => {
        const u = currentUser();
        const e = eventOr404(eventId);
        if (!coachedTeamIds(u).has(e.teamId)) throw new ApiError("not_found", "Event not found");
        return world.attendance.get(e.id) ?? prefillSheet(e);
      }),

    saveAttendance: (input) =>
      idempotent("saveAttendance", input.idempotencyKey, () => {
        const u = currentUser();
        const e = eventOr404(input.eventId);
        const role = coachRole(u, e.teamId);
        if (!role)
          throw new ApiError("permission_denied", "Only this team's coaches can take attendance");
        if (e.status === "cancelled")
          throw new ApiError("failed_precondition", "This event was cancelled");
        if (new Date(e.startsAt).getTime() - 30 * 60_000 > now().getTime())
          throw new ApiError("failed_precondition", "Attendance opens 30 minutes before the start");
        const existing = world.attendance.get(e.id) ?? prefillSheet(e);
        if (existing.state === "confirmed")
          throw new ApiError("failed_precondition", "Attendance is already confirmed");
        if (existing.version !== input.version)
          throw new ApiError(
            "aborted",
            "Someone else updated this register — reload and try again",
          );
        const roster = new Set(rosterIds(e.teamId));
        for (const m of input.marks)
          if (!roster.has(m.athleteId))
            throw new ApiError("invalid_argument", "Mark for an athlete not on this roster");
        const staffId = staffOf(u)!.id;
        const marks = existing.marks.map(
          (m) => input.marks.find((x) => x.athleteId === m.athleteId) ?? m,
        );
        const next: AttendanceSheet = input.submit
          ? {
              ...existing,
              marks,
              state: role === "head_coach" ? "confirmed" : "submitted",
              submittedBy: staffId,
              submittedAt: now().toISOString(),
              confirmedBy: role === "head_coach" ? staffId : null,
              version: existing.version + 1,
            }
          : { ...existing, marks, state: "draft", version: existing.version + 1 };
        world.attendance.set(e.id, next);
        if (input.submit && e.status === "scheduled" && new Date(e.endsAt) <= now())
          e.status = "completed";
        return next;
      }),

    updateAttributes: (input) =>
      idempotent("updateAttributes", input.idempotencyKey, () => {
        const u = currentUser();
        const en = world.enrollments.find((x) => x.id === input.enrollmentId);
        if (!en) throw new ApiError("not_found", "Enrollment not found");
        const role = world.consoleRoles.get(u.id);
        if (!coachedTeamIds(u).has(en.teamId) && role !== "owner" && role !== "admin")
          throw new ApiError(
            "permission_denied",
            "Only owners, admins and this team's coaches can assess",
          );
        validateAttributes(en.sportKey, input.values);
        en.attributes = { ...en.attributes, ...input.values };
        return en;
      }),

    family: () =>
      run(() => {
        const u = currentUser();
        requirePersona(u, "family");
        const kids = childIds(u);
        const children: ChildSummary[] = world.athletes
          .filter((a) => kids.has(a.id))
          .map((a) => {
            const m =
              world.memberships.find((x) => x.athleteId === a.id && x.status !== "cancelled") ??
              null;
            return {
              athlete: a,
              age: ageOn(a.dateOfBirth, now()),
              enrollments: activeEnrollments(a.id).map((en) => ({
                ...en,
                team: teamRef(teamOr404(en.teamId)),
              })),
              membership: m ? { ...m, plan: world.plans.find((p) => p.id === m.planId)! } : null,
              isPayer: m?.payerUserId === u.id,
              nextEvent: nextEventFor(teamsOfAthletes([a.id]), new Set([a.id])),
              attendanceRate: attendanceRate(a.id),
            };
          });
        return {
          children,
          guardians: m2.householdGuardians(u),
          openInvoices: world.invoices
            .filter(
              (i) =>
                kids.has(i.athleteId) && ["issued", "overdue", "partially_paid"].includes(i.status),
            )
            .sort((a, b) => a.dueOn.localeCompare(b.dueOn)),
          paymentMethods: world.paymentMethods.get(u.id) ?? [],
        };
      }),

    invoices: (q) =>
      run(() => {
        const u = currentUser();
        const kids = childIds(u);
        return world.invoices
          .filter((i) => kids.has(i.athleteId) && (!q?.status || i.status === q.status))
          .sort((a, b) => b.issuedOn.localeCompare(a.issuedOn));
      }),

    invoice: (id) =>
      run(() => {
        const u = currentUser();
        const i = world.invoices.find((x) => x.id === id);
        if (!i || !childIds(u).has(i.athleteId))
          throw new ApiError("not_found", "Invoice not found");
        return i;
      }),

    payInvoice: (input) =>
      idempotent("payInvoice", input.idempotencyKey, () => {
        const u = currentUser();
        const i = world.invoices.find((x) => x.id === input.invoiceId);
        if (!i || !childIds(u).has(i.athleteId))
          throw new ApiError("not_found", "Invoice not found");
        if (i.payerUserId !== u.id)
          throw new ApiError("permission_denied", "Only the designated payer can pay this invoice");
        if (!["issued", "overdue", "partially_paid"].includes(i.status))
          throw new ApiError("failed_precondition", "This invoice is not payable");
        if (!(world.paymentMethods.get(u.id) ?? []).some((p) => p.id === input.paymentMethodId))
          throw new ApiError("invalid_argument", "Unknown payment method");
        const invoiceBefore = { status: i.status, amountDue: i.amountDue, paidOn: i.paidOn };
        i.status = "paid";
        i.amountDue = { ...i.amountDue, amountMinor: 0 };
        i.paidOn = now().toISOString().slice(0, 10);
        recordAudit({
          action: "invoice.paid",
          target: { type: "invoice", id: i.id, label: i.number, athleteId: i.athleteId },
          before: invoiceBefore,
          after: { status: i.status, amountDue: i.amountDue, paidOn: i.paidOn },
          idempotencyKey: input.idempotencyKey,
        });
        const m = world.memberships.find((x) => x.id === i.membershipId);
        if (
          m?.status === "past_due" &&
          !world.invoices.some((x) => x.membershipId === m.id && x.status === "overdue")
        )
          m.status = "active";
        return i;
      }),

    updateMembership: (input) =>
      idempotent("updateMembership", input.idempotencyKey, () => {
        const u = currentUser();
        const m = world.memberships.find((x) => x.id === input.membershipId);
        if (!m || !childIds(u).has(m.athleteId))
          throw new ApiError("not_found", "Membership not found");
        if (m.payerUserId !== u.id)
          throw new ApiError("permission_denied", "Only the payer can change this membership");
        const bad = (why: string) => new ApiError("failed_precondition", why);
        switch (input.action) {
          case "pause":
            if (m.status !== "active") throw bad("Only an active membership can be paused");
            m.status = "paused";
            m.pausedAt = now().toISOString();
            break;
          case "resume":
            if (m.status !== "paused") throw bad("This membership isn't paused");
            m.status = "active";
            m.pausedAt = null;
            break;
          case "cancel_at_period_end":
            if (m.cancelAtPeriodEnd || !["active", "paused", "trialing"].includes(m.status))
              throw bad("This membership can't be cancelled");
            m.cancelAtPeriodEnd = true;
            break;
          case "reactivate":
            if (!m.cancelAtPeriodEnd) throw bad("This membership isn't set to cancel");
            m.cancelAtPeriodEnd = false;
            break;
        }
        return m;
      }),

    // --- console --------------------------------------------------------------------
    adminOverview: () =>
      run((): AdminOverview => {
        requireWorkspace(currentUser());
        const n = now();
        const DAYS = 86_400_000;
        const activeIds = new Set(
          world.enrollments.filter((e) => e.endedOn === null).map((e) => e.athleteId),
        );
        const monthKey = (d: string) => d.slice(0, 7);
        const thisMonth = monthKey(n.toISOString());
        const aed = (minor: number) => money(minor, world.tenant.reportingCurrency);
        const collectedIn = (m: string) =>
          world.invoices
            .filter((i) => i.paidOn && monthKey(i.paidOn) === m)
            .reduce((s, i) => s + i.total.amountMinor, 0);
        const invoicedIn = (m: string) =>
          world.invoices
            .filter((i) => monthKey(i.issuedOn) === m)
            .reduce((s, i) => s + i.total.amountMinor, 0);
        const open = world.invoices.filter((i) =>
          ["issued", "overdue", "partially_paid"].includes(i.status),
        );
        const rateBetween = (from: number, to: number): number | null => {
          let seen = 0;
          let present = 0;
          for (const e of world.events) {
            const t = new Date(e.startsAt).getTime();
            if (t < from || t >= to) continue;
            const sheet = world.attendance.get(e.id);
            if (!sheet || sheet.state !== "confirmed") continue;
            for (const m of sheet.marks) {
              if (m.status === "excused") continue;
              seen++;
              if (m.status === "present" || m.status === "late") present++;
            }
          }
          return seen ? Math.round((present / seen) * 100) : null;
        };
        const weekStart = new Date(n);
        weekStart.setHours(0, 0, 0, 0);
        weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
        const attendanceByWeek = Array.from({ length: 8 }, (_, i) => {
          const start = weekStart.getTime() - (7 - i) * 7 * DAYS;
          return {
            weekStart: new Date(start + 12 * 3600_000).toISOString().slice(0, 10),
            rate: rateBetween(start, start + 7 * DAYS),
          };
        });
        const revenueByMonth = Array.from({ length: 6 }, (_, i) => {
          const d = new Date(n.getFullYear(), n.getMonth() - (5 - i), 15);
          const m = monthKey(d.toISOString());
          return { month: m, collected: aed(collectedIn(m)), invoiced: aed(invoicedIn(m)) };
        });
        const bySport = new Map<string, number>();
        for (const t of world.teams)
          bySport.set(t.sportKey, (bySport.get(t.sportKey) ?? 0) + rosterIds(t.id).length);
        const start = new Date(n);
        start.setHours(0, 0, 0, 0);
        const none = new Set<string>();
        return {
          kpis: {
            activeAthletes: activeIds.size,
            // Teams of active seasons (upcoming seasons' squads aren't running yet).
            activeTeams: world.teams.filter(
              (t) => t.status === "active" && activeSeasonIds().has(t.seasonId),
            ).length,
            attendanceRate30d: rateBetween(n.getTime() - 30 * DAYS, n.getTime()),
            collectedThisMonth: aed(collectedIn(thisMonth)),
            outstanding: aed(open.reduce((s, i) => s + i.amountDue.amountMinor, 0)),
            overdueCount: open.filter((i) => i.status === "overdue").length,
            pendingRsvps: world.events
              .filter(
                (e) =>
                  e.status === "scheduled" &&
                  new Date(e.startsAt) > n &&
                  new Date(e.startsAt).getTime() < n.getTime() + 7 * DAYS,
              )
              .reduce(
                (s, e) =>
                  s +
                  eventRsvps(e.id, rosterIds(e.teamId)).filter((r) => r.status === "pending")
                    .length,
                0,
              ),
            trialists: world.memberships.filter((m) => m.status === "trialing").length,
          },
          attendanceByWeek,
          revenueByMonth,
          athletesBySport: [...bySport].map(([sportKey, athletes]) => ({
            sportKey: sportKey as Team["sportKey"],
            athletes,
          })),
          today: world.events
            .filter(
              (e) =>
                new Date(e.startsAt) >= start &&
                new Date(e.startsAt).getTime() < start.getTime() + DAYS,
            )
            .map((e) => summarize(e, none)),
          recentPayments: world.invoices
            .filter((i) => i.paidOn)
            .sort((a, b) => b.paidOn!.localeCompare(a.paidOn!))
            .slice(0, 8)
            .map(adminInvoiceRow),
        };
      }),

    adminAthletes: (q) =>
      run((): AdminAthleteRow[] => {
        const u = currentUser();
        requireConsoleOrCoach(u);
        const mine = coachScope(u);
        const rows = m2.athleteRows(q);
        return mine
          ? rows.filter((r) => activeEnrollments(r.athlete.id).some((e) => mine.has(e.teamId)))
          : rows;
      }),

    adminTeams: () =>
      run((): AdminTeamRow[] => {
        const u = currentUser();
        requireConsoleOrCoach(u);
        const mine = coachScope(u);
        const active = activeSeasonIds();
        return world.teams
          .filter((t) => active.has(t.seasonId) && (!mine || mine.has(t.id)))
          .map((t) => {
            const head = world.assignments.find(
              (a) => a.teamId === t.id && a.role === "head_coach" && a.endedOn === null,
            );
            const ids = rosterIds(t.id);
            const rates = ids.map(attendanceRate).filter((r): r is number => r !== null);
            return {
              team: t,
              branchName: branchName(t.branchScopeId),
              headCoach: head
                ? (world.staff.find((s) => s.id === head.staffId)?.displayName ?? null)
                : null,
              athleteCount: ids.length,
              attendanceRate: rates.length
                ? Math.round(rates.reduce((s, r) => s + r, 0) / rates.length)
                : null,
              nextEvent: nextEventFor(new Set([t.id]), new Set()),
            };
          });
      }),

    adminInvoices: (q) =>
      run((): AdminInvoiceRow[] => {
        requireWorkspace(currentUser());
        return world.invoices
          .filter((i) => !q?.status || i.status === q.status)
          .sort((a, b) => b.issuedOn.localeCompare(a.issuedOn) || b.number.localeCompare(a.number))
          .map(adminInvoiceRow);
      }),

    adminEvents: (q) =>
      run((): EventSummary[] => {
        const u = currentUser();
        requireConsoleOrCoach(u);
        const mine = coachScope(u);
        const from = new Date(q.from).getTime();
        const to = new Date(q.to).getTime();
        const none = new Set<string>();
        return world.events
          .filter(
            (e) =>
              (!q.teamId || e.teamId === q.teamId) &&
              (!q.kind || e.kind === q.kind) &&
              (!mine || mine.has(e.teamId)) &&
              new Date(e.endsAt).getTime() >= from &&
              new Date(e.startsAt).getTime() <= to,
          )
          .map((e) => summarize(e, none));
      }),

    adminStaff: () =>
      run((): AdminStaffRow[] => {
        requireWorkspace(currentUser());
        return world.staff.map((s) => {
          const u = world.users.find((x) => x.id === s.userId)!;
          return {
            staff: s,
            email: u.email,
            phone: u.phone,
            teams: world.assignments
              .filter((a) => a.staffId === s.id && a.endedOn === null)
              .map((a) => ({ ...teamRef(teamOr404(a.teamId)), role: a.role })),
          };
        });
      }),

    // --- console · structure & seasons (M1) ------------------------------------------
    adminStructure: () =>
      run((): AdminStructure => {
        const u = currentUser();
        requireWorkspace(u);
        const live = new Set(
          world.seasons
            .filter((s) => s.status === "active" || s.status === "upcoming")
            .map((s) => s.id as string),
        );
        const active = activeSeasonIds();
        const teamNode = (t: Team): StructureTeam => ({
          team: t,
          seasonName: world.seasons.find((s) => s.id === t.seasonId)?.name ?? "",
          athleteCount: rosterIds(t.id).length,
          headCoach: headCoachName(t.id),
        });
        const scopePath = (id: string) => world.scopes.find((x) => x.id === id)?.path ?? "";
        const organizations = world.organizations
          .slice()
          .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name))
          .map((o) => {
            const branches: StructureBranch[] = world.branches
              .filter((b) => b.organizationScopeId === o.scopeId && !isArchivedScope(b.scopeId))
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((b) => {
                const teams = world.teams
                  .filter((t) => t.branchScopeId === b.scopeId && live.has(t.seasonId))
                  .sort(
                    (x, y) => x.seasonId.localeCompare(y.seasonId) || x.name.localeCompare(y.name),
                  )
                  .map(teamNode);
                const current = teams.filter((t) => active.has(t.team.seasonId));
                return {
                  branch: b,
                  path: scopePath(b.scopeId),
                  region: world.regions.find((r) => r.id === b.regionId)!,
                  teamCount: current.length,
                  athleteCount: new Set(current.flatMap((t) => rosterIds(t.team.id))).size,
                  teams,
                };
              });
            const activeSeason = world.seasons.find(
              (s) => s.organizationScopeId === o.scopeId && s.status === "active",
            );
            return {
              organization: o,
              path: scopePath(o.scopeId),
              activeSeason: activeSeason ? { id: activeSeason.id, name: activeSeason.name } : null,
              branchCount: branches.length,
              teamCount: branches.reduce((n, b) => n + b.teamCount, 0),
              athleteCount: new Set(
                branches.flatMap((b) =>
                  b.teams
                    .filter((t) => active.has(t.team.seasonId))
                    .flatMap((t) => rosterIds(t.team.id)),
                ),
              ).size,
              branches,
            };
          });
        return {
          tenant: {
            id: world.tenant.id,
            name: world.tenant.name,
            businessType: world.tenant.businessType,
            reportingCurrency: world.tenant.reportingCurrency,
          },
          // Level words follow the tenant's renamed scope levels (Settings → Structure).
          terminology: levelTerminology(
            businessType(world.tenant.businessType).terminology,
            world.tenancy.scopeConfigs.get(world.tenant.id)?.labels,
          ),
          regions: world.regions.map((r) => ({
            ...r,
            branchCount: world.branches.filter((b) => b.regionId === r.id).length,
          })),
          organizations,
          canManage: canManageStructure(u),
        };
      }),

    adminSeasons: () =>
      run((): AdminSeasonList => {
        const u = currentUser();
        requireConsole(u);
        const ORDER = { active: 0, upcoming: 1, closed: 2, archived: 3 } as const;
        return {
          seasons: world.seasons
            .slice()
            .sort(
              (a, b) =>
                Number(isDefaultOrg(b.organizationScopeId)) -
                  Number(isDefaultOrg(a.organizationScopeId)) ||
                orgName(a.organizationScopeId).localeCompare(orgName(b.organizationScopeId)) ||
                ORDER[a.status] - ORDER[b.status] ||
                b.startsOn.localeCompare(a.startsOn),
            )
            .map(seasonRow),
          organizations: world.organizations.map((o) => ({
            scopeId: o.scopeId,
            name: o.name,
            isDefault: o.isDefault,
          })),
          canManage: canManageStructure(u),
        };
      }),

    adminSeason: (id) =>
      run((): AdminSeasonDetail => {
        const u = currentUser();
        requireConsole(u);
        const s = seasonOr404(id);
        const teams = world.teams.filter((t) => t.seasonId === s.id);
        const athletes = (ageGroup: string) =>
          teams
            .filter((t) => t.ageGroup.toLowerCase() === ageGroup.toLowerCase())
            .flatMap((t) => rosterIds(t.id))
            .map((aid) => athleteOr404(aid));
        return {
          ...seasonRow(s),
          windows: world.windows
            .filter((w) => w.seasonId === s.id)
            .sort((a, b) => a.opensAt.localeCompare(b.opensAt))
            .map((w) => ({
              ...w,
              state: registrationState(w, now()),
              scopeLabel: windowScopeLabel(w),
            })),
          ageRules: world.ageRules
            .filter((r) => r.seasonId === s.id)
            .sort((a, b) => a.maxAge - b.maxAge)
            .map((r) => {
              const list = athletes(r.ageGroup);
              return {
                ...r,
                athletes: list.length,
                eligible: list.filter((a) => isEligible(a.dateOfBirth, r)).length,
              };
            }),
          teams: teams
            .slice()
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((t) => ({
              team: t,
              branchName: branchName(t.branchScopeId),
              athleteCount: rosterIds(t.id).length,
            })),
          rolloverTargets: world.seasons
            .filter((t) => checkRollover(s, t) === null)
            .map((t) => ({ id: t.id, name: t.name, startsOn: t.startsOn })),
          canManage: canManageStructure(u),
        };
      }),

    adminRolloverPreview: (q) =>
      run((): RolloverPreview => {
        requireConsole(currentUser());
        const { from, to, plan } = rolloverItems(q.fromSeasonId, q.toSeasonId);
        return {
          from: { id: from.id, name: from.name },
          to: { id: to.id, name: to.name },
          items: plan.map((item) => ({
            ...item,
            branchName: branchName(item.branchScopeId),
            athletes: rosterIds(item.sourceTeamId).length,
          })),
        };
      }),

    adminSports: () =>
      run((): AdminSports => {
        const u = currentUser();
        requireConsole(u);
        const overlay = world.tenant.sports;
        const sports = REGISTRY_SPORTS.map((key): AdminSportRow => {
          const cfg = sport(key);
          const active = activeEnrollmentsForSport(key);
          const enabled = isSportEnabled(key, overlay);
          return {
            sportKey: key,
            name: cfg.name,
            capabilities: cfg.capabilities,
            enabled,
            defaults: cfg.terminology,
            overrides: overlay.find((o) => o.sportKey === key)?.terminology ?? {},
            terminology: resolveTerminology(key, overlay),
            activeEnrollments: active,
            teamCount: world.teams.filter((t) => t.sportKey === key && t.status === "active")
              .length,
            branches: world.branches.filter((b) => b.sports.includes(key)).map((b) => b.name),
            disableBlockedReason: enabled ? checkSportDisable(key, active) : null,
          };
        }).sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name));
        return { sports, canManage: canManageStructure(u) };
      }),

    createSeason: (input) => {
      const u = currentUser();
      return idempotent("createSeason", input.idempotencyKey, () => {
        requireStructureAdmin(u);
        const org =
          input.organizationScopeId ?? world.organizations.find((o) => o.isDefault)!.scopeId;
        if (!world.organizations.some((o) => o.scopeId === org))
          throw new ApiError("not_found", "Organization not found");
        const draft = {
          organizationScopeId: org,
          name: input.name.trim(),
          startsOn: input.startsOn,
          endsOn: input.endsOn,
          ageCutoff: input.ageCutoff,
        };
        const why = validateSeason(draft, world.seasons);
        if (why) throw new ApiError("invalid_argument", why);
        const season: Season = {
          id: `sea_${scopeLabel(draft.name)}_${world.seasons.length + 1}` as Id<"season">,
          ...draft,
          status: "upcoming",
          registrationOpensAt: null,
          registrationClosesAt: null,
        };
        world.seasons.push(season);
        recordAudit({
          action: "season.created",
          target: { type: "season", id: season.id, label: season.name },
          after: season,
          scopePath: audit.scopePathOf(season.organizationScopeId),
          idempotencyKey: input.idempotencyKey,
        });
        return season;
      });
    },

    updateSeasonStatus: (input) => {
      const u = currentUser();
      return idempotent("updateSeasonStatus", input.idempotencyKey, () => {
        requireStructureAdmin(u);
        const s = seasonOr404(input.seasonId);
        const why = checkSeasonTransition(s, input.status, world.seasons);
        if (why) throw new ApiError("failed_precondition", why);
        recordAudit({
          action: "season.status_changed",
          target: { type: "season", id: s.id, label: s.name },
          before: { status: s.status },
          after: { status: input.status },
          scopePath: audit.scopePathOf(s.organizationScopeId),
          idempotencyKey: input.idempotencyKey,
        });
        s.status = input.status;
        // A closed season's squads are history; they stay readable, archived.
        if (input.status === "closed" || input.status === "archived")
          for (const t of world.teams) if (t.seasonId === s.id) t.status = "archived";
        return s;
      });
    },

    upsertRegistrationWindow: (input) => {
      const u = currentUser();
      return idempotent("upsertRegistrationWindow", input.idempotencyKey, () => {
        requireStructureAdmin(u);
        const s = seasonOr404(input.seasonId);
        const existing = input.windowId
          ? world.windows.find((w) => w.id === input.windowId && w.seasonId === s.id)
          : undefined;
        if (input.windowId && !existing)
          throw new ApiError("not_found", "Registration window not found");
        const scope = input.scope;
        if (
          scope.kind === "team" &&
          !world.teams.some((t) => t.id === scope.teamId && t.seasonId === s.id)
        )
          throw new ApiError("invalid_argument", `That team isn't part of ${s.name}`);
        if (scope.kind === "programme" && !isSportEnabled(scope.sportKey, world.tenant.sports))
          throw new ApiError("invalid_argument", `${sport(scope.sportKey).name} isn't enabled`);
        const draft = {
          name: input.name.trim(),
          opensAt: input.opensAt,
          closesAt: input.closesAt,
          capacity: input.capacity,
          scope,
          registered: existing?.registered ?? 0,
        };
        const why = validateRegistrationWindow(draft, s);
        if (why)
          throw new ApiError(
            s.status === "closed" || s.status === "archived"
              ? "failed_precondition"
              : "invalid_argument",
            why,
          );
        let w: RegistrationWindow;
        if (existing) {
          Object.assign(existing, draft);
          w = existing;
        } else {
          w = {
            id: `win_${world.windows.length + 1}_${s.id.slice(4)}` as Id<"window">,
            seasonId: s.id,
            ...draft,
          };
          world.windows.push(w);
        }
        syncSeasonSpan(s.id);
        return w;
      });
    },

    upsertAgeRule: (input) => {
      const u = currentUser();
      return idempotent("upsertAgeRule", input.idempotencyKey, () => {
        requireStructureAdmin(u);
        const s = seasonOr404(input.seasonId);
        if (s.status === "closed" || s.status === "archived")
          throw new ApiError(
            "failed_precondition",
            `${s.name} is ${s.status} — its age rules are fixed`,
          );
        const existing = input.ruleId
          ? world.ageRules.find((r) => r.id === input.ruleId && r.seasonId === s.id)
          : undefined;
        if (input.ruleId && !existing) throw new ApiError("not_found", "Age rule not found");
        const draft = {
          ageGroup: input.ageGroup.trim().toUpperCase(),
          cutoff: input.cutoff ?? s.ageCutoff,
          minAge: input.minAge,
          maxAge: input.maxAge,
        };
        const why = validateAgeRule(
          { ...draft, ...(existing ? { id: existing.id } : {}) },
          world.ageRules.filter((r) => r.seasonId === s.id),
        );
        if (why) throw new ApiError("invalid_argument", why);
        let r: AgeRule;
        if (existing) {
          Object.assign(existing, draft);
          r = existing;
        } else {
          r = {
            id: `agr_${world.ageRules.length + 1}_${s.id.slice(4)}` as Id<"ageRule">,
            seasonId: s.id,
            ...draft,
          };
          world.ageRules.push(r);
        }
        return r;
      });
    },

    rolloverSeason: (input) => {
      const u = currentUser();
      return idempotent("rolloverSeason", input.idempotencyKey, () => {
        requireStructureAdmin(u);
        const { to, plan } = rolloverItems(input.fromSeasonId, input.toSeasonId);
        const wanted = input.teamIds ? new Set<string>(input.teamIds) : null;
        if (wanted)
          for (const id of wanted)
            if (!plan.some((p) => p.sourceTeamId === id))
              throw new ApiError("invalid_argument", `Team ${id} isn't in the plan`);
        const created: Team[] = [];
        for (const item of plan) {
          if (item.action !== "create" || (wanted && !wanted.has(item.sourceTeamId))) continue;
          const branch = world.scopes.find((x) => x.id === item.branchScopeId)!;
          let label = `${scopeLabel(item.name)}_${to.id.slice(4)}`;
          while (world.scopes.some((x) => x.path === `${branch.path}.${label}`)) label += "_x";
          const id = `tea_${label}` as Id<"team">;
          const team: Team = {
            id,
            scopeId: `scp_${id}` as Id<"scope">,
            scopePath: `${branch.path}.${label}`,
            branchScopeId: item.branchScopeId,
            seasonId: to.id,
            name: item.name,
            sportKey: item.sportKey,
            ageGroup: item.ageGroup,
            level: item.level,
            capacity: item.capacity,
            status: "active",
          };
          world.teams.push(team);
          world.scopes.push({
            id: team.scopeId,
            type: "team",
            name: team.name,
            path: team.scopePath,
            parentId: branch.id,
          });
          created.push(team);
        }
        return {
          created,
          skipped: plan.filter(
            (p) => p.action === "skip" || (wanted !== null && !wanted.has(p.sourceTeamId)),
          ),
        };
      });
    },

    setSportEnabled: (input) => {
      const u = currentUser();
      return idempotent("setSportEnabled", input.idempotencyKey, () => {
        requireStructureAdmin(u);
        if (!REGISTRY_SPORTS.includes(input.sportKey))
          throw new ApiError("invalid_argument", `"${input.sportKey}" is not a registry sport`);
        const current = world.tenant.sports.find((o) => o.sportKey === input.sportKey);
        if (!input.enabled) {
          const why = checkSportDisable(input.sportKey, activeEnrollmentsForSport(input.sportKey));
          if (why) throw new ApiError("failed_precondition", why);
        }
        recordAudit({
          action: "sport.toggled",
          target: { type: "sport", id: input.sportKey, label: sport(input.sportKey).name },
          before: { enabled: current?.enabled ?? false },
          after: { enabled: input.enabled },
          idempotencyKey: input.idempotencyKey,
        });
        return setOverlay({ ...current, sportKey: input.sportKey, enabled: input.enabled });
      });
    },

    setSportTerminology: (input) => {
      const u = currentUser();
      return idempotent("setSportTerminology", input.idempotencyKey, () => {
        requireStructureAdmin(u);
        if (!REGISTRY_SPORTS.includes(input.sportKey))
          throw new ApiError("invalid_argument", `"${input.sportKey}" is not a registry sport`);
        const why = validateTerminologyOverrides(input.terminology);
        if (why) throw new ApiError("invalid_argument", why);
        const current = world.tenant.sports.find((o) => o.sportKey === input.sportKey);
        const overrides = normalizeTerminologyOverrides(input.sportKey, input.terminology);
        const row: TenantSport = { sportKey: input.sportKey, enabled: current?.enabled ?? false };
        recordAudit({
          action: "sport.terminology_changed",
          target: { type: "sport", id: input.sportKey, label: sport(input.sportKey).name },
          before: { terminology: current?.terminology ?? {} },
          after: { terminology: overrides },
          idempotencyKey: input.idempotencyKey,
        });
        return setOverlay(Object.keys(overrides).length ? { ...row, terminology: overrides } : row);
      });
    },

    upsertBranch: (input) => {
      const u = currentUser();
      return idempotent("upsertBranch", input.idempotencyKey, () => {
        requireStructureAdmin(u);
        const existing = input.scopeId
          ? world.branches.find((b) => b.scopeId === input.scopeId)
          : undefined;
        if (input.scopeId && !existing) throw new ApiError("not_found", "Branch not found");
        const draft = {
          organizationScopeId: input.organizationScopeId,
          regionId: input.regionId,
          name: input.name.trim(),
          address: input.address.trim(),
          city: input.city.trim(),
          sports: [...new Set(input.sports)],
          capacity: input.capacity,
          facilities: input.facilities.map((f) => f.trim()).filter(Boolean),
        };
        const why = validateBranch(
          { ...draft, sports: input.sports, ...(existing ? { scopeId: existing.scopeId } : {}) },
          world,
        );
        if (why) throw new ApiError("invalid_argument", why);
        if (existing) {
          if (existing.organizationScopeId !== draft.organizationScopeId)
            throw new ApiError(
              "failed_precondition",
              "Moving a branch to another organization re-homes its teams and grants — not supported yet",
            );
          const orphaned = world.teams.find(
            (t) =>
              t.branchScopeId === existing.scopeId &&
              t.status === "active" &&
              !draft.sports.includes(t.sportKey),
          );
          if (orphaned)
            throw new ApiError(
              "failed_precondition",
              `${orphaned.name} still plays ${sport(orphaned.sportKey).name} here — keep the sport or move the team first`,
            );
          const inUse = world.teams
            .filter((t) => t.branchScopeId === existing.scopeId && t.status === "active")
            .flatMap((t) => rosterIds(t.id)).length;
          if (draft.capacity !== null && draft.capacity < inUse)
            throw new ApiError(
              "failed_precondition",
              `${inUse} athletes already train here — capacity can't be lower`,
            );
          const branchBefore = auditSnapshot(existing);
          Object.assign(existing, draft);
          const node = world.scopes.find((x) => x.id === existing.scopeId);
          if (node) node.name = draft.name;
          recordAudit({
            action: "branch.saved",
            target: { type: "branch", id: existing.scopeId, label: existing.name },
            before: branchBefore,
            after: existing,
            scopePath: audit.scopePathOf(existing.scopeId),
            idempotencyKey: input.idempotencyKey,
          });
          return existing;
        }
        assertPlanRoom(world, "branches", world.branches.length);
        const org = world.scopes.find((x) => x.id === draft.organizationScopeId)!;
        let label = scopeLabel(draft.name);
        while (world.scopes.some((x) => x.path === `${org.path}.${label}`)) label += "_2";
        const scopeId = `scp_${label}` as Id<"scope">;
        world.scopes.push({
          id: scopeId,
          type: "branch",
          name: draft.name,
          path: `${org.path}.${label}`,
          parentId: org.id,
        });
        const branch: Branch = { scopeId, ...draft };
        world.branches.push(branch);
        recordAudit({
          action: "branch.saved",
          target: { type: "branch", id: scopeId, label: branch.name },
          before: null,
          after: branch,
          scopePath: audit.scopePathOf(scopeId),
          idempotencyKey: input.idempotencyKey,
        });
        return branch;
      });
    },
  };

  return client;
}
