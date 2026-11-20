/*
 * The geometry of a coach mark (ui.md "Shared parts", Spotlight): where the ring goes around the target and
 * on which side of it the card sits. Pure numbers, no DOM, so the rule is tested without a browser.
 */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export type Placement = "below" | "above" | "end" | "start";

/** The target grown by `pad` on every side, kept inside the viewport. */
export function ringRect(target: Rect, pad: number, viewport: { w: number; h: number }): Rect {
  const x = Math.max(0, target.x - pad);
  const y = Math.max(0, target.y - pad);
  const right = Math.min(viewport.w, target.x + target.w + pad);
  const bottom = Math.min(viewport.h, target.y + target.h + pad);
  return { x, y, w: Math.max(0, right - x), h: Math.max(0, bottom - y) };
}

/**
 * The card's side and top-left corner. Order of preference: below, above, then the end side and the start
 * side (`end` is the right in a left-to-right page and the left in Arabic: `rtl` says which). The first
 * side with room wins; with none, the side with the most room, clamped inside the viewport, so the card is
 * never cut off.
 */
export function placeCard(
  ring: Rect,
  card: { w: number; h: number },
  viewport: { w: number; h: number },
  opts: { gap?: number; margin?: number; rtl?: boolean; prefer?: Placement } = {},
): { placement: Placement; x: number; y: number } {
  const gap = opts.gap ?? 12;
  const margin = opts.margin ?? 12;
  const clampX = (x: number) =>
    Math.min(Math.max(margin, x), Math.max(margin, viewport.w - card.w - margin));
  const clampY = (y: number) =>
    Math.min(Math.max(margin, y), Math.max(margin, viewport.h - card.h - margin));
  const centreX = ring.x + ring.w / 2 - card.w / 2;
  const centreY = ring.y + ring.h / 2 - card.h / 2;
  const room = {
    below: viewport.h - (ring.y + ring.h) - gap - margin,
    above: ring.y - gap - margin,
    end: opts.rtl ? ring.x - gap - margin : viewport.w - (ring.x + ring.w) - gap - margin,
    start: opts.rtl ? viewport.w - (ring.x + ring.w) - gap - margin : ring.x - gap - margin,
  } satisfies Record<Placement, number>;
  const need: Record<Placement, number> = {
    below: card.h,
    above: card.h,
    end: card.w,
    start: card.w,
  };
  const order: Placement[] = [opts.prefer, "below", "above", "end", "start"].filter(
    (p, i, all): p is Placement => Boolean(p) && all.indexOf(p) === i,
  );
  const fits = order.find((p) => room[p] >= need[p]);
  const placement = fits ?? order.reduce((best, p) => (room[p] > room[best] ? p : best), order[0]!);
  const at = (p: Placement): { x: number; y: number } => {
    switch (p) {
      case "below":
        return { x: clampX(centreX), y: clampY(ring.y + ring.h + gap) };
      case "above":
        return { x: clampX(centreX), y: clampY(ring.y - gap - card.h) };
      case "end":
        return {
          x: clampX(opts.rtl ? ring.x - gap - card.w : ring.x + ring.w + gap),
          y: clampY(centreY),
        };
      case "start":
        return {
          x: clampX(opts.rtl ? ring.x + ring.w + gap : ring.x - gap - card.w),
          y: clampY(centreY),
        };
    }
  };
  return { placement, ...at(placement) };
}

/** The next tab stop inside a trapped card: wraps at both ends. */
export function trapTarget(count: number, current: number, backwards: boolean): number {
  if (count <= 0) return -1;
  if (current < 0) return backwards ? count - 1 : 0;
  return backwards ? (current - 1 + count) % count : (current + 1) % count;
}
