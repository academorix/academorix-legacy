"use client";

/**
 * The "add the address" step's segment (console or website) in the own-domain thread (./index,
 * `StepAdd`) as a working segment (ui.md "Frames"; inside the step's `kit/example-picture` box): a
 * React Aria radio group named by the frames' words, the chosen option raised and bold as drawn (not
 * only a colour). Back to the console after 20 s untouched. LOCAL STATE ONLY: nothing is saved.
 */
import { ExampleChoice } from "#components/land/kit/example-controls";
import { useExampleWords } from "#components/land/kit/example-press";

export function DomainSeg({ items }: { items: readonly string[] }) {
  const words = useExampleWords();
  return (
    <ExampleChoice
      className="ao-od-seg"
      label={words.options}
      optionClassName="ao-od-sg"
      options={items.map((t) => ({ id: t, content: t }))}
    />
  );
}
