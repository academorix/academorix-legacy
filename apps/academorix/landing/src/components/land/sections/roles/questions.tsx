import type { RoleQuestionsSection } from "@/src/constants/marketing/content";
import { faqLd } from "@/src/functions/marketing/ld.function";

import { Faq } from "#components/land/kit/faq";
import { Head, Section } from "#components/land/kit/base";
import { JsonLd } from "#components/land/util/json-ld";
import type { SectionProps } from "../types";

/**
 * `roleQuestions` — the page's questions (`#questions`): the head on the reading-start side (4 of
 * 12 columns), the questions as native disclosures beside it, with FAQPage JSON-LD when asked.
 * Stacked on a phone.
 */
export function RoleQuestions({ section }: SectionProps<RoleQuestionsSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section head={false} section={section} tight>
      <div className="ro-qgrid">
        <Head
          className="m-0!"
          eyebrow={section.eyebrow}
          id={section.title ? `${id}-heading` : undefined}
          lede={section.lede}
          mark={section.titleMark}
          title={section.title}
        />
        <Faq openFirst group={id} items={section.items} />
      </div>
      {section.structuredData ? <JsonLd data={faqLd(section.items)} /> : null}
    </Section>
  );
}
