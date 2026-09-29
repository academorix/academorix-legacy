import { isTeamScopedConsoleRole } from "@academorix/iam";
/**
 * The fixture adapter's Athletes module (M2): reads and writes for athlete
 * profiles, guardians + consents, documents, enrollments, transfers, bulk
 * operations and CSV import. It enforces what the Encore `athletes` service
 * will — role gates, guardian-only self-service, append-only history,
 * idempotency — using the pure rules in `@academorix/domain`.
 */
import {
  ageGroupFor,
  ageOn,
  ATHLETE_STATUS_ACTIONS,
  buildCareerTimeline,
  checkAthleteStatusChange,
  checkEligibility,
  checkEndEnrollment,
  checkEnrollment,
  checkGuardianRemoval,
  checkTransferCompletion,
  checkTransferRequest,
  checkTransferTransition,
  CONSENT_KINDS,
  daysBetween,
  DEFAULT_COMMUNICATION,
  defaultCarryOver,
  documentAlerts,
  documentStatus,
  DOCUMENT_TYPES,
  effectiveConsents,
  isEmail,
  isIsoDate,
  maskDocumentNumber,
  normalizeGuardianOrder,
  OPEN_TRANSFER_STATUSES,
  orderGuardians,
  planTransferCompletion,
  RELATIONSHIPS,
  requirementsFor,
  scopeLabel,
  sport,
  statusAfter,
  toIsoDate,
  transferKind,
  validateAthleteDraft,
  validateAthleteImport,
  validateCommunicationPrefs,
  validateDocumentDraft,
  worstEligibility,
  money,
  type Athlete,
  type AthleteDocument,
  type AthleteStatusAction,
  type AthleteTransfer,
  type ConsentKind,
  type DocumentDraft,
  type EligibilityResult,
  type Enrollment,
  type GuardianIdentity,
  type GuardianLink,
  type Id,
  type ImportReport,
  type Invoice,
  type Membership,
  type Persona,
  type Relationship,
  type Role,
  type Team,
  type User,
} from "@academorix/domain";

import {
  AGE_OVERRIDE_ROLES,
  ATHLETE_STATUS_ROLES,
  ATHLETE_WRITE_ROLES,
  CONSOLE_ROLES,
  TRANSFER_APPROVER_ROLES,
  TRANSFER_REQUEST_ROLES,
  type AcademorixClient,
  type AdminAthleteDetail,
  type AdminAthleteQuery,
  type AdminAthleteRow,
  type AthleteEligibility,
  type ConsentSummary,
  type DocumentView,
  type GuardianView,
  type HouseholdGuardian,
  type TeamRef,
  type TransferView,
} from "../client";
import { ApiError } from "../errors";
import { buildHouseholds, pageHouseholds, type HouseholdMember } from "../households";
import { assertPlanRoom } from "./signup";
import type { World } from "./world";
import { auditSnapshot, type RecordAudit } from "./audit";

export interface AthleteModuleContext {
  /** Records an audit event for a write (see fixtures/audit.ts). Optional so modules test alone. */
  recordAudit?: RecordAudit;
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
  teamRef: (t: Team) => TeamRef;
  teamOr404: (id: string) => Team;
  athleteOr404: (id: string) => Athlete;
  branchName: (scopeId: string) => string;
  userName: (id: string) => string;
  attendanceRate: (athleteId: string) => number | null;
  childIds: (u: User) => Set<string>;
  coachedTeamIds: (u: User) => Set<string>;
  selfAthleteId: (u: User) => string | null;
  activeEnrollments: (athleteId: string) => Enrollment[];
  rosterIds: (teamId: string) => string[];
}

type M2Methods = Pick<
  AcademorixClient,
  | "adminAthletePage"
  | "adminHouseholds"
  | "adminAthlete"
  | "athleteTimeline"
  | "adminTransfers"
  | "adminEligibilityPreview"
  | "adminTransferPreview"
  | "adminPlans"
  | "createAthlete"
  | "updateAthlete"
  | "setAthleteStatus"
  | "bulkUpdateAthletes"
  | "importAthletes"
  | "upsertGuardianLink"
  | "removeGuardianLink"
  | "setConsents"
  | "setGuardianPreferences"
  | "addDocument"
  | "updateDocument"
  | "verifyDocument"
  | "enrollAthlete"
  | "endEnrollment"
  | "requestTransfer"
  | "decideTransfer"
  | "completeTransfer"
>;

const MAX_BULK = 200;

export function athleteModule(ctx: AthleteModuleContext) {
  const { world, now, currentUser, run, idempotent } = ctx;
  const today = () => toIsoDate(now());
  const bad = (why: string) => new ApiError("failed_precondition", why);
  const invalid = (why: string) => new ApiError("invalid_argument", why);
  /** The academy's plan (Free stops at 5 athletes): counted before anything is written. */
  const liveAthletes = () => world.athletes.filter((a) => a.status !== "archived").length;
  const athleteRoom = (adding = 1) => assertPlanRoom(world, "athletes", liveAthletes(), adding);
  // --- audit: every main write records who changed what (fixtures/audit.ts) -------
  const audit = (input: Parameters<RecordAudit>[0]) => void ctx.recordAudit?.(input);
  const athleteTarget = (a: Athlete) => ({
    type: "athlete" as const,
    id: a.id,
    label: `${a.firstName} ${a.lastName}`,
    athleteId: a.id,
  });
  const linkOf = (athleteId: string, userId: string) =>
    world.guardians.find((l) => l.athleteId === athleteId && l.userId === userId);

  // --- roles & visibility ----------------------------------------------------------
  const roleOf = (u: User): Role | null => {
    const r = world.consoleRoles.get(u.id) ?? null;
    return r && (CONSOLE_ROLES as readonly string[]).includes(r) ? r : null;
  };
  const has = (u: User, roles: readonly Role[]) => {
    const r = roleOf(u);
    return r !== null && roles.includes(r);
  };
  const requireConsole = (u: User) => {
    if (!roleOf(u)) throw new ApiError("permission_denied", "This account has no console access");
  };
  /** A team-scoped console role (coach): console access, but only to their teams' athletes. */
  const teamScoped = (u: User) => isTeamScopedConsoleRole(world.consoleRoles.get(u.id));
  const requireConsoleOrCoach = (u: User) => {
    if (!teamScoped(u)) requireConsole(u);
  };
  const requireRoles = (u: User, roles: readonly Role[], what: string) => {
    requireConsole(u);
    if (!has(u, roles)) throw new ApiError("permission_denied", `Your role can't ${what}`);
  };
  const isGuardianOf = (u: User, athleteId: string) => ctx.childIds(u).has(athleteId);
  const coachesAthlete = (u: User, athleteId: string) => {
    const mine = ctx.coachedTeamIds(u);
    return ctx.activeEnrollments(athleteId).some((e) => mine.has(e.teamId));
  };
  /** Who may see this athlete at all; everyone else gets `not_found` (no existence leak). */
  const canSee = (u: User, athleteId: string) =>
    roleOf(u) !== null ||
    isGuardianOf(u, athleteId) ||
    coachesAthlete(u, athleteId) ||
    ctx.selfAthleteId(u) === athleteId;
  const visibleAthlete = (u: User, id: string): Athlete => {
    const a = world.athletes.find((x) => x.id === id);
    if (!a || !canSee(u, a.id)) throw new ApiError("not_found", "Athlete not found");
    return a;
  };
  /** A guardian acting on their own child, or staff with a write role. */
  const guardianOrStaff = (u: User, athleteId: string, what: string): "guardian" | "staff" => {
    visibleAthlete(u, athleteId);
    if (isGuardianOf(u, athleteId)) return "guardian";
    if (has(u, ATHLETE_WRITE_ROLES)) return "staff";
    throw new ApiError(
      "permission_denied",
      `Only the athlete's guardians or the front desk can ${what}`,
    );
  };

  // --- lookups ---------------------------------------------------------------------
  const seasonOf = (t: Team) => world.seasons.find((s) => s.id === t.seasonId) ?? null;
  const seasonName = (id: string) => world.seasons.find((s) => s.id === id)?.name ?? "";
  const enrollmentOr404 = (id: string) => {
    const e = world.enrollments.find((x) => x.id === id);
    if (!e) throw new ApiError("not_found", "Enrollment not found");
    return e;
  };
  const transferOr404 = (id: string) => {
    const t = world.transfers.find((x) => x.id === id);
    if (!t) throw new ApiError("not_found", "Transfer not found");
    return t;
  };
  const documentOr404 = (id: string) => {
    const d = world.documents.find((x) => x.id === id);
    if (!d) throw new ApiError("not_found", "Document not found");
    return d;
  };
  const docsOf = (athleteId: string) => world.documents.filter((d) => d.athleteId === athleteId);
  const linksOf = (athleteId: string) => world.guardians.filter((g) => g.athleteId === athleteId);
  const liveMembership = (athleteId: string) =>
    world.memberships.find((m) => m.athleteId === athleteId && m.status !== "cancelled") ?? null;
  const payerIds = (athleteId: string) =>
    world.memberships
      .filter((m) => m.athleteId === athleteId && m.status !== "cancelled")
      .map((m) => m.payerUserId as string);
  const clearanceOf = (athleteId: string) => world.medicalClearance.get(athleteId) ?? "unknown";
  const ageRuleFor = (t: Team) =>
    world.ageRules.find(
      (r) => r.seasonId === t.seasonId && r.ageGroup.toLowerCase() === t.ageGroup.toLowerCase(),
    ) ?? null;
  const openTransfersOf = (athleteId: string) =>
    world.transfers.filter(
      (t) => t.athleteId === athleteId && OPEN_TRANSFER_STATUSES.includes(t.status),
    );

  // --- views -----------------------------------------------------------------------
  const guardianUser = (id: string) => {
    const g = world.users.find((x) => x.id === id)!;
    return {
      id: g.id,
      firstName: g.firstName,
      lastName: g.lastName,
      phone: g.phone,
      email: g.email,
    };
  };
  const guardianViews = (athleteId: string): GuardianView[] => {
    const payers = payerIds(athleteId);
    return orderGuardians(linksOf(athleteId)).map((g) => ({
      ...g,
      user: guardianUser(g.userId),
      isPayer: payers.includes(g.userId),
    }));
  };
  const guardianView = (athleteId: string, userId: string) =>
    guardianViews(athleteId).find((g) => g.userId === userId)!;
  const consentSummary = (athleteId: string): ConsentSummary => {
    const eff = effectiveConsents(linksOf(athleteId));
    const out = {} as ConsentSummary;
    for (const k of CONSENT_KINDS)
      out[k] = { ...eff[k], byName: eff[k].by ? ctx.userName(eff[k].by!) : null };
    return out;
  };
  const documentView = (d: AthleteDocument, u: User): DocumentView => {
    const { number, ...rest } = d;
    return {
      ...rest,
      typeLabel: DOCUMENT_TYPES[d.type].label,
      numberMasked: maskDocumentNumber(number),
      status: documentStatus(d, today()),
      daysToExpiry: d.expiresOn ? daysBetween(today(), d.expiresOn) : null,
      uploadedByName: ctx.userName(d.uploadedBy),
      verifiedByName: d.verifiedBy ? ctx.userName(d.verifiedBy) : null,
      canEdit:
        has(u, ATHLETE_WRITE_ROLES) ||
        (isGuardianOf(u, d.athleteId) && d.uploadedBy === u.id && d.verifiedAt === null),
    };
  };
  const documentViews = (athleteId: string, u: User) =>
    docsOf(athleteId)
      .map((d) => documentView(d, u))
      .sort((a, b) => (a.expiresOn ?? "9999").localeCompare(b.expiresOn ?? "9999"));

  const eligibilityFor = (
    a: Pick<Athlete, "id" | "dateOfBirth">,
    t: Team,
    docs: readonly Pick<AthleteDocument, "id" | "type" | "expiresOn">[] = docsOf(a.id),
    clearance = clearanceOf(a.id),
  ): EligibilityResult =>
    checkEligibility({
      dateOfBirth: a.dateOfBirth,
      ageGroup: t.ageGroup,
      ageRule: ageRuleFor(t),
      documents: docs,
      requirements: requirementsFor(world.documentRequirements, {
        sportKey: t.sportKey,
        seasonId: t.seasonId,
      }),
      medicalClearance: clearance,
      today: today(),
    });
  const athleteEligibility = (a: Athlete): AthleteEligibility => {
    const placements = ctx.activeEnrollments(a.id).map((e) => {
      const t = ctx.teamOr404(e.teamId);
      return {
        enrollmentId: e.id,
        team: ctx.teamRef(t),
        seasonId: t.seasonId,
        seasonName: seasonName(t.seasonId),
        result: eligibilityFor(a, t),
      };
    });
    return {
      status: worstEligibility(placements.map((p) => p.result.status)),
      medicalClearance: clearanceOf(a.id),
      placements,
    };
  };
  const ageFailure = (r: EligibilityResult) =>
    r.checks.find((c) => c.key === "age" && c.state === "fail");

  const transferView = (t: AthleteTransfer, u: User): TransferView => {
    const from = ctx.teamOr404(t.fromTeamId);
    const to = ctx.teamOr404(t.toTeamId);
    const approver = has(u, TRANSFER_APPROVER_ROLES);
    const completeWhy = OPEN_TRANSFER_STATUSES.includes(t.status)
      ? checkTransferCompletion(t, today())
      : null;
    return {
      ...t,
      athleteName: athleteName(t.athleteId),
      fromTeam: ctx.teamRef(from),
      toTeam: ctx.teamRef(to),
      fromBranchName: ctx.branchName(t.fromBranchScopeId),
      toBranchName: ctx.branchName(t.toBranchScopeId),
      toSeasonName: seasonName(to.seasonId),
      requestedByName: ctx.userName(t.requestedBy),
      decidedByName: t.decidedBy ? ctx.userName(t.decidedBy) : null,
      canDecide: approver && t.status === "requested",
      canComplete: approver && t.status === "approved" && completeWhy === null,
      completeBlockedReason: approver ? completeWhy : null,
    };
  };
  const athleteName = (id: string) => {
    const a = world.athletes.find((x) => x.id === id);
    return a ? `${a.firstName} ${a.lastName}` : "Unknown";
  };

  const timelineOf = (athleteId: string) =>
    buildCareerTimeline({
      enrollments: world.enrollments
        .filter((e) => e.athleteId === athleteId)
        .map((e) => {
          const t = ctx.teamOr404(e.teamId);
          return {
            ...e,
            teamName: t.name,
            branchName: ctx.branchName(t.branchScopeId),
            seasonName: seasonName(e.seasonId),
          };
        }),
      transfers: world.transfers
        .filter((t) => t.athleteId === athleteId)
        .map((t) => ({
          ...t,
          fromTeamName: ctx.teamOr404(t.fromTeamId).name,
          toTeamName: ctx.teamOr404(t.toTeamId).name,
          fromBranchName: ctx.branchName(t.fromBranchScopeId),
          toBranchName: ctx.branchName(t.toBranchScopeId),
        })),
      statusChanges: world.statusChanges.filter((s) => s.athleteId === athleteId),
      awards: [],
    });

  /** Unique required documents missing (or expired) across the athlete's placements. */
  const missingDocs = (e: AthleteEligibility) =>
    new Set(
      e.placements.flatMap((p) =>
        p.result.requirements.filter((r) => r.state === "missing").map((r) => r.id),
      ),
    ).size;

  const adminRow = (a: Athlete): AdminAthleteRow => {
    const active = ctx.activeEnrollments(a.id);
    const teams = active.map((en) => ctx.teamOr404(en.teamId));
    const mem = liveMembership(a.id);
    const elig = athleteEligibility(a);
    const alerts = documentAlerts(docsOf(a.id), today());
    const open = openTransfersOf(a.id)[0];
    const branchIds = [...new Set(teams.map((t) => t.branchScopeId as string))];
    return {
      athlete: a,
      age: ageOn(a.dateOfBirth, now()),
      teams: teams.map(ctx.teamRef),
      guardians: orderGuardians(linksOf(a.id)).map((g) => {
        const gu = world.users.find((x) => x.id === g.userId)!;
        return {
          name: `${gu.firstName} ${gu.lastName}`,
          phone: gu.phone,
          email: gu.email,
          isPayer: mem?.payerUserId === gu.id,
          userId: gu.id,
          relationship: g.relationship,
          isPrimary: g.isPrimary,
        };
      }),
      membershipStatus: mem?.status ?? null,
      attendanceRate: ctx.attendanceRate(a.id),
      sports: [...new Set(teams.map((t) => t.sportKey))],
      branches: branchIds.map((id) => ({ scopeId: id as Id<"scope">, name: ctx.branchName(id) })),
      eligibility: elig.status,
      documentAlerts: { ...alerts, missing: missingDocs(elig) },
      openTransfer: open
        ? { id: open.id, status: open.status, toTeamName: ctx.teamOr404(open.toTeamId).name }
        : null,
      balance: balanceOf(a.id),
      lastAttendedOn: lastAttendedOn(a.id),
    };
  };

  /** Sum of `amountDue` over open invoices (one currency per athlete in practice). */
  const OPEN_INVOICE = new Set(["issued", "partially_paid", "overdue"]);
  function balanceOf(athleteId: string) {
    const open = world.invoices.filter(
      (i) => i.athleteId === athleteId && OPEN_INVOICE.has(i.status) && i.amountDue.amountMinor > 0,
    );
    if (!open.length) return null;
    return money(
      open.reduce((s, i) => s + i.amountDue.amountMinor, 0),
      open[0]!.amountDue.currency,
    );
  }
  function lastAttendedOn(athleteId: string) {
    let last: string | null = null;
    for (const sheet of world.attendance.values()) {
      if (sheet.state !== "confirmed") continue;
      const m = sheet.marks.find((x) => x.athleteId === athleteId);
      if (!m || (m.status !== "present" && m.status !== "late")) continue;
      const ev = world.events.find((e) => e.id === sheet.eventId);
      const on = ev?.startsAt.slice(0, 10) ?? null;
      if (on && (!last || on > last)) last = on;
    }
    return last as AdminAthleteRow["lastAttendedOn"];
  }

  /** The console list: filters, then last name / first name. */
  function athleteRows(q?: AdminAthleteQuery): AdminAthleteRow[] {
    const needle = q?.q?.trim().toLowerCase();
    const status = q?.status ?? "not_archived";
    return world.athletes
      .filter((a) =>
        status === "all"
          ? true
          : status === "not_archived"
            ? a.status !== "archived"
            : a.status === status,
      )
      .map(adminRow)
      .filter((r) => !q?.teamId || r.teams.some((t) => t.id === q.teamId))
      .filter((r) => !q?.membership || r.membershipStatus === q.membership)
      .filter((r) => !q?.sportKey || r.sports.includes(q.sportKey))
      .filter((r) => !q?.branchScopeId || r.branches.some((b) => b.scopeId === q.branchScopeId))
      .filter((r) => !q?.eligibility || r.eligibility === q.eligibility)
      .filter((r) => {
        const d = q?.documentAlert;
        if (!d) return true;
        if (d === "expiring") return r.documentAlerts.expiring > 0;
        if (d === "expired") return r.documentAlerts.expired > 0;
        return r.documentAlerts.expiring + r.documentAlerts.expired > 0;
      })
      .filter(
        (r) =>
          !needle ||
          `${r.athlete.firstName} ${r.athlete.lastName}`.toLowerCase().includes(needle) ||
          r.guardians.some((g) => g.name.toLowerCase().includes(needle)),
      )
      .sort(
        (x, y) =>
          x.athlete.lastName.localeCompare(y.athlete.lastName) ||
          x.athlete.firstName.localeCompare(y.athlete.firstName) ||
          x.athlete.id.localeCompare(y.athlete.id),
      );
  }

  /** Everyone linked to the caller's children, one row per person. */
  function householdGuardians(u: User): HouseholdGuardian[] {
    const kids = world.athletes.filter((a) => isGuardianOf(u, a.id));
    const byUser = new Map<string, HouseholdGuardian>();
    for (const a of kids) {
      const payers = payerIds(a.id);
      for (const g of orderGuardians(linksOf(a.id))) {
        const row =
          byUser.get(g.userId) ??
          ({
            user: guardianUser(g.userId),
            isYou: g.userId === u.id,
            children: [],
          } as HouseholdGuardian);
        (row.children as HouseholdGuardian["children"][number][]).push({
          athleteId: a.id,
          firstName: a.firstName,
          relationship: g.relationship,
          isPrimary: g.isPrimary,
          isPayer: payers.includes(g.userId),
          canPickUp: g.canPickUp,
        });
        byUser.set(g.userId, row);
      }
    }
    // You first, then primaries, then by name.
    return [...byUser.values()].sort(
      (a, b) =>
        Number(b.isYou) - Number(a.isYou) ||
        Number(b.children.some((c) => c.isPrimary)) - Number(a.children.some((c) => c.isPrimary)) ||
        a.user.firstName.localeCompare(b.user.firstName),
    );
  }

  /** Extras for the mobile athlete read (`athlete(id)`). */
  function athleteExtras(u: User, a: Athlete) {
    const guardian = isGuardianOf(u, a.id);
    return {
      guardians: guardianViews(a.id),
      consents: consentSummary(a.id),
      documents: documentViews(a.id, u),
      documentAlerts: documentAlerts(docsOf(a.id), today()),
      eligibility: athleteEligibility(a),
      can: {
        editConsents: guardian,
        editPreferences: guardian,
        addDocument: guardian || has(u, ATHLETE_WRITE_ROLES),
      },
    };
  }

  // --- writes: shared pieces --------------------------------------------------------
  const newId = <
    K extends "athlete" | "enrollment" | "document" | "transfer" | "user" | "membership",
  >(
    prefix: string,
    base: string,
    exists: (id: string) => boolean,
  ) => {
    let id = `${prefix}_${base}`;
    for (let n = 2; exists(id); n++) id = `${prefix}_${base}_${n}`;
    return id as Id<K>;
  };
  const newEnrollmentId = (athleteId: string, teamId: string) =>
    newId<"enrollment">("enr", `${athleteId.slice(4)}_${teamId.slice(4)}`, (id) =>
      world.enrollments.some((e) => e.id === id),
    );
  const newDocumentId = () =>
    newId<"document">("doc", String(world.documents.length + 1).padStart(3, "0"), (id) =>
      world.documents.some((d) => d.id === id),
    );

  /** Finds a guardian user, or creates an account (family persona) for a new one. */
  function resolveGuardian(g: GuardianIdentity): User {
    if ("userId" in g) {
      const u = world.users.find((x) => x.id === g.userId);
      if (!u) throw new ApiError("not_found", "Guardian not found");
      return u;
    }
    const email = g.email.trim().toLowerCase();
    if (!isEmail(email)) throw invalid(`"${g.email}" isn't an email`);
    const existing = world.users.find((x) => x.email.toLowerCase() === email);
    const u: User =
      existing ??
      (() => {
        const created: User = {
          id: newId<"user">("usr", scopeLabel(email.split("@")[0]!), (id) =>
            world.users.some((x) => x.id === id),
          ),
          firstName: g.firstName.trim(),
          lastName: g.lastName.trim(),
          email,
          phone: g.phone?.trim() || null,
          avatarUrl: null,
          locale: "en",
        };
        world.users.push(created);
        return created;
      })();
    const personas: Persona[] = world.personas.get(u.id) ?? [];
    if (!personas.includes("family")) world.personas.set(u.id, [...personas, "family"]);
    return u;
  }

  function writeLinks(
    athleteId: string,
    links: GuardianLink[],
    move?: { userId: string; toOrder: number },
  ) {
    const normalized = normalizeGuardianOrder(links, move);
    world.guardians = [...world.guardians.filter((g) => g.athleteId !== athleteId), ...normalized];
  }

  function recordConsents(
    link: GuardianLink,
    consents: Partial<Record<ConsentKind, boolean>>,
    by: User,
  ) {
    const at = now().toISOString();
    for (const k of CONSENT_KINDS) {
      const v = consents[k];
      if (v === undefined) continue;
      if (typeof v !== "boolean") throw invalid(`Consent "${k}" must be true or false`);
      link.consents = { ...link.consents, [k]: v };
      link.consentLog = { ...link.consentLog, [k]: { by: by.id, at } };
    }
  }

  function addLink(
    athleteId: Id<"athlete">,
    user: User,
    input: {
      relationship: Relationship;
      isPrimary?: boolean;
      custodyNote?: string | null;
      canPickUp?: boolean;
      communication?: GuardianLink["communication"];
      consents?: Partial<Record<ConsentKind, boolean>>;
    },
    by: User,
  ): GuardianLink {
    const empty = { by: null, at: null };
    const link: GuardianLink = {
      athleteId,
      userId: user.id,
      relationship: input.relationship,
      isPrimary: input.isPrimary ?? false,
      consents: { photo: false, medical: false, transport: false },
      consentLog: { photo: empty, medical: empty, transport: empty },
      order: Number.MAX_SAFE_INTEGER,
      custodyNote: input.custodyNote?.trim() || null,
      canPickUp: input.canPickUp ?? true,
      communication: input.communication ?? DEFAULT_COMMUNICATION,
    };
    if (input.consents) recordConsents(link, input.consents, by);
    return link;
  }

  function checkLinkInput(input: {
    relationship: Relationship;
    custodyNote?: string | null;
    communication?: GuardianLink["communication"];
  }) {
    if (!RELATIONSHIPS.includes(input.relationship)) throw invalid("Choose a relationship");
    if ((input.custodyNote?.length ?? 0) > 300)
      throw invalid("Keep the custody note under 300 characters");
    if (input.communication) {
      const why = validateCommunicationPrefs(input.communication);
      if (why) throw invalid(why);
    }
  }

  function createDocument(athleteId: Id<"athlete">, d: DocumentDraft, by: User): AthleteDocument {
    const why = validateDocumentDraft(d, today());
    if (why) throw invalid(why);
    const doc: AthleteDocument = {
      id: newDocumentId(),
      athleteId,
      type: d.type,
      label: d.label?.trim() || null,
      number: d.number?.trim() || null,
      issuedOn: d.issuedOn || null,
      expiresOn: d.expiresOn || null,
      verifiedBy: null,
      verifiedAt: null,
      uploadedBy: by.id,
      uploadedAt: now().toISOString(),
      fileId: null,
    };
    world.documents.push(doc);
    return doc;
  }

  /** Enrolls after every rule (capacity, duplicates, jersey, age unless overridden). */
  function enroll(
    u: User,
    a: Athlete,
    teamId: string,
    o: {
      squadRole?: Enrollment["squadRole"];
      jerseyNumber?: number | null;
      startedOn?: string;
      ageOverride?: boolean;
    },
  ): Enrollment {
    const team = ctx.teamOr404(teamId);
    const why = checkEnrollment({
      athlete: a,
      team,
      season: seasonOf(team),
      teamEnrollments: world.enrollments.filter((e) => e.teamId === team.id && e.endedOn === null),
      athleteEnrollments: ctx.activeEnrollments(a.id),
      jerseyNumber: o.jerseyNumber ?? null,
    });
    if (why) throw bad(why);
    const age = ageFailure(eligibilityFor(a, team));
    if (age) {
      if (!o.ageOverride) throw bad(`${a.firstName}: ${age.detail}`);
      if (!has(u, AGE_OVERRIDE_ROLES))
        throw new ApiError(
          "permission_denied",
          "Only the owner or an admin can enroll outside the age group",
        );
    }
    const startedOn = o.startedOn ?? today();
    if (!isIsoDate(startedOn)) throw invalid("Start date must be a date (YYYY-MM-DD)");
    const en: Enrollment = {
      id: newEnrollmentId(a.id, team.id),
      athleteId: a.id,
      teamId: team.id,
      seasonId: team.seasonId,
      sportKey: team.sportKey,
      squadRole: o.squadRole ?? "player",
      jerseyNumber: o.jerseyNumber ?? null,
      startedOn,
      endedOn: null,
      endReason: null,
      transferId: null,
      attributeSetVersion: sport(team.sportKey).attributeSet.version,
      attributes: {},
    };
    world.enrollments.push(en);
    return en;
  }

  function changeStatus(u: User, a: Athlete, action: AthleteStatusAction, reason?: string) {
    const why = checkAthleteStatusChange(a.status, action, reason);
    if (why) throw bad(why);
    if (action === "archive" && openTransfersOf(a.id).length)
      throw bad(`${a.firstName} has an open transfer — resolve it before archiving`);
    const from = a.status;
    a.status = statusAfter(action);
    if (action === "archive")
      for (const e of ctx.activeEnrollments(a.id))
        Object.assign(e, { endedOn: today(), endReason: "archived" });
    world.statusChanges.push({
      athleteId: a.id,
      from,
      to: a.status,
      action,
      reason: reason?.trim() || null,
      at: now().toISOString(),
      by: u.id,
    });
    return a;
  }

  function createMembership(
    a: Athlete,
    planId: string,
    payer: User,
    team: Team,
  ): { membership: Membership; invoice: Invoice } {
    const plan = world.plans.find((p) => p.id === planId);
    if (!plan) throw new ApiError("not_found", "Membership plan not found");
    const region = world.regions.find(
      (r) => r.id === world.branches.find((b) => b.scopeId === team.branchScopeId)?.regionId,
    );
    const days = plan.cadence === "monthly" ? 30 : plan.cadence === "termly" ? 90 : 365;
    const start = today();
    const end = toIsoDate(new Date(Date.parse(`${start}T00:00:00Z`) + (days - 1) * 86_400_000));
    const membership: Membership = {
      id: newId<"membership">("mem", a.id.slice(4), (id) =>
        world.memberships.some((m) => m.id === id),
      ),
      athleteId: a.id,
      payerUserId: payer.id,
      planId: plan.id,
      status: "active",
      currentPeriodStart: start,
      currentPeriodEnd: end,
      nextBillOn: toIsoDate(new Date(Date.parse(`${end}T00:00:00Z`) + 86_400_000)),
      cancelAtPeriodEnd: false,
      pausedAt: null,
      siblingDiscountBps: 0,
    };
    world.memberships.push(membership);
    const last = Math.max(
      0,
      ...world.invoices.map((i) => Number(i.number.replace(/\D/g, "")) || 0),
    );
    const subtotal = plan.price.amountMinor;
    const tax = Math.round((subtotal * (region?.taxBps ?? 0)) / 10_000);
    const cur = plan.price.currency;
    const invoice: Invoice = {
      id: `inv_${last + 1}` as Id<"invoice">,
      number: `ESA-${last + 1}`,
      membershipId: membership.id,
      athleteId: a.id,
      payerUserId: payer.id,
      status: "issued",
      issuedOn: start,
      dueOn: toIsoDate(new Date(Date.parse(`${start}T00:00:00Z`) + 7 * 86_400_000)),
      lines: [
        {
          description: `${plan.name} — first period`,
          quantity: 1,
          unit: plan.price,
          total: plan.price,
        },
      ],
      subtotal: money(subtotal, cur),
      discount: money(0, cur),
      tax: money(tax, cur),
      total: money(subtotal + tax, cur),
      amountDue: money(subtotal + tax, cur),
      paidOn: null,
    };
    world.invoices.push(invoice);
    return { membership, invoice };
  }

  const dupOf = (first: string, last: string, dob: string) =>
    world.athletes.find(
      (a) =>
        a.firstName.trim().toLowerCase() === first.trim().toLowerCase() &&
        a.lastName.trim().toLowerCase() === last.trim().toLowerCase() &&
        a.dateOfBirth === dob,
    );

  function newAthlete(p: {
    firstName: string;
    lastName: string;
    dateOfBirth: string;
    gender: Athlete["gender"];
    medicalNotes?: string | null;
  }): Athlete {
    const dup = dupOf(p.firstName, p.lastName, p.dateOfBirth);
    if (dup) throw bad(`${p.firstName} ${p.lastName} (${p.dateOfBirth}) is already registered`);
    const a: Athlete = {
      id: newId<"athlete">("ath", scopeLabel(`${p.firstName} ${p.lastName}`), (id) =>
        world.athletes.some((x) => x.id === id),
      ),
      firstName: p.firstName.trim(),
      lastName: p.lastName.trim(),
      dateOfBirth: p.dateOfBirth,
      gender: p.gender,
      photoUrl: null,
      status: "active",
      personId: null,
      medicalNotes: p.medicalNotes?.trim() || null,
    };
    world.athletes.push(a);
    return a;
  }

  /** Import dry-run context + server-side age checks per row. */
  function importReport(csv: string): ImportReport {
    const live = new Set(
      world.seasons
        .filter((s) => s.status === "active" || s.status === "upcoming")
        .map((s) => s.id as string),
    );
    const teams = world.teams.filter((t) => live.has(t.seasonId));
    const report = validateAthleteImport(csv, {
      teams: teams.map((t) => {
        const on = world.enrollments.filter((e) => e.teamId === t.id && e.endedOn === null);
        return {
          ...t,
          enrolled: on.length,
          jerseys: on.flatMap((e) => (e.jerseyNumber === null ? [] : [e.jerseyNumber])),
        };
      }),
      existing: world.athletes,
      today: today(),
    });
    const rows = report.rows.map((r) => {
      if (!r.row?.teamId) return r;
      const team = ctx.teamOr404(r.row.teamId);
      const age = ageFailure(
        eligibilityFor({ id: "ath_import", dateOfBirth: r.row.dateOfBirth }, team, [], "unknown"),
      );
      return age
        ? {
            ...r,
            row: null,
            errors: [{ field: "date_of_birth", message: `${team.name}: ${age.detail}` }],
          }
        : r;
    });
    const valid = rows.filter((r) => r.row).length;
    return { ...report, rows, valid, invalid: rows.length - valid };
  }

  // --- the methods ------------------------------------------------------------------
  const methods: M2Methods = {
    adminAthletePage: (q) =>
      run(() => {
        const u = currentUser();
        requireConsoleOrCoach(u);
        const limit = q?.limit ?? 50;
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw invalid("limit is 1–100");
        const rows = athleteRows(q).filter(
          (r) => !teamScoped(u) || coachesAthlete(u, r.athlete.id),
        );
        let start = 0;
        if (q?.cursor) {
          const i = rows.findIndex((r) => r.athlete.id === q.cursor);
          if (i < 0) throw invalid("That page is out of date — reload the list");
          start = i + 1;
        }
        const items = rows.slice(start, start + limit);
        const more = start + limit < rows.length;
        return {
          items,
          nextCursor: more ? items[items.length - 1]!.athlete.id : null,
          total: rows.length,
        };
      }),

    adminHouseholds: (q) =>
      run(() => {
        const u = currentUser();
        requireConsoleOrCoach(u);
        const members: HouseholdMember[] = athleteRows({ status: "all" })
          .filter((r) => !teamScoped(u) || coachesAthlete(u, r.athlete.id))
          .map((r) => {
            const consents = consentSummary(r.athlete.id);
            return {
              athleteId: r.athlete.id,
              firstName: r.athlete.firstName,
              lastName: r.athlete.lastName,
              age: r.age,
              teams: r.teams.map((t) => t.name),
              status: r.athlete.status,
              branches: r.branches,
              balance: r.balance,
              consents: {
                photo: consents.photo.granted,
                medical: consents.medical.granted,
                transport: consents.transport.granted,
              },
              guardians: guardianViews(r.athlete.id).map((g) => ({
                userId: g.userId,
                name: `${g.user.firstName} ${g.user.lastName}`,
                email: g.user.email,
                phone: g.user.phone,
                relationship: g.relationship,
                isPrimary: g.isPrimary,
                isPayer: g.isPayer,
                communication: g.communication,
              })),
            };
          });
        try {
          return pageHouseholds(buildHouseholds(members), q);
        } catch (e) {
          if (e instanceof RangeError) throw invalid(e.message);
          throw e;
        }
      }),

    adminAthlete: (id) =>
      run((): AdminAthleteDetail => {
        const u = currentUser();
        requireConsoleOrCoach(u);
        const a = visibleAthlete(u, id);
        const last = world.statusChanges.filter((s) => s.athleteId === a.id).at(-1);
        const mem = liveMembership(a.id);
        const n = now().getTime();
        const teamIds = new Set(
          world.enrollments.filter((e) => e.athleteId === a.id).map((e) => e.teamId as string),
        );
        const recent = world.events
          .filter(
            (e) =>
              teamIds.has(e.teamId) && e.status === "completed" && new Date(e.endsAt).getTime() < n,
          )
          .slice(-8)
          .reverse()
          .map((e) => ({
            eventId: e.id,
            title: e.title,
            startsAt: e.startsAt,
            teamName: ctx.teamOr404(e.teamId).name,
            status:
              world.attendance.get(e.id)?.marks.find((m) => m.athleteId === a.id)?.status ?? null,
          }));
        const write = has(u, ATHLETE_WRITE_ROLES);
        return {
          athlete: a,
          age: ageOn(a.dateOfBirth, now()),
          lastStatusChange: last
            ? {
                action: last.action,
                reason: last.reason,
                at: last.at,
                byName: ctx.userName(last.by),
              }
            : null,
          statusActions: ATHLETE_STATUS_ACTIONS[a.status].map((action) => ({
            action,
            reasonRequired: action !== "reactivate",
            blockedReason: !has(u, ATHLETE_STATUS_ROLES)
              ? "Your role can't change an athlete's status"
              : action === "archive" && openTransfersOf(a.id).length
                ? "Resolve the open transfer first"
                : null,
          })),
          guardians: guardianViews(a.id),
          consents: consentSummary(a.id),
          documents: documentViews(a.id, u),
          enrollments: world.enrollments
            .filter((e) => e.athleteId === a.id)
            .map((e) => {
              const t = ctx.teamOr404(e.teamId);
              return {
                ...e,
                team: ctx.teamRef(t),
                branchName: ctx.branchName(t.branchScopeId),
                seasonName: seasonName(e.seasonId),
              };
            })
            .sort(
              (x, y) =>
                Number(x.endedOn !== null) - Number(y.endedOn !== null) ||
                y.startedOn.localeCompare(x.startedOn),
            ),
          transfers: world.transfers
            .filter((t) => t.athleteId === a.id)
            .sort((x, y) => y.requestedAt.localeCompare(x.requestedAt))
            .map((t) => transferView(t, u)),
          timeline: timelineOf(a.id),
          eligibility: athleteEligibility(a),
          attendance: { rate: ctx.attendanceRate(a.id), recent },
          membership: mem
            ? {
                id: mem.id,
                status: mem.status,
                planName: world.plans.find((p) => p.id === mem.planId)?.name ?? "",
                payerUserId: mem.payerUserId,
                payerName: ctx.userName(mem.payerUserId),
              }
            : null,
          can: {
            edit: write,
            changeStatus: has(u, ATHLETE_STATUS_ROLES),
            manageGuardians: write,
            manageDocuments: write,
            verifyDocuments: write,
            enroll: write,
            requestTransfer: has(u, TRANSFER_REQUEST_ROLES),
            decideTransfers: has(u, TRANSFER_APPROVER_ROLES),
            overrideAge: has(u, AGE_OVERRIDE_ROLES),
            assess:
              has(u, ["owner", "admin"]) ||
              ctx.activeEnrollments(a.id).some((e) => ctx.coachedTeamIds(u).has(e.teamId)),
          },
        };
      }),

    athleteTimeline: (id) =>
      run(() => {
        const u = currentUser();
        const a = visibleAthlete(u, id);
        return timelineOf(a.id);
      }),

    adminTransfers: (q) =>
      run(() => {
        const u = currentUser();
        requireConsole(u);
        return world.transfers
          .filter((t) =>
            !q?.status
              ? true
              : q.status === "open"
                ? OPEN_TRANSFER_STATUSES.includes(t.status)
                : t.status === q.status,
          )
          .filter((t) => !q?.athleteId || t.athleteId === q.athleteId)
          .sort((x, y) => y.requestedAt.localeCompare(x.requestedAt))
          .map((t) => transferView(t, u));
      }),

    adminEligibilityPreview: (q) =>
      run(() => {
        const u = currentUser();
        requireConsole(u);
        const team = ctx.teamOr404(q.teamId);
        const athlete = q.athleteId ? ctx.athleteOr404(q.athleteId) : null;
        const dob = q.dateOfBirth ?? athlete?.dateOfBirth;
        if (!dob || !isIsoDate(dob)) throw invalid("A date of birth (or athleteId) is required");
        const draftDocs = (q.documents ?? []).map((d, i) => ({
          id: `doc_draft_${i + 1}` as Id<"document">,
          type: d.type,
          expiresOn: d.expiresOn ?? null,
        }));
        const docs = [...(athlete ? docsOf(athlete.id) : []), ...draftDocs];
        const result = eligibilityFor(
          { id: athlete?.id ?? "ath_draft", dateOfBirth: dob },
          team,
          docs,
          athlete ? clearanceOf(athlete.id) : "unknown",
        );
        const season = seasonOf(team);
        const onTeam = world.enrollments.filter((e) => e.teamId === team.id && e.endedOn === null);
        const structural = checkEnrollment({
          athlete: athlete ?? { firstName: "This athlete", status: "active" },
          team,
          season,
          teamEnrollments: onTeam,
          athleteEnrollments: athlete ? ctx.activeEnrollments(athlete.id) : [],
          jerseyNumber: null,
        });
        const age = ageFailure(result);
        return {
          team: {
            ...ctx.teamRef(team),
            branchName: ctx.branchName(team.branchScopeId),
            seasonId: team.seasonId,
            seasonName: season?.name ?? "",
            capacity: team.capacity,
            enrolled: onTeam.length,
          },
          ageGroupForDob: ageGroupFor(
            dob,
            ageRuleFor(team)?.cutoff ?? season?.ageCutoff ?? today(),
          ),
          result,
          enrollmentBlockedReason: structural ?? (age ? age.detail : null),
          canOverrideAge: !structural && !!age && has(u, AGE_OVERRIDE_ROLES),
        };
      }),

    adminTransferPreview: (q) =>
      run(() => {
        const u = currentUser();
        requireConsole(u);
        const from = enrollmentOr404(q.enrollmentId);
        const a = ctx.athleteOr404(from.athleteId);
        const fromTeam = ctx.teamOr404(from.teamId);
        const toTeam = ctx.teamOr404(q.toTeamId);
        const kind = transferKind(fromTeam, toTeam);
        const blockedReason = checkTransferRequest({
          athlete: a,
          from,
          fromTeam,
          toTeam,
          toSeason: seasonOf(toTeam),
          athleteEnrollments: ctx.activeEnrollments(a.id),
          toTeamCount: ctx.rosterIds(toTeam.id).length,
          transfers: world.transfers.filter((t) => t.athleteId === a.id),
          effectiveOn: q.effectiveOn,
          reason: "(preview)",
        });
        const place = (t: Team) => ({
          team: ctx.teamRef(t),
          branchName: ctx.branchName(t.branchScopeId),
          seasonName: seasonName(t.seasonId),
        });
        return {
          kind,
          from: place(fromTeam),
          to: place(toTeam),
          carryOver: defaultCarryOver(kind),
          eligibility: eligibilityFor(a, toTeam),
          blockedReason,
          approverRoles: TRANSFER_APPROVER_ROLES,
          canRequest: has(u, TRANSFER_REQUEST_ROLES) && blockedReason === null,
        };
      }),

    adminPlans: () =>
      run(() => {
        requireConsole(currentUser());
        return world.plans;
      }),

    createAthlete: (input) =>
      idempotent("createAthlete", input.idempotencyKey, () => {
        const u = currentUser();
        requireRoles(u, ATHLETE_WRITE_ROLES, "add athletes");
        const errors = validateAthleteDraft("all", input, today());
        if (errors.length) throw new ApiError("invalid_argument", errors[0]!.message, errors);
        athleteRoom();
        // Everything that can fail on the academy's data is checked before anything is written.
        const team = input.enrollment ? ctx.teamOr404(input.enrollment.teamId) : null;
        if (dupOf(input.athlete.firstName, input.athlete.lastName, input.athlete.dateOfBirth))
          throw bad(
            `${input.athlete.firstName} ${input.athlete.lastName} (${input.athlete.dateOfBirth}) is already registered`,
          );
        if (team) {
          const why = checkEnrollment({
            athlete: { firstName: input.athlete.firstName, status: "active" },
            team,
            season: seasonOf(team),
            teamEnrollments: world.enrollments.filter(
              (e) => e.teamId === team.id && e.endedOn === null,
            ),
            athleteEnrollments: [],
            jerseyNumber: input.enrollment?.jerseyNumber ?? null,
          });
          if (why) throw bad(why);
          const age = ageFailure(
            eligibilityFor(
              { id: "ath_draft", dateOfBirth: input.athlete.dateOfBirth },
              team,
              [],
              "unknown",
            ),
          );
          if (age && !input.ageOverride) throw bad(`${input.athlete.firstName}: ${age.detail}`);
          if (age && !has(u, AGE_OVERRIDE_ROLES))
            throw new ApiError(
              "permission_denied",
              "Only the owner or an admin can enroll outside the age group",
            );
        }
        if (input.membership && !world.plans.some((p) => p.id === input.membership!.planId))
          throw new ApiError("not_found", "Membership plan not found");
        for (const g of input.guardians)
          if ("userId" in g && !world.users.some((x) => x.id === g.userId))
            throw new ApiError("not_found", "Guardian not found");

        const a = newAthlete(input.athlete);
        const users = input.guardians.map(resolveGuardian);
        const links = input.guardians.map((g, i) =>
          addLink(a.id, users[i]!, { ...g, isPrimary: g.isPrimary ?? i === 0 }, u),
        );
        writeLinks(a.id, links);
        const docs = input.documents.map((d) => createDocument(a.id, d, u));
        const enrollment = team
          ? enroll(u, a, team.id, { ...input.enrollment, ageOverride: input.ageOverride })
          : null;
        const billed =
          input.membership && team
            ? createMembership(a, input.membership.planId, users[input.membership.payer]!, team)
            : null;
        audit({
          action: "athlete.created",
          target: athleteTarget(a),
          after: {
            ...a,
            guardians: links.length,
            documents: docs.length,
            teamId: team?.id ?? null,
          },
          idempotencyKey: input.idempotencyKey,
        });
        return {
          athlete: a,
          guardians: guardianViews(a.id),
          documents: docs.map((d) => documentView(d, u)),
          enrollment,
          membership: billed?.membership ?? null,
          invoice: billed?.invoice ?? null,
        };
      }),

    updateAthlete: (input) =>
      idempotent("updateAthlete", input.idempotencyKey, () => {
        const u = currentUser();
        requireRoles(u, ATHLETE_WRITE_ROLES, "edit athletes");
        const a = ctx.athleteOr404(input.athleteId);
        const before = auditSnapshot(a);
        const next = { ...a, ...input.patch };
        const errors = validateAthleteDraft(
          "athlete",
          { athlete: next, guardians: [], documents: [], enrollment: null, membership: null },
          today(),
        );
        if (errors.length) throw new ApiError("invalid_argument", errors[0]!.message, errors);
        const dup = dupOf(next.firstName, next.lastName, next.dateOfBirth);
        if (dup && dup.id !== a.id)
          throw bad(
            `${next.firstName} ${next.lastName} (${next.dateOfBirth}) is already registered`,
          );
        Object.assign(a, {
          firstName: next.firstName.trim(),
          lastName: next.lastName.trim(),
          dateOfBirth: next.dateOfBirth,
          gender: next.gender,
          medicalNotes: next.medicalNotes?.trim() || null,
        });
        audit({
          action: "athlete.updated",
          target: athleteTarget(a),
          before,
          after: a,
          idempotencyKey: input.idempotencyKey,
        });
        return a;
      }),

    setAthleteStatus: (input) =>
      idempotent("setAthleteStatus", input.idempotencyKey, () => {
        const u = currentUser();
        requireRoles(u, ATHLETE_STATUS_ROLES, "change an athlete's status");
        const a = ctx.athleteOr404(input.athleteId);
        if (input.action === "reactivate" && a.status === "archived") athleteRoom();
        const before = { status: a.status };
        const result = changeStatus(u, a, input.action, input.reason);
        audit({
          action: "athlete.status_changed",
          target: athleteTarget(a),
          before,
          after: { status: a.status },
          reason: input.reason,
          idempotencyKey: input.idempotencyKey,
        });
        return result;
      }),

    bulkUpdateAthletes: (input) =>
      idempotent("bulkUpdateAthletes", input.idempotencyKey, () => {
        const u = currentUser();
        if (input.action.kind === "status")
          requireRoles(u, ATHLETE_STATUS_ROLES, "change an athlete's status");
        else requireRoles(u, ATHLETE_WRITE_ROLES, "enroll athletes");
        const ids = [...new Set(input.athleteIds)];
        if (ids.length === 0) throw invalid("Select at least one athlete");
        if (ids.length > MAX_BULK) throw invalid(`At most ${MAX_BULK} athletes at a time`);
        if (input.action.kind === "enroll") ctx.teamOr404(input.action.teamId);
        const updated: Id<"athlete">[] = [];
        const failed: { athleteId: Id<"athlete">; reason: string }[] = [];
        for (const id of ids) {
          try {
            const a = ctx.athleteOr404(id);
            if (
              input.action.kind === "status" &&
              input.action.action === "reactivate" &&
              a.status === "archived"
            )
              athleteRoom();
            if (input.action.kind === "status")
              changeStatus(u, a, input.action.action, input.action.reason);
            else enroll(u, a, input.action.teamId, {});
            updated.push(a.id);
          } catch (e) {
            failed.push({ athleteId: id, reason: e instanceof Error ? e.message : "Failed" });
          }
        }
        return { updated, failed };
      }),

    importAthletes: (input) =>
      idempotent("importAthletes", input.idempotencyKey, () => {
        const u = currentUser();
        requireRoles(u, ATHLETE_WRITE_ROLES, "import athletes");
        const report = importReport(input.csv);
        if (input.dryRun) return { report, dryRun: true, created: [] };
        if (report.fileErrors.length) throw bad(report.fileErrors[0]!);
        athleteRoom(report.rows.filter((r) => r.row).length);
        const created: Id<"athlete">[] = [];
        for (const r of report.rows) {
          if (!r.row) continue;
          const a = newAthlete(r.row);
          if (r.row.guardian) {
            const g = resolveGuardian(r.row.guardian);
            writeLinks(a.id, [
              addLink(a.id, g, { relationship: r.row.guardian.relationship, isPrimary: true }, u),
            ]);
          }
          if (r.row.teamId) enroll(u, a, r.row.teamId, { jerseyNumber: r.row.jerseyNumber });
          created.push(a.id);
        }
        return { report, dryRun: false, created };
      }),

    upsertGuardianLink: (input) =>
      idempotent("upsertGuardianLink", input.idempotencyKey, () => {
        const u = currentUser();
        requireRoles(u, ATHLETE_WRITE_ROLES, "manage guardians");
        const a = ctx.athleteOr404(input.athleteId);
        checkLinkInput(input);
        const g = resolveGuardian(input.guardian);
        const linkBefore = auditSnapshot(linkOf(a.id, g.id) ?? null);
        const links = linksOf(a.id).map((l) => ({ ...l }));
        let link = links.find((l) => l.userId === g.id);
        if (link) {
          link.relationship = input.relationship;
          if (input.custodyNote !== undefined) link.custodyNote = input.custodyNote?.trim() || null;
          if (input.canPickUp !== undefined) link.canPickUp = input.canPickUp;
          if (input.communication) link.communication = input.communication;
          if (input.consents) recordConsents(link, input.consents, u);
        } else {
          link = addLink(a.id, g, input, u);
          links.push(link);
        }
        if (input.isPrimary) for (const l of links) l.isPrimary = l.userId === g.id;
        else if (input.isPrimary === false && link.isPrimary && links.length > 1) {
          link.isPrimary = false;
          const next = orderGuardians(links.filter((l) => l.userId !== g.id))[0]!;
          next.isPrimary = true;
        }
        writeLinks(a.id, links, input.order ? { userId: g.id, toOrder: input.order } : undefined);
        audit({
          action: "guardian_link.saved",
          target: {
            type: "guardian_link",
            id: `${a.id}:${g.id}`,
            label: `${g.firstName} ${g.lastName}`,
            athleteId: a.id,
          },
          before: linkBefore,
          after: linkOf(a.id, g.id) ?? null,
          idempotencyKey: input.idempotencyKey,
        });
        return guardianView(a.id, g.id);
      }),

    removeGuardianLink: (input) =>
      idempotent("removeGuardianLink", input.idempotencyKey, () => {
        const u = currentUser();
        requireRoles(u, ATHLETE_WRITE_ROLES, "manage guardians");
        const a = ctx.athleteOr404(input.athleteId);
        const links = linksOf(a.id);
        const why = checkGuardianRemoval({
          athlete: a,
          links,
          userId: input.userId,
          payerUserIds: payerIds(a.id),
          now: now(),
        });
        if (why) throw bad(why);
        const removed = auditSnapshot(linkOf(a.id, input.userId) ?? null);
        writeLinks(
          a.id,
          links.filter((l) => l.userId !== input.userId),
        );
        audit({
          action: "guardian_link.removed",
          target: {
            type: "guardian_link",
            id: `${a.id}:${input.userId}`,
            label: null,
            athleteId: a.id,
          },
          before: removed,
          after: null,
          idempotencyKey: input.idempotencyKey,
        });
        return { removed: true as const };
      }),

    setConsents: (input) =>
      idempotent("setConsents", input.idempotencyKey, () => {
        const u = currentUser();
        const as = guardianOrStaff(u, input.athleteId, "record consent");
        const target = as === "guardian" ? (input.guardianUserId ?? u.id) : input.guardianUserId;
        if (as === "guardian" && target !== u.id)
          throw new ApiError("permission_denied", "Guardians record their own consent only");
        if (!target) throw invalid("Choose which guardian gave this consent");
        const link = world.guardians.find(
          (g) => g.athleteId === input.athleteId && g.userId === target,
        );
        if (!link) throw new ApiError("not_found", "Guardian not linked to this athlete");
        if (Object.keys(input.consents).length === 0) throw invalid("Nothing to change");
        const consentsBefore = auditSnapshot({ consents: link.consents });
        recordConsents(link, input.consents, u);
        audit({
          action: "consent.changed",
          target: {
            type: "consent",
            id: `${input.athleteId}:${target}`,
            label: null,
            athleteId: input.athleteId,
          },
          before: consentsBefore,
          after: { consents: link.consents },
          idempotencyKey: input.idempotencyKey,
        });
        return guardianView(input.athleteId, target);
      }),

    setGuardianPreferences: (input) =>
      idempotent("setGuardianPreferences", input.idempotencyKey, () => {
        const u = currentUser();
        const as = guardianOrStaff(u, input.athleteId, "change contact preferences");
        const target = as === "guardian" ? (input.guardianUserId ?? u.id) : input.guardianUserId;
        if (as === "guardian" && target !== u.id)
          throw new ApiError("permission_denied", "Guardians change their own preferences only");
        if (!target) throw invalid("Choose a guardian");
        const why = validateCommunicationPrefs(input.communication);
        if (why) throw invalid(why);
        const link = world.guardians.find(
          (g) => g.athleteId === input.athleteId && g.userId === target,
        );
        if (!link) throw new ApiError("not_found", "Guardian not linked to this athlete");
        link.communication = {
          channels: [...input.communication.channels],
          language: input.communication.language,
        };
        return guardianView(input.athleteId, target);
      }),

    addDocument: (input) =>
      idempotent("addDocument", input.idempotencyKey, () => {
        const u = currentUser();
        guardianOrStaff(u, input.athleteId, "add documents");
        const { idempotencyKey: _k, athleteId, ...draft } = input;
        return documentView(createDocument(athleteId, draft, u), u);
      }),

    updateDocument: (input) =>
      idempotent("updateDocument", input.idempotencyKey, () => {
        const u = currentUser();
        const d = documentOr404(input.documentId);
        visibleAthlete(u, d.athleteId);
        const own = isGuardianOf(u, d.athleteId) && d.uploadedBy === u.id && d.verifiedAt === null;
        if (!has(u, ATHLETE_WRITE_ROLES) && !own)
          throw new ApiError("permission_denied", "Only the front desk can change this document");
        const next: DocumentDraft = {
          type: input.type ?? d.type,
          label: input.label !== undefined ? input.label : d.label,
          number: input.number !== undefined ? input.number : d.number,
          issuedOn: input.issuedOn !== undefined ? input.issuedOn : d.issuedOn,
          expiresOn: input.expiresOn !== undefined ? input.expiresOn : d.expiresOn,
        };
        const why = validateDocumentDraft(next, today());
        if (why) throw invalid(why);
        Object.assign(d, {
          type: next.type,
          label: next.label?.trim() || null,
          number: next.number?.trim() || null,
          issuedOn: next.issuedOn || null,
          expiresOn: next.expiresOn || null,
          verifiedBy: null,
          verifiedAt: null,
          // A rejected record goes back to the review queue once it's edited.
          rejection: null,
        });
        return documentView(d, u);
      }),

    verifyDocument: (input) =>
      idempotent("verifyDocument", input.idempotencyKey, () => {
        const u = currentUser();
        requireRoles(u, ATHLETE_WRITE_ROLES, "verify documents");
        const d = documentOr404(input.documentId);
        if (!d.verifiedAt) {
          d.verifiedBy = u.id;
          d.verifiedAt = now().toISOString();
          d.rejection = null;
          audit({
            action: "document.verified",
            target: { type: "document", id: d.id, label: null, athleteId: d.athleteId },
            before: { verified: false },
            after: { verified: true },
            idempotencyKey: input.idempotencyKey,
          });
        }
        return documentView(d, u);
      }),

    enrollAthlete: (input) =>
      idempotent("enrollAthlete", input.idempotencyKey, () => {
        const u = currentUser();
        requireRoles(u, ATHLETE_WRITE_ROLES, "enroll athletes");
        const a = ctx.athleteOr404(input.athleteId);
        return enroll(u, a, input.teamId, input);
      }),

    endEnrollment: (input) =>
      idempotent("endEnrollment", input.idempotencyKey, () => {
        const u = currentUser();
        requireRoles(u, ATHLETE_WRITE_ROLES, "end enrollments");
        const e = enrollmentOr404(input.enrollmentId);
        if (
          world.transfers.some(
            (t) => t.fromEnrollmentId === e.id && OPEN_TRANSFER_STATUSES.includes(t.status),
          )
        )
          throw bad("Resolve the open transfer out of this team first");
        const endedOn = input.endedOn ?? today();
        const why = checkEndEnrollment(e, endedOn, input.reason);
        if (why) throw bad(why);
        e.endedOn = endedOn;
        e.endReason = input.reason;
        return e;
      }),

    requestTransfer: (input) =>
      idempotent("requestTransfer", input.idempotencyKey, () => {
        const u = currentUser();
        requireRoles(u, TRANSFER_REQUEST_ROLES, "request transfers");
        const from = enrollmentOr404(input.enrollmentId);
        const a = ctx.athleteOr404(from.athleteId);
        const fromTeam = ctx.teamOr404(from.teamId);
        const toTeam = ctx.teamOr404(input.toTeamId);
        const why = checkTransferRequest({
          athlete: a,
          from,
          fromTeam,
          toTeam,
          toSeason: seasonOf(toTeam),
          athleteEnrollments: ctx.activeEnrollments(a.id),
          toTeamCount: ctx.rosterIds(toTeam.id).length,
          transfers: world.transfers.filter((t) => t.athleteId === a.id),
          effectiveOn: input.effectiveOn,
          reason: input.reason,
        });
        if (why) throw bad(why);
        const kind = transferKind(fromTeam, toTeam);
        const t: AthleteTransfer = {
          id: newId<"transfer">("trf", String(world.transfers.length + 1).padStart(3, "0"), (id) =>
            world.transfers.some((x) => x.id === id),
          ),
          athleteId: a.id,
          kind,
          fromEnrollmentId: from.id,
          fromTeamId: fromTeam.id,
          toTeamId: toTeam.id,
          fromBranchScopeId: fromTeam.branchScopeId,
          toBranchScopeId: toTeam.branchScopeId,
          effectiveOn: input.effectiveOn,
          reason: input.reason.trim(),
          carryOver: { ...defaultCarryOver(kind), ...input.carryOver },
          status: "requested",
          requestedBy: u.id,
          requestedAt: now().toISOString(),
          decidedBy: null,
          decidedAt: null,
          decisionNote: null,
          completedBy: null,
          completedAt: null,
          toEnrollmentId: null,
        };
        world.transfers.push(t);
        return transferView(t, u);
      }),

    decideTransfer: (input) =>
      idempotent("decideTransfer", input.idempotencyKey, () => {
        const u = currentUser();
        const t = transferOr404(input.transferId);
        if (input.decision === "cancel") {
          requireConsole(u);
          if (t.requestedBy !== u.id && !has(u, TRANSFER_APPROVER_ROLES))
            throw new ApiError(
              "permission_denied",
              "Only the requester or an approver can cancel a transfer",
            );
        } else requireRoles(u, TRANSFER_APPROVER_ROLES, "approve transfers");
        const to =
          input.decision === "approve"
            ? "approved"
            : input.decision === "reject"
              ? "rejected"
              : "cancelled";
        const why = checkTransferTransition(t, to);
        if (why) throw bad(why);
        if (input.decision === "reject" && !input.note?.trim())
          throw invalid("Say why the transfer is rejected");
        t.status = to;
        t.decidedBy = u.id;
        t.decidedAt = now().toISOString();
        t.decisionNote = input.note?.trim() || null;
        return transferView(t, u);
      }),

    completeTransfer: (input) =>
      idempotent("completeTransfer", input.idempotencyKey, () => {
        const u = currentUser();
        requireRoles(u, TRANSFER_APPROVER_ROLES, "complete transfers");
        const t = transferOr404(input.transferId);
        const why = checkTransferCompletion(t, today());
        if (why) throw bad(why);
        const from = enrollmentOr404(t.fromEnrollmentId);
        if (from.endedOn !== null)
          throw bad("The enrollment this transfer moves has already ended");
        const toTeam = ctx.teamOr404(t.toTeamId);
        if (ctx.rosterIds(toTeam.id).length >= toTeam.capacity) throw bad(`${toTeam.name} is full`);
        const { closed, opened } = planTransferCompletion(
          t,
          from,
          toTeam,
          newEnrollmentId(t.athleteId, toTeam.id),
        );
        Object.assign(from, closed);
        world.enrollments.push(opened);
        t.status = "completed";
        t.completedBy = u.id;
        t.completedAt = now().toISOString();
        t.toEnrollmentId = opened.id;
        audit({
          action: "transfer.completed",
          target: { type: "transfer", id: t.id, label: toTeam.name, athleteId: t.athleteId },
          before: { status: "approved", teamId: from.teamId },
          after: { status: "completed", teamId: toTeam.id },
          idempotencyKey: input.idempotencyKey,
        });
        return transferView(t, u);
      }),
  };

  // M4 enrollment places children from accepted offers / registrations through these
  // (the caller has already authorised the placement — a family accepting its own offer).
  const placement = { newAthlete, resolveGuardian, addLink, writeLinks, enroll, createMembership };
  return { methods, athleteRows, athleteExtras, householdGuardians, placement };
}
