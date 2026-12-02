"use client";

/**
 * The one motion script of a page (PAGE-TYPES 8 and 13): mount `<MotionRuntime />` once per page
 * (the root shell). Everything else is CSS in src/styles/land/motion.css, driven by attributes:
 *
 * - `<html data-motion-ready>` once this runs (never under prefers-reduced-motion): only then do
 *   the hidden start states apply, so without JavaScript every primitive shows its end state.
 * - First window: an element with an entrance token that is already on screen when this runs was
 *   painted settled (server render); it gets `data-in` BEFORE `data-motion-ready` and its animations
 *   land on their end state in the same task (`settleFirstView`), so it never hides and replays.
 * - `data-in` on an element with an entrance token (`wipe land mark roll rise runner stagger fan`)
 *   once it is in view; set once, never removed (an entrance plays once). An element already
 *   scrolled past gets it at once, so nothing stays hidden above the viewport.
 * - `data-live` on the ONE `data-motion~="live"` element that is most in view, only while the tab
 *   is visible (one moving loop at a time; loops stop off screen and in a hidden tab).
 * - `data-t` on each `.ld-hl` under `data-motion~="mark"` (the word, for the marker sweep's copy).
 * - `data-pulse` on a runner line once its dot has drawn the line.
 * - Replay rule: `data-in` and `data-played` are set once and never removed, so an entrance never
 *   plays again when the visitor scrolls away and back; a reload starts everything again.
 * - `data-live` follows the pointer on a mouse (the frame under it plays) and otherwise the frame
 *   nearest the middle of the window, re-ranked while the page scrolls.
 * - `data-motion~="moment"`: one small moment per card, played once when the card is the one nearest
 *   the middle (`data-play`, one card at a time) and again on hover or focus.
 * - Codes (PAGE-TYPES 23): every `.otp` of a generated screen and every `[data-otp]` (kit/otp.tsx)
 *   is an entrance (digits arrive 90 ms apart) and its "Expires in" chip counts down by the minute.
 * - Every `.ld-hl` of a page body gets the marker sweep (the runtime adds the `mark` token to its
 *   heading), so no section needs to ask for it.
 *
 * - The enter runtime (./enter-client) starts with it: product frames, cards and big numbers come in
 *   without a page asking for it (count-up, bars, charts, rows).
 *
 * - The settled page never depends on the observer (ACA-2815): a second check (./settled-view) reads
 *   the rect of every entrance still waiting after a scroll, when a scroll ends, after a resize, a
 *   page show and a few moments after the start, and gives `data-in` to what is on screen or above
 *   it when the observer missed it (a very fast scroll, a capture that jumps).
 *
 * One IntersectionObserver, one visibilitychange listener, one MutationObserver (pages swapped by
 * client navigation); no library, no scroll handler of its own (the settled-view check shares one
 * frame-throttled listener), no layout read except the runner's path length when a line starts and
 * the settled-view check's rects.
 */
import { useEffect } from "react";

import { copyLocale } from "@/src/functions/i18n/locale.function";
import type { FrameWords } from "@/src/functions/marketing/live-frame-words.function";

import { useSiteCopyOptional } from "../../site/site-copy";
import { rectInFirstView, settleWhile, startEnter } from "./enter-client";
import { IN_VIEW_STEPS, meetsInView } from "./in-view";
import { startLiveFrames } from "./live-frame-client";
import { onViewSettled, viewVerdict } from "./settled-view";

const ENTRANCES = new Set([
  "wipe",
  "land",
  "mark",
  "roll",
  "rise",
  "runner",
  "stagger",
  "fan",
  "otp",
]);

let users = 0;
let stop: (() => void) | null = null;
let stopFrames: (() => void) | null = null;

export function MotionRuntime() {
  // the words the working frames speak (`siteSettings.land.frames`; English until the group exists)
  const copy = useSiteCopyOptional();
  const land = copy?.settings.land as { frames?: Partial<FrameWords> } | undefined;
  const frameWords = land?.frames;
  const frameLocale = copyLocale(copy?.locale);
  useEffect(() => {
    users += 1;
    if (users === 1) {
      stop = start();
      // frames answer under reduced motion too: only their fades and self-playing stay off
      stopFrames = startLiveFrames(frameWords, frameLocale);
    }
    return () => {
      users -= 1;
      if (users === 0) {
        stop?.();
        stop = null;
        stopFrames?.();
        stopFrames = null;
      }
    };
    // started once per page with the words of the first render
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function tokens(el: Element): string[] {
  const list = (el.getAttribute("data-motion") ?? "").split(/\s+/).filter(Boolean);
  if (el.hasAttribute("data-otp")) list.push("otp");
  return list;
}

/** How long a moment holds the stage before the next card may play (PAGE-TYPES 23, one at a time). */
const MOMENT_MS = 1700;

/** A code's "Expires in 3 h 12 min": the same words with the numbers one minute lower. */
function tickExpiry(el: Element) {
  const nodes: Text[] = [];
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (/\d/.test(n.nodeValue ?? "")) nodes.push(n as Text);
  }
  const text = nodes.map((n) => n.nodeValue ?? "").join("\u0000");
  const nums = [...text.matchAll(/\d+/g)].map((m) => Number(m[0]));
  if (nums.length === 0 || nums.length > 2) return;
  const total = nums.length === 2 ? nums[0] * 60 + nums[1] : nums[0];
  if (total <= 1) return;
  const next = total - 1;
  const out = nums.length === 2 ? [Math.floor(next / 60), next % 60] : [next];
  let k = 0;
  for (const n of nodes) {
    n.nodeValue = (n.nodeValue ?? "").replace(/\d+/g, () => String(out[k++] ?? ""));
  }
}

/** The element's distance from the middle of the window (smaller is nearer). */
function fromMiddle(el: Element): number {
  const r = el.getBoundingClientRect();
  return Math.abs(r.top + r.height / 2 - window.innerHeight / 2);
}

/** cubic-bezier(.83, 0, .17, 1), the brand's --ease-sweep, for the runner tween. */
function sweep(x: number): number {
  const [x1, y1, x2, y2] = [0.83, 0, 0.17, 1];
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  let lo = 0;
  let hi = 1;
  let t = x;
  for (let i = 0; i < 22; i++) {
    const v = ((ax * t + bx) * t + cx) * t;
    if (Math.abs(v - x) < 1e-4) break;
    if (v < x) lo = t;
    else hi = t;
    t = (lo + hi) / 2;
  }
  return ((ay * t + by) * t + cy) * t;
}

/** Runner line: the dot draws the line (--motion-sweep x 3.4, --ease-sweep), then pulses once. */
function runLine(el: Element) {
  const path = el.querySelector<SVGPathElement>(".ld-runner-line");
  const dot = el.querySelector<SVGGElement>(".ld-runner-dot-g");
  if (!path || !dot) return;
  const len = path.getTotalLength();
  const rest = dot.getAttribute("transform");
  const ms = 1430;
  let t0 = 0;
  const frame = (now: number) => {
    if (!t0) t0 = now;
    const p = Math.min(1, (now - t0) / ms);
    const e = sweep(p);
    path.style.strokeDashoffset = String(1 - e);
    const pt = path.getPointAtLength(len * e);
    dot.setAttribute("transform", `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})`);
    if (p < 1) requestAnimationFrame(frame);
    else {
      path.style.strokeDashoffset = "";
      if (rest) dot.setAttribute("transform", rest);
      el.setAttribute("data-pulse", "");
    }
  };
  requestAnimationFrame(frame);
}

function start(): () => void {
  const html = document.documentElement;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (reduce.matches || !("IntersectionObserver" in window)) return () => {};

  const observed = new Set<Element>();
  /** Live frames: how much of each is in view (0 when it is not "in view" by the lab's rule). */
  const ratios = new Map<Element, number>();
  /** Moment cards that are in view and have not played yet. */
  const waiting = new Set<Element>();
  let live: Element | null = null;
  let hovered: Element | null = null;
  let busyUntil = 0;
  let momentTimer = 0;

  /* One live frame at a time: the one under a mouse pointer, else the one nearest the middle of
     the window among those in view (a tie in ratio is common: a row of whole cards). */
  const pickLive = () => {
    let best: Element | null = null;
    if (!document.hidden) {
      if (hovered && hovered.isConnected && (ratios.get(hovered) ?? 0) > 0) best = hovered;
      else {
        let bestDist = Infinity;
        for (const [el, r] of ratios) {
          if (!el.isConnected || r <= 0) continue;
          const d = fromMiddle(el);
          if (d < bestDist) {
            best = el;
            bestDist = d;
          }
        }
      }
    }
    if (best === live) return;
    live?.removeAttribute("data-live");
    best?.setAttribute("data-live", "");
    live = best;
  };

  /* A moment plays once, the card nearest the middle first, one card at a time; it plays again
     when the pointer or focus comes to it. `data-played` is never removed. */
  const play = (el: Element) => {
    el.removeAttribute("data-play");
    void (el as HTMLElement).offsetWidth;
    el.setAttribute("data-play", "");
    el.setAttribute("data-played", "");
    busyUntil = performance.now() + MOMENT_MS;
    window.clearTimeout(momentTimer);
    momentTimer = window.setTimeout(nextMoment, MOMENT_MS + 20);
  };
  function nextMoment() {
    if (document.hidden || performance.now() < busyUntil) return;
    let best: Element | null = null;
    let bestDist = Infinity;
    for (const el of waiting) {
      if (!el.isConnected || el.hasAttribute("data-played")) {
        waiting.delete(el);
        continue;
      }
      const d = fromMiddle(el);
      if (d < bestDist) {
        best = el;
        bestDist = d;
      }
    }
    if (best) {
      waiting.delete(best);
      play(best);
    }
  }
  const replay = (e: Event) => {
    if (e instanceof PointerEvent && e.pointerType !== "mouse") return;
    const el = (e.target as Element | null)?.closest?.('[data-motion~="moment"]');
    if (!el || !el.hasAttribute("data-played") || performance.now() < busyUntil) return;
    // only when the pointer or focus comes into the card, not while it moves inside it
    const from = (e as PointerEvent | FocusEvent).relatedTarget;
    if (from instanceof Node && el.contains(from)) return;
    play(el);
  };

  const io = new IntersectionObserver(
    (entries) => {
      let liveChanged = false;
      for (const entry of entries) {
        const el = entry.target;
        const list = tokens(el);
        // the one in-view rule (./in-view, ui.md 5g.11): 25 % of the element or 200 px of it
        const visible =
          entry.isIntersecting &&
          meetsInView(entry.intersectionRect.height, entry.boundingClientRect.height);
        const passed = !entry.isIntersecting && entry.boundingClientRect.bottom <= 0;
        if (!el.hasAttribute("data-in") && list.some((t) => ENTRANCES.has(t))) {
          if (visible || passed) {
            el.setAttribute("data-in", "");
            if (list.includes("runner") && visible) runLine(el);
          }
        }
        if (list.includes("moment") && !el.hasAttribute("data-played")) {
          if (visible) waiting.add(el);
          else waiting.delete(el);
          if (passed) el.setAttribute("data-played", "");
          nextMoment();
        }
        if (list.includes("live")) {
          ratios.set(el, visible ? Math.max(entry.intersectionRatio, 0.01) : 0);
          liveChanged = true;
        } else if (el.hasAttribute("data-in") || el.hasAttribute("data-played")) {
          if (!list.includes("moment") || el.hasAttribute("data-played")) {
            io.unobserve(el);
            observed.delete(el);
          }
        }
      }
      if (liveChanged) pickLive();
    },
    { threshold: [...IN_VIEW_STEPS] },
  );

  /* The settled-view check: an entrance the observer missed is entered from its own rect. Reads
     first (every rect), then the writes. */
  const sweepEntrances = () => {
    const pending: Element[] = [];
    for (const el of observed) {
      if (!el.hasAttribute("data-in") && tokens(el).some((t) => ENTRANCES.has(t))) pending.push(el);
    }
    if (!pending.length) return;
    const verdicts = pending.map((el) =>
      viewVerdict(el.getBoundingClientRect(), window.innerWidth, window.innerHeight),
    );
    pending.forEach((el, i) => {
      const v = verdicts[i];
      if (v === "wait") return;
      const list = tokens(el);
      el.setAttribute("data-in", "");
      if (v === "seen" && list.includes("runner")) runLine(el);
      if (!list.includes("live") && !list.includes("moment")) {
        io.unobserve(el);
        observed.delete(el);
      }
    });
  };

  /* The marker sweep for every highlighted word: the runtime gives its heading the `mark` token. */
  const markHeadings = () => {
    for (const hl of document.querySelectorAll(".ld-hl:not([data-t])")) {
      if (hl.closest('header:not(.ld-head), nav, [role="dialog"], [data-motion~="mark"]')) continue;
      const host = hl.closest("h1, h2, h3, h4, .ld-display, .ld-h1, .ld-h2") ?? hl.parentElement;
      if (!host || host.hasAttribute("data-in")) continue;
      const list = tokens(host).filter((t) => t !== "otp");
      if (!list.includes("mark")) host.setAttribute("data-motion", [...list, "mark"].join(" "));
    }
  };

  /* Codes of a generated screen: a shown code (its "Expires in" chip follows) or one being typed
     (a hint with the check follows). A code inside a role card's moment plays with the card. */
  const markCodes = () => {
    for (const code of document.querySelectorAll(".axl .otp:not([data-otp])")) {
      if (code.closest('[data-motion~="moment"]')) continue;
      const typed = [...code.parentElement!.children].some((c) => c.classList.contains("hint"));
      code.setAttribute("data-otp", typed ? "typed" : "shown");
    }
  };

  const scan = () => {
    for (const el of observed) {
      if (!el.isConnected) {
        io.unobserve(el);
        observed.delete(el);
        ratios.delete(el);
        waiting.delete(el);
      }
    }
    markHeadings();
    markCodes();
    for (const el of document.querySelectorAll("[data-motion], [data-otp]")) {
      if (observed.has(el)) continue;
      const list = tokens(el);
      // an element that already entered (first window) is still watched for live and moment
      if (el.hasAttribute("data-in") && !list.includes("live") && !list.includes("moment")) {
        continue;
      }
      prepMark(el, list);
      observed.add(el);
      io.observe(el);
    }
    pickLive();
  };

  /* A marker sweep copies its word into `data-t` (the ::after copy reads it). */
  function prepMark(el: Element, list: string[]) {
    if (!list.includes("mark")) return;
    const marks = el.classList.contains("ld-hl") ? [el] : el.querySelectorAll(".ld-hl");
    for (const hl of marks) {
      if (!hl.hasAttribute("data-t")) hl.setAttribute("data-t", hl.textContent ?? "");
    }
  }

  /* What is in the first window when the runtime starts was already painted in its settled state
     (server render). Its entrance must not hide it and play: it is marked entered and the
     animations that marking creates land on their end state in this same task, before the page is
     painted again. A page's hero (`#hero`) is marked as a whole: its wipe, lines and rows are
     already playing from first paint (motion.css, "first window"), and the marking only hands
     them over. Everything below the fold keeps the hidden start state and plays once on arrival.
     Reads first (every rect in one layout), then the writes, then one finish. */
  const settleFirstView = () => {
    markHeadings();
    markCodes();
    const entering = [...document.querySelectorAll("[data-motion], [data-otp]")].filter(
      (el) => !el.hasAttribute("data-in") && tokens(el).some((t) => ENTRANCES.has(t)),
    );
    const moments = [...document.querySelectorAll('[data-motion~="moment"]:not([data-played])')];
    const asked = [...document.querySelectorAll("[data-ld-enter]:not([data-ld-in])")];
    const hero = (el: Element) => el.closest("#hero") !== null;
    const enteringIn = entering.map(
      (el) => hero(el) || rectInFirstView(el.getBoundingClientRect()),
    );
    const momentsIn = moments.map((el) => rectInFirstView(el.getBoundingClientRect()));
    const askedIn = asked.map((el) => rectInFirstView(el.getBoundingClientRect()));
    settleWhile(() => {
      entering.forEach((el, i) => {
        if (!enteringIn[i]) return;
        prepMark(el, tokens(el));
        el.setAttribute("data-in", "");
      });
      moments.forEach((el, i) => {
        if (momentsIn[i]) el.setAttribute("data-played", "");
      });
      asked.forEach((el, i) => {
        if (askedIn[i]) el.setAttribute("data-ld-in", "");
      });
    });
  };

  let queued = 0;
  const mo = new MutationObserver(() => {
    if (queued) return;
    queued = requestAnimationFrame(() => {
      queued = 0;
      scan();
    });
  });

  let scrollQueued = 0;
  const onScroll = () => {
    if (scrollQueued || ratios.size < 2) return;
    scrollQueued = requestAnimationFrame(() => {
      scrollQueued = 0;
      pickLive();
    });
  };
  const onOver = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    const el = (e.target as Element | null)?.closest?.('[data-motion~="live"]') ?? null;
    if (el === hovered) return;
    hovered = el;
    pickLive();
  };
  const onLeave = () => {
    if (!hovered) return;
    hovered = null;
    pickLive();
  };

  /* A shown code counts down by the minute while it is on screen and the tab is visible. */
  const minute = window.setInterval(() => {
    if (document.hidden) return;
    for (const chip of document.querySelectorAll(
      ".axl .otp[data-otp][data-in] ~ .st, [data-otp][data-in] .ld-otp-exp, " +
        '[data-motion~="moment"][data-played] .axl .otp ~ .st',
    )) {
      const r = chip.getBoundingClientRect();
      if (r.bottom > 0 && r.top < window.innerHeight) tickExpiry(chip);
    }
  }, 60_000);

  const onVisibility = () => {
    pickLive();
    nextMoment();
  };
  const onReduce = () => {
    if (reduce.matches) teardown();
  };

  function teardown() {
    io.disconnect();
    mo.disconnect();
    if (queued) cancelAnimationFrame(queued);
    if (scrollQueued) cancelAnimationFrame(scrollQueued);
    window.clearTimeout(momentTimer);
    window.clearInterval(minute);
    document.removeEventListener("visibilitychange", onVisibility);
    document.removeEventListener("pointerover", onOver);
    document.removeEventListener("pointerover", replay);
    document.removeEventListener("focusin", replay);
    document.documentElement.removeEventListener("pointerleave", onLeave);
    window.removeEventListener("scroll", onScroll);
    stopSettled();
    reduce.removeEventListener("change", onReduce);
    live?.removeAttribute("data-live");
    stopEnter();
    html.removeAttribute("data-motion-ready");
  }

  // before the flag, so no hidden start state is ever computed for what is already on screen
  settleFirstView();
  html.setAttribute("data-motion-ready", "");
  // The generic enter runtime (frames, cards, numbers; ./enter-client): same rules, same flag.
  const stopEnter = startEnter();
  scan();
  const stopSettled = onViewSettled(sweepEntrances);
  mo.observe(document.body, { childList: true, subtree: true });
  document.addEventListener("visibilitychange", onVisibility);
  document.addEventListener("pointerover", onOver, { passive: true });
  document.addEventListener("pointerover", replay, { passive: true });
  document.addEventListener("focusin", replay);
  document.documentElement.addEventListener("pointerleave", onLeave);
  window.addEventListener("scroll", onScroll, { passive: true });
  reduce.addEventListener("change", onReduce);
  return teardown;
}
