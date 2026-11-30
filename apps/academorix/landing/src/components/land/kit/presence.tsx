"use client";

/**
 * Presence: a panel that comes in and goes out (ui.md 5g.11 "Kit", ACA-2385), for the disclosures
 * and panels that are not a native `<details>` (those animate on their own: src/styles/land.css,
 * ACA-2329). Height and opacity, like the accordions: it opens on --motion-snap with --ease-burst
 * and closes on snap × exit-ratio (--motion-quick) with --ease-drive; a close cut short turns back
 * from where it is. Under reduced motion it is instant (the tokens are 0 ms).
 *
 * - The content is drawn only while the panel is open or on its way (`keepMounted` keeps it in the
 *   page while closed, e.g. for a form's state); a closed panel is `inert` and hidden from
 *   assistive tech, so focus never lands in it.
 * - The control that opens it owns `aria-expanded` and `aria-controls={id}`.
 *
 *   <button aria-controls="more" aria-expanded={open} onClick={…}>…</button>
 *   <Presence id="more" show={open}>…</Presence>
 */
import { useEffect, useState, type CSSProperties, type ElementType, type ReactNode } from "react";

import { useReducedMotion } from "./in-view";
import {
  presenceDrawn,
  presenceMs,
  presenceNext,
  presenceShown,
  type PresencePhase,
} from "./motion-kit-core";

export function Presence({
  show,
  as: Tag = "div",
  id,
  keepMounted = false,
  className,
  style,
  children,
}: {
  show: boolean;
  as?: ElementType;
  id?: string;
  keepMounted?: boolean;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const [phase, setPhase] = useState<PresencePhase>(show ? "open" : "closed");
  // a change of `show` turns the panel round at once, wherever it is
  const [asked, setAsked] = useState(show);
  if (asked !== show) {
    setAsked(show);
    setPhase((p) => presenceNext(p, show ? "show" : "hide"));
  }

  // the phase settles when its transition time has passed (0 ms under reduced motion)
  useEffect(() => {
    if (phase !== "opening" && phase !== "closing") return;
    const t = window.setTimeout(
      () => setPhase((p) => presenceNext(p, "done")),
      presenceMs(phase, reduced),
    );
    return () => window.clearTimeout(t);
  }, [phase, reduced]);

  const shown = presenceShown(phase);
  return (
    <Tag
      aria-hidden={shown ? undefined : true}
      className={className ? `mk-presence ${className}` : "mk-presence"}
      data-phase={phase}
      id={id}
      inert={shown ? undefined : true}
      style={style}
    >
      <div className="mk-presence-in">{presenceDrawn(phase) || keepMounted ? children : null}</div>
    </Tag>
  );
}
