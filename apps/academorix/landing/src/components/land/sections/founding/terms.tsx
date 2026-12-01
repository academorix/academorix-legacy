/**
 * `foundingTerms` — the plain terms: the head on the reading-start side, one line per term on the
 * other (a label with its icon, then the bold start and the rest of the sentence).
 */
import type { FoundingTermsSection } from "@/src/constants/marketing/content";

import { Icon } from "#components/land/brand/icon";
import { Head, Section } from "#components/land/kit/base";
import type { SectionProps } from "../types";
import { offerText, offerValuesNow } from "./offer";

export async function FoundingTerms({ section, site }: SectionProps<FoundingTermsSection>) {
  const id = section.anchor ?? section._key;
  const values = await offerValuesNow(site.locale);
  return (
    <Section head={false} id={id} tone={section.tone}>
      <div className="grid items-start gap-12 min-[1000px]:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
        <Head
          eyebrow={section.eyebrow}
          id={`${id}-heading`}
          lede={section.lede}
          mark={section.titleMark}
          title={section.title}
        />
        <dl aria-labelledby={`${id}-heading`} className="fd-tbl">
          {section.rows.map((r) => (
            <div key={r.label} className="fd-row">
              <dt>
                {r.icon ? <Icon className="fd-ic" name={r.icon} /> : null}
                {offerText(r.label, values)}
              </dt>
              <dd>
                <b>{offerText(r.value, values)}</b>
                {r.body ? ` ${offerText(r.body, values)}` : null}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </Section>
  );
}
