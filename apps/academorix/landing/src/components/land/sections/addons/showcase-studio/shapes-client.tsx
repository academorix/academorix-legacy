"use client";

/**
 * The shape pills under the Showcase studio hero's poster (./index, `ShowcaseHero`) as a working
 * segment (ui.md "Frames"; kit/example-picture): a React Aria radio group, one pill per shape
 * (vertical, square, landscape). While nobody has chosen, the pills follow the poster's own loop as
 * drawn; a choice stops the loop on that shape (`data-shape` on the box: the window and the poster
 * that shows, src/styles/land/addons-showcase-studio.css) and marks its pill (filled, not only a colour).
 * Back to the loop after 20 s untouched. LOCAL STATE ONLY: nothing is saved or sent.
 */
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";
import { Radio, RadioGroup } from "react-aria-components";

import { ExamplePicture, useExampleState } from "#components/land/kit/example-picture";
import { useExampleWords } from "#components/land/kit/example-press";

/** The pills' shapes, in the content's order: vertical, square, landscape. */
const SHAPES = ["v", "s", "l"] as const;

interface Pill {
  label: string;
  ratio: string;
}

function Shapes({ pills, children }: { pills: readonly Pill[]; children: ReactNode }) {
  const words = useExampleWords();
  const [shape, setShape] = useExampleState<string | null>(null);
  return (
    <div className="contents ao-ss-shapes" data-shape={shape ?? undefined}>
      {children}
      <RadioGroup
        aria-label={words.options}
        className="ao-ss-pills"
        orientation="horizontal"
        value={shape ?? SHAPES[0]}
        onChange={setShape}
      >
        {pills.map((p, i) => {
          const k = SHAPES[i] ?? SHAPES[0];
          return (
            <Radio
              aria-label={`${p.label} ${p.ratio}`}
              className={({ isSelected }) =>
                cn("ld-ex-opt ao-ss-pill", k, isSelected && "is-on") ?? ""
              }
              key={p.label}
              value={k}
            >
              <span>
                {p.label} <i>{p.ratio}</i>
              </span>
              <span aria-hidden="true" className="on">
                {p.label} <i>{p.ratio}</i>
              </span>
            </Radio>
          );
        })}
      </RadioGroup>
    </div>
  );
}

/** The poster stage (`children`, drawn on the server) and its pills, in one example box. */
export function ShowcaseShapes({
  pills,
  children,
}: {
  pills: readonly Pill[];
  children: ReactNode;
}) {
  return (
    <ExamplePicture className="contents">
      <Shapes pills={pills}>{children}</Shapes>
    </ExamplePicture>
  );
}
