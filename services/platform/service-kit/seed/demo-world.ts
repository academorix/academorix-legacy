import {
  ACADEMORIX_SCOPE_PRESETS,
  money,
  sport,
  type Account,
  type AgeRule,
  type Athlete,
  type AttributeValues,
  type Branch,
  type CoachAssignment,
  type Enrollment,
  type Grant,
  type GuardianLink,
  type Id,
  type Membership,
  type MembershipPlan,
  type Persona,
  type RegistrationWindow,
  type Role,
  type ScheduledEvent,
  type ScopeNode,
  type Season,
  type SportKey,
  type Staff,
  type Team,
  type Tenant,
  type TenantScopeConfig,
  type User,
} from "@academorix/domain";

import { DEMO_ACCOUNTS, type DemoAccount } from "./demo-accounts";

/*
 * The demo world the dev seed loads (`POST /dev/seed`, services/platform/identity/tenancy/src/database/seeders/dev-seed.seeder.ts):
 *
 *   acc_elite_group  "Elite Group" owns two academies (hard separation, no shared data):
 *     ten_elite      Elite Sports Academy, Dubai — academy → organization → branch → team,
 *                    staff, seasons, teams, ~40 athletes with guardians and memberships,
 *                    the schedule around today
 *     ten_ace        Ace Tennis Club — academy → team only (no branches), "Squad" labels
 *   acc_dunes        "Dunes Leisure" owns one academy:
 *     ten_dunes      Dunes Swim and Tennis, Abu Dhabi — Arabic first; academy → organization →
 *                    branch (Saadiyat) → four groups; its records and website come from the
 *                    website step (./site-seed.ts), like Ace's
 *
 * The seed loads it through the owning services' endpoints, so every read model is built by
 * the same events production uses. The ids here (`usr_sara`, `scp_downtown`, `tea_u10` …) are
 * seed-local keys only: the seed maps each to the id the owning service creates.
 *
 * Seed data only: `seedPolicy` (./policy.ts) admits it locally and in the Encore development
 * environment; staging gets one labelled test academy on request, production nothing.
 * Generated with a fixed-seed PRNG so every fresh database shows the same academy.
 */

/**
 * An athlete record in a tenant beyond Elite (Elite's are `athletes`): an adult with their own
 * login and no guardians, placed at the academy root (no team records there).
 */
export interface DemoTenantAthlete {
  tenantId: Id<"tenant">;
  /** The login (a world user) linked to the record. */
  userId: Id<"user">;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  gender: "male" | "female";
}

/** A tenant's membership beyond Elite (Elite's come from the world's personas / roles). */
export interface DemoTenantMembership {
  userId: Id<"user">;
  tenantId: Id<"tenant">;
  personas: readonly Persona[];
  grants: readonly Grant[];
}

export interface DemoTenancy {
  accounts: Account[];
  /**
   * People of the other academies and the website's extra coaches (not Elite's `users`): the
   * dev seed creates their logins with the rest; the website step (./site-seed.ts) gives the
   * coaches their staff records, grants and photos. Fictional, emails at `.example`.
   */
  people: User[];
  /** Every tenant, Elite first. */
  tenants: Tenant[];
  /** tenantId → the tenant's scope tree. */
  trees: Map<string, ScopeNode[]>;
  /** tenantId → the levels it uses and its label overrides. */
  scopeConfigs: Map<string, TenantScopeConfig>;
  /** Memberships beyond Elite. */
  memberships: DemoTenantMembership[];
  /** Athlete records beyond Elite (absent = none). */
  athletes?: DemoTenantAthlete[];
  /** tenantId → flags / entitlements. */
  flags: Map<string, Readonly<Record<string, boolean>>>;
}

export interface DemoWorld {
  /** Elite Sports Academy — the academy with the full demo data. */
  tenant: Tenant;
  scopes: ScopeNode[];
  branches: Branch[];
  seasons: Season[];
  windows: RegistrationWindow[];
  ageRules: AgeRule[];
  users: User[];
  staff: Staff[];
  athletes: Athlete[];
  guardians: GuardianLink[];
  teams: Team[];
  assignments: CoachAssignment[];
  /** Current placements (one open enrollment per athlete). */
  enrollments: Enrollment[];
  events: ScheduledEvent[];
  plans: MembershipPlan[];
  memberships: Membership[];
  demoAccounts: readonly DemoAccount[];
  /** userId → app personas in Elite. */
  personas: Map<string, Persona[]>;
  /** userId → console role for academy staff who use the web dashboard. */
  consoleRoles: Map<string, Role>;
  /** userId → the scope (seed key) a console role is granted on, when not the academy root. */
  consoleScopes: Map<string, string>;
  /** userId → athleteId for athletes with their own login (older and adult athletes). */
  athleteLogins: Map<string, Id<"athlete">>;
  tenancy: DemoTenancy;
}

/** Elite is in Dubai: UTC+4 all year (no daylight saving). */
export const DEMO_UTC_OFFSET_MS = 4 * 3_600_000;

/**
 * The bookable spaces of the demo academy (scheduling resources; facilities lists them). The
 * dev seed creates them before it books sessions, so every session names a real space instead
 * of "To be confirmed"; the operations area adds profiles, a hire and a block on top.
 */
export const DEMO_RESOURCES = [
  {
    key: "pitch-1",
    name: "Pitch 1",
    kind: "pitch",
    branch: "scp_downtown",
    capacity: 22,
    sport: "football",
  },
  {
    key: "pitch-2",
    name: "Pitch 2",
    kind: "pitch",
    branch: "scp_downtown",
    capacity: 22,
    sport: "football",
  },
  {
    key: "court-1",
    name: "Court 1",
    kind: "court",
    branch: "scp_downtown",
    capacity: 4,
    sport: "tennis",
  },
  {
    key: "court-2",
    name: "Court 2",
    kind: "court",
    branch: "scp_downtown",
    capacity: 8,
    sport: "tennis",
  },
  {
    key: "pool-25",
    name: "25m Pool",
    kind: "pool",
    branch: "scp_marina",
    capacity: 36,
    sport: "swimming",
  },
] as const;
export type DemoResourceKey = (typeof DEMO_RESOURCES)[number]["key"];

/** Where each live squad trains and plays its (home) fixtures: seed team key → resource key. */
export const DEMO_TEAM_RESOURCE: Readonly<Record<string, DemoResourceKey>> = {
  tea_u10: "pitch-1",
  tea_u12g: "pitch-2",
  tea_tennis: "court-2",
  tea_swim: "pool-25",
};

/** The resource name a seed team books ("Pitch 1"), or null for a team without one. */
export function demoResourceOf(seedTeamId: string): (typeof DEMO_RESOURCES)[number] | null {
  return DEMO_RESOURCES.find((x) => x.key === DEMO_TEAM_RESOURCE[seedTeamId]) ?? null;
}

/**
 * The athletes left NOT eligible on purpose, so the "Not eligible" state stays demoable; every
 * other placed athlete holds a valid proof of identity, a valid medical form and a valid
 * pre-participation clearance (the eligibility rule in @academorix/domain `checkEligibility`).
 */
export const DEMO_ELIGIBILITY_GAPS: Readonly<
  Record<string, "medical_form_expired" | "identity_missing" | "clearance_expired">
> = {
  ath_u10_12: "medical_form_expired",
  ath_u12g_11: "identity_missing",
  ath_swim_5: "clearance_expired",
};

/** "Pitch 1" — the venue line a demo session shows (scheduling's label for one space). */
export function demoVenueOf(seedTeamId: string): string {
  return demoResourceOf(seedTeamId)?.name ?? "Downtown Sports Park";
}

/**
 * What a demo training session works on, per sport (seed data, not product wording); a sport
 * not listed uses the generic list. Spec 050 Requirement 13.2: a real title, never "Training".
 */
const DEMO_SESSION_FOCUS: Readonly<Record<string, readonly string[]>> = {
  football: ["passing and movement", "finishing", "small-sided games", "defending as a unit"],
  swimming: ["technique", "starts and turns", "endurance set", "race pace"],
  tennis: ["serve and return", "baseline rallies", "net play", "match play"],
  generic: ["technique", "conditioning", "game play"],
};

/**
 * "U10 Boys — finishing", "U12 Girls vs Al Wasl Juniors", "Advanced Swim Squad · Dubai Junior
 * Gala". `n` (a day number, say) rotates the training focus so a week reads like a plan.
 */
export function demoEventTitle(
  team: { name: string; sportKey: string },
  kind: ScheduledEvent["kind"],
  opponent: string | null,
  n = 0,
): string {
  if (kind === "match")
    return opponent ? `${team.name} vs ${opponent}` : `${team.name} · Dubai Junior Gala`;
  const focus = DEMO_SESSION_FOCUS[team.sportKey] ?? DEMO_SESSION_FOCUS.generic!;
  return `${team.name} — ${focus[Math.abs(n) % focus.length]}`;
}

/** Deterministic PRNG so every fresh database shows the same academy. */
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
const OPPONENTS = [
  "Al Wasl Juniors",
  "Dubai Stars FC",
  "Marina Sharks",
  "Jumeirah Academy",
  "Sharjah Eagles",
  "Emirates Youth",
];

export function buildDemoWorld(now: Date = new Date()): DemoWorld {
  const rand = mulberry32(20260927);
  const pick = <T>(xs: readonly T[]): T => {
    const x = xs[Math.floor(rand() * xs.length)];
    if (x === undefined) throw new Error("pick from an empty list");
    return x;
  };
  const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));

  // Wall-clock times are the academy's (Asia/Dubai, UTC+4 all year) whatever zone the server
  // runs in: a 17:00 training is 17:00 in Dubai on staging (UTC) and on a laptop alike.
  const local = new Date(now.getTime() + DEMO_UTC_OFFSET_MS);
  const at = (dayOffset: number, h: number, m = 0) =>
    new Date(
      Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + dayOffset, h, m) -
        DEMO_UTC_OFFSET_MS,
    ).toISOString();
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
    dataRegion: "uae",
    sports: [
      { sportKey: "football", enabled: true },
      { sportKey: "swimming", enabled: true },
      { sportKey: "tennis", enabled: true },
    ],
  };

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
  ];
  const pathOf = (scopeId: string): string => {
    const node = scopes.find((s) => s.id === scopeId);
    if (!node) throw new Error(`demo world: unknown scope ${scopeId}`);
    return node.path;
  };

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
    {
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
    },
  ];

  const seasonStart = now.getMonth() >= 7 ? year : year - 1;
  const seasonName = (start: number) => `${start}/${String(start + 1).slice(2)}`;
  const season = (
    id: Id<"season">,
    organizationScopeId: Id<"scope">,
    name: string,
    status: Season["status"],
    startsOn: string,
    endsOn: string,
    ageCutoff: string,
  ): Season => ({
    id,
    organizationScopeId,
    name,
    status,
    startsOn,
    endsOn,
    // Birth-year cut-off: U10 = under 10 on 31 Dec of the season's first year.
    ageCutoff,
    registrationOpensAt: null,
    registrationClosesAt: null,
  });
  const seasons: Season[] = [
    season(
      "sea_current",
      "scp_org_sport",
      seasonName(seasonStart),
      "active",
      `${seasonStart}-09-01`,
      `${seasonStart + 1}-06-30`,
      `${seasonStart}-12-31`,
    ),
    season(
      "sea_prev",
      "scp_org_sport",
      seasonName(seasonStart - 1),
      "closed",
      `${seasonStart - 1}-09-01`,
      `${seasonStart}-06-30`,
      `${seasonStart - 1}-12-31`,
    ),
    season(
      "sea_next",
      "scp_org_sport",
      seasonName(seasonStart + 1),
      "upcoming",
      `${seasonStart + 1}-09-01`,
      `${seasonStart + 2}-06-30`,
      `${seasonStart + 1}-12-31`,
    ),
    season(
      "sea_aq_launch",
      "scp_org_aquatics",
      `Riyadh launch ${seasonStart + 1}`,
      "upcoming",
      `${seasonStart + 1}-01-10`,
      `${seasonStart + 1}-06-30`,
      `${seasonStart}-12-31`,
    ),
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
    // A console user without structure rights (reads only).
    user("usr_hessa", "Hessa", "Al Suwaidi", "+971 50 900 2000"),
    // Medical staff: the console's Medical page; restricted medical keys.
    user("usr_noor", "Noor", "Khalil", "+971 50 900 3000"),
    // Console admin and finance.
    user("usr_farah", "Farah", "Al Nuaimi", "+971 50 900 4000"),
    user("usr_karim", "Karim", "Saleh", "+971 50 900 5000"),
    // An adult athlete with her own login (no guardians).
    user("usr_maya", "Maya", "Khoury", "+971 50 900 6000"),
    // The welfare officer: Downtown's branch manager and a designated safeguarding lead.
    user("usr_huda", "Huda", "Saeed", "+971 50 900 7000"),
    // The account-deletion journey's account (spec 050): a parent with no children yet, so
    // deleting it touches nobody else. Re-seed to bring it back.
    user("usr_rami", "Rami", "Saab", "+971 50 900 8000"),
    // Ace Tennis Club only (buildDemoTenancy): its admin and an adult athlete with a login.
    {
      ...user("usr_yasmin", "Yasmin", "Farouk", "+971 50 900 9000"),
      email: "yasmin@ace.elite.academy",
    },
    { ...user("usr_sami", "Sami", "Nassar", "+971 50 900 9100"), email: "sami@ace.elite.academy" },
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

  const teams: Team[] = [];
  const team = (
    id: Id<"team">,
    name: string,
    sportKey: SportKey,
    branch: Id<"scope">,
    seasonId: Id<"season">,
    ageGroup: string,
    level: Team["level"],
    capacity: number,
    status: Team["status"] = "active",
  ): Team => {
    const t: Team = {
      id,
      scopeId: `scp_${id}`,
      scopePath: `${pathOf(branch)}.${id}`,
      branchScopeId: branch,
      seasonId,
      name,
      sportKey,
      ageGroup,
      level,
      capacity,
      status,
    };
    teams.push(t);
    scopes.push({
      id: t.scopeId,
      type: "team",
      name,
      path: t.scopePath,
      parentId: branch,
      status: status === "archived" ? "archived" : "active",
    });
    return t;
  };

  team("tea_u10", "U10 Boys", "football", "scp_downtown", "sea_current", "U10", "development", 16);
  team(
    "tea_u12g",
    "U12 Girls",
    "football",
    "scp_downtown",
    "sea_current",
    "U12",
    "development",
    16,
  );
  team(
    "tea_swim",
    "Advanced Swim Squad",
    "swimming",
    "scp_marina",
    "sea_current",
    "U16",
    "advanced",
    12,
  );
  team(
    "tea_tennis",
    "Junior Tennis Group",
    "tennis",
    "scp_downtown",
    "sea_current",
    // Mixed ages: juniors and Maya (19, the adult athlete) — no age band, so the age check
    // passes for everyone and eligibility is down to documents and clearance.
    "Open",
    "foundation",
    8,
  );
  // Last season's squads (archived) — they rolled into this season's teams.
  team(
    "tea_p_u9",
    "U9 Boys",
    "football",
    "scp_downtown",
    "sea_prev",
    "U9",
    "development",
    16,
    "archived",
  );
  team(
    "tea_p_u11g",
    "U11 Girls",
    "football",
    "scp_downtown",
    "sea_prev",
    "U11",
    "development",
    16,
    "archived",
  );
  team(
    "tea_p_swim",
    "Advanced Swim Squad",
    "swimming",
    "scp_marina",
    "sea_prev",
    "U15",
    "advanced",
    12,
    "archived",
  );
  team(
    "tea_p_tennis",
    "Junior Tennis Group",
    "tennis",
    "scp_downtown",
    "sea_prev",
    "U11",
    "foundation",
    8,
    "archived",
  );
  // Riyadh's launch squad (upcoming season).
  team(
    "tea_riyadh_swim",
    "Riyadh Performance Squad",
    "swimming",
    "scp_riyadh",
    "sea_aq_launch",
    "U18",
    "advanced",
    14,
  );
  const teamById = (id: string): Team => {
    const t = teams.find((x) => x.id === id);
    if (!t) throw new Error(`demo world: unknown team ${id}`);
    return t;
  };

  const since = dateOnly(-60);
  const assign = (
    staffId: Id<"staff">,
    teamId: Id<"team">,
    role: CoachAssignment["role"],
  ): CoachAssignment => ({ staffId, teamId, role, startedOn: since, endedOn: null });
  const assignments: CoachAssignment[] = [
    assign("stf_omar", "tea_u10", "head_coach"),
    assign("stf_daniel", "tea_u10", "assistant"),
    assign("stf_daniel", "tea_u12g", "head_coach"),
    assign("stf_omar", "tea_u12g", "assistant"),
    assign("stf_lina", "tea_swim", "head_coach"),
    assign("stf_daniel", "tea_tennis", "head_coach"),
  ];

  // --- athletes, guardians & enrollments ------------------------------------------------------
  const athletes: Athlete[] = [];
  const enrollments: Enrollment[] = [];
  const guardians: GuardianLink[] = [];
  /** A guardian link with household defaults; consents recorded by that guardian at enrollment. */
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
    a: Pick<Athlete, "id" | "firstName" | "lastName" | "dateOfBirth" | "gender"> &
      Partial<Pick<Athlete, "medicalNotes" | "personId">>,
    teamId: Id<"team">,
    level: number,
    squadRole: Enrollment["squadRole"] = "player",
  ) => {
    athletes.push({
      status: "active",
      photoUrl: null,
      personId: a.personId ?? null,
      medicalNotes: a.medicalNotes ?? null,
      version: 0,
      id: a.id,
      firstName: a.firstName,
      lastName: a.lastName,
      dateOfBirth: a.dateOfBirth,
      gender: a.gender,
    });
    const t = teamById(teamId);
    enrollments.push({
      id: `enr_${a.id.slice(4)}_${teamId.slice(4)}`,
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

  const shared = "Shared custody — either parent may collect.";
  guardians.push(
    {
      ...link({
        athleteId: "ath_adam",
        userId: "usr_sara",
        relationship: "mother",
        isPrimary: true,
        consents: { photo: true, medical: true, transport: true },
      }),
      custodyNote: shared,
    },
    {
      ...link({
        athleteId: "ath_adam",
        userId: "usr_khalid",
        relationship: "father",
        isPrimary: false,
        consents: { photo: true, medical: true, transport: true },
      }),
      custodyNote: shared,
      communication: { channels: ["whatsapp", "email"], language: "ar" },
    },
    {
      ...link({
        athleteId: "ath_layla",
        userId: "usr_sara",
        relationship: "mother",
        isPrimary: true,
        consents: { photo: false, medical: true, transport: true },
      }),
      custodyNote: shared,
    },
    {
      // Khalid withdrew transport consent for Layla (the latest decision wins).
      ...link({
        athleteId: "ath_layla",
        userId: "usr_khalid",
        relationship: "father",
        isPrimary: false,
        consents: { photo: false, medical: true, transport: false },
      }),
      custodyNote: shared,
      communication: { channels: ["whatsapp", "email"], language: "ar" },
    },
    link({
      athleteId: "ath_yousef",
      userId: "usr_omar",
      relationship: "father",
      isPrimary: true,
      consents: { photo: true, medical: true, transport: false },
    }),
    {
      ...link({
        athleteId: "ath_zain",
        userId: "usr_nadia",
        relationship: "mother",
        isPrimary: true,
        consents: { photo: true, medical: true, transport: true },
      }),
      communication: { channels: ["sms", "push"], language: "en" },
    },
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
      addAthlete(
        {
          id: `ath_${teamId.slice(4)}_${i + 1}`,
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
  // An adult athlete (19) in the tennis group: her own login, no guardians, no payer but herself.
  addAthlete(
    {
      id: "ath_maya",
      firstName: "Maya",
      lastName: "Khoury",
      dateOfBirth: `${year - 19}-03-08`,
      gender: "female",
    },
    "tea_tennis",
    66,
  );

  jersey = 2;
  fill("tea_u10", 13, "male", 9, 62);
  jersey = 1;
  fill("tea_u12g", 12, "female", 11, 64);
  fill("tea_swim", 7, rand() > 0.5 ? "female" : "male", 14, 70);
  fill("tea_tennis", 5, "male", 11, 58);

  // --- schedule: eight weeks back, four ahead -------------------------------------------------
  const events: ScheduledEvent[] = [];
  type Slot = { weekday: number; h: number; dur: number; kind: ScheduledEvent["kind"] };
  const weekly: Record<string, Slot[]> = {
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
  const live = teams.filter((t) => t.seasonId === "sea_current");
  for (let day = -56; day <= 28; day++) {
    // Noon in Dubai is 08:00 UTC — the same calendar date, so the UTC weekday is Dubai's.
    const weekday = new Date(at(day, 12)).getUTCDay();
    for (const t of live) {
      for (const slot of weekly[t.id] ?? []) {
        if (slot.weekday !== weekday) continue;
        const cfg = sport(t.sportKey);
        const isMatch = slot.kind === "match";
        // Swim meets every other week.
        if (t.id === "tea_swim" && isMatch && Math.floor((day + 56) / 7) % 2 === 1) continue;
        const startsAt = at(day, slot.h);
        const endsAt = new Date(new Date(startsAt).getTime() + slot.dur * 60_000).toISOString();
        const past = new Date(endsAt) < now;
        const opponent = isMatch && cfg.requiresOpponent ? pick(OPPONENTS) : null;
        // Every fixture is at home, on the squad's own space, so every session has a booked
        // venue. The PRNG draws stay as they were (the home/away coin, the pitch number) so the
        // names generated after this loop — guardians — don't change.
        const coinWasAway = opponent ? !(rand() > 0.5) : false;
        if (!coinWasAway && cfg.terminology.venue !== "Pool") int(1, 3);
        const homeAway = opponent ? ("home" as const) : null;
        const ours = int(0, 5);
        const theirs = int(0, 4);
        seq++;
        events.push({
          id: `evt_${String(seq).padStart(3, "0")}`,
          kind: slot.kind,
          status: past ? "completed" : "scheduled",
          teamId: t.id,
          branchScopeId: t.branchScopeId,
          sportKey: t.sportKey,
          title: demoEventTitle(t, slot.kind, opponent, day),
          startsAt,
          endsAt,
          meetAt: isMatch
            ? new Date(new Date(startsAt).getTime() - 45 * 60_000).toISOString()
            : null,
          venue: demoVenueOf(t.id),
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

  // Today's coach-facing sessions are the seed's (services/platform/identity/tenancy/src/database/seeders/dev-seed-world.seeder.ts, 6b):
  // sessions can't be placed in the past, so it books them from "now".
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

  // --- membership plans & memberships ---------------------------------------------------------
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

  const monthStart = dateOnly(-now.getDate() + 1);
  const monthEnd = dateOnly(-now.getDate() + 30);
  const nextMonth = dateOnly(-now.getDate() + 31);
  const membership = (
    athleteId: Id<"athlete">,
    payerUserId: Id<"user">,
    planId: Id<"plan">,
    status: Membership["status"],
    o: Partial<Membership> = {},
  ): Membership => {
    const termly = planId === "pln_swim_t";
    return {
      id: `mem_${athleteId.slice(4)}`,
      athleteId,
      payerUserId,
      planId,
      status,
      currentPeriodStart: termly ? dateOnly(-30) : monthStart,
      currentPeriodEnd: termly ? dateOnly(60) : monthEnd,
      nextBillOn: status === "paused" ? null : termly ? dateOnly(61) : nextMonth,
      cancelAtPeriodEnd: false,
      pausedAt: status === "paused" ? at(-12, 10) : null,
      siblingDiscountBps: 0,
      ...o,
    };
  };
  const memberships: Membership[] = [
    membership("ath_adam", "usr_sara", "pln_football_m", "active"),
    membership("ath_layla", "usr_khalid", "pln_swim_t", "active"),
    membership("ath_yousef", "usr_omar", "pln_tennis_m", "past_due", {
      currentPeriodStart: dateOnly(-20),
      currentPeriodEnd: dateOnly(10),
      nextBillOn: dateOnly(11),
    }),
    membership("ath_zain", "usr_nadia", "pln_swim_t", "active"),
  ];

  // Every rostered athlete has a guardian account and a membership, so the console has
  // realistic numbers (roster size, revenue, arrears).
  const planForTeam: Record<string, Id<"plan">> = {
    tea_u10: "pln_football_m",
    tea_u12g: "pln_football_m",
    tea_swim: "pln_swim_t",
    tea_tennis: "pln_tennis_m",
  };
  for (const en of enrollments) {
    if (!/^ath_(u10|u12g|swim|tennis)_\d+$/.test(en.athleteId)) continue;
    const a = athletes.find((x) => x.id === en.athleteId);
    const planId = planForTeam[en.teamId];
    if (!a || !planId) continue;
    const key = en.athleteId.slice(4);
    const parentId = `usr_g_${key}`;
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
    const r = rand();
    const status: Membership["status"] =
      en.squadRole === "trialist"
        ? "trialing"
        : r < 0.06
          ? "past_due"
          : r < 0.1
            ? "paused"
            : "active";
    memberships.push(
      membership(a.id, parentId, planId, status, { cancelAtPeriodEnd: rand() < 0.05 }),
    );
  }

  // --- registration windows & age rules -------------------------------------------------------
  // Windows open at 09:00 and close at 23:59 Gulf time (UTC+4).
  const opens = (d: string) => `${d}T05:00:00.000Z`;
  const closes = (d: string) => `${d}T19:59:00.000Z`;
  const window = (
    id: string,
    seasonId: Id<"season">,
    name: string,
    open: string,
    close: string,
    capacity: number | null,
    registered: number,
    scope: RegistrationWindow["scope"],
  ): RegistrationWindow => ({
    id,
    seasonId,
    name,
    opensAt: opens(open),
    closesAt: closes(close),
    capacity,
    registered,
    scope,
  });
  const windows: RegistrationWindow[] = [
    window(
      "win_prev_main",
      "sea_prev",
      "Season registration",
      `${seasonStart - 1}-07-01`,
      `${seasonStart - 1}-10-31`,
      60,
      51,
      { kind: "season" },
    ),
    window(
      "win_cur_main",
      "sea_current",
      "Autumn intake",
      `${seasonStart}-07-15`,
      `${seasonStart}-10-31`,
      64,
      enrollments.length,
      { kind: "season" },
    ),
    window(
      "win_cur_swim",
      "sea_current",
      "Swim squad trials",
      `${seasonStart}-09-01`,
      `${seasonStart}-10-15`,
      12,
      8,
      { kind: "programme", sportKey: "swimming" },
    ),
    window(
      "win_cur_tennis",
      "sea_current",
      "Tennis group top-up",
      `${seasonStart}-08-15`,
      `${seasonStart}-11-30`,
      8,
      6,
      { kind: "team", teamId: "tea_tennis" },
    ),
    window(
      "win_next_early",
      "sea_next",
      "Early bird",
      `${seasonStart + 1}-05-01`,
      `${seasonStart + 1}-06-30`,
      40,
      0,
      { kind: "season" },
    ),
    window(
      "win_next_main",
      "sea_next",
      "Main registration",
      `${seasonStart + 1}-07-01`,
      `${seasonStart + 1}-09-30`,
      null,
      0,
      { kind: "season" },
    ),
    window(
      "win_aq_founding",
      "sea_aq_launch",
      "Founding members",
      `${seasonStart}-10-01`,
      `${seasonStart}-12-31`,
      80,
      0,
      { kind: "programme", sportKey: "swimming" },
    ),
  ];
  for (const s of seasons) {
    const own = windows.filter((w) => w.seasonId === s.id);
    const first = own.map((w) => w.opensAt).sort()[0];
    const last = own
      .map((w) => w.closesAt)
      .sort()
      .at(-1);
    if (first === undefined || last === undefined) continue;
    s.registrationOpensAt = first;
    s.registrationClosesAt = last;
  }

  const rule = (
    id: string,
    seasonId: Id<"season">,
    ageGroup: string,
    minAge: number | null,
    maxAge: number,
  ): AgeRule => ({
    id,
    seasonId,
    ageGroup,
    cutoff: seasons.find((s) => s.id === seasonId)?.ageCutoff ?? `${seasonStart}-12-31`,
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

  const personas = new Map<string, Persona[]>([
    ["usr_sara", ["family"]],
    ["usr_khalid", ["family"]],
    ["usr_omar", ["coach", "family"]],
    ["usr_daniel", ["coach"]],
    ["usr_lina", ["coach"]],
    ["usr_zain", ["athlete"]],
    ["usr_nadia", ["family"]],
    ["usr_maya", ["athlete"]],
    ["usr_rami", ["family"]],
  ]);

  const consoleRoles = new Map<string, Role>([
    ["usr_reem", "owner"],
    ["usr_hessa", "front_desk"],
    ["usr_noor", "medical"],
    ["usr_farah", "admin"],
    ["usr_karim", "finance"],
    ["usr_huda", "branch_manager"],
    // Every coach with a team gets the team-scoped coach console — head coaches included.
    ["usr_daniel", "coach"],
    ["usr_omar", "coach"],
    ["usr_lina", "coach"],
  ]);

  return {
    tenant,
    scopes,
    branches,
    seasons,
    windows,
    ageRules,
    users,
    staff,
    athletes,
    guardians,
    teams,
    assignments,
    enrollments,
    events,
    plans,
    memberships,
    demoAccounts: DEMO_ACCOUNTS,
    personas,
    consoleRoles,
    consoleScopes: new Map<string, string>([["usr_huda", "scp_downtown"]]),
    athleteLogins: new Map<string, Id<"athlete">>([
      ["usr_zain", "ath_zain"],
      ["usr_maya", "ath_maya"],
    ]),
    tenancy: buildDemoTenancy(tenant, scopes, year),
  };
}

/**
 * Account → tenants → scope trees: Elite (the full demo), Ace Tennis Club (its tree, members, and
 * one adult athlete's record) and Dunes Swim and Tennis (tenancy here; their records and websites
 * from the website step).
 */
function buildDemoTenancy(elite: Tenant, eliteScopes: ScopeNode[], year: number): DemoTenancy {
  const ace: Tenant = {
    id: "ten_ace",
    accountId: "acc_elite_group",
    slug: "ace",
    name: "Ace Tennis Club",
    businessType: "club",
    logoUrl: null,
    brandColor: "#7A3FD1",
    reportingCurrency: "AED",
    dataRegion: "uae",
    sports: [{ sportKey: "tennis", enabled: true }],
  };
  const node = (id: string, name: string, path: string, parentId: string | null): ScopeNode => ({
    id,
    tenantId: ace.id,
    type: parentId === null ? "academy" : "team",
    name,
    path,
    parentId,
    status: "active",
  });
  const aceScopes: ScopeNode[] = [
    node("scp_ace", "Ace Tennis Club", "ace", null),
    node("scp_ace_mini", "Mini tennis", "ace.mini", "scp_ace"),
    node("scp_ace_perf", "Performance squad", "ace.performance", "scp_ace"),
    node("scp_ace_adults", "Adult cardio", "ace.adults", "scp_ace"),
  ];
  const grant = (role: Role, scopePath: string): Grant => ({ role, scopePath, expiresAt: null });

  // Dunes Swim and Tennis (the local sample's second academy, now a tenant of its own): Arabic
  // first, swimming and tennis on one branch in Abu Dhabi, its own account and owner.
  const dunes: Tenant = {
    id: "ten_dunes",
    accountId: "acc_dunes",
    slug: "dunes",
    name: "Dunes Swim and Tennis",
    businessType: "multi_sport",
    logoUrl: null,
    brandColor: "#1D4E89",
    reportingCurrency: "AED",
    dataRegion: "uae",
    sports: [
      { sportKey: "swimming", enabled: true },
      { sportKey: "tennis", enabled: true },
    ],
  };
  const dunesNode = (
    id: string,
    type: ScopeNode["type"],
    name: string,
    path: string,
    parentId: string | null,
  ): ScopeNode => ({ id, tenantId: dunes.id, type, name, path, parentId, status: "active" });
  const dunesScopes: ScopeNode[] = [
    dunesNode("scp_dunes", "academy", "Dunes Swim and Tennis", "dunes", null),
    dunesNode("scp_dunes_ad", "organization", "Dunes Abu Dhabi", "dunes.abudhabi", "scp_dunes"),
    dunesNode(
      "scp_dunes_saadiyat",
      "branch",
      "Saadiyat",
      "dunes.abudhabi.saadiyat",
      "scp_dunes_ad",
    ),
    ...(
      [
        ["scp_dunes_swim_learn", "Learn to swim", "learn_swim"],
        ["scp_dunes_swim_stroke", "Stroke school", "stroke_school"],
        ["scp_dunes_tennis_junior", "Junior tennis", "junior_tennis"],
        ["scp_dunes_tennis_teen", "Teen tennis", "teen_tennis"],
      ] as const
    ).map(([id, name, label]) =>
      dunesNode(id, "team", name, `dunes.abudhabi.saadiyat.${label}`, "scp_dunes_saadiyat"),
    ),
  ];
  const person = (
    id: Id<"user">,
    firstName: string,
    lastName: string,
    email: string,
    phone: string,
  ) => ({ id, firstName, lastName, email, phone, avatarUrl: null, locale: "en" }) satisfies User;
  const people: User[] = [
    // Elite's website coaches beyond the demo world's three (karate, swimming, early years).
    person("usr_yusuf_k", "Yusuf", "Al Amiri", "yusuf.alamiri@elite.example", "+971 4 555 0111"),
    person("usr_priya", "Priya", "Nair", "priya.nair@elite.example", "+971 4 555 0112"),
    person("usr_tariq", "Tariq", "Fawzi", "tariq.fawzi@elite.example", "+971 4 555 0113"),
    // Ace Tennis Club's head coach.
    person("usr_faisal", "Faisal", "Al Hammadi", "faisal@ace-tennis.example", "+971 4 555 0121"),
    // Dunes: the owner and two coaches.
    person("usr_mariam_d", "Mariam", "Al Shamsi", "mariam@dunes-swim.example", "+971 2 555 0130"),
    person("usr_hana", "Hana", "Al Marzouqi", "hana@dunes-swim.example", "+971 2 555 0131"),
    person("usr_maya_f", "Maya", "Farah", "maya@dunes-swim.example", "+971 2 555 0132"),
  ];

  return {
    accounts: [
      { id: "acc_elite_group", name: "Elite Group", tenantIds: [elite.id, ace.id] },
      { id: "acc_dunes", name: "Dunes Leisure", tenantIds: [dunes.id] },
    ],
    tenants: [elite, ace, dunes],
    people,
    trees: new Map([
      [elite.id, eliteScopes],
      [ace.id, aceScopes],
      [dunes.id, dunesScopes],
    ]),
    scopeConfigs: new Map<string, TenantScopeConfig>([
      [elite.id, { enabled: ACADEMORIX_SCOPE_PRESETS.chain.enabled }],
      [
        ace.id,
        {
          enabled: ACADEMORIX_SCOPE_PRESETS.single.enabled,
          labels: { team: { label: "Squad", pluralLabel: "Squads" } },
        },
      ],
      [dunes.id, { enabled: ACADEMORIX_SCOPE_PRESETS.chain.enabled }],
    ]),
    memberships: [
      // The account owner runs both academies.
      { userId: "usr_reem", tenantId: ace.id, personas: [], grants: [grant("owner", "ace")] },
      // A parent with a child at each academy.
      {
        userId: "usr_sara",
        tenantId: ace.id,
        personas: ["family"],
        grants: [grant("parent_guardian", "ace")],
      },
      // A coach who works at both.
      {
        userId: "usr_daniel",
        tenantId: ace.id,
        personas: ["coach"],
        grants: [grant("coach", "ace.mini"), grant("head_coach", "ace.performance")],
      },
      // Dunes' owner (its coaches get their grants from the website step, with their teams).
      {
        userId: "usr_mariam_d",
        tenantId: dunes.id,
        personas: [],
        grants: [grant("owner", "dunes")],
      },
      // Ace's own admin (no Elite membership).
      { userId: "usr_yasmin", tenantId: ace.id, personas: [], grants: [grant("admin", "ace")] },
      // An adult athlete with his own login: the `athlete` role at the root reaches his own
      // record only (every permission of it `self`-conditioned), as for Elite's Zain and Maya.
      {
        userId: "usr_sami",
        tenantId: ace.id,
        personas: ["athlete"],
        grants: [grant("athlete", "ace")],
      },
    ],
    athletes: [
      {
        tenantId: ace.id,
        userId: "usr_sami",
        firstName: "Sami",
        lastName: "Nassar",
        dateOfBirth: `${year - 24}-05-14`,
        gender: "male",
      },
    ],
    flags: new Map([
      [elite.id, { multiBranch: true, aiPreview: true, onlinePayments: true }],
      [ace.id, { multiBranch: false, aiPreview: false, onlinePayments: false }],
      [dunes.id, { multiBranch: false, aiPreview: false, onlinePayments: false }],
    ]),
  };
}
