import type { StudioSessionPlansSection } from "@/src/constants/marketing/content";

import { Eyebrow, Section } from "#components/land/kit/base";
import { ExamplePicture } from "#components/land/kit/example-picture";
import type { SectionProps } from "../types";
import { Block } from "./parts";
import { wordsOf } from "./row";

/**
 * `studioSessionPlans` — "Plan the whole session, not one drill" (board LandCoachStudioLayersP3):
 * the words beside the plan cards (Thursday's plan with its attached board, and the week's other
 * groups with their set, sequence and board). The cards are pictures of the product in words that
 * answer a press (ui.md "Frames", ACA-2302): a drill of the plan and a day of the week open their
 * detail in the picture's drawer; local state only, closed again after 20 s untouched.
 */
export function StudioSessionPlans({
  section,
  doc,
  site,
}: SectionProps<StudioSessionPlansSection>) {
  const id = section.anchor ?? section._key;
  const words = wordsOf(doc);
  return (
    <Section
      bare
      head={false}
      id={id}
      labelledBy={`${id}-heading`}
      tight
      tone={section.tone}
      wrapClassName="csl-cmp"
    >
      <div className="flex flex-col gap-4">
        {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
        <h2 className="ld-h2 m-0" id={`${id}-heading`}>
          {section.title}
        </h2>
        {section.lede ? <p className="ld-lead m-0 text-muted">{section.lede}</p> : null}
      </div>
      <ExamplePicture className="csl-blocks csl-plan" label={section.title}>
        {section.blocks.map((b) => (
          <Block key={b._key} live block={b} locale={site.locale} words={words} />
        ))}
      </ExamplePicture>
    </Section>
  );
}
