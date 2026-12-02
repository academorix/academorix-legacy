import type { CoachRole, SquadRole, TeamLevel } from "@academorix/domain";

import type { StatusSpec } from "@/src/components/status/status";
import type { Tone } from "@/src/components/ui/pill";
import type { AcademorixMessageKey } from "@/src/types/message.type";

export const COACH_ROLE_KEY: Record<CoachRole, AcademorixMessageKey> = {
  head_coach: "mobile.labels.coachRole.head",
  assistant: "mobile.labels.coachRole.assistant",
};

export const LEVEL_KEY: Record<TeamLevel, AcademorixMessageKey> = {
  foundation: "mobile.labels.level.foundation",
  development: "mobile.labels.level.development",
  advanced: "mobile.labels.level.advanced",
  elite: "mobile.labels.level.elite",
};

export const SQUAD_ROLE: Record<SquadRole, StatusSpec | null> = {
  player: null,
  captain: { labelKey: "mobile.labels.squadRole.captain", tone: "accent" },
  trialist: { labelKey: "mobile.labels.squadRole.trialist", tone: "info" },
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
