import { ArrowDown, ArrowRight } from "@gravity-ui/icons";

import type { PainOutcomeSection } from "@/src/constants/marketing/content";

import { Section } from "#components/land/kit/base";
import type { SectionProps } from "../types";
import { withFacts } from "./facts";

const ROW = "md:grid-cols-[minmax(0,1fr)_3rem_minmax(0,1fr)]";

/**
 * `painOutcome` — "Today" beside "With Academorix": each pain on the reading-start side, an arrow,
 * and the outcome that replaces it. On a phone each pair stacks, with its two labels visible.
 */
export function PainOutcome({ section }: SectionProps<PainOutcomeSection>) {
  return (
    <Section section={section} tight>
      <div
        aria-hidden="true"
        className={`hidden gap-x-4 border-b border-separator pb-3 md:grid ${ROW}`}
      >
        <span className="ld-label text-muted">{section.beforeLabel}</span>
        <span />
        <span className="ld-label">{section.afterLabel}</span>
      </div>
      <ul className="flex flex-col">
        {section.pairs.map((p) => (
          <li
            key={p.pain}
            className={`grid gap-x-4 gap-y-2 border-b border-separator py-5 md:items-center ${ROW}`}
          >
            <p className="ld-body text-muted">
              <span className="ld-label mb-1 block text-muted md:sr-only">
                {section.beforeLabel}
              </span>
              {withFacts(p.pain)}
            </p>
            <span aria-hidden="true" className="flex text-mark md:justify-center">
              <ArrowRight className="size-5 max-md:hidden rtl:-scale-x-100" />
              <ArrowDown className="size-5 md:hidden" />
            </span>
            <p className="ld-body">
              <span className="ld-label mb-1 block md:sr-only">{section.afterLabel}</span>
              {withFacts(p.outcome)}
            </p>
          </li>
        ))}
      </ul>
    </Section>
  );
}
