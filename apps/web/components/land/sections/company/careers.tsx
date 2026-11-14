/**
 * `careersBand` — the careers card (About's #careers and the /careers page): an icon on its
 * tile, the eyebrow with whether roles are open, the title, one sentence, and the way to
 * introduce yourself. The link to the open roles shows only while careers are visible
 * (`siteSettings.careersVisible`; the /careers route redirects to /about otherwise).
 */
import { Clock } from "@gravity-ui/icons";

import type { CareersBandSection } from "@/lib/marketing/content";

import { Eyebrow, More, Picto, Title } from "../../kit/base";
import { Cta } from "../../kit/cta";
import type { SectionProps } from "../types";

export function CareersBand({ section, site }: SectionProps<CareersBandSection>) {
  const id = section.anchor ?? section._key;
  const link = site.settings.careersVisible ? section.link : undefined;
  return (
    <section aria-labelledby={`${id}-heading`} className="ld-sec tight flush-top" id={id}>
      <div className="ld-wrap">
        <div className="ld-form gap-6! md:flex-row! md:items-center md:gap-10! md:p-10!">
          <Picto icon={section.icon} size="lg" />
          <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
            <span className="flex flex-wrap items-center gap-3">
              {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
              {section.status ? (
                <span className="ld-st">
                  <Clock aria-hidden="true" />
                  {section.status}
                </span>
              ) : null}
            </span>
            <Title id={`${id}-heading`} mark={section.titleMark}>
              {section.title}
            </Title>
            <p className="ld-body max-w-[640px] text-muted">{section.body}</p>
            {link || section.secondary ? (
              <span className="mt-1 flex flex-wrap gap-x-6 gap-y-1">
                {link ? <More href={link.href}>{link.label}</More> : null}
                {section.secondary ? (
                  <More href={section.secondary.href}>{section.secondary.label}</More>
                ) : null}
              </span>
            ) : null}
          </div>
          <div className="flex flex-none flex-col items-start gap-3">
            <Cta href={section.cta.href} size="lg" variant="outline">
              {section.cta.label}
            </Cta>
            {section.note ? <p className="ld-fine">{section.note}</p> : null}
          </div>
        </div>
      </div>
    </section>
  );
}
