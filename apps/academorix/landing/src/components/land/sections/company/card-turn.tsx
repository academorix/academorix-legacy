"use client";

/**
 * The athletes' proof (ACA-2336): the one player card turns over once when it comes into view and
 * back again, so the visitor sees both sides (the kit's own turn, through its stage context). It
 * runs by the one in-view rule (`useDemoInView` + `useLoop` with two steps): never a loop, held
 * while the pointer or focus is on it, and under reduced motion the card stays on its front. A
 * press on the card turns it as anywhere else and stops the demo.
 */
import { useMemo, useRef, useState, type ReactNode } from "react";

import { useDemoInView, useLoop } from "#components/land/kit/in-view";
import { PlayerCardStageContext, type PlayerCardStage } from "#components/land/kit/player-card-client";

/** How long the back shows before the card turns home. */
const BACK_MS = 2200;

export function CardTurn({ cardKey, children }: { cardKey: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [back, setBack] = useState(false);
  const [touched, setTouched] = useState(false);
  const demo = useDemoInView(ref);
  useLoop(demo, {
    steps: touched ? 0 : 2,
    every: BACK_MS,
    onStep: (n) => setBack(n === 1),
  });
  const ctx = useMemo<PlayerCardStage>(
    () => ({
      active: cardKey,
      back,
      setBack,
      wipe: null,
      sway: false,
      pick: () => {},
      touched: () => setTouched(true),
    }),
    [cardKey, back],
  );
  return (
    <div ref={ref} className="co-ab-card">
      <PlayerCardStageContext.Provider value={ctx}>{children}</PlayerCardStageContext.Provider>
    </div>
  );
}
