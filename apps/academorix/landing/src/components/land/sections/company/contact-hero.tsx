/**
 * `contactHero` — the contact page's hero (ACA-2339, design ui-landing-pages-designs/contact.html):
 * the eyebrow, "Talk to us" with its marked word, the lede, the reply promise as a chip and the
 * safeguarding strip on the start side; the "I am…" picker (a client island) on the end side.
 *
 * The safeguarding strip is painted with the first render and never animates or collapses: a
 * frightened visitor sees it on the first screen at every width. Server component; every word is
 * content.
 */
import { Clock, TriangleExclamation } from "@gravity-ui/icons";

import type { ContactHeroSection } from "@/src/constants/marketing/content";

import { Chip, Eyebrow, More, Title } from "#components/land/kit/base";
import type { SectionProps } from "../types";
import { ContactPicker } from "./contact-picker";

export function ContactHero({ section }: SectionProps<ContactHeroSection>) {
  const id = section.anchor ?? section._key;
  return (
    <section aria-labelledby={`${id}-heading`} className="ld-hero co-hx co-cx" id={id}>
      <div className="ld-wrap co-hx-grid co-hx-two co-cx-grid">
        <div className="flex min-w-0 flex-col items-start gap-5">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title as="h1" id={`${id}-heading`} mark={section.titleMark} size="display">
            {section.title}
          </Title>
          <p className="ld-lead text-muted">{section.body}</p>
          <Chip className="co-cx-reply" icon={Clock}>
            {section.reply}
          </Chip>
          <div className="co-sg-strip" role="note">
            <TriangleExclamation aria-hidden="true" className="co-sg-ico" />
            <b>{section.notice.text}</b>
            {section.notice.link ? (
              <More className="co-sg-more" href={section.notice.link.href}>
                {section.notice.link.label}
              </More>
            ) : null}
          </div>
        </div>
        <div className="co-hx-art">
          <ContactPicker picker={section.picker} />
        </div>
      </div>
    </section>
  );
}
