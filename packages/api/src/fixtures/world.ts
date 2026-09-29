import {
  money,
  type AcademyPlanId,
  type AttendanceMark,
  type AttendanceSheet,
  type Athlete,
  type Announcement,
  type AgeRule,
  type AthleteDocument,
  type AthleteStatusChange,
  type AthleteTransfer,
  type AttributeValues,
  type DocumentRequirement,
  type MedicalClearance,
  DEFAULT_DOCUMENT_REQUIREMENTS,
  defaultCarryOver,
  type Branch,
  type CoachAssignment,
  type Enrollment,
  type GuardianLink,
  type Id,
  type Invoice,
  type Membership,
  type MembershipPlan,
  type Organization,
  type RegistrationWindow,
  type PaymentMethod,
  type Persona,
  type Region,
  type Role,
  type Rsvp,
  type ScheduledEvent,
  type ScopeNode,
  type Season,
  type SportKey,
  type Staff,
  type Team,
  type Tenant,
  type User,
  sport,
} from "@academorix/domain";

import type { DemoAccount } from "../client";
import { buildTenancy, type TenancyFixture } from "./tenancy";

/** Deterministic PRNG so every launch shows the same academy. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface World {
  now: Date;
  tenant: Tenant;
  regions: Region[];
  scopes: ScopeNode[];
  organizations: Organization[];
  branches: Branch[];
  seasons: Season[];
  windows: RegistrationWindow[];
  ageRules: AgeRule[];
  users: User[];
  staff: Staff[];
  athletes: Athlete[];
  guardians: GuardianLink[];
  /** userId → athleteId for athletes with their own login. */
  athleteLogins: Map<string, Id<"athlete">>;
  teams: Team[];
  assignments: CoachAssignment[];
  enrollments: Enrollment[];
  events: ScheduledEvent[];
  rsvps: Map<string, Rsvp>;
  attendance: Map<string, AttendanceSheet>;
  plans: MembershipPlan[];
  memberships: Membership[];
  invoices: Invoice[];
  paymentMethods: Map<string, PaymentMethod[]>;
  announcements: Announcement[];
  demoAccounts: DemoAccount[];
  personas: Map<string, Persona[]>;
  /** userId → console role for academy staff who use the web dashboard. */
  consoleRoles: Map<string, Role>;
  chasedAt: Map<string, string>;
  // --- athletes (M2) ---
  documents: AthleteDocument[];
  transfers: AthleteTransfer[];
  /** Append-only lifecycle history. */
  statusChanges: AthleteStatusChange[];
  /** Placeholder for Medical & Clearance (M11): athleteId → clearance. Missing = unknown. */
  medicalClearance: Map<string, MedicalClearance>;
  /** Documents each placement requires (tenant config; §12.1 eligibility). */
  documentRequirements: DocumentRequirement[];
  /** Account → tenants → scope trees (Elite's tree is `scopes`); see tenancy.ts. */
  tenancy: TenancyFixture;
  /**
   * The academy's Academorix plan. null = provisioned by us with no plan record (the demo
   * academy): no plan limits apply. A self-served academy (signup.ts) is on `free`.
   */
  academyPlan: AcademyPlanId | null;
  /**
   * true for the demo world: modules seed their demo records (orders, threads, incidents…).
   * false for a self-served academy, which starts with none (signup.ts `makeBlankAcademy`).
   */
  demo: boolean;
}

export const rsvpKey = (eventId: string, athleteId: string) => `${eventId}:${athleteId}`;

const FIRST_BOYS = [
  "Hamza",
  "Ali",
  "Rayan",
  "Omar",
  "Faris",
  "Zayd",
  "Karim",
  "Ibrahim",
  "Luca",
  "Noah",
  "Ethan",
  "Samir",
  "Tariq",
  "Idris",
  "Mateo",
  "Aarav",
];
const FIRST_GIRLS = [
  "Mariam",
  "Noor",
  "Hana",
  "Aisha",
  "Sofia",
  "Leen",
  "Yasmin",
  "Maya",
  "Emma",
  "Dana",
  "Salma",
  "Reem",
  "Chloe",
  "Zara",
  "Ines",
  "Aya",
];
const LAST = [
  "Al Hashimi",
  "Khan",
  "Nasser",
  "Haddad",
  "Saleh",
  "Rossi",
  "Farouk",
  "Mansour",
  "Kapoor",
  "Suleiman",
  "Barakat",
  "Costa",
  "Aziz",
  "Rahimi",
  "Youssef",
  "Hayek",
];

export function buildWorld(now: Date = new Date()): World {
  const rand = mulberry32(20260927);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
  const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));

  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const at = (dayOffset: number, h: number, m = 0) => {
    const d = new Date(midnight);
    d.setDate(d.getDate() + dayOffset);
    d.setHours(h, m, 0, 0);
    return d.toISOString();
  };
  const dateOnly = (dayOffset: number) => at(dayOffset, 12).slice(0, 10);
  const year = now.getFullYear();

  const tenant: Tenant = {
    id: "ten_elite",
    accountId: "acc_elite_group",
    slug: "elite",
    name: "Elite Sports Academy",
    businessType: "multi_sport",
    logoUrl: null,
    brandColor: "#0E7C66",
    reportingCurrency: "AED",
    sports: [
      { sportKey: "football", enabled: true },
      { sportKey: "swimming", enabled: true },
      { sportKey: "tennis", enabled: true },
    ],
  };

  const regions: Region[] = [
    {
      id: "reg_uae",
      name: "UAE",
      currency: "AED",
      locale: "en-AE",
      timezone: "Asia/Dubai",
      taxBps: 500,
      countries: ["AE"],
    },
    {
      id: "reg_ksa",
      name: "Saudi Arabia",
      currency: "SAR",
      locale: "ar-SA",
      timezone: "Asia/Riyadh",
      taxBps: 1500,
      countries: ["SA"],
    },
  ];

  const scopes: ScopeNode[] = [
    {
      id: "scp_elite",
      type: "academy",
      name: "Elite Sports Academy",
      path: "elite",
      parentId: null,
    },
    {
      id: "scp_org_sport",
      type: "organization",
      name: "Elite Sport",
      path: "elite.sport",
      parentId: "scp_elite",
    },
    {
      id: "scp_downtown",
      type: "branch",
      name: "Downtown Sports Park",
      path: "elite.sport.downtown",
      parentId: "scp_org_sport",
    },
    {
      id: "scp_marina",
      type: "branch",
      name: "Marina Aquatics Centre",
      path: "elite.sport.marina",
      parentId: "scp_org_sport",
    },
  ];

  const branches: Branch[] = [
    {
      scopeId: "scp_downtown",
      organizationScopeId: "scp_org_sport",
      regionId: "reg_uae",
      name: "Downtown Sports Park",
      address: "Al Wasl Rd, Pitch 2",
      city: "Dubai",
      sports: ["football", "tennis"],
      capacity: 180,
      facilities: ["3 floodlit 7-a-side pitches", "2 hard tennis courts", "Changing rooms"],
      location: { lat: 25.1795, lng: 55.2364 },
    },
    {
      scopeId: "scp_marina",
      organizationScopeId: "scp_org_sport",
      regionId: "reg_uae",
      name: "Marina Aquatics Centre",
      address: "Marina Walk, 25m Pool",
      city: "Dubai",
      sports: ["swimming"],
      capacity: 60,
      facilities: ["25m pool (6 lanes)", "Teaching pool", "Dryland gym"],
      location: { lat: 25.0784, lng: 55.1391 },
    },
  ];

  const seasonStart = now.getMonth() >= 7 ? year : year - 1;
  const seasonName = (start: number) => `${start}/${String(start + 1).slice(2)}`;
  const seasons: Season[] = [
    {
      id: "sea_current",
      organizationScopeId: "scp_org_sport",
      name: seasonName(seasonStart),
      status: "active",
      startsOn: `${seasonStart}-09-01`,
      endsOn: `${seasonStart + 1}-06-30`,
      // Birth-year cut-off: U10 = under 10 on 31 Dec of the season's first year.
      ageCutoff: `${seasonStart}-12-31`,
      registrationOpensAt: null,
      registrationClosesAt: null,
    },
    {
      id: "sea_prev",
      organizationScopeId: "scp_org_sport",
      name: seasonName(seasonStart - 1),
      status: "closed",
      startsOn: `${seasonStart - 1}-09-01`,
      endsOn: `${seasonStart}-06-30`,
      ageCutoff: `${seasonStart - 1}-12-31`,
      registrationOpensAt: null,
      registrationClosesAt: null,
    },
    {
      id: "sea_next",
      organizationScopeId: "scp_org_sport",
      name: seasonName(seasonStart + 1),
      status: "upcoming",
      startsOn: `${seasonStart + 1}-09-01`,
      endsOn: `${seasonStart + 2}-06-30`,
      ageCutoff: `${seasonStart + 1}-12-31`,
      registrationOpensAt: null,
      registrationClosesAt: null,
    },
    {
      id: "sea_aq_launch",
      organizationScopeId: "scp_org_aquatics",
      name: `Riyadh launch ${seasonStart + 1}`,
      status: "upcoming",
      startsOn: `${seasonStart + 1}-01-10`,
      endsOn: `${seasonStart + 1}-06-30`,
      ageCutoff: `${seasonStart}-12-31`,
      registrationOpensAt: null,
      registrationClosesAt: null,
    },
  ];

  const user = (
    id: Id<"user">,
    firstName: string,
    lastName: string,
    phone: string | null = null,
  ): User => ({
    id,
    firstName,
    lastName,
    email: `${firstName.toLowerCase()}@${id === "usr_zain" ? "student." : ""}elite.academy`,
    phone,
    avatarUrl: null,
    locale: "en",
  });

  const users: User[] = [
    user("usr_sara", "Sara", "Al Mansoori", "+971 50 123 4567"),
    user("usr_khalid", "Khalid", "Al Mansoori", "+971 50 765 4321"),
    user("usr_omar", "Omar", "Haddad", "+971 55 222 1100"),
    user("usr_daniel", "Daniel", "Costa", "+971 55 333 1200"),
    user("usr_lina", "Lina", "Park", "+971 52 444 1300"),
    user("usr_zain", "Zain", "Rahman"),
    user("usr_nadia", "Nadia", "Rahman", "+971 56 555 1400"),
    user("usr_reem", "Reem", "Aziz", "+971 50 900 1000"),
  ];

  const staff: Staff[] = [
    {
      id: "stf_omar",
      userId: "usr_omar",
      displayName: "Omar Haddad",
      title: "head_coach",
      avatarUrl: null,
      sports: ["football"],
    },
    {
      id: "stf_daniel",
      userId: "usr_daniel",
      displayName: "Daniel Costa",
      title: "coach",
      avatarUrl: null,
      sports: ["football", "tennis"],
    },
    {
      id: "stf_lina",
      userId: "usr_lina",
      displayName: "Lina Park",
      title: "head_coach",
      avatarUrl: null,
      sports: ["swimming"],
    },
  ];

  const team = (
    id: Id<"team">,
    name: string,
    sportKey: SportKey,
    branch: Id<"scope">,
    ageGroup: string,
    level: Team["level"],
    capacity: number,
  ): Team => ({
    id,
    scopeId: `scp_${id}` as Id<"scope">,
    scopePath: `${scopes.find((s) => s.id === branch)!.path}.${id}`,
    branchScopeId: branch,
    seasonId: "sea_current",
    name,
    sportKey,
    ageGroup,
    level,
    capacity,
    status: "active",
  });

  const teams: Team[] = [
    team("tea_u10", "U10 Boys", "football", "scp_downtown", "U10", "development", 16),
    team("tea_u12g", "U12 Girls", "football", "scp_downtown", "U12", "development", 16),
    team("tea_swim", "Advanced Swim Squad", "swimming", "scp_marina", "U16", "advanced", 12),
    team("tea_tennis", "Junior Tennis Group", "tennis", "scp_downtown", "U12", "foundation", 8),
  ];
  for (const t of teams)
    scopes.push({
      id: t.scopeId,
      type: "team",
      name: t.name,
      path: t.scopePath,
      parentId: t.branchScopeId,
    });

  const since = dateOnly(-60);
  const assignments: CoachAssignment[] = [
    { staffId: "stf_omar", teamId: "tea_u10", role: "head_coach", startedOn: since, endedOn: null },
    {
      staffId: "stf_daniel",
      teamId: "tea_u10",
      role: "assistant",
      startedOn: since,
      endedOn: null,
    },
    {
      staffId: "stf_daniel",
      teamId: "tea_u12g",
      role: "head_coach",
      startedOn: since,
      endedOn: null,
    },
    { staffId: "stf_omar", teamId: "tea_u12g", role: "assistant", startedOn: since, endedOn: null },
    {
      staffId: "stf_lina",
      teamId: "tea_swim",
      role: "head_coach",
      startedOn: since,
      endedOn: null,
    },
    {
      staffId: "stf_daniel",
      teamId: "tea_tennis",
      role: "head_coach",
      startedOn: since,
      endedOn: null,
    },
  ];

  // --- athletes & enrollments -------------------------------------------------
  const athletes: Athlete[] = [];
  const enrollments: Enrollment[] = [];
  const guardians: GuardianLink[] = [];
  /** A guardian link with M2 defaults; consents recorded by that guardian at enrollment. */
  const link = (
    l: Pick<GuardianLink, "athleteId" | "userId" | "relationship" | "isPrimary" | "consents">,
  ): GuardianLink => {
    const rec = { by: l.userId, at: at(-60, 10) };
    return {
      ...l,
      consentLog: { photo: rec, medical: rec, transport: rec },
      order: l.isPrimary ? 1 : 2,
      custodyNote: null,
      canPickUp: true,
      communication: { channels: ["push", "email"], language: "en" },
    };
  };

  const attrsFor = (key: SportKey, level: number): AttributeValues => {
    const values: Record<string, number | string | boolean> = {};
    for (const a of sport(key).attributeSet.attributes) {
      if (a.type === "rating") values[a.key] = Math.min(99, Math.max(35, level + int(-12, 12)));
      else if (a.type === "duration")
        values[a.key] = Math.round((28 + rand() * 14 + (a.key === "free50" ? 0 : 5)) * 100) / 100;
      else if (a.type === "select" && a.options) values[a.key] = pick(a.options);
    }
    return values;
  };

  let jersey = 1;
  const addAthlete = (
    a: Omit<Athlete, "status" | "photoUrl" | "personId" | "medicalNotes"> & Partial<Athlete>,
    teamId: Id<"team">,
    level: number,
    squadRole: Enrollment["squadRole"] = "player",
  ) => {
    athletes.push({ status: "active", photoUrl: null, personId: null, medicalNotes: null, ...a });
    const t = teams.find((x) => x.id === teamId)!;
    enrollments.push({
      id: `enr_${a.id.slice(4)}_${teamId.slice(4)}` as Id<"enrollment">,
      athleteId: a.id,
      teamId,
      seasonId: "sea_current",
      sportKey: t.sportKey,
      squadRole,
      jerseyNumber: t.sportKey === "football" || t.sportKey === "basketball" ? jersey++ : null,
      startedOn: since,
      endedOn: null,
      endReason: null,
      transferId: null,
      attributeSetVersion: sport(t.sportKey).attributeSet.version,
      attributes: attrsFor(t.sportKey, level),
    });
  };

  // The demo families.
  addAthlete(
    {
      id: "ath_adam",
      firstName: "Adam",
      lastName: "Al Mansoori",
      dateOfBirth: `${year - 9}-04-14`,
      gender: "male",
      medicalNotes: "Mild asthma — inhaler in kit bag",
    },
    "tea_u10",
    68,
    "captain",
  );
  addAthlete(
    {
      id: "ath_layla",
      firstName: "Layla",
      lastName: "Al Mansoori",
      dateOfBirth: `${year - 13}-11-02`,
      gender: "female",
    },
    "tea_swim",
    72,
  );
  addAthlete(
    {
      id: "ath_yousef",
      firstName: "Yousef",
      lastName: "Haddad",
      dateOfBirth: `${year - 11}-06-21`,
      gender: "male",
    },
    "tea_tennis",
    60,
  );
  addAthlete(
    {
      id: "ath_zain",
      firstName: "Zain",
      lastName: "Rahman",
      dateOfBirth: `${year - 15}-02-09`,
      gender: "male",
      personId: "per_01JZAIN7F3K9",
    },
    "tea_swim",
    80,
    "captain",
  );

  guardians.push(
    ...(
      [
        {
          athleteId: "ath_adam",
          userId: "usr_sara",
          relationship: "mother",
          isPrimary: true,
          consents: { photo: true, medical: true, transport: true },
        },
        {
          athleteId: "ath_adam",
          userId: "usr_khalid",
          relationship: "father",
          isPrimary: false,
          consents: { photo: true, medical: true, transport: true },
        },
        {
          athleteId: "ath_layla",
          userId: "usr_sara",
          relationship: "mother",
          isPrimary: true,
          consents: { photo: false, medical: true, transport: true },
        },
        {
          athleteId: "ath_layla",
          userId: "usr_khalid",
          relationship: "father",
          isPrimary: false,
          consents: { photo: false, medical: true, transport: true },
        },
        {
          athleteId: "ath_yousef",
          userId: "usr_omar",
          relationship: "father",
          isPrimary: true,
          consents: { photo: true, medical: true, transport: false },
        },
        {
          athleteId: "ath_zain",
          userId: "usr_nadia",
          relationship: "mother",
          isPrimary: true,
          consents: { photo: true, medical: true, transport: true },
        },
      ] as const
    ).map(link),
  );

  const fill = (
    teamId: Id<"team">,
    count: number,
    gender: Athlete["gender"],
    age: number,
    level: number,
  ) => {
    for (let i = 0; i < count; i++) {
      const first = gender === "male" ? pick(FIRST_BOYS) : pick(FIRST_GIRLS);
      const id = `ath_${teamId.slice(4)}_${i + 1}` as Id<"athlete">;
      addAthlete(
        {
          id,
          firstName: first,
          lastName: pick(LAST),
          dateOfBirth: `${year - age}-${String(int(1, 12)).padStart(2, "0")}-${String(int(1, 28)).padStart(2, "0")}`,
          gender,
        },
        teamId,
        level,
        i === count - 1 && teamId !== "tea_tennis" ? "trialist" : "player",
      );
    }
  };
  jersey = 2;
  fill("tea_u10", 13, "male", 9, 62);
  jersey = 1;
  fill("tea_u12g", 12, "female", 11, 64);
  fill("tea_swim", 7, rand() > 0.5 ? "female" : "male", 14, 70);
  fill("tea_tennis", 5, "male", 11, 58);

  // --- schedule -------------------------------------------------------------
  const events: ScheduledEvent[] = [];
  const opponents = [
    "Al Wasl Juniors",
    "Dubai Stars FC",
    "Marina Sharks",
    "Jumeirah Academy",
    "Sharjah Eagles",
    "Emirates Youth",
  ];
  type Slot = { weekday: number; h: number; m?: number; dur: number; kind: ScheduledEvent["kind"] };
  const plan: Record<string, Slot[]> = {
    tea_u10: [
      { weekday: 1, h: 17, dur: 90, kind: "training" },
      { weekday: 3, h: 17, dur: 90, kind: "training" },
      { weekday: 6, h: 9, dur: 90, kind: "match" },
    ],
    tea_u12g: [
      { weekday: 2, h: 17, dur: 90, kind: "training" },
      { weekday: 4, h: 17, dur: 90, kind: "training" },
      { weekday: 6, h: 11, dur: 90, kind: "match" },
    ],
    tea_swim: [
      { weekday: 0, h: 6, dur: 90, kind: "training" },
      { weekday: 2, h: 6, dur: 90, kind: "training" },
      { weekday: 4, h: 6, dur: 90, kind: "training" },
      { weekday: 5, h: 16, dur: 180, kind: "match" },
    ],
    tea_tennis: [
      { weekday: 1, h: 16, dur: 60, kind: "training" },
      { weekday: 3, h: 16, dur: 60, kind: "training" },
    ],
  };

  let seq = 0;
  for (let day = -56; day <= 28; day++) {
    const weekday = new Date(at(day, 12)).getDay();
    for (const t of teams) {
      for (const slot of plan[t.id] ?? []) {
        if (slot.weekday !== weekday) continue;
        const cfg = sport(t.sportKey);
        const isMatch = slot.kind === "match";
        // Swim meets every other week.
        if (t.id === "tea_swim" && isMatch && Math.floor((day + 56) / 7) % 2 === 1) continue;
        const startsAt = at(day, slot.h, slot.m ?? 0);
        const endsAt = new Date(new Date(startsAt).getTime() + slot.dur * 60_000).toISOString();
        const past = new Date(endsAt) < now;
        const opponent = isMatch && cfg.requiresOpponent ? pick(opponents) : null;
        const homeAway = opponent ? (rand() > 0.5 ? "home" : "away") : null;
        const ours = int(0, 5);
        const theirs = int(0, 4);
        seq++;
        events.push({
          id: `evt_${String(seq).padStart(3, "0")}` as Id<"event">,
          kind: slot.kind,
          status: past ? "completed" : "scheduled",
          teamId: t.id,
          branchScopeId: t.branchScopeId,
          sportKey: t.sportKey,
          title: isMatch
            ? opponent
              ? `${homeAway === "home" ? "vs" : "@"} ${opponent}`
              : `${cfg.terminology.event}: Dubai Junior Gala`
            : `${t.name} ${cfg.terminology.training.toLowerCase()}`,
          startsAt,
          endsAt,
          meetAt: isMatch
            ? new Date(new Date(startsAt).getTime() - 45 * 60_000).toISOString()
            : null,
          venue:
            homeAway === "away"
              ? `${opponent} ground`
              : cfg.terminology.venue === "Pool"
                ? "Marina Aquatics Centre · 25m Pool"
                : `Downtown Sports Park · ${cfg.terminology.venue} ${int(1, 3)}`,
          opponent,
          homeAway,
          notes: isMatch ? "Full kit, shin pads, water bottle. Arrive 45 minutes early." : null,
          cancelReason: null,
          result:
            past && opponent
              ? { ours, theirs, outcome: ours > theirs ? "win" : ours === theirs ? "draw" : "loss" }
              : null,
        });
      }
    }
  }

  // Guarantee coach-facing activity today (extra sessions are normal in-season).
  for (const [teamId, h] of [
    ["tea_u10", 18],
    ["tea_swim", 17],
  ] as const) {
    const has = events.some(
      (e) =>
        e.teamId === teamId &&
        e.startsAt.slice(0, 10) === at(0, 12).slice(0, 10) &&
        new Date(e.endsAt) > now,
    );
    if (!has) {
      const t = teams.find((x) => x.id === teamId)!;
      const cfg = sport(t.sportKey);
      const startH = Math.max(h, now.getHours() + 1);
      if (startH > 22) continue;
      seq++;
      events.push({
        id: `evt_${String(seq).padStart(3, "0")}` as Id<"event">,
        kind: "training",
        status: "scheduled",
        teamId,
        branchScopeId: t.branchScopeId,
        sportKey: t.sportKey,
        title: `Extra ${cfg.terminology.training.toLowerCase()}`,
        startsAt: at(0, startH),
        endsAt: at(0, startH + 1),
        meetAt: null,
        venue:
          t.branchScopeId === "scp_marina"
            ? "Marina Aquatics Centre · 25m Pool"
            : "Downtown Sports Park · Pitch 1",
        opponent: null,
        homeAway: null,
        notes: "Focus session before the weekend.",
        cancelReason: null,
        result: null,
      });
    }
  }
  events.sort((a, b) => a.startsAt.localeCompare(b.startsAt));

  // One cancelled upcoming session for realism.
  const toCancel = events.find(
    (e) =>
      e.teamId === "tea_u12g" && e.kind === "training" && new Date(e.startsAt) > new Date(at(2, 0)),
  );
  if (toCancel) {
    toCancel.status = "cancelled";
    toCancel.cancelReason = "Pitch maintenance — resurfacing";
  }

  // --- rsvps & attendance ----------------------------------------------------
  const rsvps = new Map<string, Rsvp>();
  const attendance = new Map<string, AttendanceSheet>();
  const demoChildren = new Set(["ath_adam", "ath_layla", "ath_yousef", "ath_zain"]);
  const lastPastByTeam = new Map<string, string>();
  for (const e of events)
    if (new Date(e.endsAt) < now && e.status === "completed") lastPastByTeam.set(e.teamId, e.id);

  for (const e of events) {
    const roster = enrollments.filter((en) => en.teamId === e.teamId && en.endedOn === null);
    const past = new Date(e.endsAt) < now;
    const daysAway = (new Date(e.startsAt).getTime() - now.getTime()) / 86_400_000;
    for (const en of roster) {
      let status: Rsvp["status"] = "pending";
      const r = rand();
      if (past) status = r < 0.85 ? "confirmed" : "declined";
      else if (daysAway < 7 && !demoChildren.has(en.athleteId))
        status = r < 0.6 ? "confirmed" : r < 0.72 ? "declined" : "pending";
      rsvps.set(rsvpKey(e.id, en.athleteId), {
        eventId: e.id,
        athleteId: en.athleteId,
        status,
        note:
          status === "declined" && rand() > 0.5
            ? pick(["Family trip", "Feeling unwell", "School exam", "Travelling"])
            : null,
        respondedBy: status === "pending" ? null : "usr_sara",
        respondedAt:
          status === "pending"
            ? null
            : new Date(new Date(e.startsAt).getTime() - 2 * 86_400_000).toISOString(),
      });
    }
    if (past && e.status === "completed" && lastPastByTeam.get(e.teamId) !== e.id) {
      const coach = assignments.find(
        (a) => a.teamId === e.teamId && a.role === "head_coach",
      )!.staffId;
      const marks: AttendanceMark[] = roster.map((en) => {
        const declined = rsvps.get(rsvpKey(e.id, en.athleteId))?.status === "declined";
        const r = rand();
        return {
          athleteId: en.athleteId,
          status: declined ? "excused" : r < 0.88 ? "present" : r < 0.95 ? "late" : "absent",
          method: "manual",
          note: null,
        };
      });
      attendance.set(e.id, {
        eventId: e.id,
        state: "confirmed",
        marks,
        submittedBy: coach,
        submittedAt: e.endsAt,
        confirmedBy: coach,
        version: 3,
      });
    }
  }

  // --- money ------------------------------------------------------------------
  const plans: MembershipPlan[] = [
    {
      id: "pln_football_m",
      name: "Football · Monthly",
      cadence: "monthly",
      price: money(45000, "AED"),
      teamId: null,
      description: "2 sessions a week + weekend fixtures",
    },
    {
      id: "pln_swim_t",
      name: "Swim Squad · Termly",
      cadence: "termly",
      price: money(180000, "AED"),
      teamId: "tea_swim",
      description: "3 pool sessions a week, galas included",
    },
    {
      id: "pln_tennis_m",
      name: "Tennis · Monthly",
      cadence: "monthly",
      price: money(52000, "AED"),
      teamId: "tea_tennis",
      description: "2 group sessions a week",
    },
  ];

  const memberships: Membership[] = [
    {
      id: "mem_adam",
      athleteId: "ath_adam",
      payerUserId: "usr_sara",
      planId: "pln_football_m",
      status: "active",
      currentPeriodStart: dateOnly(-now.getDate() + 1),
      currentPeriodEnd: dateOnly(-now.getDate() + 30),
      nextBillOn: dateOnly(-now.getDate() + 31),
      cancelAtPeriodEnd: false,
      pausedAt: null,
      siblingDiscountBps: 0,
    },
    {
      id: "mem_layla",
      athleteId: "ath_layla",
      payerUserId: "usr_khalid",
      planId: "pln_swim_t",
      status: "active",
      currentPeriodStart: dateOnly(-30),
      currentPeriodEnd: dateOnly(60),
      nextBillOn: dateOnly(61),
      cancelAtPeriodEnd: false,
      pausedAt: null,
      siblingDiscountBps: 0,
    },
    {
      id: "mem_yousef",
      athleteId: "ath_yousef",
      payerUserId: "usr_omar",
      planId: "pln_tennis_m",
      status: "past_due",
      currentPeriodStart: dateOnly(-20),
      currentPeriodEnd: dateOnly(10),
      nextBillOn: dateOnly(11),
      cancelAtPeriodEnd: false,
      pausedAt: null,
      siblingDiscountBps: 0,
    },
    {
      id: "mem_zain",
      athleteId: "ath_zain",
      payerUserId: "usr_nadia",
      planId: "pln_swim_t",
      status: "active",
      currentPeriodStart: dateOnly(-30),
      currentPeriodEnd: dateOnly(60),
      nextBillOn: dateOnly(61),
      cancelAtPeriodEnd: false,
      pausedAt: null,
      siblingDiscountBps: 0,
    },
  ];

  let invNo = 1040;
  const invoice = (
    membershipId: Id<"membership">,
    status: Invoice["status"],
    issuedOffset: number,
    dueOffset: number,
    label: string,
  ): Invoice => {
    const m = memberships.find((x) => x.id === membershipId)!;
    const p = plans.find((x) => x.id === m.planId)!;
    const subtotal = p.price.amountMinor;
    const tax = Math.round((subtotal * 500) / 10_000);
    const total = subtotal + tax;
    return {
      id: `inv_${++invNo}` as Id<"invoice">,
      number: `ESA-${invNo}`,
      membershipId,
      athleteId: m.athleteId,
      payerUserId: m.payerUserId,
      status,
      issuedOn: dateOnly(issuedOffset),
      dueOn: dateOnly(dueOffset),
      lines: [{ description: `${p.name} — ${label}`, quantity: 1, unit: p.price, total: p.price }],
      subtotal: money(subtotal, "AED"),
      discount: money(0, "AED"),
      tax: money(tax, "AED"),
      total: money(total, "AED"),
      amountDue: money(status === "paid" ? 0 : total, "AED"),
      paidOn: status === "paid" ? dateOnly(Math.min(dueOffset - 2, -1)) : null,
    };
  };
  const monthName = (offset: number) =>
    new Date(at(offset, 12)).toLocaleString("en", { month: "long", year: "numeric" });
  const invoices: Invoice[] = [
    invoice("mem_adam", "paid", -35, -28, monthName(-31)),
    invoice("mem_adam", "issued", -3, 5, monthName(0)),
    invoice("mem_layla", "paid", -32, -25, "Autumn term"),
    invoice("mem_yousef", "overdue", -24, -10, monthName(-20)),
    invoice("mem_zain", "paid", -32, -25, "Autumn term"),
  ];

  // Every rostered athlete has a guardian, a membership and billing history, so the
  // academy console has realistic numbers (roster size, revenue by month, arrears).
  const planForTeam: Record<string, Id<"plan">> = {
    tea_u10: "pln_football_m",
    tea_u12g: "pln_football_m",
    tea_swim: "pln_swim_t",
    tea_tennis: "pln_tennis_m",
  };
  const PARENT_FIRST = [
    "Rania",
    "Fadi",
    "Hind",
    "Tarek",
    "Mona",
    "Sami",
    "Lara",
    "Nabil",
    "Dina",
    "Walid",
    "Ruba",
    "Jad",
  ];
  for (const en of enrollments) {
    if (!/^ath_(u10|u12g|swim|tennis)_\d+$/.test(en.athleteId)) continue;
    const a = athletes.find((x) => x.id === en.athleteId)!;
    const key = en.athleteId.slice(4);
    const parentId = `usr_g_${key}` as Id<"user">;
    users.push({
      ...user(
        parentId,
        pick(PARENT_FIRST),
        a.lastName,
        `+971 5${int(0, 9)} ${int(100, 999)} ${int(1000, 9999)}`,
      ),
      email: `parent.${key}@example.com`,
    });
    guardians.push(
      link({
        athleteId: a.id,
        userId: parentId,
        relationship: rand() > 0.5 ? "mother" : "father",
        isPrimary: true,
        consents: { photo: rand() > 0.2, medical: true, transport: rand() > 0.3 },
      }),
    );
    const planId = planForTeam[en.teamId]!;
    const r = rand();
    const status: Membership["status"] =
      en.squadRole === "trialist"
        ? "trialing"
        : r < 0.06
          ? "past_due"
          : r < 0.1
            ? "paused"
            : "active";
    const memId = `mem_${key}` as Id<"membership">;
    const termly = planId === "pln_swim_t";
    memberships.push({
      id: memId,
      athleteId: a.id,
      payerUserId: parentId,
      planId,
      status,
      currentPeriodStart: termly ? dateOnly(-30) : dateOnly(-now.getDate() + 1),
      currentPeriodEnd: termly ? dateOnly(60) : dateOnly(-now.getDate() + 30),
      nextBillOn:
        status === "paused" ? null : termly ? dateOnly(61) : dateOnly(-now.getDate() + 31),
      cancelAtPeriodEnd: rand() < 0.05,
      pausedAt: status === "paused" ? at(-12, 10) : null,
      siblingDiscountBps: 0,
    });
    if (status === "trialing") continue;
    if (termly) {
      invoices.push(
        invoice(memId, "paid", -122, -115, "Summer term"),
        invoice(memId, status === "past_due" ? "overdue" : "paid", -32, -25, "Autumn term"),
      );
    } else {
      for (let m = 5; m >= 1; m--)
        invoices.push(invoice(memId, "paid", -30 * m - 3, -30 * m + 5, monthName(-30 * m)));
      invoices.push(
        invoice(
          memId,
          status === "past_due"
            ? "overdue"
            : status === "paused"
              ? "paid"
              : rand() < 0.55
                ? "paid"
                : "issued",
          -3,
          5,
          monthName(0),
        ),
      );
    }
  }

  const paymentMethods = new Map<string, PaymentMethod[]>([
    [
      "usr_sara",
      [
        {
          id: "pm_sara_visa",
          brand: "visa",
          last4: "4242",
          expMonth: 8,
          expYear: year + 2,
          isDefault: true,
        },
        {
          id: "pm_sara_apple",
          brand: "apple_pay",
          last4: null,
          expMonth: null,
          expYear: null,
          isDefault: false,
        },
      ],
    ],
    [
      "usr_khalid",
      [
        {
          id: "pm_khalid_mc",
          brand: "mastercard",
          last4: "5100",
          expMonth: 3,
          expYear: year + 1,
          isDefault: true,
        },
      ],
    ],
    [
      "usr_omar",
      [
        {
          id: "pm_omar_visa",
          brand: "visa",
          last4: "1881",
          expMonth: 1,
          expYear: year + 3,
          isDefault: true,
        },
      ],
    ],
  ]);

  const announcements: Announcement[] = [
    {
      id: "ann_1",
      title: "Autumn kit orders close Friday",
      body: "Order your child's new training kit from the Downtown front desk or reply to this message. Sizes 6–14 in stock.",
      publishedAt: at(-1, 9),
      audience: "All families",
      author: "Front desk",
      pinned: true,
    },
    {
      id: "ann_2",
      title: "Pitch 2 resurfacing",
      body: "Pitch 2 is closed for resurfacing next week. U12 sessions move to Pitch 1; one session is cancelled — check your schedule.",
      publishedAt: at(-2, 15),
      audience: "Downtown Sports Park",
      author: "Daniel Costa",
      pinned: false,
    },
    {
      id: "ann_3",
      title: "Dubai Junior Gala — entries open",
      body: "Advanced squad swimmers: gala entries are open. Coach Lina will confirm events by Thursday.",
      publishedAt: at(-4, 18),
      audience: "Advanced Swim Squad",
      author: "Lina Park",
      pinned: false,
    },
  ];

  const personas = new Map<string, Persona[]>([
    ["usr_sara", ["family"]],
    ["usr_khalid", ["family"]],
    ["usr_omar", ["coach", "family"]],
    ["usr_daniel", ["coach"]],
    ["usr_lina", ["coach"]],
    ["usr_zain", ["athlete"]],
    ["usr_nadia", ["family"]],
  ]);

  const consoleRoles = new Map<string, Role>([
    ["usr_reem", "owner"],
    ["usr_hessa", "front_desk"],
    ["usr_noor", "medical"],
    // The coach console: Daniel's console access is his teams (U10, U12 Girls, tennis).
    ["usr_daniel", "coach"],
    // Every coach with a team gets the same team-scoped console — head coaches included
    // (identity's `GET /identity/me` maps a head_coach grant to the coach console).
    ["usr_omar", "coach"],
    ["usr_lina", "coach"],
  ]);

  const demoAccounts: DemoAccount[] = [
    {
      email: "reem@elite.academy",
      name: "Reem Aziz",
      description: "Academy owner · the web dashboard",
      personas: [],
      consoleRole: "owner",
    },
    {
      email: "hessa@elite.academy",
      name: "Hessa Al Suwaidi",
      description: "Front desk · the web dashboard, read-only on structure and seasons",
      personas: [],
      consoleRole: "front_desk",
    },
    {
      email: "noor@elite.academy",
      name: "Dr Noor Khalil",
      description: "Medical staff · medical profiles, clearances and injuries (console)",
      personas: [],
      consoleRole: "medical",
    },
    {
      email: "daniel@elite.academy",
      name: "Daniel Costa",
      description:
        "Coach · the console for his teams (U12 Girls, Junior Tennis; assistant U10 Boys)",
      personas: ["coach"],
      consoleRole: "coach",
    },
    {
      email: "sara@elite.academy",
      name: "Sara Al Mansoori",
      description: "Parent of Adam (football) and Layla (swimming) · pays Adam's membership",
      personas: ["family"],
    },
    {
      email: "khalid@elite.academy",
      name: "Khalid Al Mansoori",
      description: "Parent · pays Layla's membership, read-only on Adam's",
      personas: ["family"],
    },
    {
      email: "omar@elite.academy",
      name: "Omar Haddad",
      description: "Head coach U10 Boys, assistant U12 Girls — and Yousef's dad",
      personas: ["coach", "family"],
    },
    {
      email: "lina@elite.academy",
      name: "Lina Park",
      description: "Head coach, Advanced Swim Squad",
      personas: ["coach"],
    },
    {
      email: "zain@student.elite.academy",
      name: "Zain Rahman",
      description: "Athlete, 15 · swim squad captain",
      personas: ["athlete"],
    },
  ];

  // --- structure & seasons (M1) — after every rand() call so the rest stays stable ---
  const organizations: Organization[] = [
    { scopeId: "scp_org_sport", name: "Elite Sport", isDefault: true, brandColor: null },
    {
      scopeId: "scp_org_aquatics",
      name: "Elite Aquatics",
      isDefault: false,
      brandColor: "#0B6FA4",
    },
  ];
  scopes.push(
    {
      id: "scp_org_aquatics",
      type: "organization",
      name: "Elite Aquatics",
      path: "elite.aquatics",
      parentId: "scp_elite",
    },
    {
      id: "scp_riyadh",
      type: "branch",
      name: "Riyadh Aquatics Club",
      path: "elite.aquatics.riyadh",
      parentId: "scp_org_aquatics",
    },
  );
  branches.push({
    scopeId: "scp_riyadh",
    organizationScopeId: "scp_org_aquatics",
    regionId: "reg_ksa",
    name: "Riyadh Aquatics Club",
    address: "King Fahd Rd, Al Olaya",
    city: "Riyadh",
    sports: ["swimming"],
    capacity: 80,
    facilities: ["50m pool (8 lanes)", "Diving well", "Family changing"],
    location: { lat: 24.6941, lng: 46.6853 },
  });

  // Last season's squads (archived) — they rolled into this season's teams.
  const prevTeam = (
    id: string,
    name: string,
    sportKey: SportKey,
    branch: Id<"scope">,
    ageGroup: string,
    level: Team["level"],
    capacity: number,
  ): Team => {
    const t: Team = {
      id: id as Id<"team">,
      scopeId: `scp_${id}` as Id<"scope">,
      scopePath: `${scopes.find((s) => s.id === branch)!.path}.${id}`,
      branchScopeId: branch,
      seasonId: "sea_prev",
      name,
      sportKey,
      ageGroup,
      level,
      capacity,
      status: "archived",
    };
    scopes.push({
      id: t.scopeId,
      type: "team",
      name,
      path: t.scopePath,
      parentId: branch,
      status: "archived",
    });
    return t;
  };
  teams.push(
    prevTeam("tea_p_u9", "U9 Boys", "football", "scp_downtown", "U9", "development", 16),
    prevTeam("tea_p_u11g", "U11 Girls", "football", "scp_downtown", "U11", "development", 16),
    prevTeam("tea_p_swim", "Advanced Swim Squad", "swimming", "scp_marina", "U15", "advanced", 12),
    prevTeam(
      "tea_p_tennis",
      "Junior Tennis Group",
      "tennis",
      "scp_downtown",
      "U11",
      "foundation",
      8,
    ),
  );

  // Windows open at 09:00 and close at 23:59 Gulf time (UTC+4).
  const opens = (d: string) => `${d}T05:00:00.000Z`;
  const closes = (d: string) => `${d}T19:59:00.000Z`;
  const enrolledIn = (seasonId: string) =>
    enrollments.filter((e) => e.seasonId === seasonId && e.endedOn === null).length;
  const windows: RegistrationWindow[] = [
    {
      id: "win_prev_main",
      seasonId: "sea_prev",
      name: "Season registration",
      opensAt: opens(`${seasonStart - 1}-07-01`),
      closesAt: closes(`${seasonStart - 1}-10-31`),
      capacity: 60,
      registered: 51,
      scope: { kind: "season" },
    },
    {
      id: "win_cur_main",
      seasonId: "sea_current",
      name: "Autumn intake",
      opensAt: opens(`${seasonStart}-07-15`),
      closesAt: closes(`${seasonStart}-10-31`),
      capacity: 64,
      registered: enrolledIn("sea_current"),
      scope: { kind: "season" },
    },
    {
      id: "win_cur_swim",
      seasonId: "sea_current",
      name: "Swim squad trials",
      opensAt: opens(`${seasonStart}-09-01`),
      closesAt: closes(`${seasonStart}-10-15`),
      capacity: 12,
      registered: 8,
      scope: { kind: "programme", sportKey: "swimming" },
    },
    {
      id: "win_cur_tennis",
      seasonId: "sea_current",
      name: "Tennis group top-up",
      opensAt: opens(`${seasonStart}-08-15`),
      closesAt: closes(`${seasonStart}-11-30`),
      capacity: 8,
      registered: 6,
      scope: { kind: "team", teamId: "tea_tennis" },
    },
    {
      id: "win_next_early",
      seasonId: "sea_next",
      name: "Early bird",
      opensAt: opens(`${seasonStart + 1}-05-01`),
      closesAt: closes(`${seasonStart + 1}-06-30`),
      capacity: 40,
      registered: 0,
      scope: { kind: "season" },
    },
    {
      id: "win_next_main",
      seasonId: "sea_next",
      name: "Main registration",
      opensAt: opens(`${seasonStart + 1}-07-01`),
      closesAt: closes(`${seasonStart + 1}-09-30`),
      capacity: null,
      registered: 0,
      scope: { kind: "season" },
    },
    {
      id: "win_aq_founding",
      seasonId: "sea_aq_launch",
      name: "Founding members",
      opensAt: opens(`${seasonStart}-10-01`),
      closesAt: closes(`${seasonStart}-12-31`),
      capacity: 80,
      registered: 0,
      scope: { kind: "programme", sportKey: "swimming" },
    },
  ];
  for (const s of seasons) {
    const own = windows.filter((w) => w.seasonId === s.id);
    if (own.length === 0) continue;
    s.registrationOpensAt = own.map((w) => w.opensAt).sort()[0]!;
    s.registrationClosesAt = own
      .map((w) => w.closesAt)
      .sort()
      .at(-1)!;
  }

  const rule = (
    id: string,
    seasonId: Id<"season">,
    ageGroup: string,
    minAge: number | null,
    maxAge: number,
  ): AgeRule => ({
    id: id as Id<"ageRule">,
    seasonId,
    ageGroup,
    cutoff: seasons.find((s) => s.id === seasonId)!.ageCutoff,
    minAge,
    maxAge,
  });
  const ageRules: AgeRule[] = [
    rule("agr_prev_u9", "sea_prev", "U9", 7, 8),
    rule("agr_prev_u11", "sea_prev", "U11", 9, 10),
    rule("agr_prev_u15", "sea_prev", "U15", 11, 14),
    rule("agr_cur_u10", "sea_current", "U10", 8, 9),
    rule("agr_cur_u12", "sea_current", "U12", 10, 11),
    rule("agr_cur_u16", "sea_current", "U16", 12, 15),
    rule("agr_next_u11", "sea_next", "U11", 9, 10),
    rule("agr_next_u13", "sea_next", "U13", 11, 12),
    rule("agr_next_u17", "sea_next", "U17", 13, 16),
    rule("agr_aq_u12", "sea_aq_launch", "U12", 6, 11),
    rule("agr_aq_u18", "sea_aq_launch", "U18", 12, 17),
  ];

  // A console user without structure rights (reads only).
  users.push(user("usr_hessa", "Hessa", "Al Suwaidi", "+971 50 900 2000"));
  // Medical staff (agent-care, M11): the console's Medical page; restricted medical keys.
  users.push(user("usr_noor", "Noor", "Khalil", "+971 50 900 3000"));

  // --- athletes (M2) — also after every rand() call; deterministic by index ---------
  // Riyadh's launch squad (upcoming season) — the target of Zain's pending branch transfer.
  const riyadhSquad: Team = {
    id: "tea_riyadh_swim",
    scopeId: "scp_tea_riyadh_swim",
    scopePath: "elite.aquatics.riyadh.tea_riyadh_swim",
    branchScopeId: "scp_riyadh",
    seasonId: "sea_aq_launch",
    name: "Riyadh Performance Squad",
    sportKey: "swimming",
    ageGroup: "U18",
    level: "advanced",
    capacity: 14,
    status: "active",
  };
  teams.push(riyadhSquad);
  scopes.push({
    id: riyadhSquad.scopeId,
    type: "team",
    name: riyadhSquad.name,
    path: riyadhSquad.scopePath,
    parentId: "scp_riyadh",
  });

  // Household details on the demo families' links.
  const linkOf = (athleteId: string, userId: string) =>
    guardians.find((g) => g.athleteId === athleteId && g.userId === userId)!;
  for (const id of ["ath_adam", "ath_layla"]) {
    linkOf(id, "usr_sara").custodyNote = "Shared custody — either parent may collect.";
    linkOf(id, "usr_khalid").custodyNote = "Shared custody — either parent may collect.";
    linkOf(id, "usr_khalid").communication = { channels: ["whatsapp", "email"], language: "ar" };
  }
  // Khalid withdrew transport consent for Layla last week (the latest decision wins).
  const khalidLayla = linkOf("ath_layla", "usr_khalid");
  khalidLayla.consents = { ...khalidLayla.consents, transport: false };
  khalidLayla.consentLog = {
    ...khalidLayla.consentLog,
    transport: { by: "usr_khalid", at: at(-6, 19) },
  };
  linkOf("ath_zain", "usr_nadia").communication = { channels: ["sms", "push"], language: "en" };

  // Documents: identity + annual medical form for everyone, with a realistic spread
  // of expiring / expired / missing; the demo families' are hand-picked below.
  const documents: AthleteDocument[] = [];
  let docNo = 0;
  const addDoc = (
    athleteId: Id<"athlete">,
    type: AthleteDocument["type"],
    o: {
      number?: string | null;
      issued?: number | null;
      expires?: number | null;
      verified?: boolean;
      label?: string;
    } = {},
  ) => {
    const n = ++docNo;
    documents.push({
      id: `doc_${String(n).padStart(3, "0")}` as Id<"document">,
      athleteId,
      type,
      label: o.label ?? null,
      number: o.number ?? null,
      issuedOn: o.issued == null ? null : dateOnly(o.issued),
      expiresOn: o.expires == null ? null : dateOnly(o.expires),
      verifiedBy: o.verified === false ? null : "usr_reem",
      verifiedAt: o.verified === false ? null : at(-50 + (n % 20), 11),
      uploadedBy: "usr_hessa",
      uploadedAt: at(-58 + (n % 20), 10),
      fileId: null,
    });
  };
  const passportNo = (i: number) => `N${String(1_000_000 + ((i * 7919) % 8_999_999))}`;
  const idNo = (i: number) =>
    `784-${2010 + (i % 9)}-${String(1_000_000 + ((i * 104_729) % 8_999_999))}-${i % 10}`;
  const medicalClearance = new Map<string, MedicalClearance>();
  const demo = new Set(["ath_adam", "ath_layla", "ath_yousef", "ath_zain"]);
  athletes.forEach((a, i) => {
    if (demo.has(a.id)) return;
    if (i % 5 === 0)
      addDoc(a.id, "national_id", {
        number: idNo(i),
        issued: -500 - i,
        expires: 700 + i * 11,
        verified: i % 3 !== 0,
      });
    else if (i % 7 === 3)
      addDoc(a.id, "birth_certificate", {
        number: `BC ${passportNo(i).slice(1)}`,
        verified: i % 3 !== 0,
      });
    else
      addDoc(a.id, "passport", {
        number: passportNo(i),
        issued: -700 - i,
        expires: i % 13 === 2 ? 12 + (i % 9) : 900 + i * 7,
        verified: i % 3 !== 0,
      });
    if (i % 9 !== 4) {
      const expires = i % 11 === 6 ? -4 - (i % 20) : i % 8 === 5 ? 8 + (i % 17) : 150 + i * 3;
      addDoc(a.id, "medical_form", { issued: expires - 365, expires, verified: i % 4 !== 1 });
    }
    medicalClearance.set(a.id, i % 17 === 9 ? "expired" : i % 10 === 7 ? "unknown" : "valid");
  });
  // Adam: passport expiring in 18 days (a DOCUMENT_EXPIRING reminder), medical fine.
  addDoc("ath_adam", "passport", { number: "N4821937", issued: -1800, expires: 18 });
  addDoc("ath_adam", "medical_form", { issued: -40, expires: 325 });
  addDoc("ath_adam", "photo_consent", { issued: -60 });
  // Layla: medical form expired 10 days ago → ineligible until renewed.
  addDoc("ath_layla", "passport", { number: "N4821938", issued: -900, expires: 900 });
  addDoc("ath_layla", "medical_form", { issued: -375, expires: -10 });
  // Yousef: Emirates ID; the medical form Omar uploaded is still waiting for verification.
  addDoc("ath_yousef", "national_id", {
    number: "784-2015-4417093-2",
    issued: -300,
    expires: 1500,
  });
  addDoc("ath_yousef", "medical_form", { issued: -5, expires: 360, verified: false });
  documents[documents.length - 1]!.uploadedBy = "usr_omar";
  // Zain: everything on file and verified.
  addDoc("ath_zain", "passport", { number: "N7730021", issued: -400, expires: 1400 });
  addDoc("ath_zain", "medical_form", { issued: -30, expires: 335 });
  addDoc("ath_zain", "photo_consent", { issued: -60 });
  for (const id of demo) medicalClearance.set(id, "valid");

  // Last season's placements for the demo children (closed at season end).
  const prevStart = `${seasonStart - 1}-09-01`;
  const prevEnd = `${seasonStart}-06-30`;
  const past = (
    athleteId: Id<"athlete">,
    teamId: Id<"team">,
    o: Partial<Enrollment> = {},
  ): Enrollment => {
    const t = teams.find((x) => x.id === teamId)!;
    const e: Enrollment = {
      id: `enr_${athleteId.slice(4)}_${teamId.slice(4)}` as Id<"enrollment">,
      athleteId,
      teamId,
      seasonId: t.seasonId,
      sportKey: t.sportKey,
      squadRole: "player",
      jerseyNumber: null,
      startedOn: prevStart,
      endedOn: prevEnd,
      endReason: "season_end",
      transferId: null,
      attributeSetVersion: sport(t.sportKey).attributeSet.version,
      attributes: {},
      ...o,
    };
    enrollments.push(e);
    return e;
  };
  past("ath_adam", "tea_p_u9", { jerseyNumber: 10 });
  past("ath_layla", "tea_p_swim");
  past("ath_yousef", "tea_p_tennis");
  past("ath_zain", "tea_p_swim", { squadRole: "captain" });

  // Transfer 1 (completed, team → team, this season): placed in the wrong age group.
  const hana = enrollments.find((e) => e.athleteId === "ath_u12g_5" && e.endedOn === null)!;
  const movedOn = dateOnly(-40);
  past("ath_u12g_5", "tea_u10", {
    startedOn: since,
    endedOn: movedOn,
    endReason: "transfer",
    transferId: "trf_001",
    attributes: { ...hana.attributes },
  });
  hana.startedOn = movedOn;
  hana.transferId = "trf_001";
  // Transfer 2 (completed, team → team, last season).
  const t2On = `${seasonStart - 1}-10-15`;
  past("ath_u12g_2", "tea_p_u9", { endedOn: t2On, endReason: "transfer", transferId: "trf_002" });
  past("ath_u12g_2", "tea_p_u11g", { startedOn: t2On, transferId: "trf_002" });

  const transfers: AthleteTransfer[] = [
    {
      id: "trf_001",
      athleteId: "ath_u12g_5",
      kind: "team",
      fromEnrollmentId: "enr_u12g_5_u10",
      fromTeamId: "tea_u10",
      toTeamId: "tea_u12g",
      fromBranchScopeId: "scp_downtown",
      toBranchScopeId: "scp_downtown",
      effectiveOn: movedOn,
      reason: "Registered in the wrong age group",
      carryOver: defaultCarryOver("team"),
      status: "completed",
      requestedBy: "usr_hessa",
      requestedAt: at(-45, 10),
      decidedBy: "usr_reem",
      decidedAt: at(-44, 9),
      decisionNote: null,
      completedBy: "usr_reem",
      completedAt: at(-40, 9),
      toEnrollmentId: hana.id,
    },
    {
      id: "trf_002",
      athleteId: "ath_u12g_2",
      kind: "team",
      fromEnrollmentId: "enr_u12g_2_p_u9",
      fromTeamId: "tea_p_u9",
      toTeamId: "tea_p_u11g",
      fromBranchScopeId: "scp_downtown",
      toBranchScopeId: "scp_downtown",
      effectiveOn: t2On,
      reason: "Moved to the girls' squad",
      carryOver: defaultCarryOver("team"),
      status: "completed",
      requestedBy: "usr_reem",
      requestedAt: `${seasonStart - 1}-10-08T08:00:00.000Z`,
      decidedBy: "usr_reem",
      decidedAt: `${seasonStart - 1}-10-09T08:00:00.000Z`,
      decisionNote: null,
      completedBy: "usr_reem",
      completedAt: `${t2On}T06:00:00.000Z`,
      toEnrollmentId: "enr_u12g_2_p_u11g",
    },
    {
      // Pending: branch → branch, into the Riyadh launch season.
      id: "trf_003",
      athleteId: "ath_zain",
      kind: "branch",
      fromEnrollmentId: "enr_zain_swim",
      fromTeamId: "tea_swim",
      toTeamId: "tea_riyadh_swim",
      fromBranchScopeId: "scp_marina",
      toBranchScopeId: "scp_riyadh",
      effectiveOn: `${seasonStart + 1}-01-10`,
      reason: "Family relocating to Riyadh in January",
      carryOver: defaultCarryOver("branch"),
      status: "requested",
      requestedBy: "usr_hessa",
      requestedAt: at(-2, 11),
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      completedBy: null,
      completedAt: null,
      toEnrollmentId: null,
    },
  ];

  // Lifecycle: one athlete suspended now, one suspended and reactivated earlier.
  const statusChanges: AthleteStatusChange[] = [
    {
      athleteId: "ath_u10_5",
      from: "active",
      to: "suspended",
      action: "suspend",
      reason: "Missed three sessions without notice",
      at: at(-30, 9),
      by: "usr_reem",
    },
    {
      athleteId: "ath_u10_5",
      from: "suspended",
      to: "active",
      action: "reactivate",
      reason: "Met with parents",
      at: at(-24, 16),
      by: "usr_reem",
    },
    {
      athleteId: "ath_tennis_4",
      from: "active",
      to: "suspended",
      action: "suspend",
      reason: "Behaviour review after the last group session",
      at: at(-3, 18),
      by: "usr_reem",
    },
  ];
  athletes.find((a) => a.id === "ath_tennis_4")!.status = "suspended";

  return {
    now,
    tenant,
    regions,
    scopes,
    organizations,
    branches,
    seasons,
    windows,
    ageRules,
    users,
    staff,
    athletes,
    guardians,
    athleteLogins: new Map([["usr_zain", "ath_zain"]]),
    teams,
    assignments,
    enrollments,
    events,
    rsvps,
    attendance,
    plans,
    memberships,
    invoices,
    paymentMethods,
    announcements,
    demoAccounts,
    personas,
    consoleRoles,
    chasedAt: new Map(),
    documents,
    transfers,
    statusChanges,
    medicalClearance,
    documentRequirements: [...DEFAULT_DOCUMENT_REQUIREMENTS],
    tenancy: buildTenancy(tenant, scopes),
    academyPlan: null,
    demo: true,
  };
}
