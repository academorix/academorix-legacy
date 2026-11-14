/**
 * Plan versus how we played (phase 5a, ADR 0041 "Plan vs actual"): compare a Coach Studio
 * formation (normalised slots) with the average pitch positions of the team's tracks.
 *
 * Pure: no ids beyond the slot and track ids it is given, no names. The slot coordinates follow
 * `studio/formations.ts` (`depth` 0 = own goal line → 1 = the far end; `lateral` 0 = the top
 * touchline → 1 = bottom), projected onto the pitch in metres with the team attacking towards
 * +x. A slot is matched to a track by the shirt number the plan assigns it (when the coach set one
 * and a track carries it), then the remaining slots greedily to the nearest remaining track.
 */
import type { FormationSlot } from "../studio/formations";

export interface PlanTrack {
  trackId: string;
  shirtNumber: number | null;
  avgXM: number;
  avgYM: number;
}

export interface PlanVsActualInput {
  slots: readonly FormationSlot[];
  /** Optional shirt number per slot id (the lineup's numbers). */
  numbers?: Readonly<Record<string, number>>;
  tracks: readonly PlanTrack[];
  pitch: { lengthM: number; widthM: number };
  /** The team attacks towards +x (home in the result) or -x (away): positions are mirrored. */
  attacksPositiveX: boolean;
}

export interface SlotComparison {
  slotId: string;
  role: string;
  trackId: string | null;
  shirtNumber: number | null;
  plannedXM: number;
  plannedYM: number;
  actualXM: number | null;
  actualYM: number | null;
  /** Distance between the planned and the average position, in metres (null when unmatched). */
  offsetM: number | null;
}

export interface PlanVsActual {
  slots: SlotComparison[];
  /** Mean offset of the matched slots, metres, one decimal; null when nothing matched. */
  meanOffsetM: number | null;
  /** Team width (spread across the pitch) and depth (along it), planned vs actual, metres. */
  width: { plannedM: number; actualM: number | null };
  depth: { plannedM: number; actualM: number | null };
  unmatchedSlots: number;
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const spread = (xs: readonly number[]) => (xs.length ? Math.max(...xs) - Math.min(...xs) : 0);

export function planVsActual(input: PlanVsActualInput): PlanVsActual {
  const { lengthM, widthM } = input.pitch;
  const planned = input.slots.map((s) => ({
    slot: s,
    x: s.depth * lengthM,
    y: s.lateral * widthM,
  }));
  // Mirror an away team so both read "own goal at x = 0".
  const tracks = input.tracks.map((t) => ({
    ...t,
    x: input.attacksPositiveX ? t.avgXM : lengthM - t.avgXM,
    y: t.avgYM,
  }));

  const taken = new Set<string>();
  const match = new Map<string, (typeof tracks)[number]>();
  for (const p of planned) {
    const n = input.numbers?.[p.slot.id];
    if (n === undefined) continue;
    const t = tracks.find((x) => x.shirtNumber === n && !taken.has(x.trackId));
    if (t) {
      match.set(p.slot.id, t);
      taken.add(t.trackId);
    }
  }
  const pairs: { d: number; slotId: string; t: (typeof tracks)[number] }[] = [];
  for (const p of planned) {
    if (match.has(p.slot.id)) continue;
    for (const t of tracks) {
      if (taken.has(t.trackId)) continue;
      pairs.push({ d: Math.hypot(p.x - t.x, p.y - t.y), slotId: p.slot.id, t });
    }
  }
  pairs.sort(
    (a, b) =>
      a.d - b.d || a.slotId.localeCompare(b.slotId) || a.t.trackId.localeCompare(b.t.trackId),
  );
  for (const pr of pairs) {
    if (match.has(pr.slotId) || taken.has(pr.t.trackId)) continue;
    match.set(pr.slotId, pr.t);
    taken.add(pr.t.trackId);
  }

  const slots: SlotComparison[] = planned.map((p) => {
    const t = match.get(p.slot.id) ?? null;
    return {
      slotId: p.slot.id,
      role: p.slot.role,
      trackId: t?.trackId ?? null,
      shirtNumber: t?.shirtNumber ?? null,
      plannedXM: r1(p.x),
      plannedYM: r1(p.y),
      actualXM: t ? r1(t.x) : null,
      actualYM: t ? r1(t.y) : null,
      offsetM: t ? r1(Math.hypot(p.x - t.x, p.y - t.y)) : null,
    };
  });
  const matched = slots.filter((s) => s.offsetM !== null);
  const actualX = matched.map((s) => s.actualXM as number);
  const actualY = matched.map((s) => s.actualYM as number);
  return {
    slots,
    meanOffsetM: matched.length
      ? r1(matched.reduce((sum, s) => sum + (s.offsetM as number), 0) / matched.length)
      : null,
    width: {
      plannedM: r1(spread(planned.map((p) => p.y))),
      actualM: matched.length ? r1(spread(actualY)) : null,
    },
    depth: {
      plannedM: r1(spread(planned.map((p) => p.x))),
      actualM: matched.length ? r1(spread(actualX)) : null,
    },
    unmatchedSlots: slots.length - matched.length,
  };
}
