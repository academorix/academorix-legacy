"use client";

/**
 * The client part of `Rail` (./rail). No layout read in a scroll handler: the two ends are watched
 * by an IntersectionObserver on the first and last card (root: the row), which sets
 * `data-more-start` / `data-more-end` on the rail (the mask and blur follow in CSS) and disables the
 * arrow at an end. Card widths are read only when an arrow or a key is pressed.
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

import { nextEdges, RAIL_START } from "./rail-edges";
import type { RailLabels } from "./rail";

/** How far the arrival nudge goes, and when it goes and comes back (the lab's 260 / 1050 ms). */
const NUDGE_PX = 132;
const NUDGE_OUT_MS = 260;
const NUDGE_BACK_MS = 1050;
/** Picture rows: one card every 4 s. */
const AUTOPLAY_MS = 4000;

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

  useEffect(() => {
    const rail = railRef.current;
    const row = rowRef.current;
    if (!rail || !row) return;
    const first = row.firstElementChild;
    const last = row.lastElementChild;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior: ScrollBehavior = reduce ? "auto" : "smooth";
    /** +1 when the row's end is to the right, -1 in right to left. */
    const dir = getComputedStyle(row).direction === "rtl" ? -1 : 1;
    let atStart = true;
    let atEnd = false;
    let inView = false;
    let hover = false;
    let focus = false;

    const sync = () => {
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

    const timers: number[] = [];
    let nudged = false;
    const arrival = new IntersectionObserver(
      ([e]) => {
        inView = Boolean(e?.isIntersecting && e.intersectionRatio >= 0.6);
        if (!inView || nudged) return;
        nudged = true;
        if (reduce || atEnd || touched.current) return;
        timers.push(
          window.setTimeout(() => {
            if (!touched.current) row.scrollBy({ left: dir * NUDGE_PX, behavior });
          }, NUDGE_OUT_MS),
          window.setTimeout(() => {
            if (!touched.current) row.scrollTo({ left: 0, behavior });
          }, NUDGE_BACK_MS),
        );
      },
      { threshold: [0, 0.6] },
    );
    arrival.observe(row);

    const touch = () => {
      touched.current = true;
    };
    const onEnter = () => (hover = true);
    const onLeave = () => (hover = false);
    const onFocusIn = () => (focus = true);
    const onFocusOut = (e: FocusEvent) => {
      if (!rail.contains(e.relatedTarget as Node | null)) focus = false;
    };
    row.addEventListener("wheel", touch, { passive: true });
    row.addEventListener("touchstart", touch, { passive: true });
    row.addEventListener("pointerdown", touch);
    rail.addEventListener("pointerenter", onEnter);
    rail.addEventListener("pointerleave", onLeave);
    rail.addEventListener("focusin", onFocusIn);
    rail.addEventListener("focusout", onFocusOut);

    let auto = 0;
    if (autoplay && !reduce) {
      auto = window.setInterval(() => {
        if (touched.current) {
          window.clearInterval(auto);
          return;
        }
        if (hover || focus || !inView || document.hidden) return;
        if (atEnd) row.scrollTo({ left: 0, behavior });
        else row.scrollBy({ left: dir * step(row), behavior });
      }, AUTOPLAY_MS);
    }

    sync();
    return () => {
      ends.disconnect();
      arrival.disconnect();
      for (const t of timers) window.clearTimeout(t);
      if (auto) window.clearInterval(auto);
      row.removeEventListener("wheel", touch);
      row.removeEventListener("touchstart", touch);
      row.removeEventListener("pointerdown", touch);
      rail.removeEventListener("pointerenter", onEnter);
      rail.removeEventListener("pointerleave", onLeave);
      rail.removeEventListener("focusin", onFocusIn);
      rail.removeEventListener("focusout", onFocusOut);
    };
  }, [autoplay]);

  /** `toward` 1 = the next cards (the end), -1 = the previous ones (the start). */
  const go = (toward: 1 | -1) => {
    const row = rowRef.current;
    if (!row) return;
    touched.current = true;
    const dir = getComputedStyle(row).direction === "rtl" ? -1 : 1;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.scrollBy({ left: toward * dir * step(row), behavior: reduce ? "auto" : "smooth" });
  };

  const onKey = (e: KeyboardEvent<HTMLUListElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const row = e.currentTarget;
    touched.current = true;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // the arrow keys follow the screen: right shows what is to the right, in either direction
    row.scrollBy({
      left: (e.key === "ArrowRight" ? 1 : -1) * step(row),
      behavior: reduce ? "auto" : "smooth",
    });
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
            size="sm"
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
            size="sm"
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
