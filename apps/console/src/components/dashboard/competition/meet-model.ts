/** A meet: one multi-event day of an individual sport, from a fixture's recorded placings. Pure. */
import type { FixtureDetail } from "@academorix/api";

export interface MeetEventSummary {
  key: string;
  label: string;
  /** Everyone with a recorded mark or a DQ / DNF. */
  entered: number;
  /** Placed (a mark was recorded). */
  placed: number;
  winner: { name: string; formatted: string; ours: boolean } | null;
  /** Our athletes with a personal best in this event. */
  pbs: number;
}

/** One summary per event on the programme, in programme order. */
export function summariseMeet(
  events: FixtureDetail["galaEvents"],
  swims: FixtureDetail["swims"],
): MeetEventSummary[] {
  return events.map((ev) => {
    const list = swims.filter((s) => s.eventKey === ev.key);
    const placed = list.filter((s) => s.place !== null);
    const first = placed.find((s) => s.place === 1) ?? null;
    return {
      key: ev.key,
      label: ev.label,
      entered: list.length,
      placed: placed.length,
      winner: first
        ? { name: first.swimmerName, formatted: first.formatted, ours: first.athleteId !== null }
        : null,
      pbs: list.filter((s) => s.pb).length,
    };
  });
}
