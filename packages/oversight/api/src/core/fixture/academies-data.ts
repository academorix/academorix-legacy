import type {
  CredentialKey,
  CredentialStatus,
  PremisesStatus,
  StaffCredential,
  StaffRoleKey,
  StandardKey,
  StandardSource,
} from "../../contracts/academies";
import type { PillarScore } from "../../contracts/entities";
import { PILLAR_POINTS, PILLARS, type AcademyKey, type ArticleKey } from "./base";

/*
 * What the academies domain adds to the sample world, for no jurisdiction in particular: the
 * standards pack (version 3: 28 standards in 7 pillars, 6 of them gates), each scored academy's
 * points per standard, score history, staff roster, requirements, licence dates and branches.
 * Names of people and places are the authority's (./authorities.ts).
 */

type PillarKey = PillarScore["key"];

export const PACK = { version: "3", inForceFrom: "2026-09-01" } as const;

export interface PackStandard {
  key: StandardKey;
  pillar: PillarKey;
  weight: number;
  gate: boolean;
  source: StandardSource;
  /** How its value is told. */
  shape:
    | "staff"
    | "coaches"
    | "teams"
    | "branches"
    | "reports"
    | "answers"
    | "rate"
    | "status"
    | "per100";
  /** The article of the authority's law a case about it cites. */
  article?: ArticleKey;
}

const std = (
  key: StandardKey,
  weight: number,
  source: StandardSource,
  shape: PackStandard["shape"],
  more: { gate?: boolean; article?: ArticleKey } = {},
): PackStandard => ({
  key,
  pillar: key.split(".")[0] as PillarKey,
  weight,
  gate: Boolean(more.gate),
  source,
  shape,
  article: more.article,
});

/** The pack, pillar by pillar, in the order a scorecard lists it. Weights add up to each pillar's. */
export const STANDARDS: readonly PackStandard[] = [
  std("licensing.trade_licence", 3, "registry", "status", { gate: true }),
  std("licensing.sports_permit", 3, "registry", "status", { gate: true }),
  std("licensing.insurance", 3, "document", "status", { gate: true }),
  std("licensing.reports_on_time", 3, "system", "reports", { article: "reports" }),
  std("licensing.policies_published", 3, "document", "status"),
  std("people.background_check", 6, "system", "staff", { gate: true, article: "staff" }),
  std("people.coaching_licence", 5, "system", "coaches", { article: "staff" }),
  std("people.first_aid", 4, "system", "staff", { article: "staff" }),
  std("people.coach_register", 3, "registry", "coaches", { article: "staff" }),
  std("people.head_coach_level", 2, "inspection", "teams", { article: "staff" }),
  std("safeguarding.lead_named", 4, "declaration", "status", {
    gate: true,
    article: "safeguarding",
  }),
  std("safeguarding.training_coverage", 6, "system", "staff", { article: "safeguarding" }),
  std("safeguarding.triage_on_time", 5, "system", "rate", { article: "safeguarding" }),
  std("safeguarding.referrals_on_time", 3, "system", "status", { article: "safeguarding" }),
  std("safeguarding.no_triage_overdue", 2, "system", "status", { article: "safeguarding" }),
  std("health_safety.emergency_plan", 3, "document", "status", { gate: true }),
  std("health_safety.sessions_within_ratio", 4, "system", "rate", { article: "ratios" }),
  std("health_safety.first_aider_on_session", 3, "system", "rate", { article: "ratios" }),
  std("health_safety.incidents_signed_off", 3, "system", "rate"),
  std("health_safety.equipment_checks", 2, "inspection", "status", { article: "equipment" }),
  std("facilities.last_inspection_result", 4, "inspection", "status"),
  std("facilities.findings_closed_in_time", 3, "inspection", "status"),
  std("facilities.premises_approved", 3, "document", "branches", { article: "premises" }),
  std("financial.fees_policy_published", 4, "document", "status"),
  std("financial.money_complaints_resolved", 3, "system", "status"),
  std("financial.no_overdue_fine", 3, "system", "status"),
  std("family.family_survey", 6, "survey", "answers"),
  std("family.complaints_per_100", 4, "system", "per100"),
];

export const standardOf = (key: StandardKey): PackStandard => STANDARDS.find((s) => s.key === key)!;

/**
 * Points per standard where the boards give them, pillar by pillar in pack order. Every other
 * pillar is shared out by `standardPoints`: full points first, then the loss taken from the
 * standards that are not gates.
 */
const EXPLICIT: Partial<Record<AcademyKey, Partial<Record<PillarKey, readonly number[]>>>> = {
  elite: {
    licensing: [3, 3, 3, 2, 3],
    people: [6, 4, 2, 3, 2],
    safeguarding: [4, 5, 5, 3, 2],
    health_safety: [3, 3, 3, 2, 2],
    facilities: [4, 3, 1],
    financial: [4, 2, 2],
    family: [4, 3],
  },
  karate: { people: [0, 3, 2, 2, 2] },
};

/** The order in which a pillar's standards lose points when the boards do not say. */
const LOSS_ORDER: Record<PillarKey, readonly number[]> = {
  licensing: [3, 4, 2, 1, 0],
  people: [2, 1, 3, 4, 0],
  safeguarding: [1, 2, 4, 3, 0],
  health_safety: [1, 3, 2, 4, 0],
  facilities: [2, 1, 0],
  financial: [1, 2, 0],
  family: [0, 1],
};

/** The points of each standard of a pillar, adding up to the pillar's points. */
export function standardPoints(academy: AcademyKey, pillar: PillarKey): number[] | null {
  const scored = PILLAR_POINTS[academy];
  if (!scored) return null;
  const explicit = EXPLICIT[academy]?.[pillar];
  if (explicit) return [...explicit];
  const standards = STANDARDS.filter((s) => s.pillar === pillar);
  const points = standards.map((s) => s.weight);
  let lost =
    PILLARS.find((p) => p.key === pillar)!.weight -
    scored.points[PILLARS.findIndex((p) => p.key === pillar)]!;
  // Two passes over the standards that are not gates (half of each, then the rest), then gates.
  for (const share of [0.5, 1, 1]) {
    for (const i of LOSS_ORDER[pillar]) {
      if (lost <= 0) break;
      if (standards[i]!.gate && share !== 1) continue;
      const take = Math.min(lost, Math.ceil(points[i]! * share));
      points[i]! -= take;
      lost -= take;
    }
  }
  return points;
}

/** Monthly scores, June to November of the sample year (the last is the academy's score). */
export const SCORE_HISTORY: Partial<Record<AcademyKey, readonly number[]>> = {
  elite: [79, 81, 82, 84, 87, 86],
  ace_tennis: [74, 75, 75, 77, 78, 78],
  gymnastics: [77, 78, 78, 80, 80, 81],
  dunes: [68, 69, 70, 71, 72, 72],
  football_portal: [64, 65, 66, 68, 69, 69],
  volleyball: [63, 64, 65, 67, 67, 66],
  trail: [60, 60, 61, 62, 63, 63],
  falcons: [62, 61, 60, 58, 56, 54],
  karate: [58, 59, 60, 61, 49, 47],
};
export const HISTORY_MONTHS = [
  "2026-06-01",
  "2026-07-01",
  "2026-08-01",
  "2026-09-01",
  "2026-10-01",
  "2026-11-01",
] as const;

/** The pillar that moved most since last month, where the boards say. */
export const MOVED_PILLAR: Partial<Record<AcademyKey, PillarKey>> = {
  elite: "family",
  karate: "people",
  falcons: "health_safety",
};

/** When a failed gate was found. */
export const GATE_FOUND_ON: Partial<Record<AcademyKey, string>> = { karate: "2026-10-21" };

/** Items an academy declared itself, and what they would be worth verified. */
export const SELF_DECLARED: Partial<Record<AcademyKey, { items: number; points: number }>> = {
  football_portal: { items: 9, points: 5 },
  trail: { items: 4, points: 3 },
};

/** Safeguarding concerns raised in 12 months (shown banded, never as a detail). */
export const CONCERNS_12_MONTHS: Partial<Record<AcademyKey, number>> = {
  elite: 6,
  gymnastics: 9,
  football_portal: 4,
  falcons: 5,
  ace_tennis: 3,
  karate: 2,
  volleyball: 2,
  padel: 1,
  dunes: 1,
};

/** Family survey answers this term and the families asked. */
export const SURVEY: Partial<Record<AcademyKey, { answers: number; families: number }>> = {
  elite: { answers: 63, families: 290 },
  ace_tennis: { answers: 41, families: 130 },
  gymnastics: { answers: 52, families: 150 },
  dunes: { answers: 24, families: 55 },
  football_portal: { answers: 58, families: 190 },
  volleyball: { answers: 22, families: 50 },
  trail: { answers: 20, families: 28 },
  falcons: { answers: 21, families: 40 },
  karate: { answers: 20, families: 26 },
};

// ---------------------------------------------------------------------------------------------
// Requirements, licences, branches
// ---------------------------------------------------------------------------------------------

export interface RequirementSeed {
  approved: number;
  needsAcademy: number;
  inReview: number;
  open: readonly {
    standard: StandardKey;
    status: "needs_academy" | "in_review";
    detail?: { key: string; params?: Record<string, string | number> };
    branch?: number;
  }[];
}

const TOTAL = STANDARDS.length;

/** How each academy stands with the pack's 28 standards. The first two rows are the boards'. */
export const REQUIREMENTS: Record<AcademyKey, RequirementSeed> = {
  elite: {
    approved: 26,
    needsAcademy: 1,
    inReview: 1,
    open: [
      {
        standard: "people.first_aid",
        status: "needs_academy",
        detail: { key: "valid_of", params: { met: 13, of: 14 } },
      },
      {
        standard: "facilities.premises_approved",
        status: "in_review",
        detail: { key: "sent_on", params: { date: "2026-11-10" } },
        branch: 2,
      },
    ],
  },
  swim_new: {
    approved: 21,
    needsAcademy: 0,
    inReview: 2,
    open: [
      { standard: "financial.fees_policy_published", status: "in_review" },
      { standard: "licensing.policies_published", status: "in_review" },
    ],
  },
  ace_tennis: {
    approved: 26,
    needsAcademy: 2,
    inReview: 0,
    open: [
      {
        standard: "safeguarding.training_coverage",
        status: "needs_academy",
        detail: { key: "renewal_overdue", params: { count: 1 } },
      },
      { standard: "facilities.findings_closed_in_time", status: "needs_academy" },
    ],
  },
  falcons: {
    approved: 21,
    needsAcademy: 6,
    inReview: 1,
    open: [
      { standard: "health_safety.sessions_within_ratio", status: "needs_academy" },
      { standard: "health_safety.emergency_plan", status: "in_review" },
      { standard: "people.first_aid", status: "needs_academy" },
    ],
  },
  gymnastics: {
    approved: 26,
    needsAcademy: 0,
    inReview: 2,
    open: [
      {
        standard: "people.background_check",
        status: "in_review",
        detail: { key: "in_review_count", params: { count: 2 } },
      },
      { standard: "facilities.findings_closed_in_time", status: "in_review" },
    ],
  },
  karate: {
    approved: 19,
    needsAcademy: 8,
    inReview: 1,
    open: [
      {
        standard: "people.background_check",
        status: "in_review",
        detail: { key: "sent_on", params: { date: "2026-11-07" } },
      },
      { standard: "people.coaching_licence", status: "needs_academy" },
      { standard: "people.first_aid", status: "needs_academy" },
    ],
  },
  padel: {
    approved: 22,
    needsAcademy: 0,
    inReview: 1,
    open: [{ standard: "financial.fees_policy_published", status: "in_review" }],
  },
  dunes: {
    approved: 26,
    needsAcademy: 2,
    inReview: 0,
    open: [
      { standard: "health_safety.equipment_checks", status: "needs_academy" },
      { standard: "facilities.findings_closed_in_time", status: "needs_academy" },
    ],
  },
  football_portal: {
    approved: 23,
    needsAcademy: 4,
    inReview: 1,
    open: [
      { standard: "facilities.premises_approved", status: "needs_academy", branch: 1 },
      { standard: "licensing.insurance", status: "in_review" },
    ],
  },
  trail: {
    approved: 24,
    needsAcademy: 3,
    inReview: 1,
    open: [
      { standard: "licensing.sports_permit", status: "in_review" },
      { standard: "family.family_survey", status: "needs_academy" },
    ],
  },
  volleyball: {
    approved: 23,
    needsAcademy: 5,
    inReview: 0,
    open: [
      {
        standard: "licensing.reports_on_time",
        status: "needs_academy",
        detail: { key: "report_late", params: { days: 9 } },
      },
      { standard: "people.first_aid", status: "needs_academy" },
    ],
  },
  handball: { approved: 0, needsAcademy: 0, inReview: 6, open: [] },
};
export const REQUIREMENTS_TOTAL = TOTAL;

/**
 * The id of a requirement: `<academy id>~<standard key>`, with `~<branch id>` after it where the
 * standard is asked per branch. It is what a requirement's drawer is opened by.
 */
export const requirementId = (academyId: string, standard: string, branchId?: string) =>
  [academyId, standard, ...(branchId ? [branchId] : [])].join("~");

/**
 * Licence dates the base world does not hold: when it was first issued and its application's
 * serial. Renewals run yearly from the first issue to the licence's `validTo`.
 */
export const LICENCE_FIRST: Partial<Record<AcademyKey, { on: string; application: string }>> = {
  elite: { on: "2023-07-01", application: "2023-0098" },
  ace_tennis: { on: "2024-04-01", application: "2024-0031" },
  swim_new: { on: "2026-01-16", application: "2025-0412" },
  falcons: { on: "2025-03-01", application: "2025-0019" },
  gymnastics: { on: "2022-09-01", application: "2022-0077" },
  karate: { on: "2024-06-15", application: "2024-0108" },
  padel: { on: "2026-10-01", application: "2026-0166" },
  dunes: { on: "2023-01-01", application: "2022-0301" },
  football_portal: { on: "2021-06-01", application: "2021-0044" },
  trail: { on: "2022-11-27", application: "2022-0215" },
  volleyball: { on: "2024-05-01", application: "2024-0012" },
};

/** Conditions on a licence, as catalogue keys with their values. */
export const LICENCE_CONDITIONS: Partial<
  Record<AcademyKey, readonly { key: string; params?: Record<string, string | number> }[]>
> = {
  falcons: [
    { key: "ratio_every_session" },
    { key: "corrective_actions_by", params: { date: "2026-11-11", count: 2 } },
  ],
};

/** A note on one renewal, by the year it took effect. */
export const RENEWAL_NOTES: Partial<
  Record<
    AcademyKey,
    Record<string, { key: string; params?: Record<string, string | number>; branch?: number }>
  >
> = {
  elite: {
    "2026": { key: "after_inspection", params: { date: "2026-06-03" } },
    "2024": { key: "branch_added", branch: 2 },
  },
};

/** Per branch: what it offers, how many train there, and its premises approval. */
export interface BranchSeed {
  sports?: readonly number[];
  athletes?: number;
  premises: { status: PremisesStatus; validTo?: string; sentOn?: string };
}
export const BRANCHES: Partial<Record<AcademyKey, readonly BranchSeed[]>> = {
  elite: [
    { sports: [0, 2, 3], athletes: 268, premises: { status: "approved", validTo: "2027-08-31" } },
    { sports: [1], athletes: 96, premises: { status: "approved", validTo: "2027-08-31" } },
    { sports: [0], athletes: 48, premises: { status: "in_review", sentOn: "2026-11-10" } },
  ],
  football_portal: [
    { athletes: 150, premises: { status: "approved", validTo: "2027-03-31" } },
    { athletes: 90, premises: { status: "missing" } },
  ],
  handball: [{ premises: { status: "in_review", sentOn: "2026-11-03" } }],
};

/** The day an academy was linked (its figures began), for the provisional ones. */
export const LINKED_ON: Partial<Record<AcademyKey, string>> = {
  swim_new: "2026-09-15",
  padel: "2026-09-22",
  elite: "2026-09-02",
};

// ---------------------------------------------------------------------------------------------
// People: the staff an academy named for the coach register (adults only)
// ---------------------------------------------------------------------------------------------

type Cred = StaffCredential;
const ok = (date: string, maskedReference?: string): Cred => ({
  status: "valid",
  date,
  maskedReference,
});
const off: Cred = { status: "not_required" };

export interface StaffSeed {
  role: StaffRoleKey;
  branch: number;
  joinedOn?: string;
  credentials: Record<CredentialKey, Cred>;
  register: {
    status: "registered" | "grace" | "not_registered" | "not_required";
    graceTo?: string;
    appliedOn?: string;
  };
}

const NOT_A_COACH = { status: "not_required" } as const;
const REGISTERED = { status: "registered" } as const;

/** The first academy's fourteen, as board CcAcademyPeople draws them (then four more coaches). */
const ELITE_STAFF: readonly StaffSeed[] = [
  {
    role: "owner",
    branch: 0,
    credentials: {
      background_check: ok("2028-04-19", "8R2N"),
      coaching_licence: off,
      first_aid: ok("2027-06-11", "1W5E"),
      safeguarding_training: ok("2027-02-15", "Q4T9"),
    },
    register: NOT_A_COACH,
  },
  {
    role: "admin",
    branch: 0,
    credentials: {
      background_check: ok("2028-03-22", "6C1V"),
      coaching_licence: off,
      first_aid: ok("2027-08-18", "9J3B"),
      safeguarding_training: ok("2027-02-15", "H2K7"),
    },
    register: NOT_A_COACH,
  },
  {
    role: "coach",
    branch: 1,
    credentials: {
      background_check: ok("2028-01-09", "20QX"),
      coaching_licence: ok("2027-07-31", "M8D4"),
      first_aid: { status: "expired", date: "2026-11-09", maskedReference: "4K8P" },
      safeguarding_training: ok("2027-02-15", "S7Y2"),
    },
    register: REGISTERED,
  },
  {
    role: "head_coach",
    branch: 0,
    credentials: {
      background_check: ok("2028-06-14", "9F3A"),
      coaching_licence: ok("2027-08-30", "7K2P"),
      first_aid: { status: "expiring", date: "2026-12-02", maskedReference: "2M7C" },
      safeguarding_training: ok("2027-03-01", "L5G1"),
    },
    register: REGISTERED,
  },
  {
    role: "coach",
    branch: 2,
    credentials: {
      background_check: ok("2028-02-27", "T3Z6"),
      coaching_licence: ok("2027-05-31", "B9X2"),
      first_aid: ok("2027-07-08", "E6N1"),
      safeguarding_training: ok("2027-03-01", "V8P3"),
    },
    register: REGISTERED,
  },
  {
    role: "coach",
    branch: 0,
    credentials: {
      background_check: ok("2028-03-11", "3H6D"),
      coaching_licence: { status: "expired", date: "2026-10-31", maskedReference: "D2F8" },
      first_aid: ok("2027-05-17", "K1R5"),
      safeguarding_training: ok("2027-03-01", "Y4M6"),
    },
    register: REGISTERED,
  },
  {
    role: "assistant_coach",
    branch: 0,
    joinedOn: "2026-11-03",
    credentials: {
      background_check: ok("2028-11-02", "5T1L"),
      coaching_licence: ok("2027-10-31", "N7W3"),
      first_aid: ok("2028-10-20", "G3S9"),
      safeguarding_training: { status: "in_review", sentOn: "2026-11-10" },
    },
    register: { status: "grace", graceTo: "2026-12-03", appliedOn: "2026-11-04" },
  },
  {
    role: "medical",
    branch: 0,
    credentials: {
      background_check: ok("2028-05-03", "P6A2"),
      coaching_licence: off,
      first_aid: ok("2027-09-20", "U1H8"),
      safeguarding_training: ok("2027-02-15", "F9C4"),
    },
    register: NOT_A_COACH,
  },
  {
    role: "coach",
    branch: 0,
    credentials: {
      background_check: ok("2028-02-18", "W2J7"),
      coaching_licence: ok("2027-04-30", "X5B1"),
      first_aid: ok("2027-01-12", "R8L3"),
      safeguarding_training: ok("2027-03-01", "Z3Q6"),
    },
    register: REGISTERED,
  },
  {
    role: "front_desk",
    branch: 0,
    credentials: {
      background_check: {
        status: "expiring",
        date: "2026-11-28",
        sentOn: "2026-11-06",
        maskedReference: "A7E5",
      },
      coaching_licence: off,
      first_aid: ok("2027-04-06", "C4U2"),
      safeguarding_training: ok("2027-04-06", "J6V9"),
    },
    register: NOT_A_COACH,
  },
];

const DATES = ["2027-03-14", "2027-06-30", "2027-09-12", "2028-01-25", "2028-04-08", "2027-11-19"];
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** Four characters that stand for the end of a reference: fixed per person and credential. */
function masked(seed: number): string {
  let n = (seed * 2654435761) >>> 0;
  let out = "";
  for (let i = 0; i < 4; i += 1) {
    out += LETTERS[n % LETTERS.length];
    n = Math.floor(n / LETTERS.length) + 977 * (i + 1);
  }
  return out;
}

const CREDENTIALS: readonly CredentialKey[] = [
  "background_check",
  "coaching_licence",
  "first_aid",
  "safeguarding_training",
];

/** A member of staff with every credential in date. */
function verified(role: StaffRoleKey, branch: number, seed: number): StaffSeed {
  const coach = role === "coach" || role === "head_coach" || role === "assistant_coach";
  const credentials = Object.fromEntries(
    CREDENTIALS.map((c, i) => [
      c,
      c === "coaching_licence" && !coach
        ? off
        : ok(DATES[(seed + i * 2) % DATES.length]!, masked(seed * 7 + i + 1)),
    ]),
  ) as Record<CredentialKey, Cred>;
  return { role, branch, credentials, register: coach ? REGISTERED : NOT_A_COACH };
}

/** What is wrong with whom, for the academies whose staff are not all verified. */
const DEFECTS: Partial<
  Record<AcademyKey, readonly [member: number, credential: CredentialKey, cred: Cred][]>
> = {
  ace_tennis: [
    [
      1,
      "safeguarding_training",
      { status: "expired", date: "2026-11-11", maskedReference: "T6R2" },
    ],
  ],
  falcons: [
    [1, "first_aid", { status: "expired", date: "2026-10-18", maskedReference: "H4W8" }],
    [2, "coaching_licence", { status: "expired", date: "2026-09-30", maskedReference: "N2C5" }],
  ],
  gymnastics: [
    [1, "background_check", { status: "in_review", sentOn: "2026-11-09" }],
    [2, "background_check", { status: "in_review", sentOn: "2026-11-09" }],
  ],
  karate: [
    [1, "background_check", { status: "in_review", sentOn: "2026-11-07", maskedReference: "4QX9" }],
    [2, "coaching_licence", { status: "missing" }],
    [2, "first_aid", { status: "expired", date: "2026-10-05", maskedReference: "P3L7" }],
  ],
  football_portal: [
    [1, "background_check", { status: "unverified" }],
    [2, "background_check", { status: "unverified" }],
    [3, "first_aid", { status: "unverified" }],
  ],
  volleyball: [
    [1, "first_aid", { status: "expired", date: "2026-10-27", maskedReference: "K9D1" }],
  ],
};

/** Staff who are not on the coach register though they coach. */
const NOT_REGISTERED: Partial<Record<AcademyKey, readonly number[]>> = { karate: [1] };

/** Roles of the staff the sample world names for each academy, the head coach first. */
const ROLES: Record<Exclude<AcademyKey, "elite">, readonly StaffRoleKey[]> = {
  ace_tennis: ["head_coach", "coach", "coach", "coach", "admin"],
  swim_new: ["head_coach", "coach", "coach", "admin"],
  falcons: ["head_coach", "coach", "coach", "assistant_coach", "admin"],
  gymnastics: ["head_coach", "coach", "coach", "coach", "admin"],
  karate: ["head_coach", "coach", "coach", "coach", "assistant_coach"],
  padel: ["head_coach", "coach"],
  dunes: ["head_coach", "coach", "coach", "coach", "admin"],
  football_portal: ["head_coach", "coach", "coach", "coach", "admin"],
  trail: ["head_coach", "coach", "admin"],
  volleyball: ["head_coach", "coach", "coach", "admin"],
  handball: [],
};

/** The named staff of an academy, in the order of the authority's list of names. */
export function staffOf(academy: AcademyKey): StaffSeed[] {
  if (academy === "elite")
    return [
      ...ELITE_STAFF,
      verified("coach", 1, 101),
      verified("coach", 0, 102),
      verified("coach", 1, 103),
      verified("coach", 2, 104),
    ];
  const base = academy.length * 13 + academy.charCodeAt(0);
  const staff = ROLES[academy].map((role, i) => verified(role, 0, base + i));
  for (const [member, credential, cred] of DEFECTS[academy] ?? [])
    staff[member]!.credentials[credential] = cred;
  for (const member of NOT_REGISTERED[academy] ?? [])
    staff[member]!.register = { status: "not_registered" };
  return staff;
}

/** A credential that keeps its holder off sessions. */
export const blocks = (status: CredentialStatus) =>
  status === "expired" || status === "missing" || status === "in_review" || status === "unverified";

export const REGISTER_CHECKED_ON = "2026-11-13";
