"use client";

import { ArrowLeft, ArrowRight, Pause, Play } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import type { HoloCardView } from "./holo/card-model";
import { HoloCard } from "./holo/holo-card";

/** Which slide is on screen, for parts of a scene that move when it arrives (the athlete's card). */
const SlideContext = createContext<{ index: number; still: boolean }>({ index: 0, still: true });

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The athlete's scene: the real player card on its stage. When the slide arrives it turns over once
 * and back (not under reduced motion); a press turns it as anywhere else on the site.
 */
export function SceneCard({
  view,
  slide,
  pbLabel,
  label,
}: {
  view: HoloCardView;
  slide: number;
  pbLabel: string;
  label: { front: string; back: string };
}) {
  const { index, still } = useContext(SlideContext);
  const [flipped, setFlipped] = useState(false);
  const active = index === slide;
  useEffect(() => {
    setFlipped(false);
    if (!active || still) return;
    const a = window.setTimeout(() => setFlipped(true), 1400);
    const b = window.setTimeout(() => setFlipped(false), 3600);
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(b);
    };
  }, [active, still]);
  return (
    <HoloCard
      flipped={flipped}
      label={flipped ? label.front : label.back}
      pbLabel={pbLabel}
      tabIndex={active ? 0 : -1}
      view={view}
      onFlip={() => setFlipped((f) => !f)}
    />
  );
}

/** Six seconds a slide (owner spec, 14 Nov). The progress bar's animation times it. */
const SLIDE_MS = 6000;

/**
 * The home hero's "See it as" carousel (owner spec, 14 Nov evening). Six persona scenes on a stage
 * of fixed ratio advance every 6 s; the tabs are the carousel's tabs with a lime progress bar under
 * the chosen one. It pauses while the pointer is over it, while focus is inside, while it is off
 * screen or the tab is hidden, and when the pause button is pressed; under reduced motion it stays
 * on the first slide and only the tabs move it. Arrows and the arrow keys (mirrored right to left)
 * step through; on a phone the chips scroll in a row and a swipe on the phone moves the persona.
 *
 * Every word and picture is rendered on the server and passed in; this island keeps the index.
 */
export function HeroCarousel({
  label,
  tabsLabel,
  controls,
  tabs,
  panels,
  scenes,
  phones,
  captions,
}: {
  /** The carousel's accessible name. */
  label: string;
  /** "See it as". */
  tabsLabel?: string;
  controls: { previous: string; next: string; pause: string; play: string };
  tabs: readonly { key: string; label: string; icon: ReactNode }[];
  /** The words of each persona, beside the tabs (wide screens). */
  panels: readonly ReactNode[];
  /** Each persona's composed scene on the stage (wide screens). */
  scenes: readonly ReactNode[];
  /** Each persona's scene in the phone's own hero. */
  phones: readonly ReactNode[];
  captions: readonly (string | undefined)[];
}) {
  const n = tabs.length;
  const base = useId();
  const root = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const chipRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [index, setIndex] = useState(0);
  const [still, setStill] = useState(true);
  const [stopped, setStopped] = useState(false);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [touch, setTouch] = useState(false);
  const [away, setAway] = useState(false);
  const [hiddenTab, setHiddenTab] = useState(false);
  const swipe = useRef<{ x: number; y: number } | null>(null);

  // Reduced motion: the first slide and manual tabs only. Read after mount (server = still).
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const set = () => setStill(mq.matches);
    set();
    mq.addEventListener("change", set);
    return () => mq.removeEventListener("change", set);
  }, []);

  // Off screen or in a hidden tab: paused.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setAway(!e?.isIntersecting), { threshold: 0.25 });
    io.observe(el);
    const vis = () => setHiddenTab(document.hidden);
    document.addEventListener("visibilitychange", vis);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", vis);
    };
  }, []);

  const paused = still || stopped || hover || focus || touch || away || hiddenTab;

  const go = useCallback((i: number) => setIndex(((i % n) + n) % n), [n]);

  // Keep the chosen chip in view in the phone's scrolling row.
  useEffect(() => {
    const chip = chipRefs.current[index];
    const row = chip?.parentElement;
    if (!chip || !row || row.scrollWidth <= row.clientWidth) return;
    const left = chip.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2;
    row.scrollTo({ left, behavior: reducedMotion() ? "auto" : "smooth" });
  }, [index]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>, refs: typeof tabRefs) => {
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    let next = index;
    if (e.key === (rtl ? "ArrowLeft" : "ArrowRight") || e.key === "ArrowDown") next = index + 1;
    else if (e.key === (rtl ? "ArrowRight" : "ArrowLeft") || e.key === "ArrowUp") next = index - 1;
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
    go(index + (dx < 0 !== rtl ? 1 : -1));
  };

  /** The bar under the chosen tab: it fills in 6 s, then the next slide comes. */
  const progress = (i: number) =>
    i === index && !still ? (
      <span aria-hidden="true" className="hs-prog">
        <span
          key={`${index}`}
          className="hs-prog-fill"
          style={{
            animationDuration: `${SLIDE_MS}ms`,
            animationPlayState: paused ? "paused" : "running",
          }}
          onAnimationEnd={() => go(index + 1)}
        />
      </span>
    ) : i === index ? (
      <span aria-hidden="true" className="hs-prog">
        <span className="hs-prog-fill is-full" />
      </span>
    ) : null;

  const tabButton = (t: (typeof tabs)[number], i: number, chip: boolean) => (
    <button
      key={t.key}
      ref={(el) => {
        (chip ? chipRefs : tabRefs).current[i] = el;
      }}
      aria-controls={chip ? `${base}-phone-${i}` : `${base}-text-${i} ${base}-scene-${i}`}
      aria-selected={i === index}
      className={cn(
        chip ? "hs-chip" : "hs-tab",
        "hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
      )}
      id={`${base}-${chip ? "chip" : "tab"}-${i}`}
      role="tab"
      tabIndex={i === index ? 0 : -1}
      type="button"
      onClick={() => go(i)}
    >
      {chip ? null : t.icon}
      <span className="truncate">{t.label}</span>
      {progress(i)}
    </button>
  );

  const controlButtons = (
    <div className="hs-controls">
      <button
        aria-label={controls.previous}
        className="hs-ctl hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        type="button"
        onClick={() => go(index - 1)}
      >
        <ArrowLeft aria-hidden="true" className="rtl:-scale-x-100" />
      </button>
      {still ? null : (
        <button
          aria-label={stopped ? controls.play : controls.pause}
          className="hs-ctl hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          type="button"
          onClick={() => setStopped((s) => !s)}
        >
          {stopped ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
        </button>
      )}
      <button
        aria-label={controls.next}
        className="hs-ctl hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        type="button"
        onClick={() => go(index + 1)}
      >
        <ArrowRight aria-hidden="true" className="rtl:-scale-x-100" />
      </button>
    </div>
  );

  const slideProps = (i: number) =>
    i === index ? {} : { "aria-hidden": true as const, inert: true as const };

  return (
    <SlideContext.Provider value={{ index, still }}>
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
        {/* Wide screens: the tabs and words beside the stage. */}
        <div className="hs-wide">
          <div className="hs-side">
            <div className="flex items-center justify-between gap-4">
              {tabsLabel ? (
                <p className="ld-label" id={`${base}-label`}>
                  {tabsLabel}
                </p>
              ) : (
                <span />
              )}
              {controlButtons}
            </div>
            <div
              aria-labelledby={tabsLabel ? `${base}-label` : undefined}
              className="hs-tabs"
              role="tablist"
              onKeyDown={(e) => onKey(e, tabRefs)}
            >
              {tabs.map((t, i) => tabButton(t, i, false))}
            </div>
            <div aria-live={paused ? "polite" : "off"} className="hs-panels">
              {panels.map((p, i) => (
                <div
                  key={tabs[i]?.key ?? i}
                  aria-labelledby={`${base}-tab-${i}`}
                  className={cn("hs-panel", i === index && "is-on")}
                  id={`${base}-text-${i}`}
                  role="tabpanel"
                  {...slideProps(i)}
                >
                  {p}
                </div>
              ))}
            </div>
          </div>
          <figure className="hs-figure">
            <div className="hs-stage">
              {scenes.map((s, i) => (
                <div
                  key={tabs[i]?.key ?? i}
                  aria-labelledby={`${base}-tab-${i}`}
                  aria-roledescription="slide"
                  className={cn("hs-scene", i === index && "is-on")}
                  id={`${base}-scene-${i}`}
                  role="tabpanel"
                  {...slideProps(i)}
                >
                  {s}
                </div>
              ))}
            </div>
            <figcaption className="ld-cap hs-cap">{captions[index]}</figcaption>
          </figure>
        </div>

        {/* Phones: the chips in a scrolling row over the app rising from the bottom edge. */}
        <div className="hs-narrow">
          <div className="hs-chiprow">
            <div
              aria-label={tabsLabel ?? label}
              className="hs-chips"
              role="tablist"
              onKeyDown={(e) => onKey(e, chipRefs)}
            >
              {tabs.map((t, i) => tabButton(t, i, true))}
            </div>
          </div>
          <div
            className="hs-peek"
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
                className={cn("hs-pscene", i === index && "is-on")}
                id={`${base}-phone-${i}`}
                role="tabpanel"
                {...slideProps(i)}
              >
                {p}
              </div>
            ))}
          </div>
        </div>
      </div>
    </SlideContext.Provider>
  );
}
