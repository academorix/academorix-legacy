/**
 * The fixture adapter's Safety module — guardian safety & compliance ("the
 * safest place your child trains"). It enforces what the Encore `safety`
 * service will, using the pure rules in `@academorix/domain`: pickup release
 * decisions and one-time codes, the live session tracker, opt-in consents with
 * history, the "who viewed my child's data" access log, the restricted
 * safeguarding case log, staff credentials, ratio guard, the time-gated medical
 * card, incidents with sign-off and return-to-play, emergency broadcasts with a
 * roll-call, and graduated autonomy.
 *
 * Notifications go out as `NotificationIntent`s through `emit` (the
 * notification module's inbox); without it they are kept in `intents()`.
 */
import {
  advanceRtp as advanceRtpPlan,
  advanceTimeline,
  ageOn,
  authorisationState,
  autonomyFor,
  canReadCase,
  checkRatio,
  checkSafeguardingTransition,
  checkSignOff,
  checkStageAdvance,
  checkStaffAssignment,
  assignmentBlockedMessage,
  concernRaisedIntents,
  consentHistory,
  credentialStatus,
  currentConsents,
  currentStage,
  caseReference,
  CONSENT_CENTER_KINDS,
  decidePickup,
  DEFAULT_AUTONOMY_POLICY,
  DEFAULT_PICKUP_POLICY,
  DEFAULT_RATIO_RULES,
  dslQueue,
  effectiveConsents,
  emergencyAlertIntents,
  guardianAccessView,
  incidentReportedIntents,
  isOverdue,
  issuePickupCode as issueCode,
  latestCredentials,
  medicalAccess,
  pickupBlockedIntents,
  pickupCodeState,
  pickupCompletedIntents,
  REQUIRED_CREDENTIALS,
  rollCall,
  rtpStatus,
  SAFEGUARDING_TRANSITIONS,
  SESSION_STAGE_LABELS,
  sessionStageIntents,
  summarizeAccess,
  timelineSteps,
  acknowledge,
  triageDueAt,
  validateAutonomyPolicy,
  validateBroadcast,
  validateConcern,
  validateIncidentDraft,
  validateMedicalCard,
  validatePickupAuthorisation,
  validateRatioRules,
  type AccessLogEntry,
  type AccessResource,
  type AutonomyPolicy,
  type ConsentEntry,
  type CredentialKind,
  type DutySession,
  type EmergencyBroadcast,
  type EmergencyRecipient,
  type Id,
  type IncidentReport,
  type Iso,
  type MedicalCard,
  type NotificationIntent,
  type PickupAuthorisation,
  type PickupCode,
  type PickupEvent,
  type PickupPolicy,
  type RatioRule,
  type Role,
  type RtpPlan,
  type SafeguardingCase,
  type ScheduledEvent,
  type SessionStage,
  type SessionStageMark,
  type StaffCredential,
  type Team,
  type User,
} from "@academorix/domain";

import { CONSOLE_ROLES } from "../client";
import { ApiError } from "../errors";
import {
  SAFETY_ADMIN_ROLES,
  type AdminAccessLogRow,
  type CredentialRow,
  type EmergencyAlertView,
  type EmergencyBroadcastView,
  type IncidentView,
  type MedicalCardView,
  type PickupCodeView,
  type PickupEventView,
  type PickupPersonView,
  type SafeguardingCaseDetail,
  type SafeguardingCaseRow,
  type SafetyApi,
  type SafetySettings,
  type SessionRef,
  type SessionSafetyView,
  type SessionTrackerView,
} from "../safety";
import { rsvpKey, type World } from "./world";
import { TARGET_BY_ACCESS_RESOURCE } from "@academorix/audit";
import { roleCan } from "@academorix/iam";
import { auditSnapshot, type RecordAudit } from "./audit";

export interface SafetyModuleDeps {
  /** Records an audit event for a write (see fixtures/audit.ts). Optional so modules test alone. */
  recordAudit?: RecordAudit;
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
  /** The notification module's `emit`; omit to keep intents in the module's outbox. */
  emit?: (intent: NotificationIntent) => unknown;
}

/** The Designated Safeguarding Lead rota in the demo academy: the owner. */
export const DSL_USER_IDS: readonly Id<"user">[] = ["usr_reem"];
/** Tenant region for graduated autonomy (Elite Sports Academy is in Dubai). */
const TENANT_REGION = "AE";
/** Demo people never auto-acknowledge a broadcast — you click it yourself. */
const DEMO_USERS = new Set([
  "usr_sara",
  "usr_khalid",
  "usr_omar",
  "usr_daniel",
  "usr_lina",
  "usr_nadia",
  "usr_zain",
  "usr_reem",
]);

const DAY = 86_400_000;
const MIN = 60_000;

export function safetyModule(deps: SafetyModuleDeps) {
  const { world, now, currentUser, run, idempotent } = deps;
  // --- audit: special-category writes + every sensitive read (fixtures/audit.ts) ------
  const audit = (input: Parameters<RecordAudit>[0]) => void deps.recordAudit?.(input);
  const childLabel = (athleteId: string) => {
    const a = world.athletes.find((x) => x.id === athleteId);
    return a ? `${a.firstName} ${a.lastName}` : null;
  };
  const outbox: NotificationIntent[] = [];
  const send = (intents: readonly NotificationIntent[]) => {
    for (const i of intents) {
      outbox.push(i);
      deps.emit?.(i);
    }
  };

  // --- lookups ---------------------------------------------------------------------------
  const nowIso = () => now().toISOString();
  const localDay = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const localTime = (iso: Iso) => {
    const d = new Date(iso);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };
  const dayOffset = (days: number) => localDay(new Date(now().getTime() + days * DAY));
  const userName = (id: string) => {
    const u = world.users.find((x) => x.id === id);
    return u ? `${u.firstName} ${u.lastName}` : "Unknown";
  };
  const athleteOr404 = (id: string) => {
    const a = world.athletes.find((x) => x.id === id);
    if (!a) throw new ApiError("not_found", "Athlete not found");
    return a;
  };
  const athleteName = (id: string) => {
    const a = world.athletes.find((x) => x.id === id);
    return a ? `${a.firstName} ${a.lastName}` : "Unknown";
  };
  const eventOr404 = (id: string): ScheduledEvent => {
    const e = world.events.find((x) => x.id === id);
    if (!e) throw new ApiError("not_found", "Session not found");
    return e;
  };
  const team = (id: string): Team | undefined => world.teams.find((t) => t.id === id);
  const sessionRef = (e: ScheduledEvent): SessionRef => ({
    id: e.id,
    title: e.title,
    teamName: team(e.teamId)?.name ?? "",
    startsAt: e.startsAt,
    endsAt: e.endsAt,
    venue: e.venue,
  });
  const guardiansOf = (athleteId: string) =>
    world.guardians
      .filter((g) => g.athleteId === athleteId)
      .sort((a, b) => a.order - b.order)
      .map((g) => g.userId);
  const childIds = (u: User) =>
    new Set<string>(world.guardians.filter((g) => g.userId === u.id).map((g) => g.athleteId));
  const isGuardianOf = (u: User, athleteId: string) => childIds(u).has(athleteId);
  const staffOf = (u: User) => world.staff.find((s) => s.userId === u.id) ?? null;
  const assignedStaff = (teamId: string) =>
    world.assignments
      .filter((a) => a.teamId === teamId && a.endedOn === null)
      .map((a) => ({ a, s: world.staff.find((s) => s.id === a.staffId)! }))
      .filter((x) => x.s);
  const coachedTeamIds = (u: User) => {
    const s = staffOf(u);
    return new Set<string>(
      s
        ? world.assignments
            .filter((a) => a.staffId === s.id && a.endedOn === null)
            .map((a) => a.teamId)
        : [],
    );
  };
  const rosterIds = (teamId: string) =>
    world.enrollments
      .filter((e) => e.teamId === teamId && e.endedOn === null)
      .map((e) => e.athleteId)
      .filter((id) => world.athletes.find((a) => a.id === id)?.status === "active");
  const teamsOf = (athleteId: string) =>
    new Set<string>(
      world.enrollments
        .filter((e) => e.athleteId === athleteId && e.endedOn === null)
        .map((e) => e.teamId),
    );
  const coaches = (u: User, athleteId: string) => {
    const mine = coachedTeamIds(u);
    return [...teamsOf(athleteId)].some((t) => mine.has(t));
  };
  const consoleRole = (u: User) => world.consoleRoles.get(u.id) ?? null;
  const isConsole = (u: User) =>
    (CONSOLE_ROLES as readonly string[]).includes(consoleRole(u) ?? "");
  const requireConsole = (u: User) => {
    if (!isConsole(u)) throw new ApiError("permission_denied", "Academy staff only");
  };
  const requireSafetyAdmin = (u: User) => {
    if (!(SAFETY_ADMIN_ROLES as readonly string[]).includes(consoleRole(u) ?? ""))
      throw new ApiError(
        "permission_denied",
        "Only an owner, admin or branch manager can change safety settings",
      );
  };
  const requireGuardian = (u: User, athleteId: string) => {
    athleteOr404(athleteId);
    // Cross-family misses are not_found, never permission_denied.
    if (!isGuardianOf(u, athleteId)) throw new ApiError("not_found", "Athlete not found");
  };
  const rolesOf = (u: User): Role[] => {
    const out: Role[] = [];
    const c = consoleRole(u);
    if (c) out.push(c);
    const s = staffOf(u);
    if (s) out.push(s.title === "head_coach" ? "head_coach" : "coach");
    if (childIds(u).size) out.push("parent_guardian");
    return out;
  };
  const primaryRole = (u: User): Role => rolesOf(u)[0] ?? "viewer";
  const isDeclined = (eventId: string, athleteId: string) => {
    const s = world.rsvps.get(rsvpKey(eventId, athleteId))?.status;
    return s === "declined" || s === "cancelled";
  };

  // --- state ------------------------------------------------------------------------------
  let ratioRules: RatioRule[] = DEFAULT_RATIO_RULES.map((r) => ({ ...r }));
  let pickupPolicy: PickupPolicy = {
    ...DEFAULT_PICKUP_POLICY,
    alertUserId: world.demo ? "usr_reem" : ([...world.consoleRoles.keys()][0] as Id<"user">),
  };
  let autonomy: AutonomyPolicy[] = [
    { ...DEFAULT_AUTONOMY_POLICY, region: TENANT_REGION },
    {
      region: "SA",
      bands: [
        { fromAge: 0, level: "guardian_managed" },
        { fromAge: 13, level: "sees_progress" },
        { fromAge: 18, level: "self_rsvp" },
      ],
    },
  ];
  const regionPolicy = () =>
    autonomy.find((p) => p.region === TENANT_REGION) ?? DEFAULT_AUTONOMY_POLICY;

  const authorisations: PickupAuthorisation[] = [];
  const codes: PickupCode[] = [];
  const pickups: PickupEvent[] = [];
  const timelines = new Map<string, SessionStageMark[]>();
  const started = new Set<string>();
  const consents: ConsentEntry[] = [];
  const access: AccessLogEntry[] = [];
  const cases: SafeguardingCase[] = [];
  const credentials: StaffCredential[] = [];
  const medical = new Map<string, MedicalCard>();
  const incidents: IncidentReport[] = [];
  const rtp: RtpPlan[] = [];
  const broadcasts: EmergencyBroadcast[] = [];
  let seq = 100;
  const nextId = (prefix: string) => `${prefix}_${(++seq).toString(36)}`;
  const tlKey = (eventId: string, athleteId: string) => `${eventId}:${athleteId}`;

  // --- seed ------------------------------------------------------------------------------
  const t0 = now();
  const at = (days: number, h: number, m = 0) => {
    const d = new Date(t0);
    d.setDate(d.getDate() + days);
    d.setHours(h, m, 0, 0);
    return d.toISOString();
  };
  const ago = (minutes: number) => new Date(t0.getTime() - minutes * MIN).toISOString();

  if (world.demo) {
    // Pickup: every guardian who can collect, plus named people for the demo children.
    for (const g of world.guardians) {
      if (!g.canPickUp) continue;
      authorisations.push({
        id: `pka_${g.athleteId.slice(4)}_${g.userId.slice(4)}`,
        athleteId: g.athleteId,
        name: userName(g.userId),
        relationship: "parent",
        phone: world.users.find((u) => u.id === g.userId)?.phone ?? null,
        photoRef: null,
        isGuardian: true,
        validFrom: dayOffset(-365),
        validUntil: null,
        days: null,
        addedBy: g.userId,
        addedAt: at(-60, 10),
        revokedAt: null,
      });
    }
    const person = (
      p: Omit<PickupAuthorisation, "isGuardian" | "addedAt" | "revokedAt" | "validFrom"> & {
        validFrom?: string;
      },
    ) =>
      authorisations.push({
        isGuardian: false,
        addedAt: at(-40, 9),
        revokedAt: null,
        validFrom: p.validFrom ?? dayOffset(-40),
        ...p,
      });
    person({
      id: "pka_adam_grandpa",
      athleteId: "ath_adam",
      name: "Yusuf Al Mansoori",
      relationship: "grandparent",
      phone: "+971 50 111 2222",
      photoRef: "pickup-photos/pka_adam_grandpa.jpg",
      validUntil: null,
      days: null,
      addedBy: "usr_sara",
    });
    person({
      id: "pka_adam_driver",
      athleteId: "ath_adam",
      name: "Raju Menon",
      relationship: "driver",
      phone: "+971 55 888 1212",
      photoRef: "pickup-photos/pka_adam_driver.jpg",
      validUntil: dayOffset(90),
      days: [2, 4],
      addedBy: "usr_khalid",
    });
    person({
      id: "pka_layla_grandpa",
      athleteId: "ath_layla",
      name: "Yusuf Al Mansoori",
      relationship: "grandparent",
      phone: "+971 50 111 2222",
      photoRef: "pickup-photos/pka_adam_grandpa.jpg",
      validUntil: null,
      days: null,
      addedBy: "usr_sara",
    });
    person({
      id: "pka_layla_aunt",
      athleteId: "ath_layla",
      name: "Mariam Al Mansoori",
      relationship: "relative",
      phone: "+971 52 303 4040",
      photoRef: null,
      validFrom: dayOffset(-30),
      validUntil: dayOffset(-3),
      days: null,
      addedBy: "usr_sara",
    });
    person({
      id: "pka_yousef_mum",
      athleteId: "ath_yousef",
      name: "Hala Haddad",
      relationship: "parent",
      phone: "+971 55 222 1101",
      photoRef: "pickup-photos/pka_yousef_mum.jpg",
      validUntil: null,
      days: null,
      addedBy: "usr_omar",
    });

    // A live code Sara issued this morning for Grandpa — the coach can type 482913.
    codes.push({
      code: "482913",
      athleteId: "ath_adam",
      authorisationId: "pka_adam_grandpa",
      issuedBy: "usr_sara",
      issuedAt: ago(90),
      expiresAt: new Date(t0.getTime() + 6 * 60 * MIN).toISOString(),
      usedAt: null,
      cancelledAt: null,
    });
    codes.push({
      code: "305177",
      athleteId: "ath_adam",
      authorisationId: "pka_adam_grandpa",
      issuedBy: "usr_sara",
      issuedAt: at(-1, 15),
      expiresAt: at(-1, 19),
      usedAt: at(-1, 17, 4),
      cancelledAt: null,
    });
    pickups.push(
      {
        id: "pke_1",
        athleteId: "ath_adam",
        eventId: null,
        outcome: "released",
        method: "code",
        collectorName: "Yusuf Al Mansoori",
        authorisationId: "pka_adam_grandpa",
        code: "305177",
        verifiedBy: "usr_omar",
        at: at(-1, 17, 4),
        reason: "Code verified — Yusuf Al Mansoori",
      },
      {
        id: "pke_2",
        athleteId: "ath_layla",
        eventId: null,
        outcome: "blocked",
        method: "unknown",
        collectorName: "Man in a grey car, said he was an uncle",
        authorisationId: null,
        code: null,
        verifiedBy: "usr_lina",
        at: at(-3, 18, 12),
        reason: "Not on the pickup list (Man in a grey car, said he was an uncle)",
      },
      {
        id: "pke_3",
        athleteId: "ath_layla",
        eventId: null,
        outcome: "released",
        method: "list",
        collectorName: "Sara Al Mansoori",
        authorisationId: "pka_layla_sara",
        code: null,
        verifiedBy: "usr_lina",
        at: at(-3, 18, 31),
        reason: "On the pickup list — Sara Al Mansoori",
      },
    );

    // Session tracker: today's sessions that have started.
    for (const e of world.events) {
      if (e.status !== "scheduled" || e.startsAt.slice(0, 10) !== t0.toISOString().slice(0, 10))
        continue;
      const start = new Date(e.startsAt).getTime();
      const end = new Date(e.endsAt).getTime();
      if (start - 15 * MIN > t0.getTime()) continue;
      const coach = assignedStaff(e.teamId)[0]?.s.userId ?? "usr_omar";
      rosterIds(e.teamId).forEach((athleteId, i) => {
        if (isDeclined(e.id, athleteId)) return;
        const marks: SessionStageMark[] = [];
        const push = (stage: SessionStage, ms: number, note: string | null = null) => {
          if (ms <= t0.getTime())
            marks.push({ stage, at: new Date(ms).toISOString(), by: coach, note });
        };
        push("arrived", start - (14 - (i % 6)) * MIN);
        push("checked_in", start - (6 - (i % 4)) * MIN);
        push("running", start);
        push("ended", end);
        if (athleteId !== "ath_adam") push("picked_up", end + (4 + (i % 12)) * MIN, "Guardian");
        timelines.set(tlKey(e.id, athleteId), marks);
      });
      if (start <= t0.getTime()) started.add(e.id);
    }

    // Consents: photo + medical from each athlete's guardian consents (M2), the rest seeded.
    world.athletes.forEach((a, i) => {
      const links = world.guardians.filter((g) => g.athleteId === a.id);
      const by = links[0]?.userId ?? ("usr_reem" as Id<"user">);
      const eff = links.length ? effectiveConsents(links) : null;
      const entry = (
        kind: ConsentEntry["kind"],
        granted: boolean,
        when: Iso,
        who: Id<"user"> = by,
        note: string | null = null,
      ) =>
        consents.push({
          id: `cns_${a.id.slice(4)}_${kind}_${consents.length}`,
          athleteId: a.id,
          kind,
          granted,
          by: who,
          byName: userName(who),
          at: when,
          note,
        });
      const enrolled = at(-60, 10);
      entry("photo", eff ? eff.photo.granted : i % 5 !== 0, enrolled);
      entry("video", i % 7 !== 0, enrolled);
      entry("medical_sharing", eff ? eff.medical.granted : true, enrolled);
      entry("data_sharing", i % 4 !== 0, enrolled);
      entry("marketing", i % 3 === 0, enrolled);
    });
    consents.push(
      {
        id: "cns_adam_mkt_on",
        athleteId: "ath_adam",
        kind: "marketing",
        granted: true,
        by: "usr_sara",
        byName: "Sara Al Mansoori",
        at: at(-30, 9),
        note: "For the season brochure",
      },
      {
        id: "cns_adam_mkt_off",
        athleteId: "ath_adam",
        kind: "marketing",
        granted: false,
        by: "usr_khalid",
        byName: "Khalid Al Mansoori",
        at: at(-6, 20, 15),
        note: "Brochure is out — please stop",
      },
      {
        id: "cns_layla_photo_off",
        athleteId: "ath_layla",
        kind: "photo",
        granted: false,
        by: "usr_sara",
        byName: "Sara Al Mansoori",
        at: at(-12, 8, 40),
        note: "Layla prefers not to be in photos this season",
      },
    );

    // Staff credentials: Omar verified, Daniel's first aid expiring, Lina's background check expired.
    const cred = (
      staffId: Id<"staff">,
      kind: CredentialKind,
      expiresInDays: number,
      issuer: string,
      last4: string,
    ) =>
      credentials.push({
        id: `crd_${staffId.slice(4)}_${kind}`,
        staffId,
        kind,
        issuer,
        referenceLast4: last4,
        issuedOn: dayOffset(expiresInDays - 730),
        expiresOn: dayOffset(expiresInDays),
        verifiedBy: "usr_reem",
      });
    cred("stf_omar", "background_check", 410, "Dubai Police Good Conduct", "7731");
    cred("stf_omar", "licence", 300, "UAE FA — C Licence", "2210");
    cred("stf_omar", "first_aid", 190, "Red Crescent", "0915");
    cred("stf_omar", "safeguarding_training", 250, "NSPCC Online", "5521");
    cred("stf_daniel", "background_check", 520, "Dubai Police Good Conduct", "4410");
    cred("stf_daniel", "licence", 140, "UAE FA — D Licence", "8812");
    cred("stf_daniel", "first_aid", 12, "Red Crescent", "3327");
    cred("stf_lina", "background_check", -5, "Dubai Police Good Conduct", "1904");
    cred("stf_lina", "licence", 600, "Swim England L2", "6618");
    cred("stf_lina", "first_aid", 45, "Red Crescent", "7702");
  }
  // Medical cards.
  const card = (athleteId: Id<"athlete">, c: Partial<MedicalCard>) => {
    const guardians = guardiansOf(athleteId);
    medical.set(athleteId, {
      athleteId,
      allergies: [],
      conditions: [],
      medications: [],
      emergencyContacts: guardians.map((g, i) => ({
        name: userName(g),
        relationship: i === 0 ? "Primary guardian" : "Guardian",
        phone: world.users.find((u) => u.id === g)?.phone ?? "+971 50 000 0000",
      })),
      bloodType: null,
      updatedAt: at(-60, 10),
      updatedBy: guardians[0] ?? "usr_reem",
      ...c,
    });
  };
  if (world.demo) {
    card("ath_adam", {
      conditions: [
        {
          name: "Mild asthma",
          notes:
            "Inhaler (blue, salbutamol) in the kit bag. Two puffs if wheezy; call a parent if it doesn't settle.",
        },
      ],
      medications: ["Salbutamol inhaler as needed"],
      bloodType: "O+",
    });
    card("ath_layla", {
      allergies: [
        {
          name: "Peanuts",
          severity: "anaphylaxis",
          action:
            "Adrenaline pen in the front pocket of her swim bag. Use it, call 998, then call Sara.",
        },
      ],
      bloodType: "A+",
    });
    card("ath_zain", {
      conditions: [
        {
          name: "Concussion (recovering)",
          notes: "On the return-to-play protocol — no contact until cleared.",
        },
      ],
    });

    // Incidents.
    const e = world.events;
    const pastOf = (teamId: string, back: number) =>
      [...e].reverse().filter((x) => x.teamId === teamId && x.endsAt < nowIso())[back] ?? null;
    const adamEvt = pastOf("tea_u10", 0);
    const zainEvt = pastOf("tea_swim", 4);
    incidents.push(
      {
        id: "inc_adam_ankle",
        athleteId: "ath_adam",
        eventId: adamEvt?.id ?? null,
        kind: "injury",
        occurredAt: adamEvt
          ? new Date(new Date(adamEvt.startsAt).getTime() + 35 * MIN).toISOString()
          : at(-1, 17),
        location: "Downtown Sports Park · Pitch 1",
        bodyPart: "Left ankle",
        description:
          "Rolled his ankle landing from a header in the small-sided game. Walked off unaided.",
        firstAidGiven:
          "Ice pack for 15 minutes, rested for the remainder of the session. No swelling at pickup.",
        suspectedConcussion: false,
        outcome: "Collected by grandfather; parents advised to rest it for 48 hours.",
        reportedBy: "usr_omar",
        reportedByName: "Omar Haddad",
        reportedAt: adamEvt?.endsAt ?? at(-1, 18),
        status: "awaiting_sign_off",
        signOff: null,
      },
      {
        id: "inc_zain_head",
        athleteId: "ath_zain",
        eventId: zainEvt?.id ?? null,
        kind: "injury",
        occurredAt: at(-5, 17, 20),
        location: "Marina Aquatics Centre · 25m Pool",
        bodyPart: "Head",
        description:
          "Struck his head on the lane rope anchor during a tumble turn. Brief dizziness afterwards.",
        firstAidGiven: "Removed from the water, SCAT5 screen, monitored for 30 minutes.",
        suspectedConcussion: true,
        outcome: "Collected by mother; advised to see a doctor.",
        reportedBy: "usr_lina",
        reportedByName: "Lina Park",
        reportedAt: at(-5, 18, 5),
        status: "signed_off",
        signOff: {
          by: "usr_nadia",
          byName: "Nadia Rahman",
          at: at(-5, 21),
          agreed: true,
          comment: "Thank you for the quick call.",
        },
      },
      {
        id: "inc_layla_graze",
        athleteId: "ath_layla",
        eventId: null,
        kind: "injury",
        occurredAt: at(-20, 17, 45),
        location: "Marina Aquatics Centre · pool deck",
        bodyPart: "Right knee",
        description:
          "Slipped on the wet pool deck walking to the changing room and grazed her knee.",
        firstAidGiven: "Cleaned and a plaster applied.",
        suspectedConcussion: false,
        outcome: "Continued the session.",
        reportedBy: "usr_lina",
        reportedByName: "Lina Park",
        reportedAt: at(-20, 18, 30),
        status: "signed_off",
        signOff: {
          by: "usr_khalid",
          byName: "Khalid Al Mansoori",
          at: at(-19, 8),
          agreed: true,
          comment: null,
        },
      },
    );
    rtp.push({
      incidentId: "inc_zain_head",
      athleteId: "ath_zain",
      startedAt: at(-5, 17, 20),
      completed: [
        { stage: "rest", at: at(-3, 18), by: "usr_lina" },
        { stage: "light_activity", at: at(-2, 18), by: "usr_lina" },
        { stage: "aerobic", at: at(-1, 18), by: "usr_lina" },
      ],
      medicalClearance: null,
    });

    // Safeguarding cases (none about the demo families).
    const others = world.athletes.filter(
      (a) => !["ath_adam", "ath_layla", "ath_yousef", "ath_zain"].includes(a.id),
    );
    const sgc = (i: number, c: Omit<SafeguardingCase, "id" | "reference" | "athleteId">) =>
      cases.push({
        id: `sgc_${i}`,
        reference: caseReference(t0.getFullYear(), i),
        athleteId: (others[i * 7] ?? others[0]!).id,
        ...c,
      });
    sgc(12, {
      category: "welfare",
      severity: "high",
      summary:
        "Has arrived without food or water three sessions in a row and said there's 'nobody home' after training.",
      raisedBy: "usr_daniel",
      raisedAt: ago(26 * 60),
      status: "triage",
      assignedTo: "usr_reem",
      restrictedTo: [],
      closedAt: null,
      notes: [
        {
          at: ago(20 * 60),
          by: "usr_reem",
          byName: "Reem Aziz",
          text: "Called the primary guardian — no answer. Trying the second contact tomorrow morning.",
          status: "triage",
        },
      ],
    });
    sgc(13, {
      category: "online",
      severity: "medium",
      summary: "Teammates mentioned a group chat where older players share photos of younger ones.",
      raisedBy: "usr_omar",
      raisedAt: ago(5 * 60),
      status: "new",
      assignedTo: null,
      restrictedTo: [],
      closedAt: null,
      notes: [],
    });
    sgc(9, {
      category: "behaviour",
      severity: "low",
      summary: "A spectator parent shouted at a child from another club during a match.",
      raisedBy: "usr_lina",
      raisedAt: at(-24, 19),
      status: "closed",
      assignedTo: "usr_reem",
      restrictedTo: [],
      closedAt: at(-20, 10),
      notes: [
        {
          at: at(-20, 10),
          by: "usr_reem",
          byName: "Reem Aziz",
          text: "Spoke to the parent; code of conduct re-sent to all U12 families. No further action.",
          status: "closed",
        },
      ],
    });

    // Access log — what the family transparency view shows.
    const log = (
      athleteId: Id<"athlete">,
      actor: Id<"user">,
      role: Role,
      resource: AccessResource,
      when: Iso,
      reason: string,
      action: AccessLogEntry["action"] = "view",
    ) =>
      access.push({
        id: `acc_${access.length + 1}`,
        athleteId,
        actorUserId: actor,
        actorName: userName(actor),
        actorRole: role,
        resource,
        action,
        at: when,
        reason,
        eventId: null,
      });
    log(
      "ath_adam",
      "usr_omar",
      "head_coach",
      "profile",
      at(-1, 16, 40),
      "Pre-session roster check",
    );
    log("ath_adam", "usr_omar", "head_coach", "medical_card", at(-1, 17, 12), "On duty — Training");
    log("ath_adam", "usr_daniel", "coach", "profile", at(-2, 16, 5), "Assessment");
    log(
      "ath_adam",
      "usr_hessa",
      "front_desk",
      "documents",
      at(-4, 11, 20),
      "Passport check for the tournament entry",
    );
    log("ath_adam", "usr_reem", "owner", "photos", at(-6, 9), "Team photo approval");
    log(
      "ath_layla",
      "usr_lina",
      "head_coach",
      "medical_card",
      at(-3, 17, 50),
      "On duty — Swim session",
    );
    log(
      "ath_layla",
      "usr_lina",
      "head_coach",
      "incident",
      at(-19, 9),
      "Follow-up on the graze report",
    );
    log("ath_layla", "usr_reem", "owner", "documents", at(-8, 14), "Membership export", "export");
    log("ath_zain", "usr_lina", "head_coach", "medical_card", at(-5, 17, 22), "On duty — incident");
    log(
      "ath_yousef",
      "usr_daniel",
      "head_coach",
      "profile",
      at(-2, 15, 30),
      "Pre-session roster check",
    );
  }
  // Emergency broadcasts: a closed heat alert last week, and an open advisory today.
  const recipientsFor = (eventIds: readonly string[]): EmergencyRecipient[] => {
    const out = new Map<string, EmergencyRecipient>();
    for (const id of eventIds) {
      const ev = world.events.find((x) => x.id === id);
      if (!ev) continue;
      for (const athleteId of rosterIds(ev.teamId))
        for (const g of guardiansOf(athleteId)) {
          const r = out.get(g) ?? {
            userId: g,
            name: userName(g),
            role: "guardian" as const,
            athleteIds: [],
            ack: null,
          };
          if (!r.athleteIds.includes(athleteId)) r.athleteIds = [...r.athleteIds, athleteId];
          out.set(g, r);
        }
      for (const { s } of assignedStaff(ev.teamId))
        if (!out.has(s.userId))
          out.set(s.userId, {
            userId: s.userId,
            name: s.displayName,
            role: "staff",
            athleteIds: [],
            ack: null,
          });
    }
    return [...out.values()];
  };
  if (world.demo) {
    const todays = world.events.filter(
      (x) => x.status === "scheduled" && x.startsAt.slice(0, 10) === t0.toISOString().slice(0, 10),
    );
    const lastWeek = world.events
      .filter((x) => x.startsAt < at(-6, 0) && x.startsAt > at(-8, 0))
      .slice(0, 3);
    if (lastWeek.length)
      broadcasts.push({
        id: "emb_heat",
        kind: "weather",
        title: "Heat alert — outdoor sessions moved indoors",
        message:
          "It's 44°C. Outdoor sessions move to the indoor hall at the same time. Bring two water bottles.",
        eventIds: lastWeek.map((x) => x.id),
        sentBy: "usr_reem",
        sentByName: "Reem Aziz",
        sentAt: at(-7, 13),
        recipients: recipientsFor(lastWeek.map((x) => x.id)).map((r, i) => ({
          ...r,
          ack: { at: at(-7, 13, 2 + (i % 50)), status: "safe" as const, note: null },
        })),
        closedAt: at(-7, 20),
      });
    if (todays.length)
      broadcasts.push({
        id: "emb_dust",
        kind: "weather",
        title: "Dust storm advisory — sessions go ahead indoors",
        message:
          "A dust storm is forecast from 16:00. Today's outdoor sessions run in the indoor hall. Please confirm you've seen this.",
        eventIds: todays.map((x) => x.id),
        sentBy: "usr_reem",
        sentByName: "Reem Aziz",
        sentAt: ago(55),
        recipients: recipientsFor(todays.map((x) => x.id)).map((r, i) => ({
          ...r,
          ack:
            DEMO_USERS.has(r.userId) || i % 3 === 0
              ? null
              : { at: ago(50 - (i % 40)), status: "safe" as const, note: null },
        })),
        closedAt: null,
      });
  }
  // --- derived views -------------------------------------------------------------------------
  /** Other recipients confirm over the next few minutes, so the roll-call moves while you watch. */
  const simulateAcks = (b: EmergencyBroadcast) => {
    if (b.closedAt) return;
    const sent = new Date(b.sentAt).getTime();
    b.recipients = b.recipients.map((r, i) => {
      if (r.ack || DEMO_USERS.has(r.userId)) return r;
      const due = sent + (12 + ((i * 37) % 170)) * 1000;
      if (now().getTime() < due) return r;
      return {
        ...r,
        ack: {
          at: new Date(due).toISOString(),
          status: i % 29 === 7 ? "need_help" : "safe",
          note: i % 29 === 7 ? "Stuck in traffic — 20 min late for pickup" : null,
        },
      };
    });
  };
  const broadcastView = (b: EmergencyBroadcast): EmergencyBroadcastView => {
    simulateAcks(b);
    return {
      ...b,
      rollCall: rollCall(b),
      sessions: b.eventIds
        .map((id) => world.events.find((x) => x.id === id))
        .filter((x): x is ScheduledEvent => !!x)
        .map(sessionRef),
    };
  };
  const alertView = (b: EmergencyBroadcast, userId: string): EmergencyAlertView => {
    simulateAcks(b);
    const r = b.recipients.find((x) => x.userId === userId);
    return {
      id: b.id,
      kind: b.kind,
      title: b.title,
      message: b.message,
      sentAt: b.sentAt,
      sentByName: b.sentByName,
      closedAt: b.closedAt,
      athleteNames: (r?.athleteIds ?? []).map(
        (id) => world.athletes.find((a) => a.id === id)?.firstName ?? "",
      ),
      myAck: r?.ack ? { at: r.ack.at, status: r.ack.status } : null,
    };
  };

  const liveSession = (athleteId: string): ScheduledEvent | null => {
    const teams = teamsOf(athleteId);
    const today = t0.toISOString().slice(0, 10);
    const list = world.events
      .filter(
        (x) =>
          teams.has(x.teamId) &&
          x.status === "scheduled" &&
          x.startsAt.slice(0, 10) === today &&
          !isDeclined(x.id, athleteId),
      )
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    const n = nowIso();
    // The session in progress or awaiting pickup, else the next, else the last one today.
    const open = list.find((x) => {
      const stage = currentStage({ marks: timelines.get(tlKey(x.id, athleteId)) ?? [] });
      return x.startsAt <= n && stage !== "picked_up" && stage !== null;
    });
    return open ?? list.find((x) => x.endsAt > n) ?? list[list.length - 1] ?? null;
  };
  const trackerView = (athleteId: Id<"athlete">): SessionTrackerView => {
    const ev = liveSession(athleteId);
    const marks = ev ? (timelines.get(tlKey(ev.id, athleteId)) ?? []) : [];
    const picked = marks.find((m) => m.stage === "picked_up");
    return {
      athleteId,
      athleteName: athleteName(athleteId),
      session: ev ? sessionRef(ev) : null,
      stage: currentStage({ marks }),
      steps: timelineSteps({ marks }),
      pickedUpBy: picked ? `${picked.note ?? "Guardian"} at ${localTime(picked.at)}` : null,
    };
  };

  const personView = (a: PickupAuthorisation): PickupPersonView => ({
    ...a,
    state: authorisationState(a, now()),
  });
  const codeView = (c: PickupCode): PickupCodeView => ({
    ...c,
    state: pickupCodeState(c, now()),
    forName: c.authorisationId
      ? (authorisations.find((a) => a.id === c.authorisationId)?.name ?? null)
      : null,
  });
  const pickupEventView = (p: PickupEvent): PickupEventView => ({
    ...p,
    verifiedByName: userName(p.verifiedBy),
    eventTitle: p.eventId ? (world.events.find((x) => x.id === p.eventId)?.title ?? null) : null,
  });
  const pickupOverview = (athleteId: Id<"athlete">) => ({
    athleteId,
    athleteName: athleteName(athleteId),
    people: authorisations.filter((a) => a.athleteId === athleteId && !a.revokedAt).map(personView),
    codes: codes
      .filter((c) => c.athleteId === athleteId)
      .map(codeView)
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
      .slice(0, 10),
    history: pickups
      .filter((p) => p.athleteId === athleteId)
      .sort((a, b) => b.at.localeCompare(a.at))
      .map(pickupEventView),
    policy: pickupPolicy,
  });

  const consentView = (athleteId: Id<"athlete">) => ({
    athleteId,
    athleteName: athleteName(athleteId),
    current: currentConsents(consents, athleteId),
    history: consentHistory(consents, athleteId),
  });

  const recordAccess = (
    u: User,
    athleteId: Id<"athlete">,
    resource: AccessResource,
    reason: string,
    eventId: Id<"event"> | null = null,
  ) => {
    // One entry per viewer/resource per 10 minutes — screen refreshes aren't new accesses.
    const recent = access.find(
      (x) =>
        x.actorUserId === u.id &&
        x.athleteId === athleteId &&
        x.resource === resource &&
        now().getTime() - new Date(x.at).getTime() < 10 * MIN,
    );
    if (recent) return;
    // The same read, on the tamper-evident audit chain (`record.viewed`).
    audit({
      action: "record.viewed",
      target: {
        type: TARGET_BY_ACCESS_RESOURCE[resource],
        id: athleteId,
        label: resource === "safeguarding_case" ? null : childLabel(athleteId),
        athleteId,
        eventId,
      },
      changes: [],
      reason,
    });
    access.push({
      id: nextId("acc"),
      athleteId,
      actorUserId: u.id,
      actorName: userName(u.id),
      actorRole: primaryRole(u),
      resource,
      action: "view",
      at: nowIso(),
      reason,
      eventId,
    });
  };

  const dutySessions = (teamIds: Iterable<string>): DutySession[] => {
    const set = new Set(teamIds);
    const from = t0.getTime() - 2 * DAY;
    const to = t0.getTime() + 7 * DAY;
    return world.events
      .filter(
        (x) =>
          set.has(x.teamId) &&
          x.status === "scheduled" &&
          new Date(x.startsAt).getTime() > from &&
          new Date(x.startsAt).getTime() < to,
      )
      .map((x) => ({
        eventId: x.id,
        startsAt: x.startsAt,
        endsAt: x.endsAt,
        onDutyUserIds: assignedStaff(x.teamId).map(({ s }) => s.userId),
        athleteIds: rosterIds(x.teamId),
      }));
  };

  const medicalView = (
    u: User,
    athleteId: Id<"athlete">,
    q: { eventId?: Id<"event">; reason?: string } = {},
  ): MedicalCardView => {
    const guardian = isGuardianOf(u, athleteId);
    let sessions = dutySessions(coachedTeamIds(u));
    if (q.eventId) sessions = sessions.filter((s) => s.eventId === q.eventId);
    const decision = medicalAccess({
      viewerUserId: u.id,
      viewerRoles: rolesOf(u),
      isGuardian: guardian,
      athleteId,
      now: now(),
      sessions,
    });
    if (decision.allowed && !guardian) {
      const ev = decision.eventId ? world.events.find((x) => x.id === decision.eventId) : null;
      recordAccess(
        u,
        athleteId,
        "medical_card",
        q.reason?.trim() || `On duty — ${ev?.title ?? "session"}`,
        decision.eventId,
      );
    }
    if (!medical.has(athleteId)) card(athleteId, {});
    return {
      athleteId,
      athleteName: athleteName(athleteId),
      access: decision,
      card: decision.allowed ? medical.get(athleteId)! : null,
      canEdit: guardian,
    };
  };

  const rtpView = (incidentId: string) => {
    const p = rtp.find((x) => x.incidentId === incidentId);
    return p ? { ...p, status: rtpStatus(p, now()) } : null;
  };
  const incidentView = (i: IncidentReport, u: User): IncidentView => ({
    ...i,
    athleteName: athleteName(i.athleteId),
    eventTitle: i.eventId ? (world.events.find((x) => x.id === i.eventId)?.title ?? null) : null,
    rtp: rtpView(i.id),
    canSignOff: i.status === "awaiting_sign_off" && isGuardianOf(u, i.athleteId),
  });
  const incidentOr404 = (id: string, u: User) => {
    const i = incidents.find((x) => x.id === id);
    if (!i || !(isGuardianOf(u, i.athleteId) || coaches(u, i.athleteId) || isConsole(u)))
      throw new ApiError("not_found", "Incident not found");
    return i;
  };

  const today = () => localDay(now());
  const credentialRow = (staffId: string): CredentialRow => {
    const s = world.staff.find((x) => x.id === staffId);
    if (!s) throw new ApiError("not_found", "Staff member not found");
    const latest = latestCredentials(credentials, s.id);
    const check = checkStaffAssignment(credentials, s.id, today());
    const kinds: CredentialKind[] = [...REQUIRED_CREDENTIALS, "safeguarding_training"];
    return {
      staffId: s.id,
      name: s.displayName,
      title: s.title,
      verified: check.verified,
      assignmentBlocked: assignmentBlockedMessage(s.displayName, check),
      credentials: kinds.map((kind) => {
        const c = latest.get(kind);
        return {
          kind,
          status: credentialStatus(c, today()),
          expiresOn: c?.expiresOn ?? null,
          issuer: c?.issuer ?? null,
          referenceLast4: c?.referenceLast4 ?? null,
        };
      }),
      teams: world.assignments
        .filter((a) => a.staffId === s.id && a.endedOn === null)
        .map((a) => team(a.teamId)?.name ?? ""),
    };
  };

  const ratioFor = (ev: ScheduledEvent) => {
    const verified = assignedStaff(ev.teamId).filter(
      ({ s }) => checkStaffAssignment(credentials, s.id, today()).ok,
    );
    const athletes = rosterIds(ev.teamId)
      .filter((id) => !isDeclined(ev.id, id))
      .map((id) => ({ dateOfBirth: athleteOr404(id).dateOfBirth }));
    return checkRatio(
      { ageGroup: team(ev.teamId)?.ageGroup ?? null, startsAt: ev.startsAt },
      verified.length,
      athletes,
      ratioRules,
    );
  };

  const sessionView = (u: User, ev: ScheduledEvent): SessionSafetyView => {
    const ratio = ratioFor(ev);
    const sessions = dutySessions([ev.teamId]).filter((s) => s.eventId === ev.id);
    const cardHas = (id: string) => {
      const c = medical.get(id);
      return (
        !!c &&
        (c.conditions.length > 0 ||
          c.allergies.some((a) => a.severity === "severe" || a.severity === "anaphylaxis"))
      );
    };
    return {
      session: sessionRef(ev),
      ratio,
      staff: assignedStaff(ev.teamId).map(({ s }) => {
        const check = checkStaffAssignment(credentials, s.id, today());
        return {
          staffId: s.id,
          name: s.displayName,
          verified: check.verified,
          blockedReason: assignmentBlockedMessage(s.displayName, check),
        };
      }),
      roster: rosterIds(ev.teamId)
        .map((id) => {
          const a = athleteOr404(id);
          const marks = timelines.get(tlKey(ev.id, id)) ?? [];
          const picked = marks.find((m) => m.stage === "picked_up");
          return {
            athleteId: a.id,
            name: `${a.firstName} ${a.lastName}`,
            photoUrl: a.photoUrl,
            stage: currentStage({ marks }),
            pickedUpBy: picked ? `${picked.note ?? "Guardian"} · ${localTime(picked.at)}` : null,
            hasMedicalAlert: cardHas(id),
            mediaConsent: currentConsents(consents, id).photo.granted,
            declined: isDeclined(ev.id, id),
            pickupList: authorisations
              .filter((x) => x.athleteId === id && !x.revokedAt)
              .map((x) => ({
                authorisationId: x.id,
                name: x.name,
                relationship: x.relationship,
                isGuardian: x.isGuardian,
                photoRef: x.photoRef,
                state: authorisationState(x, now()),
              })),
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
      medical: medicalAccess({
        viewerUserId: u.id,
        viewerRoles: rolesOf(u),
        isGuardian: false,
        athleteId: rosterIds(ev.teamId)[0] ?? "",
        now: now(),
        sessions,
      }),
      canStart: ratio.ok,
      started: started.has(ev.id),
      activeAlerts: broadcasts
        .filter((b) => !b.closedAt && b.eventIds.includes(ev.id))
        .map((b) => alertView(b, u.id)),
    };
  };
  /** Front desk (M9): console roles holding `reception.checkin` work every session's door. */
  const isDesk = (u: User) => roleCan(consoleRole(u), "reception.checkin");
  const coachEventOr404 = (u: User, eventId: string) => {
    const ev = eventOr404(eventId);
    if (!coachedTeamIds(u).has(ev.teamId) && !isDesk(u))
      throw new ApiError("not_found", "Session not found");
    return ev;
  };

  const caseRow = (c: SafeguardingCase): SafeguardingCaseRow => ({
    id: c.id,
    reference: c.reference,
    athleteId: c.athleteId,
    athleteName: athleteName(c.athleteId),
    category: c.category,
    severity: c.severity,
    status: c.status,
    raisedByName: userName(c.raisedBy),
    raisedAt: c.raisedAt,
    assignedToName: c.assignedTo ? userName(c.assignedTo) : null,
    triageDueAt: triageDueAt(c),
    overdue: isOverdue(c, now()),
  });
  const caseDetail = (c: SafeguardingCase): SafeguardingCaseDetail => ({
    ...caseRow(c),
    summary: c.summary,
    notes: [...c.notes].sort((a, b) => b.at.localeCompare(a.at)),
    readers: [
      ...new Set<Id<"user">>([
        ...DSL_USER_IDS,
        ...(c.assignedTo ? [c.assignedTo] : []),
        ...c.restrictedTo,
      ]),
    ].map((id) => ({ userId: id, name: userName(id) })),
    allowedTransitions: SAFEGUARDING_TRANSITIONS[c.status],
  });
  const rota = { dslUserIds: DSL_USER_IDS };
  const requireDsl = (u: User) => {
    if (!DSL_USER_IDS.includes(u.id) && !cases.some((c) => canReadCase(u.id, c, rota)))
      throw new ApiError(
        "permission_denied",
        "Restricted: only the Designated Safeguarding Lead and people they add can open the case log",
      );
  };
  const caseOr404 = (u: User, id: string) => {
    const c = cases.find((x) => x.id === id);
    if (!c || !canReadCase(u.id, c, rota)) throw new ApiError("not_found", "Case not found");
    return c;
  };

  const settingsView = (): SafetySettings => ({
    ratioRules,
    pickupPolicy,
    autonomy,
    leadOptions: [...world.consoleRoles.keys(), ...world.staff.map((s) => s.userId)]
      .filter((v, i, a) => a.indexOf(v) === i)
      .map((id) => ({ userId: id as Id<"user">, name: userName(id) })),
    dslNames: world.demo ? DSL_USER_IDS.map(userName) : [],
    ratioPreview: world.events
      .filter(
        (x) => x.status === "scheduled" && x.startsAt.slice(0, 10) >= t0.toISOString().slice(0, 10),
      )
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
      .slice(0, 8)
      .map((x) => ({ session: sessionRef(x), ratio: ratioFor(x) })),
  });

  const markStage = (
    u: User,
    ev: ScheduledEvent,
    athleteId: Id<"athlete">,
    stage: SessionStage,
    note: string | null,
  ) => {
    const key = tlKey(ev.id, athleteId);
    const marks = timelines.get(key) ?? [];
    if (checkStageAdvance({ marks }, stage)) return false;
    const next = advanceTimeline(
      { eventId: ev.id, athleteId, marks },
      { stage, at: nowIso(), by: u.id, note },
    );
    timelines.set(key, [...next.marks]);
    if (stage !== "picked_up") {
      const a = athleteOr404(athleteId);
      send(
        sessionStageIntents({
          athleteId,
          athleteFirstName: a.firstName,
          eventId: ev.id,
          eventTitle: ev.title,
          stage,
          stageLabel: SESSION_STAGE_LABELS[stage],
          guardianUserIds: guardiansOf(athleteId),
          at: nowIso(),
          localTime: localTime(nowIso()),
        }),
      );
    }
    return true;
  };

  // --- the methods -------------------------------------------------------------------------
  const methods: SafetyApi = {
    // family ---------------------------------------------------------------------------------
    familySafety: () =>
      run(() => {
        const u = currentUser();
        const kids = [...childIds(u)]
          .map((id) => athleteOr404(id))
          .sort((a, b) => a.firstName.localeCompare(b.firstName));
        return {
          children: kids.map((a) => ({
            athleteId: a.id,
            name: `${a.firstName} ${a.lastName}`,
            photoUrl: a.photoUrl,
            age: ageOn(a.dateOfBirth, now()),
            autonomy: autonomyFor(a.dateOfBirth, regionPolicy(), now()),
            tracker: trackerView(a.id),
            liveCodes: codes.filter(
              (c) => c.athleteId === a.id && pickupCodeState(c, now()) === "live",
            ).length,
            incidentsAwaitingSignOff: incidents.filter(
              (i) => i.athleteId === a.id && i.status === "awaiting_sign_off",
            ).length,
            inTeamPhotos: currentConsents(consents, a.id).photo.granted,
          })),
          openAlerts: broadcasts.filter(
            (b) => !b.closedAt && b.recipients.some((r) => r.userId === u.id && !r.ack),
          ).length,
        };
      }),

    pickupOverview: (athleteId) =>
      run(() => {
        requireGuardian(currentUser(), athleteId);
        return pickupOverview(athleteId);
      }),

    savePickupPerson: (input) => {
      const u = currentUser();
      return idempotent("savePickupPerson", input.idempotencyKey, () => {
        requireGuardian(u, input.athleteId);
        const draft = {
          name: input.name.trim(),
          relationship: input.relationship,
          phone: input.phone?.trim() || null,
          validFrom: input.validFrom,
          validUntil: input.validUntil,
          days: input.days,
        };
        const why = validatePickupAuthorisation(draft);
        if (why) throw new ApiError("invalid_argument", why);
        if (input.id) {
          const cur = authorisations.find(
            (a) => a.id === input.id && a.athleteId === input.athleteId && !a.revokedAt,
          );
          if (!cur) throw new ApiError("not_found", "Pickup person not found");
          if (cur.isGuardian)
            throw new ApiError("failed_precondition", "Guardians are managed on the family record");
          const personBefore = auditSnapshot(cur);
          Object.assign(cur, draft, { photoRef: input.photoRef });
          audit({
            action: "pickup_person.saved",
            target: {
              type: "pickup_person",
              id: cur.id,
              label: cur.name,
              athleteId: cur.athleteId,
            },
            before: personBefore,
            after: cur,
            idempotencyKey: input.idempotencyKey,
          });
          return personView(cur);
        }
        if (
          authorisations.filter((a) => a.athleteId === input.athleteId && !a.revokedAt).length >= 10
        )
          throw new ApiError("failed_precondition", "Up to 10 people can be on a pickup list");
        const a: PickupAuthorisation = {
          id: nextId("pka"),
          athleteId: input.athleteId,
          ...draft,
          photoRef: input.photoRef,
          isGuardian: false,
          addedBy: u.id,
          addedAt: nowIso(),
          revokedAt: null,
        };
        authorisations.push(a);
        audit({
          action: "pickup_person.saved",
          target: { type: "pickup_person", id: a.id, label: a.name, athleteId: a.athleteId },
          before: null,
          after: a,
          ignore: ["addedAt", "addedBy"],
          idempotencyKey: input.idempotencyKey,
        });
        return personView(a);
      });
    },

    revokePickupPerson: (input) => {
      const u = currentUser();
      return idempotent("revokePickupPerson", input.idempotencyKey, () => {
        const a = authorisations.find((x) => x.id === input.id);
        if (!a) throw new ApiError("not_found", "Pickup person not found");
        requireGuardian(u, a.athleteId);
        if (a.isGuardian)
          throw new ApiError("failed_precondition", "Guardians are managed on the family record");
        a.revokedAt = nowIso();
        for (const c of codes)
          if (c.authorisationId === a.id && pickupCodeState(c, now()) === "live")
            c.cancelledAt = nowIso();
        return personView(a);
      });
    },

    issuePickupCode: (input) => {
      const u = currentUser();
      return idempotent("issuePickupCode", input.idempotencyKey, () => {
        requireGuardian(u, input.athleteId);
        if (input.authorisationId) {
          const a = authorisations.find(
            (x) => x.id === input.authorisationId && x.athleteId === input.athleteId,
          );
          if (!a) throw new ApiError("not_found", "Pickup person not found");
          const state = authorisationState(a, now());
          if (state !== "active")
            throw new ApiError(
              "failed_precondition",
              `${a.name}'s authorisation is ${state.replace("_", " ")} today`,
            );
        }
        const live = new Set(
          codes.filter((c) => pickupCodeState(c, now()) === "live").map((c) => c.code),
        );
        const c = issueCode({
          athleteId: input.athleteId,
          authorisationId: input.authorisationId,
          issuedBy: u.id,
          now: now(),
          ttlMinutes: pickupPolicy.codeTtlMinutes,
          live,
        });
        codes.push(c);
        return codeView(c);
      });
    },

    cancelPickupCode: (input) => {
      const u = currentUser();
      return idempotent("cancelPickupCode", input.idempotencyKey, () => {
        const c = codes.find((x) => x.code === input.code && isGuardianOf(u, x.athleteId));
        if (!c) throw new ApiError("not_found", "Code not found");
        if (pickupCodeState(c, now()) === "live") c.cancelledAt = nowIso();
        return codeView(c);
      });
    },

    sessionTracker: (athleteId) =>
      run(() => {
        const u = currentUser();
        if (!isGuardianOf(u, athleteId) && world.athleteLogins.get(u.id) !== athleteId)
          throw new ApiError("not_found", "Athlete not found");
        return trackerView(athleteId);
      }),

    consentCenter: (athleteId) =>
      run(() => {
        requireGuardian(currentUser(), athleteId);
        return consentView(athleteId);
      }),

    setConsent: (input) => {
      const u = currentUser();
      return idempotent("setConsent", input.idempotencyKey, () => {
        requireGuardian(u, input.athleteId);
        if (!CONSENT_CENTER_KINDS.includes(input.kind))
          throw new ApiError("invalid_argument", "Unknown consent");
        const cur = currentConsents(consents, input.athleteId)[input.kind];
        if (cur.at !== null && cur.granted === input.granted) return consentView(input.athleteId);
        consents.push({
          id: nextId("cns"),
          athleteId: input.athleteId,
          kind: input.kind,
          granted: input.granted,
          by: u.id,
          byName: userName(u.id),
          at: nowIso(),
          note: input.note?.trim() || null,
        });
        return consentView(input.athleteId);
      });
    },

    accessLog: (athleteId) =>
      run(() => {
        requireGuardian(currentUser(), athleteId);
        const entries = guardianAccessView(access, athleteId);
        return {
          athleteId,
          athleteName: athleteName(athleteId),
          entries,
          summary: summarizeAccess(entries),
        };
      }),

    medicalCard: (athleteId, q) =>
      run(() => {
        const u = currentUser();
        athleteOr404(athleteId);
        if (
          !isGuardianOf(u, athleteId) &&
          !coaches(u, athleteId) &&
          !rolesOf(u).includes("medical")
        )
          throw new ApiError("not_found", "Athlete not found");
        return medicalView(u, athleteId, q);
      }),

    updateMedicalCard: (input) => {
      const u = currentUser();
      return idempotent("updateMedicalCard", input.idempotencyKey, () => {
        requireGuardian(u, input.athleteId);
        const why = validateMedicalCard(input);
        if (why) throw new ApiError("invalid_argument", why);
        const cardBefore = auditSnapshot(medical.get(input.athleteId) ?? null);
        medical.set(input.athleteId, {
          athleteId: input.athleteId,
          allergies: input.allergies.map((a) => ({
            ...a,
            name: a.name.trim(),
            action: a.action.trim(),
          })),
          conditions: input.conditions.map((c) => ({ name: c.name.trim(), notes: c.notes.trim() })),
          medications: input.medications.map((m) => m.trim()).filter(Boolean),
          emergencyContacts: input.emergencyContacts.map((c) => ({
            name: c.name.trim(),
            relationship: c.relationship.trim(),
            phone: c.phone.trim(),
          })),
          bloodType: input.bloodType?.trim() || null,
          updatedAt: nowIso(),
          updatedBy: u.id,
        });
        audit({
          action: "medical_card.updated",
          target: {
            type: "medical_card",
            id: input.athleteId,
            label: childLabel(input.athleteId),
            athleteId: input.athleteId,
          },
          before: cardBefore,
          after: medical.get(input.athleteId) ?? null,
          ignore: ["updatedBy", "athleteId"],
          idempotencyKey: input.idempotencyKey,
        });
        return medicalView(u, input.athleteId);
      });
    },

    incidents: (q) =>
      run(() => {
        const u = currentUser();
        const kids = childIds(u);
        return incidents
          .filter((i) => (q?.athleteId ? i.athleteId === q.athleteId : true))
          .filter(
            (i) =>
              kids.has(i.athleteId) ||
              coaches(u, i.athleteId) ||
              world.athleteLogins.get(u.id) === i.athleteId,
          )
          .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
          .map((i) => incidentView(i, u));
      }),

    incident: (id) =>
      run(() => {
        const u = currentUser();
        const i = incidentOr404(id, u);
        if (!isGuardianOf(u, i.athleteId))
          recordAccess(u, i.athleteId, "incident", "Opened the incident report");
        return incidentView(i, u);
      }),

    signOffIncident: (input) => {
      const u = currentUser();
      return idempotent("signOffIncident", input.idempotencyKey, () => {
        const i = incidentOr404(input.incidentId, u);
        const why = checkSignOff(i, {
          isGuardian: isGuardianOf(u, i.athleteId),
          agreed: input.agreed,
          comment: input.comment,
        });
        if (why)
          throw new ApiError(
            isGuardianOf(u, i.athleteId) ? "failed_precondition" : "permission_denied",
            why,
          );
        i.status = input.agreed ? "signed_off" : "disputed";
        i.signOff = {
          by: u.id,
          byName: userName(u.id),
          at: nowIso(),
          agreed: input.agreed,
          comment: input.comment?.trim() || null,
        };
        return incidentView(i, u);
      });
    },

    myEmergencyAlerts: () =>
      run(() => {
        const u = currentUser();
        return broadcasts
          .filter((b) => b.recipients.some((r) => r.userId === u.id))
          .sort(
            (a, b) =>
              Number(!!a.closedAt) - Number(!!b.closedAt) || b.sentAt.localeCompare(a.sentAt),
          )
          .map((b) => alertView(b, u.id));
      }),

    acknowledgeEmergency: (input) => {
      const u = currentUser();
      return idempotent("acknowledgeEmergency", input.idempotencyKey, () => {
        const i = broadcasts.findIndex(
          (b) => b.id === input.broadcastId && b.recipients.some((r) => r.userId === u.id),
        );
        if (i < 0) throw new ApiError("not_found", "Alert not found");
        try {
          broadcasts[i] = acknowledge(
            broadcasts[i]!,
            u.id,
            input.status,
            nowIso(),
            input.note?.trim() || null,
          );
        } catch (e) {
          throw new ApiError("failed_precondition", (e as Error).message);
        }
        return alertView(broadcasts[i]!, u.id);
      });
    },

    // coach ----------------------------------------------------------------------------------
    sessionSafety: (eventId) =>
      run(() => {
        const u = currentUser();
        return sessionView(u, coachEventOr404(u, eventId));
      }),

    advanceSession: (input) => {
      const u = currentUser();
      return idempotent("advanceSession", input.idempotencyKey, () => {
        const ev = coachEventOr404(u, input.eventId);
        if (ev.status === "cancelled")
          throw new ApiError("failed_precondition", "This session was cancelled");
        // The desk records arrivals; starting and ending a session stays with its coaches.
        if (
          !coachedTeamIds(u).has(ev.teamId) &&
          input.stage !== "arrived" &&
          input.stage !== "checked_in"
        )
          throw new ApiError(
            "permission_denied",
            "The front desk records arrivals and check-ins; the coach starts and ends the session",
          );
        const s = staffOf(u);
        const self = s ? checkStaffAssignment(credentials, s.id, today()) : null;
        if (self && !self.ok)
          throw new ApiError(
            "failed_precondition",
            assignmentBlockedMessage(s!.displayName, self)!,
          );
        const roster = new Set(rosterIds(ev.teamId));
        if (input.stage === "running") {
          const ratio = ratioFor(ev);
          if (ratio.blocksStart) throw new ApiError("failed_precondition", ratio.message);
          started.add(ev.id);
        }
        const ids = input.athleteIds.length
          ? input.athleteIds
          : [...roster].filter((id) => !isDeclined(ev.id, id));
        for (const id of ids) {
          if (!roster.has(id))
            throw new ApiError("invalid_argument", `${athleteName(id)} isn't on this roster`);
          const marks = timelines.get(tlKey(ev.id, id)) ?? [];
          // Running/ended apply only to athletes who are here.
          if (
            (input.stage === "running" || input.stage === "ended") &&
            currentStage({ marks }) === null
          )
            continue;
          markStage(u, ev, id, input.stage, null);
        }
        return sessionView(u, ev);
      });
    },

    verifyPickup: (input) => {
      const u = currentUser();
      return idempotent("verifyPickup", input.idempotencyKey, () => {
        const ev = coachEventOr404(u, input.eventId);
        const roster = new Set(rosterIds(ev.teamId));
        let athleteId = input.athleteId ?? null;
        if (!athleteId && input.presented.kind === "code") {
          const entered = input.presented.code.replace(/\s/g, "");
          athleteId =
            codes.find(
              (c) =>
                c.code === entered &&
                roster.has(c.athleteId) &&
                pickupCodeState(c, now()) === "live",
            )?.athleteId ?? null;
        }
        if (athleteId && !roster.has(athleteId))
          throw new ApiError("invalid_argument", "That athlete isn't on this session's roster");
        const leads = pickupPolicy.alertUserId ? [pickupPolicy.alertUserId] : [...DSL_USER_IDS];
        if (!athleteId) {
          // A code that matches nobody here: nothing is released; the lead is told.
          send(
            pickupBlockedIntents({
              athleteId: "",
              athleteFirstName: "an athlete",
              eventId: ev.id,
              leadUserIds: leads,
              guardianUserIds: [],
              at: nowIso(),
              pickupEventId: nextId("pke"),
              localTime: localTime(nowIso()),
            }),
          );
          return {
            outcome: "blocked" as const,
            reason: "That code doesn't match anyone in this session",
            athleteId: null,
            athleteName: null,
            collector: null,
            pickupEvent: null,
            alerted: true,
          };
        }
        const a = athleteOr404(athleteId);
        const decision = decidePickup({
          athleteId: a.id,
          presented: input.presented,
          authorisations,
          codes,
          policy: pickupPolicy,
          now: now(),
        });
        const collectorName =
          decision.authorisation?.name ??
          (input.presented.kind === "unknown"
            ? input.presented.description.trim() || "Unknown person"
            : "Unknown person");
        const pe: PickupEvent = {
          id: nextId("pke"),
          athleteId: a.id,
          eventId: ev.id,
          outcome: decision.outcome,
          method: decision.method,
          collectorName,
          authorisationId: decision.authorisation?.id ?? null,
          code: input.presented.kind === "code" ? input.presented.code.replace(/\s/g, "") : null,
          verifiedBy: u.id,
          at: nowIso(),
          reason: decision.reason,
        };
        pickups.push(pe);
        const guardians = guardiansOf(a.id);
        if (decision.outcome === "released") {
          if (decision.code) decision.code.usedAt = nowIso();
          const who = decision.authorisation
            ? `${decision.authorisation.name.split(" ")[0]}${decision.method === "code" ? " (code)" : ""}`
            : "Guardian";
          markStage(u, ev, a.id, "picked_up", who);
          send(
            pickupCompletedIntents({
              athleteId: a.id,
              athleteFirstName: a.firstName,
              eventId: ev.id,
              pickedUpBy: decision.authorisation?.name ?? "a guardian",
              guardianUserIds: guardians,
              at: pe.at,
              pickupEventId: pe.id,
              localTime: localTime(pe.at),
            }),
          );
        } else {
          send(
            pickupBlockedIntents({
              athleteId: a.id,
              athleteFirstName: a.firstName,
              eventId: ev.id,
              leadUserIds: leads,
              guardianUserIds: guardians,
              at: pe.at,
              pickupEventId: pe.id,
              localTime: localTime(pe.at),
            }),
          );
        }
        return {
          outcome: decision.outcome,
          reason: decision.reason,
          athleteId: a.id,
          athleteName: `${a.firstName} ${a.lastName}`,
          collector: decision.authorisation
            ? {
                name: decision.authorisation.name,
                relationship: decision.authorisation.relationship,
                photoRef: decision.authorisation.photoRef,
              }
            : null,
          pickupEvent: pickupEventView(pe),
          alerted: decision.alert,
        };
      });
    },

    reportIncident: (input) => {
      const u = currentUser();
      return idempotent("reportIncident", input.idempotencyKey, () => {
        const a = athleteOr404(input.athleteId);
        if (!coaches(u, a.id)) throw new ApiError("not_found", "Athlete not found");
        if (input.eventId) coachEventOr404(u, input.eventId);
        const draft = { ...input, bodyPart: input.bodyPart?.trim() || null };
        const why = validateIncidentDraft(draft, now());
        if (why) throw new ApiError("invalid_argument", why);
        const i: IncidentReport = {
          id: nextId("inc"),
          athleteId: a.id,
          eventId: input.eventId,
          kind: input.kind,
          occurredAt: input.occurredAt,
          location: input.location.trim(),
          bodyPart: draft.bodyPart,
          description: input.description.trim(),
          firstAidGiven: input.firstAidGiven.trim(),
          suspectedConcussion: input.suspectedConcussion,
          outcome: input.outcome.trim(),
          reportedBy: u.id,
          reportedByName: userName(u.id),
          reportedAt: nowIso(),
          status: "awaiting_sign_off",
          signOff: null,
        };
        incidents.push(i);
        if (i.suspectedConcussion)
          rtp.push({
            incidentId: i.id,
            athleteId: a.id,
            startedAt: i.occurredAt,
            completed: [],
            medicalClearance: null,
          });
        send(
          incidentReportedIntents({
            incidentId: i.id,
            athleteId: a.id,
            athleteFirstName: a.firstName,
            guardianUserIds: guardiansOf(a.id),
            at: i.reportedAt,
          }),
        );
        return incidentView(i, u);
      });
    },

    advanceRtp: (input) => {
      const u = currentUser();
      return idempotent("advanceRtp", input.idempotencyKey, () => {
        const i = incidentOr404(input.incidentId, u);
        if (
          !coaches(u, i.athleteId) &&
          !(SAFETY_ADMIN_ROLES as readonly string[]).includes(consoleRole(u) ?? "")
        )
          throw new ApiError(
            "permission_denied",
            "Only the athlete's coach or academy staff can record return-to-play progress",
          );
        const idx = rtp.findIndex((p) => p.incidentId === i.id);
        if (idx < 0)
          throw new ApiError("failed_precondition", "This incident has no return-to-play plan");
        try {
          rtp[idx] = advanceRtpPlan(rtp[idx]!, u.id, now());
        } catch (e) {
          throw new ApiError("failed_precondition", (e as Error).message);
        }
        return incidentView(i, u);
      });
    },

    raiseConcern: (input) => {
      const u = currentUser();
      return idempotent("raiseConcern", input.idempotencyKey, () => {
        athleteOr404(input.athleteId);
        if (
          !coaches(u, input.athleteId) &&
          !isConsole(u) &&
          !isGuardianOf(u, input.athleteId) &&
          // An athlete may raise a concern about themselves (e.g. reporting a message).
          world.athleteLogins.get(u.id) !== input.athleteId
        )
          throw new ApiError("not_found", "Athlete not found");
        const why = validateConcern(input);
        if (why) throw new ApiError("invalid_argument", why);
        const n = cases.length + 14;
        const c: SafeguardingCase = {
          id: nextId("sgc"),
          reference: caseReference(now().getFullYear(), n),
          athleteId: input.athleteId,
          category: input.category,
          severity: input.severity,
          summary: input.summary.trim(),
          raisedBy: u.id,
          raisedAt: nowIso(),
          status: "new",
          assignedTo: null,
          restrictedTo: [],
          notes: [],
          closedAt: null,
        };
        cases.push(c);
        // No child name on the event label: the audit log is wider than the DSL rota.
        audit({
          action: "safeguarding_case.raised",
          target: {
            type: "safeguarding_case",
            id: c.id,
            label: c.reference,
            athleteId: c.athleteId,
          },
          after: {
            category: c.category,
            severity: c.severity,
            summary: c.summary,
            status: c.status,
          },
          idempotencyKey: input.idempotencyKey,
        });
        send(
          concernRaisedIntents({
            caseId: c.id,
            severity: c.severity,
            dslUserIds: DSL_USER_IDS,
            at: c.raisedAt,
          }),
        );
        return { reference: c.reference, routedTo: DSL_USER_IDS.map(userName).join(", ") };
      });
    },

    emergencyBroadcast: (id) =>
      run(() => {
        const u = currentUser();
        const b = broadcasts.find((x) => x.id === id);
        if (
          !b ||
          !(isConsole(u) || b.recipients.some((r) => r.userId === u.id && r.role === "staff"))
        )
          throw new ApiError("not_found", "Alert not found");
        return broadcastView(b);
      }),

    // console --------------------------------------------------------------------------------
    safeguardingCases: () =>
      run(() => {
        const u = currentUser();
        requireDsl(u);
        const mine = cases.filter((c) => canReadCase(u.id, c, rota));
        return {
          queue: dslQueue(mine).map(caseRow),
          closed: mine
            .filter((c) => c.status === "closed")
            .sort((a, b) => b.raisedAt.localeCompare(a.raisedAt))
            .map(caseRow),
          dslNames: DSL_USER_IDS.map(userName),
        };
      }),

    safeguardingCase: (id) =>
      run(() => {
        const u = currentUser();
        const c = caseOr404(u, id);
        recordAccess(u, c.athleteId, "safeguarding_case", `Case ${c.reference}`);
        return caseDetail(c);
      }),

    updateSafeguardingCase: (input) => {
      const u = currentUser();
      return idempotent("updateSafeguardingCase", input.idempotencyKey, () => {
        const c = caseOr404(u, input.caseId);
        const caseBefore = {
          status: c.status,
          assignedTo: c.assignedTo,
          readers: c.restrictedTo.length,
        };
        const note = input.note.trim();
        if (input.status && input.status !== c.status) {
          const why = checkSafeguardingTransition(c.status, input.status, note);
          if (why) throw new ApiError("failed_precondition", why);
        } else if (!note && input.assignTo === undefined && !input.addReader)
          throw new ApiError("invalid_argument", "Add a note");
        if (input.assignTo !== undefined) {
          if (
            input.assignTo &&
            !DSL_USER_IDS.includes(input.assignTo) &&
            !world.consoleRoles.has(input.assignTo)
          )
            throw new ApiError(
              "invalid_argument",
              "Cases are assigned to the DSL rota or academy staff",
            );
          c.assignedTo = input.assignTo;
        }
        if (input.addReader && !c.restrictedTo.includes(input.addReader))
          c.restrictedTo = [...c.restrictedTo, input.addReader];
        const status = input.status && input.status !== c.status ? input.status : null;
        if (status) {
          c.status = status;
          c.closedAt = status === "closed" ? nowIso() : null;
        }
        if (note || status)
          c.notes = [
            ...c.notes,
            { at: nowIso(), by: u.id, byName: userName(u.id), text: note, status },
          ];
        audit({
          action: "safeguarding_case.updated",
          target: {
            type: "safeguarding_case",
            id: c.id,
            label: c.reference,
            athleteId: c.athleteId,
          },
          before: caseBefore,
          after: { status: c.status, assignedTo: c.assignedTo, readers: c.restrictedTo.length },
          reason: note || null,
          idempotencyKey: input.idempotencyKey,
        });
        return caseDetail(c);
      });
    },

    credentialBoard: () =>
      run(() => {
        requireConsole(currentUser());
        const rows = world.staff.map((s) => credentialRow(s.id));
        return {
          rows,
          counts: {
            verified: rows.filter((r) => r.verified).length,
            expiring: rows.filter((r) => r.credentials.some((c) => c.status === "expiring")).length,
            blocked: rows.filter((r) => !r.verified).length,
          },
          kinds: [...REQUIRED_CREDENTIALS, "safeguarding_training"],
        };
      }),

    saveCredential: (input) => {
      const u = currentUser();
      return idempotent("saveCredential", input.idempotencyKey, () => {
        requireSafetyAdmin(u);
        if (!world.staff.some((s) => s.id === input.staffId))
          throw new ApiError("not_found", "Staff member not found");
        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(input.issuedOn) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(input.expiresOn)
        )
          throw new ApiError("invalid_argument", "Enter both dates");
        if (input.expiresOn <= input.issuedOn)
          throw new ApiError("invalid_argument", "The expiry must be after the issue date");
        if (input.referenceLast4 !== null && !/^[A-Za-z0-9]{4}$/.test(input.referenceLast4))
          throw new ApiError(
            "invalid_argument",
            "Enter only the last 4 characters of the reference",
          );
        if (!input.issuer.trim()) throw new ApiError("invalid_argument", "Who issued it?");
        credentials.push({
          id: nextId("crd"),
          staffId: input.staffId,
          kind: input.kind,
          issuer: input.issuer.trim(),
          referenceLast4: input.referenceLast4,
          issuedOn: input.issuedOn,
          expiresOn: input.expiresOn,
          verifiedBy: u.id,
        });
        return credentialRow(input.staffId);
      });
    },

    safetySettings: () =>
      run(() => {
        requireConsole(currentUser());
        return settingsView();
      }),

    saveRatioRules: (input) => {
      const u = currentUser();
      return idempotent("saveRatioRules", input.idempotencyKey, () => {
        requireSafetyAdmin(u);
        const rules = input.rules.map((r, i) => ({
          ...r,
          id: r.id || `rto_${i}`,
          label: r.label.trim(),
        }));
        const why = validateRatioRules(rules);
        if (why) throw new ApiError("invalid_argument", why);
        audit({
          action: "policy.updated",
          target: { type: "policy", id: "ratio_rules", label: "Coach-to-athlete ratios" },
          before: { rules: ratioRules },
          after: { rules },
          idempotencyKey: input.idempotencyKey,
        });
        ratioRules = rules;
        return settingsView();
      });
    },

    savePickupPolicy: (input) => {
      const u = currentUser();
      return idempotent("savePickupPolicy", input.idempotencyKey, () => {
        requireSafetyAdmin(u);
        const p = input.policy;
        if (
          !Number.isInteger(p.codeTtlMinutes) ||
          p.codeTtlMinutes < 15 ||
          p.codeTtlMinutes > 24 * 60
        )
          throw new ApiError("invalid_argument", "A code lives between 15 minutes and 24 hours");
        if (p.alertUserId && !world.users.some((x) => x.id === p.alertUserId))
          throw new ApiError("invalid_argument", "Choose a pickup lead");
        audit({
          action: "policy.updated",
          target: { type: "policy", id: "pickup", label: "Pickup policy" },
          before: pickupPolicy,
          after: p,
          idempotencyKey: input.idempotencyKey,
        });
        pickupPolicy = { ...p };
        return settingsView();
      });
    },

    saveAutonomyPolicy: (input) => {
      const u = currentUser();
      return idempotent("saveAutonomyPolicy", input.idempotencyKey, () => {
        requireSafetyAdmin(u);
        const why = validateAutonomyPolicy(input.policy);
        if (why) throw new ApiError("invalid_argument", why);
        audit({
          action: "policy.updated",
          target: {
            type: "policy",
            id: `autonomy:${input.policy.region}`,
            label: "Independent pickup",
          },
          before: autonomy.find((p) => p.region === input.policy.region) ?? null,
          after: input.policy,
          idempotencyKey: input.idempotencyKey,
        });
        autonomy = [...autonomy.filter((p) => p.region !== input.policy.region), input.policy];
        return settingsView();
      });
    },

    adminPickupEvents: () =>
      run(() => {
        requireConsole(currentUser());
        return [...pickups]
          .sort((a, b) => b.at.localeCompare(a.at))
          .map((p) => ({ ...pickupEventView(p), athleteName: athleteName(p.athleteId) }));
      }),

    consentReport: () =>
      run(() => {
        requireConsole(currentUser());
        const rows = world.athletes
          .filter((a) => a.status === "active")
          .map((a) => {
            const en = world.enrollments.find((e) => e.athleteId === a.id && e.endedOn === null);
            return {
              athleteId: a.id,
              athleteName: `${a.firstName} ${a.lastName}`,
              teamName: en ? (team(en.teamId)?.name ?? null) : null,
              current: currentConsents(consents, a.id),
            };
          })
          .sort((a, b) => a.athleteName.localeCompare(b.athleteName));
        const totals = {} as Record<ConsentEntry["kind"], { granted: number; total: number }>;
        for (const k of CONSENT_CENTER_KINDS)
          totals[k] = {
            granted: rows.filter((r) => r.current[k].granted).length,
            total: rows.length,
          };
        return { rows, totals };
      }),

    adminAccessLog: (q) =>
      run(() => {
        requireConsole(currentUser());
        return access
          .filter(
            (x) =>
              (!q?.athleteId || x.athleteId === q.athleteId) &&
              (!q?.actorUserId || x.actorUserId === q.actorUserId) &&
              (!q?.resource || x.resource === q.resource),
          )
          .sort((a, b) => b.at.localeCompare(a.at))
          .map((x): AdminAccessLogRow => ({ ...x, athleteName: athleteName(x.athleteId) }));
      }),

    adminIncidents: () =>
      run(() => {
        const u = currentUser();
        requireConsole(u);
        return [...incidents]
          .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
          .map((i) => incidentView(i, u));
      }),

    recordRtpClearance: (input) => {
      const u = currentUser();
      return idempotent("recordRtpClearance", input.idempotencyKey, () => {
        requireSafetyAdmin(u);
        const i = incidentOr404(input.incidentId, u);
        const p = rtp.find((x) => x.incidentId === i.id);
        if (!p)
          throw new ApiError("failed_precondition", "This incident has no return-to-play plan");
        if (input.clinician.trim().length < 3 || input.reference.trim().length < 3)
          throw new ApiError(
            "invalid_argument",
            "Record the clinician and the clearance reference",
          );
        p.medicalClearance = {
          by: input.clinician.trim(),
          at: nowIso(),
          reference: input.reference.trim(),
        };
        return incidentView(i, u);
      });
    },

    emergencyCandidates: () =>
      run(() => {
        requireConsole(currentUser());
        const from = t0.toISOString().slice(0, 10);
        const to = localDay(new Date(t0.getTime() + 2 * DAY));
        return world.events
          .filter(
            (x) =>
              x.status === "scheduled" &&
              x.startsAt.slice(0, 10) >= from &&
              x.startsAt.slice(0, 10) <= to &&
              x.endsAt > nowIso(),
          )
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
          .map((x) => ({ session: sessionRef(x), recipients: recipientsFor([x.id]).length }));
      }),

    emergencyBroadcasts: () =>
      run(() => {
        requireConsole(currentUser());
        return [...broadcasts].sort((a, b) => b.sentAt.localeCompare(a.sentAt)).map(broadcastView);
      }),

    sendEmergencyBroadcast: (input) => {
      const u = currentUser();
      return idempotent("sendEmergencyBroadcast", input.idempotencyKey, () => {
        requireSafetyAdmin(u);
        const evs = input.eventIds.map((id) => eventOr404(id));
        const recipients = recipientsFor(evs.map((x) => x.id));
        const why = validateBroadcast({
          title: input.title,
          message: input.message,
          recipientCount: recipients.length,
        });
        if (why) throw new ApiError("invalid_argument", why);
        const b: EmergencyBroadcast = {
          id: nextId("emb"),
          kind: input.kind,
          title: input.title.trim(),
          message: input.message.trim(),
          eventIds: evs.map((x) => x.id),
          sentBy: u.id,
          sentByName: userName(u.id),
          sentAt: nowIso(),
          recipients,
          closedAt: null,
        };
        broadcasts.push(b);
        if (input.cancelSessions)
          for (const ev of evs)
            if (ev.status === "scheduled") {
              ev.status = "cancelled";
              ev.cancelReason = b.title;
            }
        send(
          emergencyAlertIntents({
            broadcastId: b.id,
            title: b.title,
            message: b.message,
            recipientUserIds: recipients.map((r) => r.userId),
            at: b.sentAt,
          }),
        );
        return broadcastView(b);
      });
    },

    closeEmergencyBroadcast: (input) => {
      const u = currentUser();
      return idempotent("closeEmergencyBroadcast", input.idempotencyKey, () => {
        requireSafetyAdmin(u);
        const b = broadcasts.find((x) => x.id === input.id);
        if (!b) throw new ApiError("not_found", "Alert not found");
        if (!b.closedAt) b.closedAt = nowIso();
        return broadcastView(b);
      });
    },
  };

  return {
    methods,
    /** Graduated autonomy for the RSVP path: why this athlete can't answer for themselves, or null. */
    selfRsvpBlocked: (athleteId: string): string | null => {
      const a = world.athletes.find((x) => x.id === athleteId);
      if (!a || autonomyFor(a.dateOfBirth, regionPolicy(), now()).selfRsvp) return null;
      return "Your guardian answers invitations for you until you're old enough to manage your own RSVPs";
    },
    /** Test hook: every intent this module emitted. */
    intents: () => outbox as readonly NotificationIntent[],
    /** The tenant's current ratio rules — scheduling's `RatioGuard` reads them per check. */
    ratioRules: (): readonly RatioRule[] => ratioRules,
    // --- Medical (M11, agent-care): the profile extends this card; reads join this log ---
    /** The athlete's medical card (seeded on first read), or null for an unknown athlete. */
    medicalCardOf: (athleteId: Id<"athlete">): MedicalCard | null => {
      if (!world.athletes.some((a) => a.id === athleteId)) return null;
      if (!medical.has(athleteId)) card(athleteId, {});
      return medical.get(athleteId) ?? null;
    },
    /** Medical staff write the card part of the profile (validated + audited by the caller). */
    setMedicalCard: (next: MedicalCard) => void medical.set(next.athleteId, next),
    /** A family-visible access-log line for a read the caller already audited. */
    appendAccessLog: (
      u: User,
      athleteId: Id<"athlete">,
      reason: string,
      eventId: Id<"event"> | null,
    ) =>
      void access.push({
        id: nextId("acc"),
        athleteId,
        actorUserId: u.id,
        actorName: userName(u.id),
        actorRole: primaryRole(u),
        resource: "medical_card",
        action: "view",
        at: nowIso(),
        reason,
        eventId,
      }),
  };
}

export type SafetyModule = ReturnType<typeof safetyModule>;
