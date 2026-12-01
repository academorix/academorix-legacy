/**
 * `wlHero` — the top of `/white-label` (board LandWhiteLabelP1, canvas v43): the promise, the
 * prices button (outline: the page's one lime action is Book a demo in the closing band) and a
 * quiet link, the state of the parts still to come, then one family app in three academies'
 * brands: three light windows, each whole and on one top line, with one caption. No slab.
 * On a phone the three windows stand one under the other (ACA-2332).
 */
import type { WlHeroSection } from "@/src/constants/marketing/content";

import { Cap, Eyebrow, More, Status, Title } from "#components/land/kit/base";
import { Actions, Cta } from "#components/land/kit/cta";
import { Shot } from "#components/land/kit/shot";
import type { SectionProps } from "../types";

export function WlHero({ section, site }: SectionProps<WlHeroSection>) {
  const id = section.anchor ?? section._key;
  const words = site.settings.land.status;
  const status = section.status && section.status !== "shipped" ? section.status : null;
  return (
    <section aria-labelledby={`${id}-heading`} className="ld-hero wl-hero" id={id}>
      <div className="ld-wrap flex flex-col gap-12">
        <div className="flex max-w-[820px] flex-col items-start gap-5">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title as="h1" id={`${id}-heading`} mark={section.titleMark} size="display">
            {section.title}
          </Title>
          <p className="ld-lead">{section.body}</p>
          <Actions>
            <Cta href={section.action.href} size="lg" variant="secondary">
              {section.action.label}
            </Cta>
            {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
          </Actions>
          {status || section.statusNote ? (
            <p className="flex flex-wrap items-center gap-3">
              {status ? <Status kind={status}>{words[status]}</Status> : null}
              {section.statusNote ? (
                <span className="ld-small text-muted">{section.statusNote}</span>
              ) : null}
            </p>
          ) : null}
        </div>
        {section.shots.length ? (
          <figure className="wl-hero-fig">
            <div className="wl-scene">
              {section.shots.map((shot, i) => (
                <Shot
                  key={shot.src}
                  caption={false}
                  className="wl-scene-item"
                  priority={i === 0}
                  shot={shot}
                  sizes="(max-width: 767px) 92vw, 400px"
                />
              ))}
            </div>
            {section.caption ? <Cap>{section.caption}</Cap> : null}
          </figure>
        ) : null}
      </div>
    </section>
  );
}
