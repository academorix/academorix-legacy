import type { RoleRulesSection } from "@/src/constants/marketing/content";

import { Section } from "#components/land/kit/base";
import { Shot } from "#components/land/kit/shot";
import type { SectionProps } from "../types";
import { Art } from "./art";
import { withFacts } from "./facts";

/**
 * `roleRules` — rules the product keeps for this person (the coach page's "a guardian on every
 * thread" and "the medical card, only on duty"), on night by default: two side by side on a wide
 * screen, each its composed picture (the zoomed phone with the rule lifted in front) over its
 * title and sentence; stacked on a phone.
 */
export function RoleRules({ section, site }: SectionProps<RoleRulesSection>) {
  return (
    <Section section={section} tight tone={section.tone ?? "night"}>
      <ul className="grid gap-12 lg:grid-cols-2 lg:gap-(--ld-col-gap)">
        {section.items.map((r) => (
          <li key={r.title} className="flex flex-col items-center gap-5">
            {r.art ? (
              <Art art={r.art} className="w-full" />
            ) : (
              <div className="mx-auto w-full max-w-[16.25rem]">
                <Shot shot={r.shot} sizes="260px" words={site.settings.land.status} />
              </div>
            )}
            <div className="flex w-full max-w-[26.25rem] flex-col gap-3">
              <h3 className="ld-h3">{r.title}</h3>
              <p className="ld-small text-muted">{withFacts(r.body)}</p>
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}
