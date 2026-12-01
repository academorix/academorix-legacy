"use client";

/**
 * The sender-name request track of `SmsRequest` (./index) as a working picture (ui.md "Frames";
 * kit/example-picture): the three phase words over the track are a segment (a React Aria radio
 * group; the chosen phase is marked under its word and the steps outside it fade, so the colour is
 * never the only signal), and every step opens its detail in the track's drawer (its phase, its
 * words). The choice goes back as drawn after 20 s untouched. The phases show from 1280 px, the
 * steps' list below it; both answer the same way. LOCAL STATE ONLY: nothing is saved or sent.
 */
import { Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";
import { Radio, RadioGroup } from "react-aria-components";

import type { AoSmsStep } from "@/src/constants/marketing/content";

import { ExampleRow } from "#components/land/kit/example-controls";
import { useExampleState } from "#components/land/kit/example-picture";
import { useExampleWords } from "#components/land/kit/example-press";

export function Dot({ state }: { state: AoSmsStep["state"] }) {
  return (
    <span aria-hidden="true" className={cn("ao-sms-dot", state)}>
      {state === "done" ? <Check /> : null}
    </span>
  );
}

/** The phase a step belongs to: the drawn split is 2 / 1 / 2 steps (40 / 20 / 40), else even. */
export function phaseOf(step: number, steps: number, phases: number): number {
  if (phases === 3 && steps === 5) return [0, 0, 1, 2, 2][step] ?? 0;
  return Math.min(phases - 1, Math.floor((step * phases) / Math.max(1, steps)));
}

function StepDetail({ step, phase }: { step: AoSmsStep; phase?: string }) {
  return (
    <>
      {phase ? <span className="ao-sms-dph">{phase}</span> : null}
      <span className="ao-sms-drow">
        <Dot state={step.state} />
        <b>{step.title}</b>
      </span>
      <p className="ao-sms-dtx">{step.text}</p>
    </>
  );
}

export function SmsTrackParts({
  phases,
  steps,
  rail,
}: {
  phases: string[];
  steps: AoSmsStep[];
  /** The rail with its dots, drawn on the server (between the phases and the steps). */
  rail: ReactNode;
}) {
  const words = useExampleWords();
  // null: as drawn (the first phase marked, every step plain); a phase once a visitor chooses one
  const [chosen, setChosen] = useExampleState<string | null>(null);
  const at = chosen === null ? -1 : phases.indexOf(chosen);
  const out = (i: number) => at >= 0 && phaseOf(i, steps.length, phases.length) !== at;
  const phaseName = (i: number) => phases[phaseOf(i, steps.length, phases.length)];
  return (
    <>
      <RadioGroup
        aria-label={words.options}
        className="ao-sms-phases"
        orientation="horizontal"
        value={chosen ?? phases[0] ?? ""}
        onChange={setChosen}
      >
        {phases.map((p) => (
          <Radio
            key={p}
            className={({ isSelected }) => cn("ld-ex-opt ao-sms-ph", isSelected && "on") ?? ""}
            value={p}
          >
            {p}
          </Radio>
        ))}
      </RadioGroup>
      {rail}
      <div className="ao-sms-steps">
        {steps.map((st, i) => (
          <ExampleRow
            className={cn("ao-sms-step", st.state, out(i) && "is-out")}
            detail={<StepDetail phase={phaseName(i)} step={st} />}
            key={st.title}
            title={st.title}
          >
            <b>{st.title}</b>
            <span className="d">{st.text}</span>
          </ExampleRow>
        ))}
      </div>
      <ul className="ao-sms-steplist">
        {steps.map((st, i) => (
          <li className={st.state} key={st.title}>
            <ExampleRow
              className="ao-sms-sli"
              detail={<StepDetail phase={phaseName(i)} step={st} />}
              title={st.title}
            >
              <Dot state={st.state} />
              <span>
                <b>{st.title}</b>
                <span className="d">{st.text}</span>
              </span>
            </ExampleRow>
          </li>
        ))}
      </ul>
    </>
  );
}
