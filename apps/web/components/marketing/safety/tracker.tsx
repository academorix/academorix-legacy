"use client";

import { Check, Pause, Play, ArrowRotateLeft } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";

import type { TrackerStep } from "@/lib/marketing/content";

import { Phone } from "../phone";
import { Pictogram } from "../pictogram";
import { useTx } from "@/components/site/use-tx";

const STEP_MS = 1500;
const FIRST_MS = 700;

/**
 * The live session tracker, animated like a delivery tracker: each step completes in turn,
 * then a push notification drops in. Plays once when scrolled into view; a control pauses,
 * resumes or replays it (WCAG 2.2.2). With reduced motion it shows the completed state and
 * nothing moves.
 */
export function TrackerDemo({
  childName,
  sessionLabel,
  steps,
  toast,
  label,
}: {
  childName: string;
  sessionLabel: string;
  steps: TrackerStep[];
  toast: { app: string; title: string; body: string };
  label: string;
}) {
  const tx = useTx();
  const reduce = useReducedMotion() ?? false;
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.35 });
  const last = steps.length - 1;
  const [step, setStep] = useState(-1);
  const [playing, setPlaying] = useState(true);

  const reached = reduce ? last : step;
  const complete = reached >= last;

  useEffect(() => {
    if (reduce || !inView || !playing || step >= last) return;
    const t = setTimeout(() => setStep((s) => s + 1), step < 0 ? FIRST_MS : STEP_MS);
    return () => clearTimeout(t);
  }, [step, reduce, inView, playing, last]);

  const current = steps[Math.max(reached, 0)];
  const transition = reduce
    ? { duration: 0 }
    : { type: "spring" as const, stiffness: 320, damping: 30 };

  return (
    <div ref={ref} className="flex flex-col items-center gap-4">
      <div className="relative">
        <Phone className="max-[400px]:w-[244px]" label={label}>
          {/* Push notification */}
          <AnimatePresence initial={false}>
            {complete ? (
              <motion.div
                key="toast"
                animate={{ y: 0, opacity: 1 }}
                className="absolute inset-x-2 top-10 z-10 rounded-[14px] bg-surface/95 p-3 shadow-[0_12px_32px_-8px_oklch(0_0_0/0.5)] ring-1 ring-foreground/10 backdrop-blur"
                exit={{ y: -24, opacity: 0 }}
                initial={reduce ? false : { y: -72, opacity: 0 }}
                transition={transition}
              >
                <div className="flex items-center gap-2">
                  <span className="flex size-5 items-center justify-center rounded-[5px] bg-volt text-ink">
                    <Pictogram name="guardian" size={12} />
                  </span>
                  <span className="text-[10px] font-semibold tracking-wide text-muted uppercase">
                    {toast.app}
                  </span>
                  <span className="ms-auto text-[10px] text-muted">{tx("now")}</span>
                </div>
                <p className="mt-1.5 text-[12px] font-semibold">{toast.title}</p>
                <p className="text-[12px] leading-snug text-muted">{toast.body}</p>
              </motion.div>
            ) : null}
          </AnimatePresence>

          <p className="type-label text-muted">{tx("Live · today")}</p>
          <div className="flex items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-(--radius) bg-(--programme-team-soft) text-(--programme-team-soft-foreground)">
              <Pictogram name="athlete" size={22} />
            </span>
            <div className="min-w-0">
              <p className="font-display text-[26px] leading-none font-black italic">{childName}</p>
              <p className="truncate text-[11px] text-muted">{sessionLabel}</p>
            </div>
          </div>

          {/* Current status */}
          <div className="rounded-[6px] bg-night p-3 text-chalk ring-1 ring-chalk/10">
            <p className="type-label text-volt">{reached < 0 ? tx("Waiting") : tx("Now")}</p>
            <AnimatePresence initial={false} mode="wait">
              <motion.p
                key={reached}
                animate={{ opacity: 1, y: 0 }}
                className="mt-0.5 text-[17px] font-semibold"
                exit={{ opacity: 0, y: -6 }}
                initial={reduce ? false : { opacity: 0, y: 6 }}
                transition={{ duration: reduce ? 0 : 0.2 }}
              >
                {reached < 0 ? tx("Session starts 15:30") : current?.label}
              </motion.p>
            </AnimatePresence>
            <div className="mt-2 flex gap-1">
              {steps.map((s, i) => (
                <span key={s.key} className="h-1 flex-1 overflow-hidden rounded-full bg-chalk/15">
                  <motion.span
                    animate={{ scaleX: i <= reached ? 1 : 0 }}
                    className="block h-full origin-left bg-volt rtl:origin-right"
                    initial={false}
                    transition={reduce ? { duration: 0 } : { duration: 0.5, ease: "easeOut" }}
                  />
                </span>
              ))}
            </div>
          </div>

          {/* Step list */}
          <ol className="flex flex-col">
            {steps.map((s, i) => {
              const done = i <= reached;
              const next = i === reached + 1 && playing && !reduce;
              return (
                <li key={s.key} className="relative flex gap-3 pb-3 last:pb-0">
                  {i < last ? (
                    <span className="absolute start-[9px] top-5 bottom-0 w-0.5 bg-foreground/10">
                      <motion.span
                        animate={{ scaleY: i < reached ? 1 : 0 }}
                        className="block size-full origin-top bg-mark"
                        initial={false}
                        transition={reduce ? { duration: 0 } : { duration: 0.6, ease: "easeInOut" }}
                      />
                    </span>
                  ) : null}
                  <motion.span
                    animate={{ scale: done ? 1 : 0.85 }}
                    className={cn(
                      "relative z-[1] flex size-5 shrink-0 items-center justify-center rounded-full",
                      done
                        ? "bg-volt text-ink shadow-[0_0_0_1.5px_var(--keyline)]"
                        : "bg-surface ring-2 ring-foreground/20",
                    )}
                    initial={false}
                    transition={transition}
                  >
                    {done ? <Check className="size-3" /> : null}
                    {next ? (
                      <span className="absolute inset-0 animate-ping rounded-full bg-volt/40 motion-reduce:hidden" />
                    ) : null}
                  </motion.span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className={cn("text-[13px] font-semibold", !done && "text-muted")}>
                        {s.label}
                      </p>
                      <p
                        className={cn(
                          "text-[11px] tabular-nums",
                          done ? "text-foreground" : "text-muted/60",
                        )}
                      >
                        {done ? s.time : "--:--"}
                      </p>
                    </div>
                    <p className={cn("truncate text-[11px] text-muted", !done && "opacity-50")}>
                      {s.detail}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        </Phone>
      </div>

      {reduce ? null : (
        <button
          className="inline-flex items-center gap-1.5 rounded-(--radius) px-2 py-1 text-xs font-semibold text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          type="button"
          onClick={() => {
            if (complete) {
              setStep(-1);
              setPlaying(true);
            } else setPlaying((p) => !p);
          }}
        >
          {complete ? (
            <>
              <ArrowRotateLeft aria-hidden className="size-3.5 rtl:-scale-x-100" />{" "}
              {tx("Replay the tracker")}
            </>
          ) : playing ? (
            <>
              <Pause aria-hidden className="size-3.5" /> {tx("Pause the tracker")}
            </>
          ) : (
            <>
              <Play aria-hidden className="size-3.5" /> {tx("Resume the tracker")}
            </>
          )}
        </button>
      )}
    </div>
  );
}
