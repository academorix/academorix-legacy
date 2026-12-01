import { motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";

import { Pictogram, type PictogramName } from "@/components/dashboard/pictogram";
import {
  openingState,
  type OpeningClock,
  type OpeningSchedule,
  type OpeningState,
} from "@/functions/opening-audio.function";

/*
 * The brand opening (apps/academorix/docs/src/internal/standards/ui.md, "First-run welcome"): the sport pictograms cut
 * quickly, then gather into the Academorix mark. The desktop app plays it with its sound before
 * its first-run pages (`desktop-welcome.tsx`); the web console plays the same picture silently,
 * once per member (`web-welcome.tsx`, ACA-2835). Who starts the clock decides the sound: the
 * desktop hands in the audio clock, the web a silent one. This module holds no desktop code.
 */

export const OPENING_SPORTS: readonly PictogramName[] = [
  "sport-football",
  "sport-swimming",
  "sport-basketball",
  "sport-martial-arts",
  "sport-tennis",
  "sport-gymnastics",
  "sport-athletics",
  "sport-volleyball",
  "sport-handball",
  "sport-padel",
];

/** Under reduced motion the mark alone shows for this long. */
export const REDUCED_HOLD_MS = 1500;
const RING_RADIUS = 128;

/** How the opening ended: it ran to its end, or a key or a click skipped it. */
export type OpeningEnd = "end" | "key" | "pointer";

/**
 * The opening: each sport's pictogram for a quickening beat, then all of them on a ring that
 * closes into the Academorix mark, which rests. What is on screen is a pure function of the
 * opening's clock (`openingState`), and that clock is the audio clock whenever there is sound,
 * so a tick is heard as its cut is seen. Until the clock starts the first pictogram simply
 * stands there. Any key or click skips it. Under reduced motion it is the mark alone, faded in,
 * silent, and the clock is never started.
 */
export function Opening({
  onDone,
  hint,
  schedule,
  start,
}: {
  onDone: (how: OpeningEnd) => void;
  hint: string;
  schedule: OpeningSchedule;
  /** Starts the clock the picture follows (`startOpening` in `lib/opening-audio.ts`). */
  start: () => Promise<OpeningClock>;
}) {
  const reduced = useReducedMotion() ?? false;
  const [state, setState] = useState<OpeningState>({ phase: "cut", index: 0 });
  const done = useRef(onDone);
  const begin = useRef(start);
  useEffect(() => {
    done.current = onDone;
    begin.current = start;
  });

  useEffect(() => {
    if (reduced) {
      const id = window.setTimeout(() => done.current("end"), REDUCED_HOLD_MS);
      return () => window.clearTimeout(id);
    }
    let live = true;
    let raf = 0;
    let clock: OpeningClock | null = null;
    void (async () => {
      const started = await begin.current();
      if (!live) return started.close();
      clock = started;
      let last = "";
      const step = () => {
        const next = openingState(schedule, started.elapsed());
        if (next.phase === "done") return done.current("end");
        // The gather moves every frame; a cut or the rest only when it changes.
        const key = next.phase === "cut" ? `cut${next.index}` : next.phase;
        if (next.phase === "gather" || key !== last) setState(next);
        last = key;
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    })();
    return () => {
      live = false;
      cancelAnimationFrame(raf);
      clock?.close();
    };
  }, [reduced, schedule]);

  useEffect(() => {
    const key = () => done.current("key");
    const pointer = () => done.current("pointer");
    window.addEventListener("keydown", key);
    window.addEventListener("pointerdown", pointer);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("pointerdown", pointer);
    };
  }, []);

  // How far the ring has closed and the mark has come in (both 1 once it rests).
  const ring = state.phase === "gather" ? state.ring : 1;
  const mark = state.phase === "gather" ? state.mark : 1;
  return (
    <div className="relative grid h-full place-items-center overflow-hidden">
      <div aria-hidden className="relative grid size-72 place-items-center">
        {reduced ? (
          <motion.span
            animate={{ opacity: 1 }}
            className="text-mark"
            initial={{ opacity: 0 }}
            transition={{ duration: 0.6 }}
          >
            <Pictogram name="symbol" size={112} />
          </motion.span>
        ) : state.phase === "cut" ? (
          <span key={state.index} className="text-foreground">
            <Pictogram name={OPENING_SPORTS[state.index] ?? "symbol"} size={112} />
          </span>
        ) : (
          <>
            {state.phase === "gather"
              ? OPENING_SPORTS.map((name, i) => {
                  const angle = (i / OPENING_SPORTS.length) * Math.PI * 2;
                  const out = (1 - ring) * RING_RADIUS;
                  return (
                    <span
                      key={name}
                      className="absolute text-muted will-change-transform"
                      style={{
                        opacity: 1 - ring,
                        transform: `translate(${Math.cos(angle) * out}px, ${Math.sin(angle) * out}px) scale(${1 - 0.6 * ring})`,
                      }}
                    >
                      <Pictogram name={name} size={32} />
                    </span>
                  );
                })
              : null}
            <span
              className="text-mark will-change-transform"
              style={{ opacity: mark, transform: `scale(${0.6 + 0.4 * mark})` }}
            >
              <Pictogram name="symbol" size={112} />
            </span>
          </>
        )}
      </div>
      <p className="absolute inset-x-0 bottom-8 text-center type-caption text-muted">{hint}</p>
    </div>
  );
}
