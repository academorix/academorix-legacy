import type { TrialStage } from "@academorix/api";

/*
 * The trials board's team scope and card words (TrialsBoard, ACA-2646 wave 1): which team the
 * page opens on (places and the next trial session are per team), the next trial session of a
 * team, and the "Next: …" line of a card. Pure, so the page and its tests share one answer.
 */

export interface SlotFacts {
  id: string;
  teamId: string;
  startsAt: string;
  past: boolean;
}

/** The team's next trial session that has not started, or null. */
export function nextSlotFor<T extends SlotFacts>(slots: readonly T[], teamId: string): T | null {
  return (
    slots
      .filter((s) => s.teamId === teamId && !s.past)
      .toSorted((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0] ?? null
  );
}

/**
 * The team the board opens on: the one with the soonest trial session, else the first team the
 * caller may run trials for, else none (every team).
 */
export function defaultTeam(
  teams: readonly { id: string }[],
  slots: readonly SlotFacts[],
): string | null {
  const ids = new Set(teams.map((t) => t.id));
  const soonest = slots
    .filter((s) => !s.past && ids.has(s.teamId))
    .toSorted((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0];
  return soonest?.teamId ?? teams[0]?.id ?? null;
}

export type NextStep =
  | "markAttendance"
  | "coachDecides"
  | "convert"
  | "openRequest"
  | "awaitPlace"
  | "rebook"
  | "none";

/** What happens next for a trialist, by where the card sits and what is recorded. */
export function nextStepFor(
  c: { status: string; registrationId: string | null },
  stage: TrialStage,
): NextStep {
  switch (stage) {
    case "invited":
      return "markAttendance";
    case "attended":
      return "coachDecides";
    case "offer":
      return c.registrationId ? "openRequest" : "convert";
    case "waitlist":
      return "awaitPlace";
    case "decline":
      return c.status === "no_show" ? "rebook" : "none";
  }
}

export interface TeamPlaces {
  capacity: number;
  enrolled: number;
  openOffers: number;
  free: number;
  waiting: number;
}

/** The share of the team's places taken (enrolled plus held by an open offer), 0 to capacity. */
export function placesTaken(p: TeamPlaces): number {
  return Math.min(p.capacity, p.enrolled + p.openOffers);
}
