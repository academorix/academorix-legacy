"use client";

/**
 * The console's Verified academy steps (board AcademyVerification) as a drawn sample: the five rows
 * tick in 400 ms apart, the bar fills in five steps, then the mark lands. It plays once each time it
 * comes into view (`useDemoInView`, `useLoop` with a step count: never a loop) and "Play again"
 * replays it. Before it starts, and under reduced motion, it shows the settled frame (5 of 5 and the
 * mark, and no button). The picture is `role="img"` with one line in words; the button sits outside
 * it so it keeps its name and its focus.
 */
import { Button } from "@heroui/react";
import { ArrowRotateLeft } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { useRef, useState, type CSSProperties } from "react";

import type { VerifyChecksDemo } from "@/lib/marketing/content";

import { useDemoInView, useLoop, useReducedMotion } from "../../kit/in-view";
import { WindowFrame } from "../../kit/frames";
import { VerifyMark } from "./mark";

const ROWS = 5;
/** Rows, then the mark. */
const STEPS = ROWS + 1;

function Tick() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <polyline points="5,12 10,17 19,7" />
    </svg>
  );
}

function Run({ demo }: { demo: VerifyChecksDemo }) {
  const ref = useRef<HTMLDivElement>(null);
  // a one-time demo: no hold, so pressing "Play again" (pointer and focus on it) does not pause it
  const view = useDemoInView(ref, { hold: false });
  const [step, setStep] = useState(0);
  useLoop(view, { onStep: setStep, every: 400, first: 300, steps: STEPS });
  // the settled frame until it has entered (and always under reduced motion)
  const shown = view.reduced || !view.entered ? STEPS : step;
  const done = Math.min(shown, ROWS);
  return (
    <div ref={ref} aria-label={demo.label} className="vf-console" role="img">
      <WindowFrame title={demo.bar}>
        <div aria-hidden="true" className="vf-console-body">
          <div className="vf-steps-head">
            <b>{demo.steps}</b>
            <span className={cn("ld-small text-muted vf-fade", done < ROWS && "is-off")}>
              {demo.done}
            </span>
          </div>
          <span className="vf-progress">
            <i style={{ "--vf-p": done / ROWS } as CSSProperties} />
          </span>
          <ul className="vf-srows">
            {demo.rows.map((r, i) => (
              <li key={r.label} className={cn("vf-srow", i < done ? "is-done" : "is-wait")}>
                <span className="vf-tick">
                  <Tick />
                </span>
                <span className="min-w-0 flex-1">{r.label}</span>
                <span className="vf-st">{r.status}</span>
              </li>
            ))}
          </ul>
          <div className={cn("vf-markon", shown < STEPS && "is-off")}>
            <VerifyMark kind="academy" size={36} />
            <div className="flex min-w-0 flex-col">
              <b>{demo.mark}</b>
              <span className="ld-small text-muted">{demo.markNote}</span>
            </div>
          </div>
          <span className="vf-sample">{demo.sample}</span>
        </div>
      </WindowFrame>
    </div>
  );
}

export function ChecksDemo({ demo }: { demo: VerifyChecksDemo }) {
  const [play, setPlay] = useState(0);
  const reduced = useReducedMotion();
  return (
    <div className="vf-console-wrap">
      <Run key={play} demo={demo} />
      {reduced ? null : (
        <Button
          className="vf-replay"
          size="sm"
          variant="ghost"
          onPress={() => setPlay((p) => p + 1)}
        >
          <ArrowRotateLeft aria-hidden="true" className="rtl:-scale-x-100" />
          {demo.replay}
        </Button>
      )}
    </div>
  );
}
