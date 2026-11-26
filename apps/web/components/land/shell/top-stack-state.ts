/**
 * The landing's top stack (docs/standards/ui.md, "The landing's top stack and its adaptive glass";
 * owner round 2, ACA-2449): the banner, the header and the page's sub-nav, always in that order, with
 * one controller (`top-stack.tsx`) deciding whether the header shows. This file holds the parts with
 * no React: the headroom decision (a pure function, pinned by scripts/route-triggers.test.mjs), the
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
 * Where the visible bars end (px from the top of the window): the banner and header while they
 * show, plus the sub-nav when it is pinned (or resting right under the header at the top). Read from
 * the stack's state, not from the bars' boxes, so a bar in the middle of its slide never moves it.
 */
export function stackLine(): number {
  const html = document.documentElement;
  const shown = html.dataset.head !== "hide";
  const pinned = document.querySelector<HTMLElement>(".lk-pbar.is-stuck:not([aria-hidden])");
  const resting = pinned ? null : document.querySelector<HTMLElement>(".lk-pbar[data-pbar]");
  const bar = (pinned ?? resting)?.offsetHeight ?? 0;
  return (shown ? stackVar("--ld-stack-h") : 0) + bar;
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
