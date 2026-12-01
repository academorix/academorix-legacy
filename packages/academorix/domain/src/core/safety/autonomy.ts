/**
 * Graduated autonomy: what an athlete may do for themselves by age. Default —
 * under 13 a guardian-managed account; 13–15 the athlete sees their own
 * progress; 16+ the athlete manages their own RSVP. Configurable per region
 * (the age of digital consent differs across PDPL/GDPR jurisdictions).
 */
import type { IsoDate } from "../ids";
import { daysBetween } from "../people/athletes";
import { ageOn } from "../people/people";

export type AutonomyLevel = "guardian_managed" | "sees_progress" | "self_rsvp";

export const AUTONOMY_LABELS: Record<AutonomyLevel, { label: string; description: string }> = {
  guardian_managed: {
    label: "Guardian-managed",
    description: "No own login; guardians do everything.",
  },
  sees_progress: {
    label: "Sees own progress",
    description: "Own login to see schedule and progress; guardians RSVP.",
  },
  self_rsvp: {
    label: "Manages own RSVP",
    description: "Answers invitations themselves; guardians are kept informed.",
  },
};

export interface AutonomyBand {
  /** From this age (inclusive). */
  fromAge: number;
  level: AutonomyLevel;
}

export interface AutonomyPolicy {
  /** ISO 3166 region code, or "default". */
  region: string;
  bands: readonly AutonomyBand[];
}

export const DEFAULT_AUTONOMY_POLICY: AutonomyPolicy = {
  region: "default",
  bands: [
    { fromAge: 0, level: "guardian_managed" },
    { fromAge: 13, level: "sees_progress" },
    { fromAge: 16, level: "self_rsvp" },
  ],
};

const ORDER: AutonomyLevel[] = ["guardian_managed", "sees_progress", "self_rsvp"];

export function validateAutonomyPolicy(p: AutonomyPolicy): string | null {
  if (p.bands.length === 0 || p.bands[0]!.fromAge !== 0)
    return "The first band must start at age 0";
  for (let i = 1; i < p.bands.length; i++) {
    const prev = p.bands[i - 1]!;
    const cur = p.bands[i]!;
    if (cur.fromAge <= prev.fromAge) return "Bands must go up in age";
    if (ORDER.indexOf(cur.level) <= ORDER.indexOf(prev.level))
      return "Autonomy can only grow with age";
  }
  if (p.bands.some((b) => b.fromAge > 18)) return "Every band must start at 18 or younger";
  return null;
}

export function autonomyLevel(
  age: number,
  policy: AutonomyPolicy = DEFAULT_AUTONOMY_POLICY,
): AutonomyLevel {
  let level: AutonomyLevel = "guardian_managed";
  for (const b of policy.bands) if (age >= b.fromAge) level = b.level;
  return level;
}

export interface AutonomyCapabilities {
  level: AutonomyLevel;
  ownLogin: boolean;
  seeOwnProgress: boolean;
  selfRsvp: boolean;
}

export function autonomyFor(
  dateOfBirth: IsoDate,
  policy: AutonomyPolicy = DEFAULT_AUTONOMY_POLICY,
  on: Date = new Date(),
): AutonomyCapabilities {
  const level = autonomyLevel(ageOn(dateOfBirth, on), policy);
  const i = ORDER.indexOf(level);
  return { level, ownLogin: i >= 1, seeOwnProgress: i >= 1, selfRsvp: i >= 2 };
}

// --- an athlete's own login and the 18th-birthday handover (ACA-2775) ---------------------------
//
// Legal v2.2 T04 (ACA-2550): an own login never before 13, from the academy's minimum age (13 to
// 18), always for an adult. A minor's own login needs a guardian's yes first. At 18 the athlete
// takes over: their consents and data choices are their own, and their guardians become former
// guardians with no default access. The athlete may give a former guardian some of it back.

/** The age an athlete takes over their own record (consents, data choices, guardians' access). */
export const HANDOVER_AGE = 18;

/** How many days before the 18th birthday the athlete and their guardians are told. */
export const HANDOVER_NOTICE_DAYS = 30;

/** The youngest an own login can ever be, whatever an academy sets (G-1, store listing 13+). */
export const OWN_LOGIN_FLOOR_AGE = 13;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function readableDay(d: unknown): d is IsoDate {
  if (typeof d !== "string" || !ISO_DAY.test(d)) return false;
  const t = Date.parse(`${d}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(d);
}

/**
 * The day someone born on `dateOfBirth` turns `age`, as `ageOn` counts it: a 29 February birthday
 * falls on 1 March in a year with no 29 February. Null for an unreadable date.
 */
export function birthdayAt(dateOfBirth: unknown, age: number): IsoDate | null {
  if (!readableDay(dateOfBirth) || !Number.isInteger(age) || age < 0) return null;
  const [y, m, d] = dateOfBirth.split("-").map(Number);
  if (y === undefined || m === undefined || d === undefined) return null;
  // Date.UTC rolls 29 February over to 1 March in a common year, as ageOn does.
  return new Date(Date.UTC(y + age, m - 1, d)).toISOString().slice(0, 10);
}

/**
 * The academy's calendar day at `now`. An unknown zone counts as UTC rather than failing: the
 * handover then runs on the UTC day, never on no day at all.
 */
export function academyDay(now: Date, timeZone: string | null | undefined): IsoDate {
  if (timeZone) {
    try {
      const day = new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(now);
      if (readableDay(day)) return day;
    } catch {
      // An unknown zone name: fall through to the UTC day.
    }
  }
  return now.toISOString().slice(0, 10);
}

/** Where an athlete stands against the 18th-birthday handover on `today` (the academy's day). */
export type HandoverStage =
  /** More than 30 days to go, or an unreadable date of birth (fails closed: nothing happens). */
  | "none"
  /** 1 to 30 days before the 18th birthday: the athlete and their guardians are told. */
  | "notice"
  /** The 18th birthday or later: the athlete takes over. */
  | "due";

export function handoverStage(dateOfBirth: unknown, today: IsoDate): HandoverStage {
  const day = birthdayAt(dateOfBirth, HANDOVER_AGE);
  if (day === null || !readableDay(today)) return "none";
  const left = daysBetween(today, day);
  if (left <= 0) return "due";
  return left <= HANDOVER_NOTICE_DAYS ? "notice" : "none";
}

/** The age on an academy day (`ageOn` reads a Date in UTC; the day is the academy's). */
export function ageOnDay(dateOfBirth: unknown, today: IsoDate): number {
  if (!readableDay(dateOfBirth) || !readableDay(today)) return Number.NaN;
  return ageOn(dateOfBirth, new Date(`${today}T00:00:00Z`));
}

/** The academy's own-login age, clamped to 13 to 18 (a stored value outside reads as the bound). */
export function ownLoginMinAgeOf(setting: unknown): number {
  return typeof setting === "number" && Number.isInteger(setting)
    ? Math.min(HANDOVER_AGE, Math.max(OWN_LOGIN_FLOOR_AGE, setting))
    : OWN_LOGIN_FLOOR_AGE;
}

/** Who asks for the athlete's own login: academy staff, or one of the athlete's guardians. */
export type OwnLoginInviter = "staff" | "guardian";

export type OwnLoginInvitePlan =
  | {
      ok: true;
      /** A minor's invite waits for a guardian's yes (a guardian who sends it gives it). */
      needsGuardianApproval: boolean;
      /** Sent at once (an adult, or a guardian sending it) or held for a guardian. */
      status: "sent" | "awaiting_approval";
    }
  | { ok: false; reason: "unreadable_date_of_birth" | "under_min_age" };

/**
 * May this athlete be invited to their own login on `today`, and does it wait for a guardian?
 * Under the academy's minimum age (never below 13) it is refused; an adult needs no approval; a
 * minor needs a guardian's, which a guardian sending it gives by sending it.
 */
export function ownLoginInvitePlan(input: {
  dateOfBirth: unknown;
  /** The academy's `minor.ownLogin.minAge`, as stored (clamped here). */
  minAgeSetting: unknown;
  today: IsoDate;
  by: OwnLoginInviter;
}): OwnLoginInvitePlan {
  const age = ageOnDay(input.dateOfBirth, input.today);
  if (!Number.isFinite(age)) return { ok: false, reason: "unreadable_date_of_birth" };
  if (age < HANDOVER_AGE && age < ownLoginMinAgeOf(input.minAgeSetting))
    return { ok: false, reason: "under_min_age" };
  if (age >= HANDOVER_AGE) return { ok: true, needsGuardianApproval: false, status: "sent" };
  return input.by === "guardian"
    ? { ok: true, needsGuardianApproval: true, status: "sent" }
    : { ok: true, needsGuardianApproval: true, status: "awaiting_approval" };
}

/**
 * What an athlete who took over may give a former guardian back. `payments`: the former guardian
 * may still pay the athlete's fees and bookings, and sees nothing else. `everything`: the
 * guardian's access as before (the athlete can take it back at any time). Consents stay the
 * athlete's own either way.
 */
export const GUARDIAN_SHARE_AREAS = ["payments", "everything"] as const;
export type GuardianShareArea = (typeof GUARDIAN_SHARE_AREAS)[number];

export const isGuardianShareArea = (x: unknown): x is GuardianShareArea =>
  typeof x === "string" && (GUARDIAN_SHARE_AREAS as readonly string[]).includes(x);

/** The link a former guardian holds after the athlete's choice (no areas: no access at all). */
export function sharedLinkOf(areas: readonly GuardianShareArea[]): {
  status: "active" | "former";
  shared: GuardianShareArea[];
} {
  if (areas.includes("everything")) return { status: "active", shared: ["everything"] };
  return { status: "former", shared: areas.includes("payments") ? ["payments"] : [] };
}
