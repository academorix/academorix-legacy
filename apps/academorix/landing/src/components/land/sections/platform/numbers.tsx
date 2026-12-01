/**
 * `platformNumbers` — a strip of counted or already published numbers between hairlines (ACA-2306):
 * no cards, each figure in display type over its words. The figures come from code in the document
 * (the sport registry, the plans, the trial), never typed. Server component.
 *
 * Motion (5g.11): each figure rolls once on view (`Roll`); reduced motion shows the final numbers.
 */
import type { PlatformNumbersSection } from "@/src/constants/marketing/content";

import { Section } from "#components/land/kit/base";
import { Roll } from "#components/land/kit/motion";
import type { SectionProps } from "../types";

export function PlatformNumbers({ section }: SectionProps<PlatformNumbersSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section bare className="pf-nums-sec" head={false} id={id} kind="pf-sec" label={section.label}>
      <ul className="pf-nums">
        {section.items.map((n) => (
          <li key={n._key ?? n.label}>
            <strong>{/\d/.test(n.value) ? <Roll value={n.value} /> : n.value}</strong>
            <span>{n.label}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
