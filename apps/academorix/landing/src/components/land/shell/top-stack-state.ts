/**
 * The landing's top stack (apps/academorix/docs/src/internal/standards/ui.md, "The landing's top stack and its adaptive glass";
 * owner round 2, ACA-2449): the banner, the header and the page's sub-nav, always in that order, with
 * one controller (`top-stack.tsx`) deciding whether the header shows. This file holds the parts with
 * no React: the headroom decision (a pure function, pinned by scripts/__tests__/route-triggers.test.mjs), the
 * tone of a section, and where the visible bars end.
 *
 * What the controller writes on `<html>` and everything else reads:
 * - `data-head="show|hide"`: the banner and header slide up together while hidden (land.css);
 * - `--ld-stack-h` (inline style): the measured height of banner plus header;
 * - `data-stack-tone="light|dark|media"`: the tone of the section under the stack (the glass recipe).
 */

/** Sent on `window` when the stack changes: the header shows or hides, or the stack's height changes. */
export const STACK_EVENT = "land:stack";
/** Sent on `window` when the tone under the stack changes. */
export const TONE_EVENT = "land:stack-tone";

/** Travel in one direction (px) before the header hides or comes back: a small scroll never flips it. */
export const HYSTERESIS = 10;
/** The header never hides above this (px), however short the hero. */
export const HEAD_TOP_FLOOR = 96;

export type Head = "show" | "hide";
export type StackTone = "light" | "dark" | "media";

/** The headroom's memory between two reads: what shows, the last position, the run in one direction. */
export interface HeadState {
  head: Head;
  last: number;
  /** Signed travel since the direction last changed (down positive). */
  run: number;
}

/**
 * The next headroom state for the scroll position `y`. The header shows above `hideAfter` (the
 * hero), hides after `HYSTERESIS` px of travel down past it (not while `held`: a menu open, focus
 * inside), and comes back after `HYSTERESIS` px of travel up, wherever the page is.
 */
export function decideHead(s: HeadState, y: number, hideAfter: number, held: boolean): HeadState {
  const dy = y - s.last;
  // the same direction extends the run; a turn starts a new one
  const run = dy === 0 ? s.run : Math.sign(dy) === Math.sign(s.run) ? s.run + dy : dy;
  let head = s.head;
  if (y <= hideAfter) head = "show";
  else if (run <= -HYSTERESIS) head = "show";
  else if (run >= HYSTERESIS && !held) head = "hide";
  return { head, last: y, run };
}

/** A px custom property written on `<html>` by the controller (0 before it runs). */
export function stackVar(name: "--ld-stack-h"): number {
  const v = parseFloat(document.documentElement.style.getPropertyValue(name));
  return Number.isFinite(v) ? v : 0;
}

/**
 * The gap (px) above and below a floating sub-nav pill (`--ld-pill-gap`, land/top-nav.css; ui.md
 * "Floating sub-nav pill (landing)", ACA-2939): 0 for a bar that is not a pill.
 */
export function pillGap(bar: Element): number {
  const v = parseFloat(getComputedStyle(bar).getPropertyValue("--ld-pill-gap"));
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/**
 * The room a sub-nav takes under the stack (px): the floating pill floats `gap` under the header and
 * a section lands `gap` under the pill (the scroll margin), so the pill's height plus both gaps; 0
 * with no sub-nav. Pure, pinned by scripts/subnav-pill.test.mjs.
 */
export function barRoom(barH: number, gap: number): number {
  return barH > 0 ? barH + 2 * Math.max(0, gap) : 0;
}

/**
 * Where the visible bars end (px from the top of the window), from the stack's state: the banner
 * and header while they show (`stackH`), plus the room of the sub-nav (`barRoom`). Pure, pinned by
 * scripts/subnav-pill.test.mjs.
 */
export function barsLine(shown: boolean, stackH: number, barH: number, gap: number): number {
  return (shown ? stackH : 0) + barRoom(barH, gap);
}

/**
 * Where the visible bars end (px from the top of the window): the banner and header while they
 * show, plus the sub-nav's room when it is pinned (or resting under the header at the top): the
 * floating pill and its gaps (ACA-2939). Read from the stack's state, not from the bars' boxes, so a
 * bar in the middle of its slide never moves it.
 */
export function stackLine(): number {
  const html = document.documentElement;
  const shown = html.dataset.head !== "hide";
  const pinned = document.querySelector<HTMLElement>(".lk-pbar.is-stuck:not([aria-hidden])");
  const resting = pinned ? null : document.querySelector<HTMLElement>(".lk-pbar[data-pbar]");
  const bar = pinned ?? resting;
  return barsLine(shown, stackVar("--ld-stack-h"), bar?.offsetHeight ?? 0, bar ? pillGap(bar) : 0);
}

/**
 * Where the glass bars begin (px from the top of the window): the header's top while the stack
 * shows (the banner above it is solid ink, not glass), the top of the window while it is hidden (the
 * pinned sub-nav has slid up there). Read from the stack's state, like `stackLine`.
 */
export function glassTop(): number {
  if (document.documentElement.dataset.head === "hide") return 0;
  const header = document.querySelector<HTMLElement>(".ld-stack .ld-header");
  return Math.max(0, stackVar("--ld-stack-h") - (header?.offsetHeight ?? 0));
}

/**
 * The scroll position past which the header may hide: the hero (the page's first section) has gone
 * under the stack. Never less than `HEAD_TOP_FLOOR`, never more than one window (a pinned journey).
 */
export function hideAfterFor(stackH: number): number {
  const hero = document.querySelector("#main section");
  if (!hero) return HEAD_TOP_FLOOR;
  const bottom = hero.getBoundingClientRect().bottom + window.scrollY;
  return Math.max(HEAD_TOP_FLOOR, Math.min(bottom - stackH, window.innerHeight));
}

const MARKED = '[data-tone="light"], [data-tone="dark"], [data-tone="media"]';

/** How dark a tone's glass is: where two tones share the band under the bars, the darker wins. */
const DEPTH: Record<StackTone, number> = { light: 0, dark: 1, media: 2 };

/**
 * The tone of a section: its own (or nearest) `data-tone`, else its `.dark` / `.light` scope (a
 * night band, the page theme on `<html>`), whichever is nearer; light when neither says.
 */
export function toneOf(el: Element): StackTone {
  const marked = el.closest(MARKED);
  const scope = el.closest(".dark, .light, [data-theme]");
  if (marked && (!scope || scope.contains(marked))) {
    return marked.getAttribute("data-tone") as StackTone;
  }
  if (scope) return scope.matches(".dark, [data-theme='dark']") ? "dark" : "light";
  return "light";
}

/**
 * The tone of the glass over everything on the band the bars cover (`under`): each innermost element
 * there gives its tone (`toneOf`), and the darkest wins. A section arriving under the bars or leaving
 * them turns the bars dark while any of it is under them, and light only once all of it has gone:
 * the dark recipe is near-opaque Night, clean over Paper, while the light glass over a Night section
 * reads as grey (owner, 26 Nov, ACA-2449: "still muddy between them"). Null with nothing on the band.
 */
export function toneUnder(under: Iterable<Element>): StackTone | null {
  const all = [...under];
  let tone: StackTone | null = null;
  for (const el of all) {
    // an element holding another one on the band is a ground under a panel: the panel decides
    if (all.some((other) => other !== el && el.contains(other))) continue;
    const t = toneOf(el);
    if (tone === null || DEPTH[t] > DEPTH[tone]) tone = t;
  }
  return tone;
}
