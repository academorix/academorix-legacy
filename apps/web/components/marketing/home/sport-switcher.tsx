"use client";

import type { PictogramName } from "@academorix/brand/pictograms";
import { ArrowRight } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";

import type { PatternKey } from "@/lib/marketing/content";
import type { SportCard } from "@/lib/marketing/sport-cards";

import { Pictogram } from "../pictogram";
import { PlayerCard } from "../player-card";
import { SportPattern } from "../sport-pattern";

export interface SwitcherItem {
  slug: string;
  name: string;
  pictogram: PictogramName;
  pattern: PatternKey;
  /** CSS colour value, a brand programme token (e.g. `var(--programme-team)`). */
  tint: string;
  card: SportCard;
  /** One sentence in the sport's own words, from the registry. */
  words: string;
  href: string;
  roadmap: boolean;
}

/**
 * Live sport switcher: ARIA tabs of sports; choosing one re-skins the player card (layout,
 * pattern, pictogram, tint) with a card-flip transition (a cross-fade under reduced
 * motion). Palette stays the brand's — the sport changes pattern, pictogram and wording.
 */
export function SportSwitcher({ items }: { items: SwitcherItem[] }) {
  const [index, setIndex] = useState(0);
  const reduce = useReducedMotion();
  const base = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const item = items[index]!;

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const n = items.length;
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    let next = index;
    if (e.key === (rtl ? "ArrowLeft" : "ArrowRight") || e.key === "ArrowDown")
      next = (index + 1) % n;
    else if (e.key === (rtl ? "ArrowRight" : "ArrowLeft") || e.key === "ArrowUp")
      next = (index - 1 + n) % n;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = n - 1;
    else return;
    e.preventDefault();
    setIndex(next);
    tabs.current[next]?.focus();
  };

  return (
    <div
      className="grid gap-10 lg:grid-cols-[280px_1fr] lg:gap-14"
      style={{ "--sport-tint": item.tint } as CSSProperties}
    >
      <div
        aria-label="Choose a sport"
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0"
        role="tablist"
        onKeyDown={onKey}
      >
        {items.map((s, i) => {
          const selected = i === index;
          return (
            <button
              key={s.slug}
              ref={(el) => {
                tabs.current[i] = el;
              }}
              aria-controls={`${base}-panel`}
              aria-selected={selected}
              className={cn(
                "relative flex shrink-0 items-center gap-3 rounded-[6px] px-3 py-2.5 text-start transition-colors duration-(--motion-instant) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                selected
                  ? "bg-surface shadow-(--surface-shadow)"
                  : "text-muted hover:bg-surface/60 hover:text-foreground",
              )}
              id={`${base}-tab-${i}`}
              role="tab"
              tabIndex={selected ? 0 : -1}
              type="button"
              onClick={() => setIndex(i)}
            >
              {selected ? (
                <motion.span
                  aria-hidden
                  className="absolute inset-y-2 start-0 w-1 rounded-e-[2px] bg-(--sport-tint)"
                  layoutId={reduce ? undefined : `${base}-marker`}
                />
              ) : null}
              <span
                className={cn(
                  "flex size-9 items-center justify-center rounded-(--radius)",
                  selected ? "bg-(--sport-tint) text-ink" : "bg-surface-secondary",
                )}
              >
                <Pictogram name={s.pictogram} size={20} />
              </span>
              <span className="flex flex-col">
                <span className="font-semibold whitespace-nowrap">{s.name}</span>
                <span className="text-xs whitespace-nowrap text-muted">
                  {s.roadmap ? "Planned card" : cardKind(s.card)}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <div
        aria-labelledby={`${base}-tab-${index}`}
        className="relative grid items-center gap-10 overflow-hidden rounded-[6px] bg-night p-6 text-chalk sm:p-10 md:grid-cols-[auto_1fr]"
        id={`${base}-panel`}
        role="tabpanel"
      >
        <AnimatePresence initial={false}>
          <motion.div
            key={item.pattern}
            animate={{ opacity: 1 }}
            aria-hidden
            className="absolute inset-0"
            exit={{ opacity: 0 }}
            initial={{ opacity: 0 }}
            transition={{ duration: reduce ? 0 : 0.4 }}
          >
            <SportPattern
              className="size-full text-(--sport-tint) opacity-25"
              kind={item.pattern}
            />
          </motion.div>
        </AnimatePresence>
        <div className="relative flex justify-center [perspective:1000px]">
          <AnimatePresence initial={false} mode="wait">
            <motion.div
              key={item.slug}
              animate={{ opacity: 1, rotateY: 0 }}
              exit={{ opacity: 0, rotateY: reduce ? 0 : -90 }}
              initial={{ opacity: 0, rotateY: reduce ? 0 : 90 }}
              transition={{ duration: reduce ? 0.01 : 0.28, ease: [0.16, 1, 0.3, 1] }}
            >
              <PlayerCard card={item.card} />
            </motion.div>
          </AnimatePresence>
        </div>
        <div className="relative flex flex-col gap-4">
          <p className="type-label text-(--sport-tint)">
            {item.roadmap ? "Planned card · preview" : "In the sport registry"}
          </p>
          <p className="font-display text-[clamp(2rem,5vw,3rem)] leading-[0.95] font-black uppercase italic">
            {item.name}
          </p>
          <p className="type-body-lg text-chalk/80" aria-live="polite">
            {item.words}
          </p>
          <Link
            className="inline-flex items-center gap-1.5 self-start rounded-(--radius) font-semibold text-volt hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt"
            href={item.href}
          >
            How Academorix runs {item.name.toLowerCase()}
            <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
          </Link>
        </div>
      </div>
    </div>
  );
}

function cardKind(c: SportCard): string {
  const k: Record<SportCard["layout"], string> = {
    rating: "Rating card",
    lane: "Lane card",
    ladder: "Ladder card",
    statLine: "Stat line",
    belt: "Belt card",
    level: "Level card",
    pbBoard: "PB board",
  };
  return k[c.layout];
}
