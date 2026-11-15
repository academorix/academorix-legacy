import type { RoleRulesSection } from "@/lib/marketing/content";

import { Section } from "../../kit/base";
import { Shot } from "../../kit/shot";
import type { SectionProps } from "../types";
import { withFacts } from "./facts";

/**
 * `roleRules` — rules the product keeps for this person, each beside the screen that shows it:
 * two side by side on a wide screen, stacked on a phone. On night unless the section says otherwise.
 */
export function RoleRules({ section, site }: SectionProps<RoleRulesSection>) {
  return (
    <Section section={section} tight tone={section.tone ?? "night"}>
      <ul className="grid gap-12 lg:grid-cols-2 lg:gap-(--ld-col-gap)">
        {section.items.map((r) => (
          <li
            key={r.title}
            className="grid items-start gap-6 sm:grid-cols-[minmax(0,16.25rem)_minmax(0,1fr)]"
          >
            <div className="mx-auto w-full max-w-[16.25rem]">
              <Shot shot={r.shot} sizes="260px" words={site.settings.land.status} />
            </div>
            <div className="flex flex-col gap-3 sm:pt-2">
              <h3 className="ld-h3">{r.title}</h3>
              <p className="ld-small text-muted">{withFacts(r.body)}</p>
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}
