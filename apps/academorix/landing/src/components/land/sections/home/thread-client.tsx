"use client";

import { ArrowLeft, ArrowRight } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { cn } from "@heroui/styles";
import { useEffect, useRef, useState, type CSSProperties } from "react";

import type { HomeThreadSection } from "@/src/constants/marketing/content";

import { useDemoInView, useLoop } from "#components/land/kit/in-view";

/** The runner moves to the next stop every 4 s (PAGE-TYPES 13); the first move comes 1.2 s after it starts. */
const STEP_MS = 4000;

const fill = (s: string, v: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ""));

/**
 * The day thread's player, a looped product demo on the kit's in-view rule (`useDemoInView`, ui.md
 * 5g.11 "In view", ACA-2385): the line draws when the thread comes into view, the runner moves to
 * the next stop 1.2 s later and then every 4 s (the stop's square turns lime and its sentence
 * changes), and after the last stop it starts again at the first. It waits while the pointer or
 * focus is inside, the thread is off screen or the tab is hidden; coming back into view starts the
 * round again at the first stop. It stops for good when the visitor presses a stop, Previous or
 * Next. Under reduced motion it never moves and shows the first stop with the line drawn. The
 * sentence sits in an `aria-live` region.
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
  /** False once the visitor chose a stop: the runner then never moves by itself again. */
  const [auto, setAuto] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const demo = useDemoInView(box);
  const { entered, reduced, round } = demo;
  // A new round (the thread came back into view) starts again at the first stop.
  const [roundShown, setRoundShown] = useState(round);
  if (round !== roundShown) {
    setRoundShown(round);
    if (auto) setOpen(0);
  }
  const playing = auto && !reduced && last > 0;

  useLoop(demo, {
    every: STEP_MS,
    steps: playing ? undefined : 0,
    onStep: () => setOpen((o) => (o >= last ? 0 : o + 1)),
  });

  // On a phone the stops scroll sideways: keep the open one in view without moving the page.
  useEffect(() => {
    const sc = scroller.current;
    const btn = sc?.querySelectorAll<HTMLElement>(".h3t-stop")[open];
    if (!sc || !btn || sc.scrollWidth <= sc.clientWidth + 1) return;
    sc.scrollTo({
      left: btn.offsetLeft - (sc.clientWidth - btn.offsetWidth) / 2,
      behavior: reduced ? "auto" : "smooth",
    });
  }, [open, reduced]);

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
      data-play={playing && entered ? "" : undefined}
      data-seen={entered ? "" : undefined}
      role="group"
      style={{ "--p": p, "--n": stops.length } as CSSProperties}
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
          <Button
            aria-label={prev ? fill(labels.previousStop, { name: prev.title }) : labels.previous}
            isDisabled={!prev}
            size="sm"
            variant="ghost"
            onPress={() => go(open - 1)}
          >
            <ArrowLeft aria-hidden="true" className="size-3.5 rtl:-scale-x-100" />
            {labels.previous}
          </Button>
          <span className="text-[13px] text-muted tabular-nums">
            {fill(labels.count, { n: open + 1, total: stops.length })}
          </span>
          <Button
            aria-label={next ? fill(labels.nextStop, { name: next.title }) : labels.next}
            isDisabled={!next}
            size="sm"
            variant="ghost"
            onPress={() => go(open + 1)}
          >
            {labels.next}
            <ArrowRight aria-hidden="true" className="size-3.5 rtl:-scale-x-100" />
          </Button>
        </span>
      </div>
    </div>
  );
}
