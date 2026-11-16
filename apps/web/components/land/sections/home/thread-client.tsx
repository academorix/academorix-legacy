"use client";

import { ArrowLeft, ArrowRight } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { useEffect, useRef, useState, type CSSProperties } from "react";

import type { HomeThreadSection } from "@/lib/marketing/content";

/** The runner moves to the next stop every 4 s (PAGE-TYPES 13). */
const STEP_MS = 4000;

const fill = (s: string, v: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ""));

/** A small ghost button of the thread's note (every state spelled out). */
const GHOST =
  "inline-flex h-8 items-center gap-1.5 rounded-(--radius) border border-separator bg-transparent px-3 text-[14px] font-medium text-foreground transition-[background-color,border-color] duration-150 hover:bg-surface-secondary active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:pointer-events-none disabled:opacity-50 motion-reduce:active:scale-100";

/**
 * The day thread's player. One pass: the line draws when it comes into view, the runner fills it to
 * the next stop every 4 s (the stop's square turns lime and its sentence changes), then it rests on
 * the first stop. It waits while the pointer or focus is inside, the section is off screen or the tab
 * is hidden, and it stops for good when the visitor presses a stop, Previous or Next. Under reduced
 * motion it never plays and shows the first stop. The sentence sits in an `aria-live` region.
 */
export function ThreadPlayer({
  stops,
  labels,
  groupLabel,
}: {
  stops: HomeThreadSection["stops"];
  labels: HomeThreadSection["labels"];
  groupLabel: string;
}) {
  const last = stops.length - 1;
  const [open, setOpen] = useState(0);
  const [auto, setAuto] = useState(false);
  const [seen, setSeen] = useState(false);
  const [onScreen, setOnScreen] = useState(false);
  const [held, setHeld] = useState(false);
  const [hidden, setHidden] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        const on = Boolean(e?.isIntersecting && e.intersectionRatio >= 0.35);
        setOnScreen(on);
        if (on && !started.current) {
          started.current = true;
          setSeen(true);
          if (!reduced) setAuto(true);
        }
      },
      { threshold: [0, 0.35, 0.6] },
    );
    io.observe(el);
    const vis = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", vis);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", vis);
    };
  }, []);

  // The pass: 0 → last, one stop per step, then rest on the first stop.
  useEffect(() => {
    if (!auto || held || hidden || !onScreen || !seen) return;
    const t = window.setTimeout(
      () => {
        if (open >= last) {
          setAuto(false);
          setOpen(0);
        } else setOpen(open + 1);
      },
      // the line's own drawing (0.9 s) is part of the first step
      open === 0 ? STEP_MS + 900 : STEP_MS,
    );
    return () => window.clearTimeout(t);
  }, [auto, held, hidden, onScreen, seen, open, last]);

  // On a phone the stops scroll sideways: keep the open one in view without moving the page.
  useEffect(() => {
    const sc = scroller.current;
    const btn = sc?.querySelectorAll<HTMLElement>(".h3t-stop")[open];
    if (!sc || !btn || sc.scrollWidth <= sc.clientWidth + 1) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    sc.scrollTo({
      left: btn.offsetLeft - (sc.clientWidth - btn.offsetWidth) / 2,
      behavior: reduce ? "auto" : "smooth",
    });
  }, [open]);

  const go = (i: number) => {
    setAuto(false);
    setOpen(Math.min(Math.max(i, 0), last));
  };
  const stop = stops[open];
  if (!stop) return null;
  const prev = stops[open - 1];
  const next = stops[open + 1];
  const p = last > 0 ? open / last : 0;

  return (
    <div
      ref={box}
      aria-label={groupLabel}
      className="h3t"
      data-play={auto ? "" : undefined}
      data-seen={seen ? "" : undefined}
      role="group"
      style={{ "--p": p, "--n": stops.length } as CSSProperties}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHeld(false);
      }}
      onFocus={() => setHeld(true)}
      onPointerEnter={(e) => {
        if (e.pointerType !== "touch") setHeld(true);
      }}
      onPointerLeave={() => setHeld(false)}
    >
      <div ref={scroller} className="h3t-scroll">
        <div className="h3t-inner">
          <div aria-hidden="true" className="h3t-line">
            <span className="h3t-track" />
            <span className="h3t-fill" />
            <span className="h3t-runner">
              <span className="h3t-rg">
                <i />
                <i />
                <b />
              </span>
            </span>
          </div>
          <ol aria-label={labels.list} className="h3t-stops">
            {stops.map((s, i) => (
              <li key={s.key} className={cn("h3t-stop", i <= open && "done", i === open && "open")}>
                <button
                  aria-current={i === open ? "step" : undefined}
                  className="h3t-b ld-press"
                  type="button"
                  onClick={() => go(i)}
                >
                  <span aria-hidden="true" className="h3t-dot" />
                  <b className="h3t-t" dir="ltr">
                    {s.time}
                  </b>
                  <span className="h3t-n">{s.title}</span>
                  <span className="h3t-w">{s.who}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </div>
      <div className="h3t-note">
        <div aria-live="polite" className="h3t-say">
          <span key={stop.key} className="h3t-say-in flex min-w-0 flex-col gap-1.5">
            <span className="ld-label text-muted">
              <span dir="ltr">{stop.time}</span> · {stop.label}
            </span>
            <p className="ld-body">{stop.body}</p>
          </span>
        </div>
        <span className="h3t-pn">
          <button
            aria-label={prev ? fill(labels.previousStop, { name: prev.title }) : labels.previous}
            className={GHOST}
            disabled={!prev}
            type="button"
            onClick={() => go(open - 1)}
          >
            <ArrowLeft aria-hidden="true" className="size-3.5 rtl:-scale-x-100" />
            {labels.previous}
          </button>
          <span className="text-[13px] text-muted tabular-nums">
            {fill(labels.count, { n: open + 1, total: stops.length })}
          </span>
          <button
            aria-label={next ? fill(labels.nextStop, { name: next.title }) : labels.next}
            className={GHOST}
            disabled={!next}
            type="button"
            onClick={() => go(open + 1)}
          >
            {labels.next}
            <ArrowRight aria-hidden="true" className="size-3.5 rtl:-scale-x-100" />
          </button>
        </span>
      </div>
    </div>
  );
}
