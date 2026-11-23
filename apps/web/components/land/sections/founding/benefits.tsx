/**
 * `foundingBenefits` — what founding academies get: plain cards (an icon on its tile, a title, a
 * sentence) beside a shot of the plan step showing the founding price before anything is paid.
 */
import { QA } from "country-flag-icons/react/3x2";

import type { FoundingBenefitsSection } from "@/lib/marketing/content";
import { hostingFlagLabel, showsHostingFlag } from "@/lib/marketing/hosting-flag";

import { Picto, Section } from "../../kit/base";
import { Shot } from "../../kit/shot";
import type { SectionProps } from "../types";
import { offerText, offerValuesNow } from "./offer";

export async function FoundingBenefits({ section, site }: SectionProps<FoundingBenefitsSection>) {
  const values = await offerValuesNow(site.locale);
  return (
    <Section section={section} tone={section.tone ?? "muted"}>
      <div className="grid items-start gap-12 min-[1100px]:grid-cols-[minmax(0,1fr)_minmax(0,520px)]">
        <ul className="ld-fgrid c2 gap-x-8! gap-y-10!">
          {section.items.map((f) => (
            <li key={f.title} className="ld-feat plain">
              <Picto icon={f.icon} size="sm" />
              <h3 className="ld-h3 flex items-center gap-2">
                {showsHostingFlag(f) ? (
                  <span className="block h-3.5 w-[21px] shrink-0 overflow-hidden rounded-[2px] shadow-[inset_0_0_0_1px_var(--border)]">
                    <QA
                      aria-label={hostingFlagLabel(site.settings.land, site.locale)}
                      className="block size-full"
                      role="img"
                    />
                  </span>
                ) : null}
                {offerText(f.title, values)}
              </h3>
              <p className="ld-small text-muted">{offerText(f.body, values)}</p>
            </li>
          ))}
        </ul>
        {section.shot ? (
          <Shot
            shot={section.shot}
            sizes="(max-width: 1099px) 92vw, 520px"
            words={site.settings.land.status}
          />
        ) : null}
      </div>
    </Section>
  );
}
