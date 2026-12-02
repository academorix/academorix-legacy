/**
 * The enter runtime (owner review 16 Nov, W1: "every element has motion, without hover"). Started
 * by `MotionRuntime` (./motion-client), once per page, with the same rules: never under
 * `prefers-reduced-motion`, every start state is applied only once `<html data-motion-ready>` is
 * set, an entrance plays once per page load (`data-ld-in` is never removed), and only transform,
 * opacity and clip move: no box ever changes size, so there is no layout shift.
 *
 * It does three things, none of which needs a page to ask:
 *
 * 1. Product frames (`LiveShot`'s `[data-ld-frame]`, the generated screens). Shortly before one
 *    scrolls into view it is read once and its parts are marked, generically (the markup is
 *    generated and never edited): a number that is a KPI counts up (./enter-format), a bar or
 *    progress fill grows from its start edge, a chart's line draws and its area fades in, and the
 *    rows, cards and chips of the screen come in with a short stagger. The static chrome of the
 *    screen (rail, top bar, tabs) stays still. When the frame is in view it plays: `data-ld-in`.
 * 2. The frame itself and the cards of a page. A `figure.ld-shot` and a card (a block with its own
 *    surface: a shadow, or a hairline and a radius) enters from 18 px under its place with a fade
 *    when it comes into view; a row of cards cascades 50 ms apart. A `[data-ld-enter]` on any
 *    element asks for the same.
 * 3. Big plain numbers on the page (never a price) count up when they come into view.
 *
 * First paint: the server render and a visit with no script show the settled page, and a runtime that
 * starts after hydration must not hide what is already on screen and play it again (a blink). So
 * what is inside the first window when the runtime starts is marked entered at once and its
 * entrance animations land on their end state in the same task (`settleWhile`, before the next
 * paint); only what is below the fold gets a hidden start state and plays once on arrival.
 *
 * The settled page never depends on the observers (ACA-2815): a part is hidden, and a number is set
 * to its start value, only once it is within 900 px of the window (the preparing observer), never
 * at boot, so a page whose observers never fire shows every number and part as it was rendered.
 * And a second check (`./settled-view`) reads the rect of every part still waiting after a scroll,
 * when a scroll ends, after a resize, a page show and a few moments after the start, and enters what
 * is on screen (or above it) when an observer missed it (a very fast scroll, a capture that jumps).
 *
 * The CSS is src/styles/land/enter.css. One IntersectionObserver plays, one prepares (900 px ahead),
 * one MutationObserver picks up what client navigation adds; the timers are the count-up's
 * requestAnimationFrame (about 800 ms) and the settled-view check's frame, all cancelled and
 * settled when the page tears down.
 */
import { countAt, easeOutCubic, isKpiLike, parseCountable, type Countable } from "./enter-format";
import { IN_VIEW_STEPS, meetsInView } from "./in-view";
import { onViewSettled, viewVerdict } from "./settled-view";

/** The screen of a live frame sits inside this box. */
const FRAME = "[data-ld-frame]";
/** What never gets the generic card entrance: it has its own, or it is chrome, or a layer. */
const OWN_MOTION =
  '[data-motion~="wipe"], [data-motion~="stagger"], [data-motion~="fan"], [data-motion~="rise"], [data-motion~="moment"], [data-motion~="live"], [data-ld-enter], [data-chapters], .sj-pin';
const CHROME = 'header, nav, footer, dialog, [role="dialog"], [data-ld-still], .lk-pbar, .ld-mega';
/** Parts of a captured screen that are the console's static chrome: never moved. */
const STILL_CLASS =
  /(?:^|[\s_-])(?:rail|side|sidebar|nav|menu|tab|tabs|crumb|top|seg|toolbar|tabbar|head|header|brand|sbar|dots)(?:$|[\s_-])/i;
const NOT_CARD =
  "button, a.button, input, select, textarea, label, summary, [role='button'], .ld-shot, .ld-browser, .ld-phone, .lk-lift";
const FRAME_WRAPPER = ".ld-browser, .ld-phoneframe, .ld-stage, .ld-email";
const FRAMES = ".ld-shot, .ld-browser, .ld-phonebody, .lk-lift, .ld-stage";
const CARD_CLASS = /(?:^|[\s_-])(?:card|tile|panel|kpi|toast|push|notif|sheet|stat)(?:$|[\s_-])/i;

const COUNT_MS = 820;
const STEP_MS = 46;
const MAX_ROWS = 44;
const MAX_COUNTS = 14;

interface Count {
  node: Text;
  host: HTMLElement;
  c: Countable;
  /** Width kept while the digits change (px), so the neighbours never jiggle. */
  width: number;
}

function fontPx(el: Element): number {
  return parseFloat(getComputedStyle(el).fontSize) || 0;
}

/** Text nodes whose text could be a number, under `root`. */
function numberNodes(root: Element): Text[] {
  const out: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const v = n.nodeValue ?? "";
    if (v.length > 18 || !/\d/.test(v)) continue;
    out.push(n as Text);
  }
  return out;
}

/**
 * Is this stroke a check mark: a polyline of three points, or a path of two straight segments,
 * that goes down to a corner and then up and away to the end? Small, stroked, never filled.
 */
function isTick(g: SVGGeometryElement): boolean {
  const cs = getComputedStyle(g);
  if (cs.stroke === "none" || cs.fill !== "none") return false;
  if (g.tagName.toLowerCase() === "polyline") {
    const pts = (g.getAttribute("points") ?? "")
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (pts.length !== 6 || pts.some((n) => !Number.isFinite(n))) return false;
    const [x0, y0, x1, y1, x2, y2] = pts as [number, number, number, number, number, number];
    return x0 < x1 && x1 < x2 && y1 > y0 && y1 > y2 && y2 < y0;
  }
  const d = g.getAttribute("d") ?? "";
  if ((d.match(/[a-zA-Z]/g) ?? []).length !== 3 || !/^\s*M/i.test(d)) return false;
  try {
    const len = g.getTotalLength();
    if (len < 6 || len > 60) return false;
    const a = g.getPointAtLength(0);
    const c = g.getPointAtLength(len);
    const b = g.getBBox();
    return c.x > a.x + 3 && c.y < a.y - 1 && b.y + b.height > Math.max(a.y, c.y) + 1.5;
  } catch {
    return false;
  }
}

/**
 * Does a box (already read with `getBoundingClientRect`) touch the first window? A box with a size
 * that has even one pixel in view counts, as a whole: a tall element settles entire, and its parts
 * below the fold do not animate later. Pure: callers read every rect first, then write.
 */
export function rectInFirstView(r: DOMRect): boolean {
  if (r.width === 0 || r.height === 0) return false;
  return r.top < window.innerHeight && r.bottom > 0 && r.left < window.innerWidth && r.right > 0;
}

/**
 * Run `write` (the attribute writes that mark elements entered) and land every finite animation
 * that those writes created on its end state, before the next paint. The page was painted
 * settled, so an entrance must not hide it and play again. Only animations that did not exist
 * before the writes are touched: an animation already running (a hero's first-paint entrance, a
 * decorative one) is left alone, and a loop (infinite) always is. One style flush before, one
 * after, for the whole batch.
 */
export function settleWhile(write: () => void): void {
  if (typeof document.getAnimations !== "function") return write();
  const before = new Set(document.getAnimations());
  write();
  for (const a of document.getAnimations()) {
    if (before.has(a)) continue;
    if (typeof CSSAnimation !== "undefined" && !(a instanceof CSSAnimation)) continue;
    if (a.effect?.getTiming().iterations === Infinity) continue;
    try {
      a.finish();
    } catch {
      /* an animation that cannot finish is left to play */
    }
  }
}

export function startEnter(): () => void {
  /** True only for the first scan: what is in the first window enters without playing. */
  let booting = false;
  const prepared = new WeakSet<Element>();
  const played = new WeakSet<Element>();
  const seen = new WeakSet<Element>();
  const counts = new WeakMap<Element, Count[]>();
  /** Every element holding armed counts, to settle them at teardown (a WeakMap cannot be walked). */
  const armed = new Set<Element>();
  const running = new Set<{ items: Count[]; t0: number; delay: number[]; done: boolean }>();
  const watched = new Set<Element>();
  let raf = 0;

  /* ------------------------------------------------------------------------------- count-up */

  const settle = (items: Count[]) => {
    for (const it of items) {
      it.node.nodeValue = it.c.raw;
      it.host.style.minWidth = "";
      it.host.removeAttribute("data-ld-counting");
      if (it.host.dataset.ldCuDisplay !== undefined) {
        it.host.style.display = it.host.dataset.ldCuDisplay;
        delete it.host.dataset.ldCuDisplay;
      }
      cleanReader(it.host);
    }
  };
  /** Page numbers: a screen reader keeps the real value while the digits run. */
  const cleanReader = (host: HTMLElement) => {
    const sr = host.previousElementSibling;
    if (!sr?.hasAttribute("data-ld-sr")) return;
    host.removeAttribute("aria-hidden");
    sr.remove();
  };
  const tick = (now: number) => {
    raf = 0;
    for (const job of running) {
      let open = 0;
      job.items.forEach((it, i) => {
        const p = (now - job.t0 - (job.delay[i] ?? 0)) / COUNT_MS;
        if (p >= 1) {
          if (it.node.nodeValue !== it.c.raw) {
            it.node.nodeValue = it.c.raw;
            it.host.style.minWidth = "";
            it.host.removeAttribute("data-ld-counting");
            if (it.host.dataset.ldCuDisplay !== undefined) {
              it.host.style.display = it.host.dataset.ldCuDisplay;
              delete it.host.dataset.ldCuDisplay;
            }
            cleanReader(it.host);
          }
          return;
        }
        open++;
        if (p > 0) it.node.nodeValue = countAt(it.c, easeOutCubic(p));
      });
      if (!open) {
        job.done = true;
        running.delete(job);
      }
    }
    if (running.size) raf = requestAnimationFrame(tick);
  };
  const startCounts = (items: Count[], base: number) => {
    if (!items.length) return;
    const t0 = performance.now() + base;
    running.add({ items, t0, delay: items.map((_, i) => i * 60), done: false });
    if (!raf) raf = requestAnimationFrame(tick);
  };
  /** Freeze the digits at their start value and keep the box as wide as the real number. */
  const arm = (it: Count, onPage: boolean) => {
    it.host.setAttribute("data-ld-counting", "");
    if (it.width > 0) {
      if (getComputedStyle(it.host).display === "inline") {
        it.host.dataset.ldCuDisplay = it.host.style.display;
        it.host.style.display = "inline-block";
      }
      it.host.style.minWidth = `${it.width}px`;
    }
    if (onPage) {
      it.host.setAttribute("aria-hidden", "true");
      const sr = document.createElement("span");
      sr.className = "sr-only";
      sr.setAttribute("data-ld-sr", "");
      sr.textContent = it.c.raw.trim();
      it.host.before(sr);
    }
    it.node.nodeValue = countAt(it.c, 0);
  };
  const collect = (root: Element, inFrame: boolean, max = MAX_COUNTS): Count[] => {
    const items: Count[] = [];
    const sizes = new Map<Element, number>();
    for (const node of numberNodes(root)) {
      const host = node.parentElement;
      if (!host || !(host instanceof HTMLElement)) continue;
      if (
        host.closest('[data-motion~="roll"], [data-ld-counting], svg, a, button, [data-ld-nocount]')
      )
        continue;
      if (!inFrame && host.closest(".axl")) continue;
      const c = parseCountable(node.nodeValue ?? "");
      if (!c) continue;
      let px = sizes.get(host);
      if (px === undefined) {
        px = fontPx(host);
        sizes.set(host, px);
      }
      if (
        !isKpiLike({
          text: node.nodeValue ?? "",
          fontPx: px,
          className: host.className?.toString?.() ?? "",
          tag: host.tagName,
          inFrame,
        })
      )
        continue;
      items.push({ node, host, c, width: 0 });
      if (items.length >= max) break;
    }
    // widths, read together (the final text is still in place)
    for (const it of items) it.width = it.host.getBoundingClientRect().width / scaleOf(it.host);
    return items;
  };
  /** How much a screen is scaled: layout px of an element vs its painted px. */
  const scaleOf = (el: HTMLElement) => {
    const w = el.offsetWidth;
    return w > 0 ? el.getBoundingClientRect().width / w || 1 : 1;
  };

  /**
   * A big plain number on the page: set to its start value only now, when it is about to be seen
   * (within the preparing window, or on arrival), never at boot. Until then the page holds the real
   * number, so a page that never plays it still states the true value (ACA-2815 item 5).
   */
  const armNumber = (host: Element) => {
    if (prepared.has(host) || played.has(host)) return;
    prepared.add(host);
    for (const it of counts.get(host) ?? []) arm(it, true);
  };

  /* ---------------------------------------------------------------------------------- frames */

  const prepareFrame = (box: HTMLElement) => {
    if (prepared.has(box)) return;
    prepared.add(box);
    const screen = box.querySelector<HTMLElement>(".axl");
    if (!screen) return;
    const k = box.offsetWidth ? box.getBoundingClientRect().width / box.offsetWidth : 1;
    const unit = (n: number) => n / (k || 1);

    // read everything first, write once
    const bars: { el: HTMLElement; axis: "x" | "y" }[] = [];
    const rows: { el: HTMLElement; top: number; left: number }[] = [];
    const draws: SVGGeometryElement[] = [];
    const areas: Element[] = [];
    const dots: Element[] = [];
    const svgBars: Element[] = [];

    // bars: an empty element sized in percent, or a thin fill inside a thin track
    for (const el of screen.querySelectorAll<HTMLElement>("*")) {
      if (el.closest("svg")) continue;
      if (el.childElementCount > 0 || el.textContent?.trim()) continue;
      const parent = el.parentElement;
      if (!parent || parent === screen) continue;
      const style = el.getAttribute("style") ?? "";
      const pct = /(?:^|;)\s*(width|height)\s*:\s*[\d.]+%/.exec(style);
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (w < 2 || h < 2) continue;
      if (pct?.[1] === "width" && h <= 22) bars.push({ el, axis: "x" });
      else if (pct?.[1] === "height" && w <= 80 && parent.offsetHeight > h + 1)
        bars.push({ el, axis: "y" });
      else if (
        !pct &&
        w >= h * 3 &&
        h <= 14 &&
        parent.offsetHeight <= 16 &&
        parent.offsetHeight >= h &&
        w < parent.offsetWidth * 0.995 &&
        !parent.textContent?.trim()
      ) {
        bars.push({ el, axis: "x" });
      }
    }

    // a signature: the stroke beside "Signed by" / "Signature" is written in real time, then the
    // "Signed" stamp and the "Signed by" line land (E4)
    const signs: { g: SVGGeometryElement; len: number }[] = [];
    const stamps: HTMLElement[] = [];
    for (const svg of screen.querySelectorAll<SVGSVGElement>("svg")) {
      const around = svg.parentElement?.textContent ?? "";
      if (!/signed by|signature/i.test(around) || unit(svg.getBoundingClientRect().width) < 60)
        continue;
      for (const g of svg.querySelectorAll<SVGGeometryElement>("path, polyline")) {
        const cs = getComputedStyle(g);
        if (cs.stroke === "none" || cs.fill !== "none") continue;
        try {
          const len = g.getTotalLength();
          if (len >= 40) signs.push({ g, len });
        } catch {
          /* not a geometry element */
        }
      }
    }
    if (signs.length) {
      for (const el of screen.querySelectorAll<HTMLElement>(".st-ok, .st, .cap, small, b")) {
        const t = (el.textContent ?? "").trim();
        if (el.childElementCount <= 1 && /^(signed|signed by .*)$/i.test(t)) stamps.push(el);
      }
    }
    const signed = new Set(signs.map((x) => x.g));

    // check marks: a stroke of three points (down, then up and away) draws itself
    const ticks: SVGGeometryElement[] = [];
    for (const g of screen.querySelectorAll<SVGGeometryElement>("svg polyline, svg path")) {
      if (isTick(g) && !signs.some((x) => x.g === g)) ticks.push(g);
    }

    // charts: lines draw, areas fade, dots pop, columns grow
    for (const svg of screen.querySelectorAll<SVGSVGElement>("svg")) {
      if (svg.closest("button, .ic") || svg.classList.contains("ic")) continue;
      const r = svg.getBoundingClientRect();
      if (unit(r.width) < 90 || unit(r.height) < 24) continue;
      const lines: SVGGeometryElement[] = [];
      for (const g of svg.querySelectorAll<SVGGeometryElement>("path, polyline")) {
        const cs = getComputedStyle(g);
        if (cs.stroke === "none" || cs.fill !== "none" || parseFloat(cs.strokeWidth) < 0.5)
          continue;
        if (cs.strokeDasharray !== "none") continue;
        let len = 0;
        try {
          len = g.getTotalLength();
        } catch {
          continue;
        }
        const b = g.getBBox();
        if (len < 60 || b.height < 6 || b.width < 30 || signed.has(g)) continue;
        lines.push(g);
      }
      const rects = [...svg.querySelectorAll<SVGRectElement>("rect")].filter((rc) => {
        const cs = getComputedStyle(rc);
        const bw = rc.getBBox();
        return (
          cs.fill !== "none" &&
          bw.width > 1 &&
          bw.width <= unit(r.width) * 0.2 &&
          bw.height >= 3 &&
          bw.height < unit(r.height) * 0.98
        );
      });
      const widths = new Map<number, number>();
      for (const rc of rects) {
        const w = Math.round(rc.getBBox().width);
        widths.set(w, (widths.get(w) ?? 0) + 1);
      }
      const columns = rects.filter((rc) => (widths.get(Math.round(rc.getBBox().width)) ?? 0) >= 3);
      if (!lines.length && !columns.length) continue;
      draws.push(...lines);
      svgBars.push(...columns);
      if (lines.length) {
        for (const a of svg.querySelectorAll("path, polygon")) {
          if (lines.includes(a as SVGGeometryElement)) continue;
          const cs = getComputedStyle(a);
          if (cs.fill === "none" || cs.fill === "rgba(0, 0, 0, 0)") continue;
          const b = (a as SVGGraphicsElement).getBBox();
          if (b.width * b.height >= 600 && b.width >= 40) areas.push(a);
        }
        for (const c of svg.querySelectorAll<SVGCircleElement>("circle")) {
          if (c.r.baseVal.value <= 6) dots.push(c);
        }
      }
    }

    // rows, cards and chips: children that repeat, and blocks that are cards by name
    const taken = new Set<Element>();
    const consider = (el: HTMLElement) => {
      if (taken.has(el) || el.closest("svg")) return;
      const h = el.offsetHeight;
      const w = el.offsetWidth;
      if (h < 14 || h > 420 || w < 56) return;
      if (el.closest("thead, [data-ld-still]")) return;
      const cs = getComputedStyle(el);
      if (cs.display === "inline" || cs.position === "fixed" || cs.position === "sticky") return;
      taken.add(el);
      const r = el.getBoundingClientRect();
      rows.push({ el, top: r.top, left: r.left });
    };
    const walk = (parent: HTMLElement, depth: number) => {
      if (depth > 14 || parent.closest("svg")) return;
      const kids = [...parent.children].filter((c): c is HTMLElement => c instanceof HTMLElement);
      const stillParent =
        STILL_CLASS.test(parent.className?.toString?.() ?? "") ||
        /^(nav|aside|header|thead)$/i.test(parent.tagName);
      if (!stillParent && kids.length >= 2 && kids.length <= 60) {
        const sig = (c: HTMLElement) => `${c.tagName}.${c.className}`;
        const groups = new Map<string, HTMLElement[]>();
        for (const c of kids) groups.set(sig(c), [...(groups.get(sig(c)) ?? []), c]);
        for (const list of groups.values()) {
          const first = list[0]!;
          // a run of spans counts only when each is a block-sized part (a chip row, a card row)
          const worthy =
            first.tagName === "SPAN"
              ? first.offsetHeight >= 22
              : !/^(I|B|BR|SVG|IMG|SMALL|TD|TH)$/.test(first.tagName);
          if (list.length >= 2 && worthy) for (const c of list) consider(c);
        }
      }
      for (const c of kids) {
        if (!stillParent && CARD_CLASS.test(c.className?.toString?.() ?? "") && c.children.length)
          consider(c);
        walk(c, depth + 1);
      }
    };
    walk(screen, 0);

    const items = collect(screen, true);

    // write: marks and delays
    const wipe = box.closest('[data-motion~="wipe"]') ? 520 : 0;
    box.style.setProperty("--ld-base", `${wipe}ms`);
    bars.forEach(({ el, axis }, i) => {
      el.setAttribute("data-ld-bar", axis);
      el.style.setProperty("--ld-d", `${180 + Math.min(i, 14) * 50}ms`);
    });
    draws.forEach((g, i) => {
      if (!g.hasAttribute("pathLength")) g.setAttribute("pathLength", "1");
      g.setAttribute("data-ld-draw", "");
      (g as SVGElement).style.setProperty("--ld-d", `${160 + i * 140}ms`);
    });
    let signEnd = 0;
    for (const { g, len } of signs) {
      const dur = Math.round(Math.min(2200, Math.max(1100, len * 9)));
      if (!g.hasAttribute("pathLength")) g.setAttribute("pathLength", "1");
      g.setAttribute("data-ld-draw", "sign");
      g.style.setProperty("--ld-d", "520ms");
      g.style.setProperty("--ld-dur", `${dur}ms`);
      signEnd = Math.max(signEnd, 520 + dur);
    }
    stamps.forEach((el, i) => {
      el.setAttribute("data-ld-stamp", "");
      el.style.setProperty("--ld-d", `${signEnd + 60 + i * 140}ms`);
    });
    ticks.forEach((g, i) => {
      if (!g.hasAttribute("pathLength")) g.setAttribute("pathLength", "1");
      g.setAttribute("data-ld-draw", "tick");
      (g as SVGElement).style.setProperty("--ld-d", `${300 + Math.min(i, 8) * 110}ms`);
    });
    areas.forEach((a, i) => {
      a.setAttribute("data-ld-area", "");
      (a as SVGElement).style.setProperty("--ld-d", `${520 + i * 120}ms`);
    });
    dots.forEach((c, i) => {
      c.setAttribute("data-ld-dot", "");
      (c as SVGElement).style.setProperty("--ld-d", `${700 + Math.min(i, 20) * 45}ms`);
    });
    svgBars.forEach((rc, i) => {
      rc.setAttribute("data-ld-col", "");
      (rc as SVGElement).style.setProperty("--ld-d", `${180 + Math.min(i, 16) * 45}ms`);
    });
    rows.sort((a, b) => Math.round(a.top / 10) - Math.round(b.top / 10) || a.left - b.left);
    const marked = rows.slice(0, MAX_ROWS);
    marked.forEach(({ el }, i) => {
      el.setAttribute(
        "data-ld-e",
        marked.some((r) => r.el !== el && r.el.contains(el)) ? "in" : "",
      );
      el.style.setProperty("--ld-d", `${120 + Math.min(i, 16) * STEP_MS}ms`);
    });
    for (const it of items) arm(it, false);
    if (items.length) {
      counts.set(box, items);
      armed.add(box);
    }
  };

  const playFrame = (box: HTMLElement, instant: boolean) => {
    if (played.has(box)) return;
    played.add(box);
    prepareFrame(box);
    box.setAttribute("data-ld-in", "");
    const items = counts.get(box);
    if (!items) return;
    if (instant) settle(items);
    else startCounts(items, parseFloat(box.style.getPropertyValue("--ld-base")) || 0);
  };

  /* ------------------------------------------------------------------------------------ page */

  const playPageNumber = (host: Element, instant: boolean) => {
    if (played.has(host)) return;
    const items = counts.get(host);
    if (!items) {
      played.add(host);
      return;
    }
    if (instant) {
      played.add(host);
      settle(items);
      return;
    }
    // arrived without being prepared (a jump): start from its start value now, then count
    armNumber(host);
    played.add(host);
    startCounts(items, 0);
  };

  /** Enter one part (the observer's verdict, or the settled-view check's): played once. */
  const reveal = (el: Element, instant: boolean) => {
    if (el.matches(FRAME)) playFrame(el as HTMLElement, instant);
    else if (counts.has(el)) playPageNumber(el, instant);
    if (!el.hasAttribute("data-ld-in")) el.setAttribute("data-ld-in", "");
    ioPlay.unobserve(el);
    ioPrep.unobserve(el);
    watched.delete(el);
  };

  const ioPlay = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        const passed = !entry.isIntersecting && entry.boundingClientRect.bottom <= 0;
        // the one in-view rule (./in-view, ui.md 5g.11): 25 % of the element or 200 px of it
        const seenEnough =
          entry.isIntersecting &&
          meetsInView(entry.intersectionRect.height, entry.boundingClientRect.height);
        if (!seenEnough && !passed) continue;
        reveal(el, passed);
      }
    },
    { threshold: [...IN_VIEW_STEPS] },
  );
  const ioPrep = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const el = entry.target as HTMLElement;
        ioPrep.unobserve(el);
        if (el.matches(FRAME)) prepareFrame(el);
        else if (counts.has(el)) armNumber(el);
      }
    },
    { rootMargin: "900px 0px 900px 0px" },
  );

  /** Start watching an element: the one observer plays it once when it comes into view. */
  const watch = (el: Element, kind: "frame" | "enter" | "number") => {
    watched.add(el);
    if (kind !== "enter") ioPrep.observe(el);
    ioPlay.observe(el);
  };
  /** Already painted settled: entered at once, no replay (see `settleWhile`). */
  const enterNow = (el: Element) => {
    if (el.matches(FRAME)) playFrame(el as HTMLElement, true);
    else if (counts.has(el)) playPageNumber(el, true);
    el.setAttribute("data-ld-in", "");
  };
  /** The first scan only collects: what is in the first window is decided after, reads first. */
  const bootQueue: Array<[Element, "frame" | "enter" | "number"]> = [];

  const observe = (el: Element, kind: "frame" | "enter" | "number") => {
    if (watched.has(el) || el.hasAttribute("data-ld-in")) return;
    if (booting) bootQueue.push([el, kind]);
    else watch(el, kind);
  };

  /** Is this block a card: its own surface (a shadow, or a hairline and a radius, on a fill)? */
  const isCard = (el: HTMLElement): boolean => {
    const cs = getComputedStyle(el);
    if (cs.position === "fixed" || cs.position === "sticky" || cs.display === "inline")
      return false;
    const bg = cs.backgroundColor;
    const filled = bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent";
    const radius = parseFloat(cs.borderTopLeftRadius) || 0;
    const shadowed = cs.boxShadow !== "none";
    const hairline = parseFloat(cs.borderTopWidth) >= 1 && cs.borderTopStyle !== "none";
    if (!(shadowed || (hairline && radius >= 8)) || !(filled || shadowed)) return false;
    if (radius < 6) return false;
    return true;
  };

  const scanPage = () => {
    const main = document.getElementById("main");
    if (!main) return;
    // product frames: the box that holds a generated screen, and the figure around a picture
    for (const box of main.querySelectorAll<HTMLElement>(FRAME)) {
      if (seen.has(box)) continue;
      seen.add(box);
      observe(box, "frame");
    }
    // the frame itself: the figure of a picture, or the window / phone / stage around a screen
    const wrappers = new Set<HTMLElement>(main.querySelectorAll<HTMLElement>("figure.ld-shot"));
    for (const box of main.querySelectorAll<HTMLElement>(FRAME)) {
      const w = box.closest<HTMLElement>(FRAME_WRAPPER);
      if (w && !w.closest("figure.ld-shot")) wrappers.add(w);
    }
    for (const w of main.querySelectorAll<HTMLElement>(
      `${FRAME_WRAPPER}:not(:has([data-ld-frame]))`,
    )) {
      if (!w.closest("figure.ld-shot")) wrappers.add(w);
    }
    for (const fig of wrappers) {
      if (
        seen.has(fig) ||
        fig.closest(OWN_MOTION) ||
        fig.closest(".lk-lift, .lk-pbar, header, nav, dialog")
      )
        continue;
      seen.add(fig);
      fig.setAttribute("data-ld-enter", "frame");
      observe(fig, "enter");
    }
    for (const el of main.querySelectorAll<HTMLElement>("[data-ld-enter]")) {
      if (seen.has(el)) continue;
      seen.add(el);
      observe(el, "enter");
    }
    // cards: blocks with their own surface, outermost only, a row cascading left to right. Size
    // first (one layout), then the surface, then where the block sits.
    const fresh: HTMLElement[] = [];
    for (const el of main.querySelectorAll<HTMLElement>(
      "li, article, a, div, section, details, figure, aside, form, blockquote",
    )) {
      if (seen.has(el)) continue;
      seen.add(el);
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (w < 140 || w > 820 || h < 64 || h > 900) continue;
      if (!isCard(el)) continue;
      if (el.matches(NOT_CARD) || el.closest(`.axl, svg, ${CHROME}, ${OWN_MOTION}, ${FRAMES}`))
        continue;
      if (fresh.some((p) => p.contains(el))) continue;
      fresh.push(el);
    }
    const tops = fresh.map((el) => el.getBoundingClientRect());
    fresh.forEach((el, i) => {
      const mates = fresh.filter(
        (o, j) =>
          o !== el && Math.abs(tops[j]!.top - tops[i]!.top) < 12 && tops[j]!.left < tops[i]!.left,
      );
      el.setAttribute("data-ld-enter", "card");
      el.style.setProperty("--ld-i", String(Math.min(mates.length, 5)));
      observe(el, "enter");
    });
    // big plain numbers on the page (never a price): each counts when it comes into view
    for (const it of collect(main, false, 80)) {
      if (seen.has(it.host)) continue;
      seen.add(it.host);
      counts.set(it.host, [it]);
      armed.add(it.host);
      observe(it.host, "number");
    }
  };

  /**
   * The settled-view check (./settled-view): every part still waiting is read from its own rect
   * (all reads first), and the ones on screen or already above it are entered, as the observer
   * would have, so a missed observer never leaves a part hidden or a number at its start value.
   */
  const sweepWatched = () => {
    if (!watched.size) return;
    const list = [...watched];
    const verdicts = list.map((el) =>
      viewVerdict(el.getBoundingClientRect(), window.innerWidth, window.innerHeight),
    );
    list.forEach((el, i) => {
      const v = verdicts[i];
      if (v !== "wait") reveal(el, v === "passed");
    });
  };
  let stopSweep: (() => void) | null = null;

  let queued = 0;
  const mo = new MutationObserver(() => {
    if (queued) return;
    queued = requestAnimationFrame(() => {
      queued = 0;
      scanPage();
    });
  });

  const onReady = () => {
    booting = true;
    scanPage();
    booting = false;
    // reads first (one layout), then every write, then one finish: no recalc per element
    const inView = bootQueue.map(([el]) => rectInFirstView(el.getBoundingClientRect()));
    settleWhile(() => {
      bootQueue.forEach(([el, kind], i) => (inView[i] ? enterNow(el) : watch(el, kind)));
    });
    bootQueue.length = 0;
    mo.observe(document.body, { childList: true, subtree: true });
    stopSweep = onViewSettled(sweepWatched);
  };
  // a beat after hydration, so the scan never sits in front of the first paint
  const boot = window.setTimeout(onReady, 80);

  return () => {
    clearTimeout(boot);
    stopSweep?.();
    stopSweep = null;
    mo.disconnect();
    ioPlay.disconnect();
    ioPrep.disconnect();
    if (queued) cancelAnimationFrame(queued);
    if (raf) cancelAnimationFrame(raf);
    for (const job of running) settle(job.items);
    running.clear();
    // everything shown settled (a counting number ends on its text), and a start again (React's
    // dev double mount, or reduced motion switched off) plays what it finds as new
    for (const el of armed) {
      const items = counts.get(el);
      if (items) settle(items);
    }
    armed.clear();
    for (const el of document.querySelectorAll("[data-ld-in]")) el.removeAttribute("data-ld-in");
    for (const el of document.querySelectorAll("[data-ld-counting]")) {
      el.removeAttribute("data-ld-counting");
    }
  };
}
