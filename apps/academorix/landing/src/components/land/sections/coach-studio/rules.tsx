import { Check } from "@gravity-ui/icons";

import type { StudioRulesSection } from "@/src/constants/marketing/content";

import { Eyebrow, Section } from "#components/land/kit/base";
import type { SectionProps } from "../types";

/**
 * `studioRules` — a statement beside two columns of checks (board LandCoachStudioLayersP1, "Each
 * layer keeps its own rules"). The checks read down the first column, then the second; a phone shows
 * every check too, in one column (ACA-2291; `phone` is not read).
 */
export function StudioRules({ section }: SectionProps<StudioRulesSection>) {
  const id = section.anchor ?? section._key;
  const half = Math.ceil(section.items.length / 2);
  const cols = [section.items.slice(0, half), section.items.slice(half)];
  return (
    <Section
      bare
      head={false}
      id={id}
      labelledBy={`${id}-heading`}
      tight
      tone={section.tone}
      wrapClassName="csl-rules"
    >
      <div className="flex flex-col gap-4">
        {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
        <h2 className="ld-h2 m-0" id={`${id}-heading`}>
          {section.title}
        </h2>
      </div>
      {cols.map((col, c) => (
        <ul key={c} className="csl-rule-list">
          {col.map((item) => (
            <li key={item.text}>
              <Check aria-hidden="true" />
              <span>{item.text}</span>
            </li>
          ))}
        </ul>
      ))}
    </Section>
  );
}
