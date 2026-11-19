import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { useHeroRegistration, type HeroTone } from "./header-tone";

/*
 * THE immersive hero stage (owner, 19 Nov, G): full bleed, starting under the header; the copy stays on
 * the page grid, the picture (the `stage`) uses the whole width. Motion with meaning replays on view
 * and rests; under reduced motion, and without JavaScript, the final still frame shows. It declares its
 * tone to the header (`HeaderToneProvider`), so the header is transparent over it and solid after it.
 * The page wiring (the dot map, the arcs, the cards) is the app's: it puts `heroStep(n)` on the stage's
 * pieces in the order they should arrive. All of it is `parts.css`.
 */

/** Props for a piece of the stage that arrives as step `n` (0 first, then 180 ms apart). */
export function heroStep(n: number): { "data-hero-step": number; style: CSSProperties } {
  return { "data-hero-step": n, style: { ["--hero-step" as string]: n } };
}

type State = "final" | "idle" | "playing";

/** The motion is done after about this long; then it rests (never an endless loop). */
export const HERO_MOTION_MS = 6000;

export function ImmersiveHero({
  tone,
  stage,
  children,
  className,
  replay = true,
}: {
  tone: HeroTone;
  /** The picture: full width, behind the copy. */
  stage?: ReactNode;
  /** The copy, on the page grid. */
  children: ReactNode;
  className?: string;
  /** Play again each time the hero scrolls back into view (default). */
  replay?: boolean;
}) {
  const [state, setState] = useState<State>("final");
  const el = useRef<HTMLElement | null>(null);
  const register = useHeroRegistration(tone);

  useEffect(() => {
    const node = el.current;
    if (!node || typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    if (typeof IntersectionObserver === "undefined") return;
    let rest: ReturnType<typeof setTimeout> | undefined;
    let played = false;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.4) {
          if (played && !replay) return;
          played = true;
          setState("playing");
          clearTimeout(rest);
          rest = setTimeout(() => setState("final"), HERO_MOTION_MS);
        } else if (!entry.isIntersecting) {
          clearTimeout(rest);
          // Ready to play again from the first step.
          if (replay || !played) setState("idle");
        }
      },
      { threshold: [0, 0.4] },
    );
    io.observe(node);
    return () => {
      io.disconnect();
      clearTimeout(rest);
    };
  }, [replay]);

  return (
    <section
      ref={(node) => {
        el.current = node;
        register(node);
      }}
      className={["immersive-hero", className].filter(Boolean).join(" ")}
      data-hero-tone={tone}
      data-state={state}
    >
      {stage ? <div className="immersive-hero__stage">{stage}</div> : null}
      <div className="immersive-hero__copy">{children}</div>
    </section>
  );
}
