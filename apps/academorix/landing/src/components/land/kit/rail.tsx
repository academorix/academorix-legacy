/**
 * A row that scrolls sideways (PAGE-TYPES 14, option B decided by the owner on 15 Nov): the row
 * fades out over 64 px (32 px on a phone) on a side that has more to see, as a mask on the row;
 * previous / next arrows dim and disable at the ends; it nudges once on arrival and never moves on
 * its own when the cards carry sentences. `kind="picture"` (sport cards, the card shelf) adds the
 * blur on the edge and may autoplay, stopping on hover, focus, touch and reduced motion.
 *
 * The cards are server-rendered and passed through; the client part (./rail-client) only watches
 * the two ends and handles the arrows, the keyboard, the nudge and the autoplay.
 */
import { cn } from "@heroui/styles";
import { Children, type ReactNode } from "react";

import type { MotionToken } from "./motion";
import { RailClient } from "./rail-client";

export type RailLabels = {
  /** The row's accessible name, e.g. "Capabilities". */
  region: string;
  /** "Previous cards". */
  previous: string;
  /** "Next cards". */
  next: string;
};

export function Rail({
  children,
  labels,
  kind = "text",
  head,
  motion,
  autoplay = true,
  className,
  itemClassName,
  gap,
  bleed = false,
}: {
  /** One card per child; each is wrapped in an `li` that snaps to the start. */
  children: ReactNode;
  /** Words from the content document (never typed here). */
  labels: RailLabels;
  /** "text": cards with sentences, nudge only. "picture": blurred edge and autoplay. */
  kind?: "text" | "picture";
  /** What sits at the start of the bar above the row (a heading or a label); arrows sit at its end. */
  head?: ReactNode;
  /** An entrance on the row itself, e.g. "stagger" (cards rise 60 ms apart) or "fan". */
  motion?: Extract<MotionToken, "stagger" | "fan">;
  /** Picture rows only: advance one card every 4 s. */
  autoplay?: boolean;
  className?: string;
  itemClassName?: string;
  /** The gap between cards in px (default 16). */
  gap?: number;
  /**
   * A shelf as wide as its section (PAGE-TYPES 18): it starts at the column and runs to the end edge
   * of what holds it, with the edge fade there. On the page's ground that is the window's edge;
   * inside a panel it is the panel's inner edge, cut by the panel's corners (src/styles/land/motion.css,
   * `--ld-in-panel`). Only for a rail that takes the whole column, never one in a grid cell or a menu.
   */
  bleed?: boolean;
}) {
  const items = Children.toArray(children);
  return (
    <RailClient
      count={items.length}
      autoplay={kind === "picture" && autoplay}
      bleed={bleed}
      className={className}
      gap={gap}
      head={head}
      kind={kind}
      labels={labels}
      motion={motion}
    >
      {items.map((item, i) => (
        <li className={cn("ld-rail-item", itemClassName)} key={i}>
          {item}
        </li>
      ))}
    </RailClient>
  );
}
