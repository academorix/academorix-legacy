"use client";

/**
 * The email-sender hero inbox's folders as a control (ui.md "Frames"; inside the hero's
 * `kit/example-picture` box): a React Aria radio group over the drawn folders, named by the frames'
 * own word for a group of options (`siteSettings.land.frames.options`, en / ar / ru). The chosen
 * folder keeps the drawn look (`.on`: the soft accent fill and the strong weight, so the colour is
 * never the only signal); arrow keys move the choice. Back as drawn after 20 s untouched
 * (`useExampleState`). Local state only: nothing is saved or sent.
 */
import { ExampleChoice, type ChoiceOption } from "#components/land/kit/example-controls";
import { useExampleWords } from "#components/land/kit/example-press";

export function FolderChoice({
  options,
  first,
}: {
  options: readonly ChoiceOption[];
  /** The folder chosen as drawn. */
  first?: string;
}) {
  const words = useExampleWords();
  return (
    <ExampleChoice
      className="ao-em-side"
      first={first}
      label={words.options}
      options={options}
      orientation="vertical"
    />
  );
}
