/*
 * Which chips over the 3D scene show, and in which form (Venue in 3D, G5: "at full zoom-out every space still
 * shows its name and count without overlap"). Pure: no DOM, no React, no three.js, so it is tested alone.
 *
 * The chips are ranked (the chosen space, the hovered one, then clash, live, hired, next, closed, free, then the
 * larger floor area, then the id so two frames never swap two equals). Going down that order each chip takes the
 * first form that fits beside the ones already placed: the full chip (dot, name, what is on, counts), then the
 * short one (the name alone), and only when there is really no room is it left out. The list beside the scene
 * lists every space, so nothing is reachable only through a chip.
 */

export type ChipStatus = "free" | "next" | "live" | "hired" | "clash" | "closed";
export type ChipForm = "full" | "short" | "hidden";

export interface ChipSize {
  w: number;
  h: number;
}

export interface ChipCandidate {
  id: string;
  /** Screen position of the place the chip points at (the chip's bottom centre). */
  x: number;
  y: number;
  /** In front of the camera and on a visible level. */
  visible: boolean;
  status: ChipStatus | null | undefined;
  /** Floor area in square metres (the larger place wins a tie). */
  area: number;
  selected: boolean;
  hovered: boolean;
  /** Measured size of the full chip and of the name-only one. */
  full: ChipSize;
  short: ChipSize;
}

export interface ChipPlacement {
  id: string;
  form: ChipForm;
  /** Top-left corner on screen (meaningless when hidden). */
  x: number;
  y: number;
}

/** Room kept between two chips. */
export const GAP = { x: 4, y: 2 } as const;

const STATUS_RANK: Record<ChipStatus, number> = {
  clash: 5,
  live: 4,
  hired: 3,
  next: 2,
  closed: 1,
  free: 0,
};

/** Higher comes first. */
export function compareChips(a: ChipCandidate, b: ChipCandidate): number {
  return (
    Number(b.selected) - Number(a.selected) ||
    Number(b.hovered) - Number(a.hovered) ||
    (STATUS_RANK[b.status ?? "free"] ?? 0) - (STATUS_RANK[a.status ?? "free"] ?? 0) ||
    b.area - a.area ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

type Box = readonly [number, number, number, number];

const boxOf = (c: ChipCandidate, s: ChipSize): Box => [
  c.x - s.w / 2,
  c.y - s.h,
  c.x + s.w / 2,
  c.y,
];

const clashes = (r: Box, placed: readonly Box[]) =>
  placed.some(
    (q) => r[0] < q[2] + GAP.x && q[0] < r[2] + GAP.x && r[1] < q[3] + GAP.y && q[1] < r[3] + GAP.y,
  );

/**
 * The form and position of every chip, highest priority first. The chosen and the hovered space always show
 * in full, whatever they overlap. Does not change its input.
 */
export function layoutChips(candidates: readonly ChipCandidate[]): ChipPlacement[] {
  const ranked = [...candidates].sort(compareChips);
  const placed: Box[] = [];
  const out: ChipPlacement[] = [];
  for (const c of ranked) {
    if (!c.visible) {
      out.push({ id: c.id, form: "hidden", x: 0, y: 0 });
      continue;
    }
    const pinned = c.selected || c.hovered;
    const full = boxOf(c, c.full);
    if (pinned || !clashes(full, placed)) {
      placed.push(full);
      out.push({ id: c.id, form: "full", x: full[0], y: full[1] });
      continue;
    }
    const short = boxOf(c, c.short);
    if (c.short.w < c.full.w && !clashes(short, placed)) {
      placed.push(short);
      out.push({ id: c.id, form: "short", x: short[0], y: short[1] });
      continue;
    }
    out.push({ id: c.id, form: "hidden", x: 0, y: 0 });
  }
  return out;
}
