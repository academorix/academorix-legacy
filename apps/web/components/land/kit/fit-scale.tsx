"use client";
/**
 * A drawing made at its board size (a live shot, a composed picture, a hero scene) scaled to the
 * box it sits in, in every engine.
 *
 * The scale is a plain number (box width / board width). CSS could say that as
 * `tan(atan2(100cqw, <board>px))`, but Safari 26 (and so every iOS browser) parses it, passes
 * `@supports`, and resolves it to a wrong number (about 9.9 instead of 0.25 for a 1600 px board in
 * a 400 px box), so the drawing renders many times too big and is clipped. Here a
 * ResizeObserver on the box writes the number as a custom property (`--shot-scale` by default,
 * set before paint), and the drawing reads it: `scale(var(--shot-scale, 1))`.
 *
 * First paint, before this script runs (styles/land/fit.css):
 * - where the CSS trig is right (Chrome, Firefox), the box's `--fit-w` / `--fit-max` give the same
 *   number in CSS, so nothing moves when the script takes over;
 * - in WebKit (which passes `@supports` but resolves the trig to a wrong number), the drawing
 *   (`[data-fit-in]`) is hidden until the box is measured (`data-fit-ready`), and shows anyway
 *   after 3 s, so a page whose script failed is never left blank.
 *
 * A rule's `phoneMin` is a floor that holds only on a phone (`PHONE_QUERY`, round 7c): a whole
 * screen keeps it there and its box scrolls sideways (styles/land/mockup-system.css section 6); while
 * the drawing is wider than the box, the box takes the keyboard focus a scrolling region needs
 * (`tabindex="0"`), and gives it back when the drawing fits again.
 *
 * The scale is layout, not motion: reduced motion changes nothing here.
 */
import {
  type CSSProperties,
  type HTMLAttributes,
  type RefObject,
  useLayoutEffect,
  useRef,
} from "react";

export interface FitRule {
  /** The custom property written on the box (default `--shot-scale`). */
  prop?: `--${string}`;
  /** The drawing's board width in px: the scale is the box's width / `w`. */
  w: number;
  /** With `h`, the drawing covers the box: the larger of width / `w` and height / `h`. */
  h?: number;
  /** The largest scale. */
  max?: number;
  /** The smallest scale: past it the drawing keeps this size and its box crops it (a frame's floor). */
  min?: number;
  /**
   * The smallest scale on a phone only (`PHONE_QUERY`): past it the drawing keeps this size and its
   * box scrolls sideways (a whole screen's phone floor, kit/live-shot-fit `phoneFloor`).
   */
  phoneMin?: number;
}

/** The viewports where a rule's `phoneMin` holds (kit/live-shot-fit `PHONE_MAX_WIDTH`). */
export const PHONE_QUERY = "(max-width: 767px)";

/**
 * The scale of one rule for a box of `width` x `height` (content box, px); `phone` when the
 * viewport is a phone (`PHONE_QUERY`), where the rule's `phoneMin` holds too.
 */
export function fitScale(width: number, height: number, rule: FitRule, phone = false): number {
  let s = width / rule.w;
  if (rule.h) s = Math.max(s, height / rule.h);
  if (rule.max !== undefined) s = Math.min(s, rule.max);
  if (rule.min !== undefined) s = Math.max(s, rule.min);
  if (phone && rule.phoneMin !== undefined) s = Math.max(s, rule.phoneMin);
  return s;
}

function px(v: string): number {
  return Number.parseFloat(v) || 0;
}

/**
 * Writes each rule's scale on the element (and `data-fit-ready`) before paint and whenever its
 * content box changes size.
 */
export function useFitScale(
  ref: RefObject<HTMLElement | null>,
  rules: FitRule | readonly FitRule[],
): void {
  const key = JSON.stringify(rules);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const parsed = JSON.parse(key) as FitRule | FitRule[];
    const list = Array.isArray(parsed) ? parsed : [parsed];
    const phoneRule = list.some((rule) => rule.phoneMin !== undefined);
    const media =
      phoneRule && typeof window.matchMedia === "function" ? window.matchMedia(PHONE_QUERY) : null;
    let last: [number, number] = [0, 0];
    const write = (width: number, height: number) => {
      // Not laid out (display: none, a closed details): keep the last value.
      if (!(width > 0)) return;
      last = [width, height];
      const phone = media?.matches ?? false;
      let wider = false;
      for (const rule of list) {
        const s = fitScale(width, height, rule, phone);
        el.style.setProperty(rule.prop ?? "--shot-scale", String(Math.round(s * 1e5) / 1e5));
        if (rule.phoneMin !== undefined && s * rule.w > width + 0.5) wider = true;
      }
      // A box whose drawing is wider than it scrolls: it takes the focus a scrolling region needs.
      if (phoneRule) {
        if (wider) el.setAttribute("tabindex", "0");
        else el.removeAttribute("tabindex");
      }
      // The box width as a plain number, for CSS that scales a part to its own board width:
      // `scale(calc(var(--fit-box-w, 340) / 340))` (phone layouts of a single card).
      el.style.setProperty("--fit-box-w", String(Math.round(width * 100) / 100));
      el.setAttribute("data-fit-ready", "");
    };
    // Synchronously, before the first paint after hydration (layout sizes: transforms on the way,
    // such as an entrance, do not count).
    const cs = getComputedStyle(el);
    write(
      el.clientWidth -
        px(cs.getPropertyValue("padding-inline-start")) -
        px(cs.getPropertyValue("padding-inline-end")),
      el.clientHeight -
        px(cs.getPropertyValue("padding-block-start")) -
        px(cs.getPropertyValue("padding-block-end")),
    );
    // Crossing the phone width changes the floor without always resizing the box.
    const onMedia = () => write(last[0], last[1]);
    media?.addEventListener("change", onMedia);
    if (typeof ResizeObserver === "undefined")
      return () => media?.removeEventListener("change", onMedia);
    const ro = new ResizeObserver((entries) => {
      const r = entries[entries.length - 1].contentRect;
      write(r.width, r.height);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      media?.removeEventListener("change", onMedia);
    };
  }, [ref, key]);
}

/**
 * A `div` that measures itself and writes the scale(s) of `fit` on itself. Mark the scaled drawing
 * inside with `data-fit-in` and give it `scale(var(--shot-scale, 1))` (or the rule's own property).
 * The first rule, when it is a width rule on `--shot-scale`, also gets its CSS first paint
 * (`--fit-w`, `--fit-max`, `--fit-min`, `--fit-phone-min`; the box must be a size container).
 */
export function FitBox({
  fit,
  style,
  ...rest
}: HTMLAttributes<HTMLDivElement> & { fit: FitRule | readonly FitRule[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useFitScale(ref, fit);
  const first: FitRule | undefined = Array.isArray(fit)
    ? (fit as readonly FitRule[])[0]
    : (fit as FitRule);
  const width = Boolean(first && !first.h && (first.prop ?? "--shot-scale") === "--shot-scale");
  const css =
    first && width
      ? {
          "--fit-w": `${first.w}px`,
          ...(first.max === undefined ? {} : { "--fit-max": String(first.max) }),
          ...(first.min === undefined ? {} : { "--fit-min": String(first.min) }),
          ...(first.phoneMin === undefined ? {} : { "--fit-phone-min": String(first.phoneMin) }),
        }
      : {};
  return (
    <div
      {...rest}
      ref={ref}
      data-fit={width ? "w" : ""}
      style={{ ...css, ...style } as CSSProperties}
    />
  );
}
