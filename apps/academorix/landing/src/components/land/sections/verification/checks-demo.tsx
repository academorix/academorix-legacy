"use client";

/**
 * The console's Verified academy steps (board AcademyVerification) as a drawn sample: the five rows
 * tick in 400 ms apart, the bar fills in five steps, then the mark lands. It plays once each time it
 * comes into view (`useDemoInView`, `useLoop` with a step count: never a loop) and "Play again"
 * replays it. Before it starts, and under reduced motion, it shows the settled frame (5 of 5 and the
 * mark, and no button). The button sits outside the picture so it keeps its name and its focus.
 *
 * The picture answers a press (ui.md "Frames"; `kit/example-picture`, a group named by its one line
 * in words): each step is a row that opens its detail (its status, its place in the five) in a drawer
 * over the window; Escape or Close shuts it and the focus goes back to the row. An open detail closes
 * after 20 s untouched. Local state only.
 */
import { Button } from "@heroui/react";
import { ArrowRotateLeft, Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { useRef, useState, type CSSProperties } from "react";

import type { VerifyChecksDemo } from "@/src/constants/marketing/content";

import { ExamplePicture, PictureOpen } from "#components/land/kit/example-picture";
import { useDemoInView, useLoop, useReducedMotion } from "#components/land/kit/in-view";
import { WindowFrame } from "#components/land/kit/frames";
import { VerifyMark } from "./mark";

const ROWS = 5;
/** Rows, then the mark. */
const STEPS = ROWS + 1;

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
    <div ref={ref} className="vf-console">
      <WindowFrame title={demo.bar}>
        <ExamplePicture className="vf-console-body" label={demo.label}>
          <div className="vf-steps-head">
            <b>{demo.steps}</b>
            <span
              aria-hidden={done < ROWS || undefined}
              className={cn("ld-small text-muted vf-fade", done < ROWS && "is-off")}
            >
              {demo.done}
            </span>
          </div>
          <span aria-hidden="true" className="vf-progress">
            <i style={{ "--vf-p": done / ROWS } as CSSProperties} />
          </span>
          <ul className="vf-srows">
            {demo.rows.map((r, i) => (
              <li key={r.label} className="flex min-w-0">
                <PictureOpen
                  className={cn("vf-srow w-full text-start", i < done ? "is-done" : "is-wait")}
                  detail={
                    <span className="flex flex-col items-start gap-2.5">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="vf-tick">
                          <Check aria-hidden="true" />
                        </span>
                        <span className="vf-st">{r.status}</span>
                      </span>
                      <span className="ld-small text-muted tabular-nums">
                        {demo.steps} · {i + 1} / {demo.rows.length}
                      </span>
                    </span>
                  }
                  title={r.label}
                >
                  <span aria-hidden="true" className="vf-tick">
                    <Check />
                  </span>
                  <span className="min-w-0 flex-1">{r.label}</span>
                  <span className="vf-st">{r.status}</span>
                </PictureOpen>
              </li>
            ))}
          </ul>
          <div
            aria-hidden={shown < STEPS || undefined}
            className={cn("vf-markon", shown < STEPS && "is-off")}
          >
            <VerifyMark kind="academy" size={36} />
            <div className="flex min-w-0 flex-col">
              <b>{demo.mark}</b>
              <span className="ld-small text-muted">{demo.markNote}</span>
            </div>
          </div>
          <span className="vf-sample">{demo.sample}</span>
        </ExamplePicture>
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
