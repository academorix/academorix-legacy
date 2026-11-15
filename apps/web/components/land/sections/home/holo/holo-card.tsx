"use client";

import { cn } from "@heroui/styles";
import { useEffect, useRef, type CSSProperties, type PointerEvent } from "react";

import type { HoloCardView } from "./card-model";
import { HoloBack, HoloFront } from "./holo-face";

/** Tilt limits (brief: X ±12°, Y ±10°). */
const MAX_X = 12;
const MAX_Y = 10;

const reduced = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const canHover = () =>
  typeof window !== "undefined" && window.matchMedia("(hover: hover) and (pointer: fine)").matches;

/**
 * The holo player card: a real button that turns the card over (Enter, Space, a press or a tap).
 * On a device with a mouse it tilts toward the pointer and the light follows it (CSS variables
 * set on the next frame); under reduced motion it never tilts and the back crossfades in.
 * The faces are pictures for sighted people; `description` is the sentence a screen reader hears.
 */
export function HoloCard({
  view,
  pbLabel,
  flipped,
  onFlip,
  label,
  descriptionId,
  className,
  style,
  tabIndex,
}: {
  view: HoloCardView;
  pbLabel: string;
  flipped: boolean;
  onFlip?: () => void;
  /** The button's name ("Show the back"). */
  label: string;
  /** id of the element holding the card's spoken sentence. */
  descriptionId?: string;
  className?: string;
  style?: CSSProperties;
  tabIndex?: number;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const frame = useRef(0);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const move = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType !== "mouse" || reduced() || !canHover()) return;
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      el.style.setProperty("--hc-rx", `${((0.5 - y) * 2 * MAX_Y).toFixed(2)}deg`);
      el.style.setProperty("--hc-ry", `${((x - 0.5) * 2 * MAX_X).toFixed(2)}deg`);
      el.style.setProperty("--hc-gx", `${(100 - x * 100).toFixed(1)}%`);
      el.style.setProperty("--hc-gy", `${(100 - y * 100).toFixed(1)}%`);
      el.dataset.lit = "";
    });
  };
  const leave = () => {
    const el = ref.current;
    if (!el) return;
    cancelAnimationFrame(frame.current);
    el.style.removeProperty("--hc-rx");
    el.style.removeProperty("--hc-ry");
    el.style.removeProperty("--hc-gx");
    el.style.removeProperty("--hc-gy");
    delete el.dataset.lit;
  };

  return (
    <button
      ref={ref}
      aria-describedby={descriptionId}
      aria-label={label}
      aria-pressed={flipped}
      className={cn(
        "hc-holo hover:[--hc-lift:1] focus-visible:outline-2 focus-visible:outline-offset-[6px] focus-visible:outline-focus",
        flipped && "is-back",
        className,
      )}
      style={style}
      tabIndex={tabIndex}
      type="button"
      onClick={onFlip}
      onPointerLeave={leave}
      onPointerMove={move}
    >
      <span className="hc-rot">
        <span className="hc-press">
          <span className="hc-flip">
            <span className={cn("hc-card", `t-${view.tone}`)}>
              <HoloFront view={view} />
              <HoloBack pbLabel={pbLabel} view={view} />
            </span>
          </span>
        </span>
      </span>
    </button>
  );
}
