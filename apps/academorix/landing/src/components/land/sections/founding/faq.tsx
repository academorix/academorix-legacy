/**
 * `foundingFaq` — the questions before applying: the head and a help link on the reading-start
 * side, the questions as native disclosures beside it (FAQPage JSON-LD when asked).
 */
import type { FoundingFaqSection } from "@/src/constants/marketing/content";
import { faqLd } from "@/src/functions/marketing/ld.function";

import { Head, Section } from "#components/land/kit/base";
import { Faq } from "#components/land/kit/faq";
import { JsonLd } from "#components/land/util/json-ld";
import { SmartLink } from "#components/land/util/smart-link";
import type { SectionProps } from "../types";
import { offerText, offerValuesNow } from "./offer";

export async function FoundingFaq({ section, site }: SectionProps<FoundingFaqSection>) {
  const id = section.anchor ?? section._key;
  const values = await offerValuesNow(site.locale);
  const items = section.items.map((i) => ({
    q: offerText(i.q, values),
    a: offerText(i.a, values),
  }));
  return (
    <Section head={false} id={id} tone={section.tone ?? "muted"}>
      <div className="grid items-start gap-10 min-[1000px]:grid-cols-[minmax(0,340px)_minmax(0,1fr)] min-[1000px]:gap-12">
        <Head
          eyebrow={section.eyebrow}
          id={`${id}-heading`}
          lede={section.lede}
          mark={section.titleMark}
          title={section.title}
        >
          {section.helpLink ? (
            <p className="ld-body text-muted">
              {section.help ? `${section.help} ` : null}
              <SmartLink
                className="rounded-[2px] font-semibold text-link underline underline-offset-3 hover:decoration-2 active:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                href={section.helpLink.href}
              >
                {section.helpLink.label}
              </SmartLink>
            </p>
          ) : null}
        </Head>
        <Faq className="min-w-0" group={`${id}-faq`} items={items} />
      </div>
      {section.structuredData ? <JsonLd data={faqLd(items)} /> : null}
    </Section>
  );
}
