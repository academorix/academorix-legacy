import { Check } from "@gravity-ui/icons";

import type { RoleChecklistSection } from "@/src/constants/marketing/content";

import { Section } from "#components/land/kit/base";
import { ShipChip } from "../land-core";
import type { SectionProps } from "../types";
import { withFacts } from "./facts";

/**
 * `roleChecklist` — everything this person gets, one group per row between hairlines: the group's
 * name on the reading-start side, its points in three columns behind a tick, and the status chip
 * after a point not on sale yet. On a phone the name sits over one column of points.
 */
export function RoleChecklist({ section, site }: SectionProps<RoleChecklistSection>) {
  return (
    <Section section={section} tight>
      <div className="flex flex-col">
        {section.groups.map((g) => (
          <div key={g.title} className="ro-cg">
            <h3>{g.title}</h3>
            <ul className="ro-cl">
              {g.items.map((it) => (
                <li key={it.text}>
                  <Check aria-hidden="true" />
                  <span>
                    {withFacts(it.text)}
                    <ShipChip
                      className="ms-1.5 align-middle"
                      settings={site.settings}
                      status={it.status}
                    />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Section>
  );
}
