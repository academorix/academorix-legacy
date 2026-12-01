/**
 * `sportPageHero` — the top of the sports index and of every sport page (boards LandSports and
 * LandSport*, canvas v43): centred eyebrow, the title with its marked words, a lead, the page's one
 * lime action and the trial as the ghost button, then the board's own scene under them, full width
 * and cut by the hero's bottom edge (its own composition at phone width). No slanted panel. Server
 * component.
 */
import type { SportPageHeroSection } from "@/src/constants/marketing/content";

import { Eyebrow, Title } from "#components/land/kit/base";
import { Actions, Cta } from "#components/land/kit/cta";
import { Shot } from "#components/land/kit/shot";
import type { SectionProps } from "../types";

export function SportPageHero({ section, site }: SectionProps<SportPageHeroSection>) {
  const id = section.anchor ?? section._key;
  const words = site.settings.land.status;
  return (
    <section aria-labelledby={`${id}-heading`} className="sp-hero" id={id}>
      <span aria-hidden="true" className="sp-hero-wash" />
      {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
      <Title
        as="h1"
        className="sp-fit"
        id={`${id}-heading`}
        mark={section.titleMark}
        size="display"
      >
        {section.title}
      </Title>
      <p className="ld-lead">{section.body}</p>
      {section.ctas.length ? (
        <Actions>
          {section.ctas.map((c, i) => (
            <Cta
              key={c.href + c.label}
              href={c.href}
              size="lg"
              variant={i === 0 && c.variant !== "secondary" ? "primary" : "secondary"}
            >
              {c.label}
            </Cta>
          ))}
        </Actions>
      ) : null}
      {section.stage ? (
        <div className="sp-stage">
          <Shot
            caption={false}
            className={section.stagePhone ? "max-md:hidden" : undefined}
            priority
            shot={section.stage}
            sizes="(max-width: 1440px) 100vw, 1440px"
            words={words}
          />
          {section.stagePhone ? (
            <Shot
              caption={false}
              className="md:hidden"
              shot={section.stagePhone}
              sizes="100vw"
              words={words}
            />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
