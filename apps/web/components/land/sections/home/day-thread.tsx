"use client";

import { ArrowLeft, ArrowRight } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { useState } from "react";

import type { HomeDaySection } from "@/lib/marketing/content";

import { Rail } from "../../kit/rail";

const fill = (s: string, v: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ""));

/** A small ghost button of the thread's note (every state spelled out). */
const GHOST =
  "inline-flex h-9 items-center gap-1.5 rounded-(--radius) border border-separator bg-transparent px-3 text-[14px] font-medium text-foreground transition-[background-color,border-color] duration-150 hover:bg-surface-secondary active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:pointer-events-none disabled:opacity-50 motion-reduce:active:scale-100";

/**
 * The day as one thread (board LandHome, "A day at the academy"): six stops on one line, the
 * stops before the open one done, the open one marked; a press on a stop, or previous / next,
 * opens it and its note says what happens there. Everything is readable without motion. The
 * stops are the kit's `Rail`: on a phone the row scrolls sideways with the fade and one nudge
 * (PAGE-TYPES 14); where all six fit, it is a plain row and the arrows are hidden.
 */
export function DayThread({
  stops,
  open: initial = 0,
  labels,
}: {
  stops: HomeDaySection["stops"];
  open?: number;
  labels: HomeDaySection["labels"];
}) {
  const [open, setOpen] = useState(Math.min(Math.max(initial, 0), stops.length - 1));
  const stop = stops[open];
  if (!stop) return null;
  const prev = stops[open - 1];
  const next = stops[open + 1];
  return (
    <div className="hd-thread">
      <Rail
        className="hd-sr"
        gap={8}
        labels={{ region: labels.list, previous: labels.previous, next: labels.next }}
      >
        {stops.map((s, i) => (
          <div key={s.key} className={cn("hd-stop", i < open && "done", i === open && "open")}>
            <button
              aria-current={i === open ? "step" : undefined}
              className="hd-stop-b ld-press"
              onClick={() => setOpen(i)}
              type="button"
            >
              <span aria-hidden="true" className="hd-dot" />
              <span className="hd-t" dir="ltr">
                {s.time}
              </span>
              <span className="hd-n">{s.title}</span>
              <span className="hd-w">{s.who}</span>
            </button>
          </div>
        ))}
      </Rail>
      <div className="hd-note">
        <div aria-live="polite" className="flex min-w-0 flex-col gap-1.5">
          <span className="ld-label text-muted">
            <span dir="ltr">{stop.time}</span> · {stop.title} · {stop.who}
          </span>
          <p className="ld-body">{stop.body}</p>
        </div>
        <span className="hd-pn">
          <button
            aria-label={prev ? fill(labels.previousStop, { name: prev.title }) : labels.previous}
            className={GHOST}
            disabled={!prev}
            onClick={() => setOpen(open - 1)}
            type="button"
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
            onClick={() => setOpen(open + 1)}
            type="button"
          >
            {labels.next}
            <ArrowRight aria-hidden="true" className="size-3.5 rtl:-scale-x-100" />
          </button>
        </span>
      </div>
    </div>
  );
}
