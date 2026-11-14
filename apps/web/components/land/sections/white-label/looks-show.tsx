"use client";

import { Check, Pause, Play } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { useEffect, useState } from "react";

import type { WlLooksSection, WlMockSite } from "@/lib/marketing/content";

import { BrowserFrame } from "../../kit/frames";
import { MiniSite } from "./mock";

const STEP_MS = 4000;

/**
 * The academy site in its three looks, one after another (cross-faded every four seconds), with a
 * button per look and a pause. Choosing a look stops the loop; with reduced motion it never runs.
 */
export function LooksShow({
  site,
  looks,
  label,
  pause,
  alt,
}: {
  site: WlMockSite;
  looks: WlLooksSection["looks"];
  label: string;
  pause: WlLooksSection["pause"];
  alt: string;
}) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [still, setStill] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setStill(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (!playing || still) return;
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % looks.length), STEP_MS);
    return () => window.clearInterval(timer);
  }, [playing, still, looks.length]);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div aria-label={alt} role="img">
        <BrowserFrame url={site.url}>
          <div className="wl-stack wl-c-aquatic">
            {looks.map((look, i) => (
              <div
                key={look.key}
                className={cn("wl-look", i === index ? "opacity-100" : "opacity-0")}
              >
                <MiniSite look={look.key} site={site} />
              </div>
            ))}
          </div>
        </BrowserFrame>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          aria-label={label}
          className="flex flex-wrap gap-1 rounded-(--radius-lg) bg-surface p-1.5 shadow-(--surface-shadow)"
          role="group"
        >
          {looks.map((look, i) => {
            const on = i === index;
            return (
              <button
                key={look.key}
                aria-pressed={on}
                className={cn(
                  "flex flex-col items-start gap-0.5 rounded-(--radius) px-3 py-2 text-start transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus active:scale-[0.98] motion-reduce:active:scale-100",
                  on ? "bg-accent-soft" : "hover:bg-surface-secondary active:bg-surface-tertiary",
                )}
                type="button"
                onClick={() => {
                  setIndex(i);
                  setPlaying(false);
                }}
              >
                <span
                  className={cn(
                    "flex items-center gap-1.5 text-sm",
                    on ? "font-bold" : "font-semibold",
                  )}
                >
                  {on ? <Check aria-hidden="true" className="size-3.5 text-mark" /> : null}
                  {look.label}
                </span>
                <span className="text-xs text-muted">{look.note}</span>
              </button>
            );
          })}
        </div>
        {still ? null : (
          <button
            aria-label={pause.label}
            aria-pressed={!playing}
            className="inline-flex h-9 items-center gap-2 rounded-full bg-surface px-3.5 text-[13px] font-semibold shadow-(--surface-shadow) transition-colors duration-150 hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus active:scale-[0.98]"
            type="button"
            onClick={() => setPlaying((p) => !p)}
          >
            {playing ? (
              <Pause aria-hidden="true" className="size-4" />
            ) : (
              <Play aria-hidden="true" className="size-4" />
            )}
            {playing ? pause.pause : pause.play}
          </button>
        )}
      </div>
    </div>
  );
}
