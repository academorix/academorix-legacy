"use client";

/**
 * The client part of `Rail` (./rail). No layout read in a scroll handler: the two ends are watched
 * by an IntersectionObserver on the first and last card (root: the row), which sets
 * `data-more-start` / `data-more-end` on the rail (the mask and blur follow in CSS) and disables the
 * arrow at an end. That observer reads where the row is scrolled, not when anything plays, so it is
 * not the in-view rule. Card widths are read only when an arrow or a key is pressed.
 *
 * When it moves by itself it follows the kit's in-view rule (`useDemoInView`, ui.md 5g.11 "In view",
 * ACA-2385): a picture row with `autoplay` is a looped demo (the first card moves 1.2 s after the row
 * comes into view, then one every 4 s, back to the start after the last; it waits while hovered,
 * focused, off screen or in a hidden tab, and a new round starts again from the first card); any
 * other row nudges once on its first arrival (a hint that it scrolls), never again. Both stop for
 * good when the visitor moves the row themself (a sideways drag, swipe or wheel, the arrows, the
 * keys: never the page scrolled up or down over it), and neither runs under reduced motion.
 */
import { ChevronLeft, ChevronRight } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { cn } from "@heroui/styles";
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";

import { useDemoInView, useLoop } from "./in-view";
import { nextEdges, RAIL_START } from "./rail-edges";
import type { RailLabels } from "./rail";

/** How far the arrival nudge goes, and when it goes and comes back after the row arrives (the lab's 260 / 1050 ms). */
const NUDGE_PX = 132;
const NUDGE_OUT_MS = 260;
const NUDGE_BACK_MS = 1050;
/** Picture rows: one card every 4 s. */
const AUTOPLAY_MS = 4000;
/** How far a finger moves (px) before its direction counts. */
const TOUCH_SLOP_PX = 10;

export function RailClient({
  children,
  count,
  labels,
  kind,
  head,
  motion,
  autoplay,
  className,
  gap,
  bleed,
}: {
  children: ReactNode;
  count: number;
  labels: RailLabels;
  kind: "text" | "picture";
  head?: ReactNode;
  motion?: "stagger" | "fan";
  autoplay: boolean;
  className?: string;
  gap?: number;
  bleed?: boolean;
}) {
  const railRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLUListElement>(null);
  /** Which arrows are off, driven by the row's ends (the arrows' `isDisabled` follows it). */
  const [edges, setEdges] = useState(RAIL_START);
  /** Set once the visitor moves the row themself: no nudge back, no autoplay. */
  const touched = useRef(false);

  const demo = useDemoInView(railRef);
  const { entered, reduced, round, markChange } = demo;
  const behavior: ScrollBehavior = reduced ? "auto" : "smooth";
  /** Mirrors the end watch below for the loop: the last card is wholly in view. */
  const atEndRef = useRef(false);

  // the two ends (scroll position, not motion) and the visitor's own moves
  useEffect(() => {
    const rail = railRef.current;
    const row = rowRef.current;
    if (!rail || !row) return;
    const first = row.firstElementChild;
    const last = row.lastElementChild;
    let atStart = true;
    let atEnd = false;

    const sync = () => {
      atEndRef.current = atEnd;
      rail.dataset.moreStart = String(!atStart);
      rail.dataset.moreEnd = String(!atEnd);
      setEdges((cur) => nextEdges(cur, atStart, atEnd));
    };

    const ends = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const whole = e.intersectionRatio >= 0.95;
          if (e.target === first) atStart = whole;
          if (e.target === last) atEnd = whole;
        }
        sync();
      },
      { root: row, threshold: [0, 0.5, 0.95, 1] },
    );
    if (first) ends.observe(first);
    if (last && last !== first) ends.observe(last);

    // Only a sideways move is the visitor moving the row: the page scrolled up or down with the
    // pointer or a finger on the row (a trackpad's wheel, a swipe on a phone) is not.
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) touched.current = true;
    };
    let touchAt: { x: number; y: number } | null = null;
    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      touchAt = t ? { x: t.clientX, y: t.clientY } : null;
    };
    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!touchAt || !t) return;
      const dx = Math.abs(t.clientX - touchAt.x);
      const dy = Math.abs(t.clientY - touchAt.y);
      if (Math.max(dx, dy) < TOUCH_SLOP_PX) return;
      touchAt = null;
      if (dx > dy) touched.current = true;
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse") touched.current = true;
    };
    row.addEventListener("wheel", onWheel, { passive: true });
    row.addEventListener("touchstart", onTouchStart, { passive: true });
    row.addEventListener("touchmove", onTouchMove, { passive: true });
    row.addEventListener("pointerdown", onPointerDown);

    sync();
    return () => {
      ends.disconnect();
      row.removeEventListener("wheel", onWheel);
      row.removeEventListener("touchstart", onTouchStart);
      row.removeEventListener("touchmove", onTouchMove);
      row.removeEventListener("pointerdown", onPointerDown);
    };
  }, []);

  // the arrival nudge: once per page view, on the first arrival, for a row that does not play by
  // itself (a one-time hint, so leaving the view does not cut it short)
  const nudged = useRef(false);
  const nudgeTimers = useRef<number[]>([]);
  useEffect(() => () => nudgeTimers.current.forEach((t) => window.clearTimeout(t)), []);
  useEffect(() => {
    const row = rowRef.current;
    if (!entered || nudged.current || !row) return;
    nudged.current = true;
    if (autoplay || reduced || atEndRef.current || touched.current) return;
    const dir = getComputedStyle(row).direction === "rtl" ? -1 : 1;
    nudgeTimers.current.push(
      window.setTimeout(() => {
        if (touched.current) return;
        markChange();
        row.scrollBy({ left: dir * NUDGE_PX, behavior: "smooth" });
      }, NUDGE_OUT_MS),
      window.setTimeout(() => {
        if (!touched.current) row.scrollTo({ left: 0, behavior: "smooth" });
      }, NUDGE_BACK_MS),
    );
  }, [entered, autoplay, reduced, markChange]);

  // a picture row's autoplay: a looped demo while it is in view; a new round starts from the first card
  useEffect(() => {
    const row = rowRef.current;
    if (autoplay && round > 1 && row && !touched.current) row.scrollTo({ left: 0, behavior });
  }, [autoplay, round, behavior]);
  useLoop(demo, {
    every: AUTOPLAY_MS,
    steps: autoplay ? undefined : 0,
    onStep: () => {
      const row = rowRef.current;
      if (!row || touched.current) return;
      const dir = getComputedStyle(row).direction === "rtl" ? -1 : 1;
      if (atEndRef.current) row.scrollTo({ left: 0, behavior });
      else row.scrollBy({ left: dir * step(row), behavior });
    },
  });

  /** `toward` 1 = the next cards (the end), -1 = the previous ones (the start). */
  const go = (toward: 1 | -1) => {
    const row = rowRef.current;
    if (!row) return;
    touched.current = true;
    const dir = getComputedStyle(row).direction === "rtl" ? -1 : 1;
    row.scrollBy({ left: toward * dir * step(row), behavior });
  };

  const onKey = (e: KeyboardEvent<HTMLUListElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const row = e.currentTarget;
    touched.current = true;
    // the arrow keys follow the screen: right shows what is to the right, in either direction
    row.scrollBy({ left: (e.key === "ArrowRight" ? 1 : -1) * step(row), behavior });
  };

  return (
    <div
      className={cn("ld-rail", className)}
      data-bleed={bleed ? "" : undefined}
      data-kind={kind}
      data-more-end="true"
      data-more-start="false"
      ref={railRef}
    >
      <div className="ld-rail-bar">
        {head}
        <span className="ld-rail-arrows">
          <Button
            isIconOnly
            aria-label={labels.previous}
            className="ld-rail-arrow"
            isDisabled={edges.start}
            size="lg"
            variant="ghost"
            onPress={() => go(-1)}
          >
            {/* rtl-mirrored: .ld-rail-arrow svg in motion.css */}
            <ChevronLeft aria-hidden="true" />
          </Button>
          <Button
            isIconOnly
            aria-label={labels.next}
            className="ld-rail-arrow"
            isDisabled={edges.end}
            size="lg"
            variant="ghost"
            onPress={() => go(1)}
          >
            {/* rtl-mirrored: .ld-rail-arrow svg in motion.css */}
            <ChevronRight aria-hidden="true" />
          </Button>
        </span>
      </div>
      <div className="ld-rail-wrap">
        <ul
          aria-label={labels.region}
          className="ld-rail-row"
          data-motion={motion}
          onKeyDown={onKey}
          ref={rowRef}
          role="list"
          style={
            {
              "--rail-gap": gap === undefined ? undefined : `${gap}px`,
              "--fan-gap": gap === undefined ? undefined : `${gap}px`,
              "--n": count,
            } as CSSProperties
          }
          tabIndex={0}
        >
          {children}
        </ul>
        {kind === "picture" ? (
          <>
            <span aria-hidden="true" className="ld-rail-blur" data-side="start" />
            <span aria-hidden="true" className="ld-rail-blur" data-side="end" />
          </>
        ) : null}
      </div>
    </div>
  );
}

/** One card and the gap after it: what an arrow or a key moves. */
function step(row: HTMLElement): number {
  const card = row.firstElementChild as HTMLElement | null;
  const gap = Number.parseFloat(getComputedStyle(row).columnGap) || 16;
  return card ? card.getBoundingClientRect().width + gap : 300;
}
