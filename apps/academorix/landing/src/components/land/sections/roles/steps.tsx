import { cn } from "@heroui/styles";

import type { SolutionStepsSection } from "@/src/constants/marketing/content";

import { Section } from "#components/land/kit/base";
import type { SectionProps } from "../types";
import { withFacts } from "./facts";

/**
 * `solutionSteps` — numbered getting-started steps in a row (three or four), each under a rule,
 * with an optional line of small print under them.
 */
export function SolutionSteps({ section }: SectionProps<SolutionStepsSection>) {
  const n = section.items.length;
  return (
    <Section section={section} tight>
      <ol
        className={cn(
          "grid gap-6 sm:grid-cols-2",
          n === 3 && "md:grid-cols-3",
          n >= 4 && "lg:grid-cols-4",
        )}
      >
        {section.items.map((s, i) => (
          <li key={s.title} className="flex flex-col gap-3 border-t-2 border-separator pt-5">
            <span aria-hidden="true" className="ld-stat-v text-(length:--ld-h2-size)!">
              {i + 1}
            </span>
            <h3 className="ld-h3">{s.title}</h3>
            <p className="ld-small text-muted">{withFacts(s.body)}</p>
          </li>
        ))}
      </ol>
      {section.note ? <p className="ld-small mt-8 text-muted">{withFacts(section.note)}</p> : null}
    </Section>
  );
}
