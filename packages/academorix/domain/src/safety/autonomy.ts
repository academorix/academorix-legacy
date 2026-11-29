/**
 * Graduated autonomy: what an athlete may do for themselves by age. Default —
 * under 13 a guardian-managed account; 13–15 the athlete sees their own
 * progress; 16+ the athlete manages their own RSVP. Configurable per region
 * (the age of digital consent differs across PDPL/GDPR jurisdictions).
 */
import type { IsoDate } from "../core/ids";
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
