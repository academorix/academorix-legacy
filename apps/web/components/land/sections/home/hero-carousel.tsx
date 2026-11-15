"use client";

import { Pause, Play } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

/** Six seconds a scene (owner spec, 14 Nov). The progress bar's animation times it. */
const SLIDE_MS = 6000;

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const fill = (template: string, n: number, total: number) =>
  template.replace("{n}", String(n)).replace("{total}", String(total));

export interface HeroTab {
  key: string;
  label: string;
  /** The line under the chosen tab (wide screens). */
  line?: string;
  /** The tab's pictogram (wide screens). */
  icon: ReactNode;
}

/**
 * The home hero's "See it as" carousel (owner spec, 14 Nov; canvas v22 LandHomeP1, LandHeroScenes
 * and LandHomePhoneP1). Wide screens: a vertical list of tabs, the chosen one with its line and a
 * lime bar that fills in 6 s, a pause button with "1 of 6", and the stage of fixed ratio where each
 * person's scene crossfades in. Phones: the persona chips in one scrolling row over the app rising
 * from the bottom edge; a swipe on the phone moves to the next person.
 *
 * It pauses while the pointer is over it, while focus is inside, while a finger is on it, while it
 * is off screen or the browser tab is hidden, and when the pause button is pressed. Under reduced
 * motion it stays on the first scene and only the tabs move it. Arrow keys (mirrored right to left)
 * step through the tabs. Every word and picture is rendered on the server and passed in.
 */
export function HeroCarousel({
  label,
  tabsLabel,
  controls,
  tabs,
  scenes,
  phones,
  phoneOrder,
  stage,
}: {
  /** The carousel's accessible name. */
  label: string;
  /** "See it as". */
  tabsLabel?: string;
  controls: { pause: string; play: string; count: string };
  tabs: readonly HeroTab[];
  /** Each person's scene on the wide stage (in `tabs` order). */
  scenes: readonly ReactNode[];
  /** Each person's scene in the phone's own hero (in `tabs` order). */
  phones: readonly ReactNode[];
  /** Indices of `tabs` in the order the phone's chips show them. */
  phoneOrder: readonly number[];
  /** What stays on the wide stage whatever the scene (the slant, the bars). */
  stage?: ReactNode;
}) {
  const n = tabs.length;
  const base = useId();
  const root = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const chipRefs = useRef<(HTMLButtonElement | null)[]>([]);
  /** The chosen tab on wide screens (an index of `tabs`). */
  const [wide, setWide] = useState(0);
  /** The chosen chip on a phone (a position in `phoneOrder`). */
  const [pos, setPos] = useState(0);
  const [still, setStill] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [touch, setTouch] = useState(false);
  const [away, setAway] = useState(false);
  const [hiddenTab, setHiddenTab] = useState(false);
  const swipe = useRef<{ x: number; y: number } | null>(null);

  // Reduced motion: the first scene and manual tabs only.
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const set = () => setStill(mq.matches);
    set();
    mq.addEventListener("change", set);
    return () => mq.removeEventListener("change", set);
  }, []);

  // Off screen or in a hidden browser tab: paused.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setAway(!e?.isIntersecting), { threshold: 0.2 });
    io.observe(el);
    const vis = () => setHiddenTab(document.hidden);
    document.addEventListener("visibilitychange", vis);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", vis);
    };
  }, []);

  const paused = still || stopped || hover || focus || touch || away || hiddenTab;
  const goWide = useCallback((i: number) => setWide(((i % n) + n) % n), [n]);
  const goPos = useCallback((p: number) => setPos(((p % n) + n) % n), [n]);
  const phoneIndex = phoneOrder[pos] ?? 0;

  // Keep the chosen chip in view in the phone's scrolling row (the row only, never the page).
  useEffect(() => {
    const chip = chipRefs.current[pos];
    const row = chip?.parentElement;
    if (!chip || !row || row.scrollWidth <= row.clientWidth) return;
    const rtl = getComputedStyle(row).direction === "rtl";
    const start = rtl ? row.scrollWidth - chip.offsetLeft - chip.offsetWidth : chip.offsetLeft;
    const offset = Math.max(0, start - (row.clientWidth - chip.offsetWidth) / 2);
    row.scrollTo({ left: rtl ? -offset : offset, behavior: reducedMotion() ? "auto" : "smooth" });
  }, [pos]);

  const onKey = (
    e: KeyboardEvent<HTMLDivElement>,
    current: number,
    go: (i: number) => void,
    refs: typeof tabRefs,
  ) => {
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    let next = current;
    if (e.key === (rtl ? "ArrowLeft" : "ArrowRight") || e.key === "ArrowDown") next = current + 1;
    else if (e.key === (rtl ? "ArrowRight" : "ArrowLeft") || e.key === "ArrowUp")
      next = current - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = n - 1;
    else return;
    e.preventDefault();
    const i = ((next % n) + n) % n;
    go(i);
    refs.current[i]?.focus();
  };

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse") return;
    setTouch(true);
    swipe.current = { x: e.clientX, y: e.clientY };
  };
  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    const s = swipe.current;
    swipe.current = null;
    setTouch(false);
    if (!s) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy)) return;
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    goPos(pos + (dx < 0 !== rtl ? 1 : -1));
  };

  /** The bar under the chosen tab or chip: it fills in 6 s, then the next scene comes. */
  const bar = (selected: boolean, current: number, onEnd: () => void) =>
    selected ? (
      <span aria-hidden="true" className="hs-bar">
        {still ? (
          <i className="is-full" />
        ) : (
          <i
            key={current}
            style={{
              animationDuration: `${SLIDE_MS}ms`,
              animationPlayState: paused ? "paused" : "running",
            }}
            onAnimationEnd={onEnd}
          />
        )}
      </span>
    ) : null;

  const slideProps = (on: boolean) =>
    on ? {} : { "aria-hidden": true as const, inert: true as const };

  const count = fill(controls.count, wide + 1, n);

  return (
    <div
      ref={root}
      aria-label={label}
      aria-roledescription="carousel"
      className="hs-root"
      role="region"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocus(false);
      }}
      onFocus={() => setFocus(true)}
      onPointerEnter={(e) => e.pointerType === "mouse" && setHover(true)}
      onPointerLeave={() => setHover(false)}
    >
      {/* Wide screens: the tabs beside the stage. */}
      <div className="hs-wide">
        <div className="hs-side">
          {tabsLabel ? (
            <p className="ld-label text-muted" id={`${base}-label`}>
              {tabsLabel}
            </p>
          ) : null}
          <div
            aria-labelledby={tabsLabel ? `${base}-label` : undefined}
            aria-orientation="vertical"
            className="hs-tabs"
            role="tablist"
            onKeyDown={(e) => onKey(e, wide, goWide, tabRefs)}
          >
            {tabs.map((t, i) => (
              <button
                key={t.key}
                ref={(el) => {
                  tabRefs.current[i] = el;
                }}
                aria-controls={`${base}-scene-${i}`}
                aria-selected={i === wide}
                className="hs-tab hover:[&:not([aria-selected=true])]:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                id={`${base}-tab-${i}`}
                role="tab"
                tabIndex={i === wide ? 0 : -1}
                type="button"
                onClick={() => goWide(i)}
              >
                {t.icon}
                <span className="hs-tab-l">{t.label}</span>
                {t.line ? <small>{t.line}</small> : null}
                {bar(i === wide, wide, () => goWide(wide + 1))}
              </button>
            ))}
          </div>
          <div className="hs-ctl">
            {still ? null : (
              <button
                aria-label={stopped ? controls.play : controls.pause}
                aria-pressed={stopped}
                className="hs-iconbtn hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                type="button"
                onClick={() => setStopped((s) => !s)}
              >
                {stopped ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
              </button>
            )}
            <span
              aria-live={paused ? "polite" : "off"}
              className="ld-small text-muted tabular-nums"
            >
              {count}
            </span>
          </div>
        </div>
        <div className="hs-stage">
          {stage}
          {scenes.map((s, i) => (
            <div
              key={tabs[i]?.key ?? i}
              aria-labelledby={`${base}-tab-${i}`}
              aria-roledescription="slide"
              className={cn("hs-scene", i === wide && "is-on")}
              id={`${base}-scene-${i}`}
              role="tabpanel"
              {...slideProps(i === wide)}
            >
              {s}
            </div>
          ))}
          <span aria-hidden="true" className="hs-count">
            {count}
          </span>
        </div>
      </div>

      {/* Phones: the chips in a scrolling row over the app rising from the bottom edge. */}
      <div className="hs-narrow">
        <div
          aria-label={tabsLabel ?? label}
          className="hs-chips"
          role="tablist"
          onKeyDown={(e) => onKey(e, pos, goPos, chipRefs)}
        >
          {phoneOrder.map((ti, p) => {
            const t = tabs[ti];
            if (!t) return null;
            return (
              <button
                key={t.key}
                ref={(el) => {
                  chipRefs.current[p] = el;
                }}
                aria-controls={`${base}-phone-${ti}`}
                aria-selected={p === pos}
                className="hs-chip hover:[&:not([aria-selected=true])]:bg-surface-tertiary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
                id={`${base}-chip-${ti}`}
                role="tab"
                tabIndex={p === pos ? 0 : -1}
                type="button"
                onClick={() => goPos(p)}
              >
                {t.label}
                {bar(p === pos, pos, () => goPos(pos + 1))}
              </button>
            );
          })}
        </div>
        <div
          className="hs-pwrap"
          onPointerCancel={() => {
            swipe.current = null;
            setTouch(false);
          }}
          onPointerDown={onDown}
          onPointerUp={onUp}
        >
          {phones.map((p, i) => (
            <div
              key={tabs[i]?.key ?? i}
              aria-labelledby={`${base}-chip-${i}`}
              aria-roledescription="slide"
              className={cn("hs-pscene", i === phoneIndex && "is-on")}
              id={`${base}-phone-${i}`}
              role="tabpanel"
              {...slideProps(i === phoneIndex)}
            >
              {p}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
