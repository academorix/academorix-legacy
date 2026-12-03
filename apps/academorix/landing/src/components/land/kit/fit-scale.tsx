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
 * First paint, before this script runs (src/styles/land/fit.css):
 * - where the CSS trig is right (Chrome, Firefox), the box's `--fit-w` / `--fit-max` give the same
 *   number in CSS, so nothing moves when the script takes over;
 * - in WebKit (which passes `@supports` but resolves the trig to a wrong number), the drawing
 *   (`[data-fit-in]`) is hidden until the box is measured (`data-fit-ready`), and shows anyway
 *   after 3 s, so a page whose script failed is never left blank.
 *
 * The scale is layout, not motion: reduced motion changes nothing here.
 *
 * A rule with a floor (`min`, `minBelow`: ./fit-rule) keeps a desktop board readable on a phone
 * (ACA-2823): when the floor holds the scale above the fitted one, the box gets `data-fit-crop`
 * (fit.css: its height follows the scaled board, it scrolls sideways with an edge fade) and, unless
 * it already had one, `tabindex="0"`, so a keyboard can scroll it (axe scrollable-region-focusable).
 */
import {
  type CSSProperties,
  type HTMLAttributes,
  type RefObject,
  useLayoutEffect,
  useRef,
} from "react";

import { type FitRule, fitCrops, fitScale } from "./fit-rule";

export { type FitRule, fitCrops, fitScale } from "./fit-rule";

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
    const write = (width: number, height: number) => {
      // Not laid out (display: none, a closed details): keep the last value.
      if (!(width > 0)) return;
      const viewport = document.documentElement.clientWidth || window.innerWidth;
      let crop = false;
      for (const rule of list) {
        const s = fitScale(width, height, rule, viewport);
        if (fitCrops(width, height, rule, viewport)) crop = true;
        el.style.setProperty(rule.prop ?? "--shot-scale", String(Math.round(s * 1e5) / 1e5));
      }
      // A floored scale shows a crop of the board at a readable size: the box scrolls sideways and
      // takes keyboard focus while it does (a tabindex the box had of its own is kept).
      if (crop) {
        el.setAttribute("data-fit-crop", "");
        if (!el.hasAttribute("tabindex")) {
          el.setAttribute("tabindex", "0");
          el.setAttribute("data-fit-tab", "");
        }
      } else {
        el.removeAttribute("data-fit-crop");
        if (el.hasAttribute("data-fit-tab")) {
          el.removeAttribute("tabindex");
          el.removeAttribute("data-fit-tab");
        }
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
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[entries.length - 1].contentRect;
      write(r.width, r.height);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, key]);
}

/**
 * A `div` that measures itself and writes the scale(s) of `fit` on itself. Mark the scaled drawing
 * inside with `data-fit-in` and give it `scale(var(--shot-scale, 1))` (or the rule's own property).
 * The first rule, when it is a width rule on `--shot-scale`, also gets its CSS first paint
 * (`--fit-w`, `--fit-max`; the box must be a size container).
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
