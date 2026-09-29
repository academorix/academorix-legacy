"use client";

import { Pause, Play } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import type { DayTimelineSection } from "@/lib/marketing/content";

import { Status } from "../badge";
import { Pictogram } from "../pictogram";
import { useSiteCopy } from "../../site/site-copy";

const STEP_MS = 3600;

/** Small illustrative vignettes, one per step key. Unknown keys render nothing. */
const VIGNETTES: Record<string, () => ReactNode> = {
  registration: () => (
    <div className="flex flex-col gap-2 text-[12px]">
      <p className="font-semibold">New registration · U10 Swim</p>
      <div className="grid grid-cols-2 gap-2">
        <span className="rounded-(--radius) bg-surface-secondary px-2 py-1.5">Lina, 9</span>
        <span className="rounded-(--radius) bg-surface-secondary px-2 py-1.5">Tue & Thu 16:00</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Status kind="ok">Consent recorded</Status>
        <Status kind="ok">Medical card added</Status>
      </div>
    </div>
  ),
  session: () => (
    <div className="flex flex-col gap-2 text-[12px]">
      <p className="font-semibold">U12 Squad · Training · Pitch 2</p>
      <div className="flex gap-1.5 whitespace-nowrap">
        <span className="rounded-full bg-accent-soft px-2 py-0.5 font-semibold text-accent-soft-foreground">
          14 going
        </span>
        <span className="rounded-full bg-default px-2 py-0.5">2 not going</span>
        <span className="rounded-full bg-default px-2 py-0.5">1 no reply</span>
      </div>
      <p className="text-muted">Reminder sent at 15:00. One gentle chase, no more.</p>
    </div>
  ),
  attendance: () => (
    <div className="flex flex-col gap-1.5 text-[12px]">
      {[
        ["Omar", "Present"],
        ["Yousef", "Late"],
        ["Hana", "Excused"],
      ].map(([n, s]) => (
        <div
          key={n}
          className="flex items-center justify-between rounded-(--radius) bg-surface-secondary px-2 py-1.5"
        >
          <span>{n}</span>
          <Status kind={s === "Present" ? "ok" : s === "Late" ? "warning" : "info"}>{s}</Status>
        </div>
      ))}
      <p className="text-muted">Taken offline, synced at 17:52.</p>
    </div>
  ),
  progress: () => (
    <div className="flex flex-col gap-2 text-[12px]">
      <p className="font-semibold">Omar · assessment</p>
      {[
        ["Passing", 80, "+3"],
        ["Dribbling", 83, "+2"],
      ].map(([k, v, d]) => (
        <div key={String(k)} className="grid grid-cols-[64px_1fr_40px] items-center gap-2">
          <span className="text-muted">{k}</span>
          <span className="h-1.5 overflow-hidden rounded-[2px] bg-default">
            <span className="block h-full bg-mark" style={{ width: `${v}%` }} />
          </span>
          <span className="text-end font-semibold tabular-nums">
            {v} <span className="text-muted">{d}</span>
          </span>
        </div>
      ))}
      <p className="text-muted">Card updated for the family after the head coach's review.</p>
    </div>
  ),
  payment: () => (
    <div className="flex flex-col gap-2 text-[12px]">
      <div className="flex items-center justify-between">
        <span className="font-semibold">Term 2 · Omar</span>
        <span className="type-data">AED 546</span>
      </div>
      <Status className="self-start" kind="ok">
        Paid with Apple Pay · 21:14
      </Status>
      <p className="text-muted">
        Receipt to both guardians; the payer is charged, the other sees it.
      </p>
    </div>
  ),
};

/**
 * "A day at the academy" — five steps on a timeline. Auto-advances while on screen (with a
 * pause control, WCAG 2.2.2); every step is also a button. Under reduced motion nothing
 * auto-advances.
 */
export function DayTimeline({ section }: { section: DayTimelineSection }) {
  const labels = useSiteCopy().settings.labels.timeline;
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.4 });
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const playing = inView && !paused && !reduce;
  const steps = section.steps;

  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => setActive((a) => (a + 1) % steps.length), STEP_MS);
    return () => clearTimeout(t);
  }, [playing, active, steps.length]);

  const step = steps[active]!;
  const Vignette = VIGNETTES[step.key];

  return (
    <div ref={ref} className="flex flex-col gap-8">
      <div className="flex items-center justify-between gap-4">
        <p className="type-small text-muted" aria-live="polite">
          Step {active + 1} of {steps.length}: {step.title}
        </p>
        {!reduce ? (
          <button
            aria-label={paused ? labels.play : labels.pause}
            className="flex size-10 items-center justify-center rounded-(--radius) bg-surface-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            type="button"
            onClick={() => setPaused((p) => !p)}
          >
            {paused ? (
              <Play aria-hidden className="size-4" />
            ) : (
              <Pause aria-hidden className="size-4" />
            )}
          </button>
        ) : null}
      </div>

      <ol className="relative grid gap-3 md:grid-cols-5 md:gap-4">
        <span
          aria-hidden
          className="absolute start-5 top-5 bottom-5 w-0.5 bg-separator md:inset-x-5 md:top-5 md:bottom-auto md:h-0.5 md:w-auto"
        />
        <motion.span
          aria-hidden
          animate={{ scaleY: (active + 1) / steps.length }}
          className="absolute start-5 top-5 bottom-5 w-0.5 origin-top bg-mark md:hidden"
          initial={false}
          transition={{ duration: reduce ? 0 : 0.5, ease: [0.16, 1, 0.3, 1] }}
        />
        <motion.span
          aria-hidden
          animate={{ scaleX: (active + 1) / steps.length }}
          className="absolute inset-x-5 top-5 hidden h-0.5 origin-left bg-mark md:block rtl:origin-right"
          initial={false}
          transition={{ duration: reduce ? 0 : 0.5, ease: [0.16, 1, 0.3, 1] }}
        />
        {steps.map((s, i) => {
          const done = i <= active;
          return (
            <li key={s.key} className="relative">
              <button
                aria-current={i === active ? "step" : undefined}
                className={cn(
                  "flex w-full items-start gap-3 rounded-[6px] p-1 text-start md:flex-col",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                )}
                type="button"
                onClick={() => {
                  setActive(i);
                  setPaused(true);
                }}
              >
                <span
                  className={cn(
                    "relative z-[1] flex size-9 shrink-0 items-center justify-center rounded-full transition-colors duration-(--motion-quick)",
                    done
                      ? "bg-accent text-accent-foreground shadow-[0_0_0_1.5px_var(--keyline)]"
                      : "bg-surface text-muted shadow-(--surface-shadow)",
                  )}
                >
                  <Pictogram name={s.pictogram} size={16} />
                </span>
                <span className="flex flex-col">
                  <span className="type-data text-sm text-muted">{s.time}</span>
                  <span
                    className={cn("font-semibold", i === active ? "text-foreground" : "text-muted")}
                  >
                    {s.title}
                  </span>
                  <span className="text-xs text-muted">{s.who}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <div className="grid gap-6 rounded-[6px] bg-surface p-6 shadow-(--surface-shadow) md:grid-cols-[1fr_320px]">
        <AnimatePresence initial={false} mode="wait">
          <motion.div
            key={step.key}
            animate={{ opacity: 1, x: 0 }}
            className="flex flex-col gap-2"
            exit={{ opacity: 0, x: reduce ? 0 : -12 }}
            initial={{ opacity: 0, x: reduce ? 0 : 12 }}
            transition={{ duration: reduce ? 0 : 0.25 }}
          >
            <p className="type-label text-mark">
              {step.time} · {step.who}
            </p>
            <h3 className="type-h2">{step.title}</h3>
            <p className="text-muted">{step.body}</p>
          </motion.div>
        </AnimatePresence>
        <div aria-hidden className="rounded-[6px] bg-background p-4 shadow-(--surface-shadow)">
          {Vignette ? <Vignette /> : null}
        </div>
      </div>
    </div>
  );
}
