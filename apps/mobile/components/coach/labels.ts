import type { CoachRole, SquadRole, TeamLevel } from "@academorix/domain";

import type { Tone } from "@/components/ui/pill";

export const COACH_ROLE: Record<CoachRole, string> = {
  head_coach: "Head coach",
  assistant: "Assistant coach",
};

export const LEVEL: Record<TeamLevel, string> = {
  foundation: "Foundation",
  development: "Development",
  advanced: "Advanced",
  elite: "Elite",
};

export const SQUAD_ROLE: Record<SquadRole, { label: string; tone: Tone } | null> = {
  player: null,
  captain: { label: "Captain", tone: "accent" },
  trialist: { label: "Trialist", tone: "info" },
};

/** Attendance rate is a whole percentage (0–100); an em dash when there's no history yet. */
export function percent(rate: number | null): string {
  return rate === null ? "—" : `${Math.round(rate)}%`;
}

/** Tone for an attendance rate: colour plus the number itself carries the meaning. */
export function rateTone(rate: number | null): Tone {
  if (rate === null) return "neutral";
  return rate >= 85 ? "success" : rate >= 70 ? "warning" : "danger";
}
