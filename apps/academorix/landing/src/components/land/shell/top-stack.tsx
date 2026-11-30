"use client";

import { useEffect, useRef, useSyncExternalStore, type ReactNode, type RefObject } from "react";

import { usePagePath } from "../util/page-path";
import { useAfterChange } from "../util/use-after-change";
import { NAV_SCROLL_END, navScrolling } from "./section-scroll";
import {
  STACK_EVENT,
  TONE_EVENT,
  decideHead,
  glassTop,
  hideAfterFor,
  stackLine,
  stackVar,
  toneUnder,
  type Head,
  type HeadState,
  type StackTone,
} from "./top-stack-state";

/**
 * The top stack (apps/academorix/docs/src/internal/standards/ui.md, "The landing's top stack and its adaptive glass"; ACA-2449):
 * one sticky wrapper around the banner and the header, and the one controller of the bars. It
 * measures the stack, runs the headroom (show / hide with hysteresis, past the hero only), and reads
 * the tone of the section under the bars for the glass. The page's sub-nav (the product bar, the
 * add-on navigation) pins under the stack and follows `<html data-head>` in CSS; it reads where the
 * bars end through `useLineWatch`, so no bar reacts to scroll on its own.
 *
 * The stack is sticky, not fixed: its height stays in the flow, and hiding it is a transform, so
 * nothing on the page moves when it hides or shows.
 */
export function TopStack({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePagePath();
  useStackHeight(ref);
  useHeadroom(ref, pathname);
  useToneWatch(pathname);
  return (
    <div ref={ref} className="ld-stack" data-stack="">
      {children}
    </div>
  );
}

const announce = (type: string) => window.dispatchEvent(new Event(type));

/**
 * `--ld-stack-h` on `<html>`: the banner plus the header, measured (the banner may close or wrap).
 * The pinned sub-nav sits at this line, so it is the box's real height snapped *down* to a device
 * pixel: never below the header's foot (a rounded-up `offsetHeight` left a hairline of the page
 * showing between the two bars in Safari at 2x), at most a fraction of a device pixel under it.
 */
function useStackHeight(ref: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const html = document.documentElement;
    const write = () => {
      const dpr = window.devicePixelRatio || 1;
      const h = Math.floor(el.getBoundingClientRect().height * dpr + 0.01) / dpr;
      if (stackVar("--ld-stack-h") === h && html.style.getPropertyValue("--ld-stack-h")) return;
      html.style.setProperty("--ld-stack-h", `${h}px`);
      announce(STACK_EVENT);
    };
    write();
    const ro = new ResizeObserver(write);
    ro.observe(el);
    // a browser zoom changes the device pixel without resizing the stack
    window.addEventListener("resize", write);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", write);
      html.style.removeProperty("--ld-stack-h");
    };
  }, [ref]);
}

/**
 * The headroom: `<html data-head="show|hide">` from `decideHead` (top-stack-state.ts). It holds
 * still while a sub-nav press scrolls the page (section-scroll.ts sets the state it needs), shows on
 * focus into the stack, and stays shown while a menu is open. The page's overscroll bounce (above
 * the top, past the end) is not a direction. A route change starts again from "show".
 */
function useHeadroom(ref: RefObject<HTMLDivElement | null>, pathname: string) {
  const restart = useRef<(() => void) | null>(null);
  useEffect(() => {
    const html = document.documentElement;
    let state: HeadState = { head: "show", last: window.scrollY, run: 0 };
    let frame = 0;
    const write = (v: Head) => {
      if (html.dataset.head === v) return;
      html.dataset.head = v;
      announce(STACK_EVENT);
    };
    const held = () => {
      const stack = ref.current;
      if (!stack) return false;
      return (
        stack.matches(":focus-within") ||
        stack.querySelector('[data-top][aria-expanded="true"], dialog[open]') !== null
      );
    };
    const read = () => {
      frame = 0;
      const y = window.scrollY;
      const max = html.scrollHeight - window.innerHeight;
      if (y < 0 || y > max + 1) return;
      // the page's own scroll to a section is not the visitor's direction
      if (navScrolling()) {
        state = { ...state, last: y, run: 0 };
        return;
      }
      const h = stackVar("--ld-stack-h") || ref.current?.offsetHeight || 0;
      state = decideHead(state, y, hideAfterFor(h), held());
      write(state.head);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    const reset = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      state = { head: "show", last: window.scrollY, run: 0 };
      write("show");
    };
    const onFocus = () => {
      state = { ...state, head: "show", run: 0 };
      write("show");
    };
    // after a sub-nav scroll the next direction is read from where it arrived, in the state it set
    const onNavEnd = () => {
      state = {
        head: html.dataset.head === "hide" ? "hide" : "show",
        last: window.scrollY,
        run: 0,
      };
    };
    reset();
    restart.current = reset;
    const stack = ref.current;
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener(NAV_SCROLL_END, onNavEnd);
    stack?.addEventListener("focusin", onFocus);
    return () => {
      restart.current = null;
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener(NAV_SCROLL_END, onNavEnd);
      stack?.removeEventListener("focusin", onFocus);
      delete html.dataset.head;
    };
  }, [ref]);
  useAfterChange(pathname, () => restart.current?.());
}

/** What may lie under the stack: the page's sections and bands, marked stages, the footer, and
 * `#main` itself (the page ground between two panels). The innermost ones on the band decide. */
const TONE_TARGETS = [
  "#main",
  "#main > *:not(.lk-pbar, .lk-pbar-sentinel)",
  "#main section",
  '#main [data-tone="light"]',
  '#main [data-tone="dark"]',
  '#main [data-tone="media"]',
  "[data-ld-stage]",
  "footer",
].join(", ");

/**
 * `<html data-stack-tone>`: the tone of what lies under the glass bars, on the band from the top of
 * the glass (the header, or the pinned sub-nav when the header is hidden) to 1 px below the visible
 * bars; where two tones share it the darker wins (`toneUnder`), so the light glass never sits over a
 * Night section. An IntersectionObserver watches that band; it is rebuilt when the bars move (the
 * header hides or shows, the stack's height changes), the window resizes or the route changes.
 * Between two panels the page ground (`#main`) decides; with nothing on the band the tone stays. A
 * theme change re-reads.
 */
function useToneWatch(pathname: string) {
  const rebuild = useRef<(() => void) | null>(null);
  useEffect(() => {
    const html = document.documentElement;
    const under = new Set<Element>();
    let io: IntersectionObserver | null = null;
    let frame = 0;
    const pick = () => {
      const tone = toneUnder(under);
      if (!tone || html.dataset.stackTone === tone) return;
      html.dataset.stackTone = tone;
      announce(TONE_EVENT);
    };
    const build = () => {
      frame = 0;
      io?.disconnect();
      under.clear();
      const line = Math.max(0, Math.round(stackLine()));
      const top = Math.min(line, Math.round(glassTop()));
      const below = Math.max(0, window.innerHeight - line - 1);
      io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (e.isIntersecting) under.add(e.target);
            else under.delete(e.target);
          }
          pick();
        },
        { rootMargin: `-${top}px 0px -${below}px 0px` },
      );
      for (const el of document.querySelectorAll(TONE_TARGETS)) io.observe(el);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(build);
    };
    rebuild.current = schedule;
    const mo = new MutationObserver(pick);
    mo.observe(html, { attributes: true, attributeFilter: ["class", "data-theme"] });
    schedule();
    window.addEventListener(STACK_EVENT, schedule);
    window.addEventListener("resize", schedule);
    return () => {
      rebuild.current = null;
      if (frame) cancelAnimationFrame(frame);
      io?.disconnect();
      mo.disconnect();
      window.removeEventListener(STACK_EVENT, schedule);
      window.removeEventListener("resize", schedule);
      delete html.dataset.stackTone;
    };
  }, []);
  // a new page has new sections
  useAfterChange(pathname, () => rebuild.current?.());
}

function subscribeTone(notify: () => void) {
  window.addEventListener(TONE_EVENT, notify);
  return () => window.removeEventListener(TONE_EVENT, notify);
}
const readTone = () =>
  (document.documentElement.dataset.stackTone as StackTone | undefined) ?? null;
const serverTone = () => null;

/**
 * The tone under the stack, for a bar's text tokens (`.dark` over a dark or media section, `.light`
 * over a light one). Null on the server and before the first reading: the bar keeps its page's tone.
 */
export function useStackTone(): StackTone | null {
  return useSyncExternalStore(subscribeTone, readTone, serverTone);
}

/**
 * Calls `onCross` whenever one of `targets()` crosses the line where the visible bars end, plus
 * `offset` px (a sub-nav's scroll-spy), and once at the start. The line follows the stack: the
 * observer is rebuilt when the header hides or shows, the stack's height changes or the window
 * resizes. `key` names the targets (a change rebuilds it).
 */
export function useLineWatch(
  key: string,
  targets: () => Element[],
  onCross: () => void,
  offset = 0,
) {
  const latest = useRef({ targets, onCross });
  useEffect(() => {
    latest.current = { targets, onCross };
  });
  useEffect(() => {
    if (!key) return;
    let io: IntersectionObserver | null = null;
    let frame = 0;
    const build = () => {
      frame = 0;
      io?.disconnect();
      const line = Math.max(0, Math.round(stackLine() + offset));
      const below = Math.max(0, window.innerHeight - line - 1);
      io = new IntersectionObserver(() => latest.current.onCross(), {
        rootMargin: `-${line}px 0px -${below}px 0px`,
      });
      for (const el of latest.current.targets()) io.observe(el);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(build);
    };
    schedule();
    window.addEventListener(STACK_EVENT, schedule);
    window.addEventListener("resize", schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      io?.disconnect();
      window.removeEventListener(STACK_EVENT, schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [key, offset]);
}
