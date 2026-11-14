/**
 * `aiJourneyHero` — the page's one h1 beside the session the journey follows. The photo is the
 * page's largest paint (`priority`); its reading-start side fades into the brand's bars
 * (`HeroField`, a client island that starts when the page is idle).
 */
import { CircleCheck } from "@gravity-ui/icons";
import Image from "next/image";

import type { AiJourneyHeroSection } from "@/lib/marketing/content/schema/land/ai";
import { PHOTOS, type PhotoId } from "@/lib/marketing/photos";

import { Actions, Cta } from "../../kit/cta";
import { Eyebrow, More, Title } from "../../kit/base";
import { hasPhoto } from "../../kit/photo";
import type { SectionProps } from "../types";
import { HeroField } from "./hero-field";

export function AiJourneyHero({ section, site }: SectionProps<AiJourneyHeroSection>) {
  const id = section.anchor ?? section._key;
  const photoId = section.photo.photo;
  const meta = hasPhoto(photoId) ? PHOTOS[photoId as PhotoId] : null;
  /**
   * The crop keeps the people on the far side of the photo, clear of the dissolve. Shared by the
   * picture and the canvas, so the bars sample exactly what is shown.
   */
  const focus = "16% 32%";
  return (
    <section aria-labelledby={`${id}-title`} className="aj-hero" id={id}>
      <div className="aj-hero-media">
        {meta ? (
          <div className="aj-hero-photo">
            <Image
              fill
              priority
              alt={meta.alt[site.locale]}
              sizes="(max-width: 1099px) 100vw, 66vw"
              src={meta.src}
              style={{ objectFit: "cover", objectPosition: focus }}
            />
          </div>
        ) : null}
        <HeroField focus={focus} />
        <p className="aj-moment">
          <span aria-hidden="true" className="aj-moment-bars">
            <i />
            <i />
            <i />
          </span>
          {section.moment}
        </p>
      </div>
      <div className="ld-wrap aj-hero-in">
        <div className="aj-hero-text">
          <div className="aj-hero-top">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            {section.chips?.length ? (
              <ul className="aj-hero-chips">
                {section.chips.map((c) => (
                  <li key={c} className="ld-chip">
                    <CircleCheck aria-hidden="true" />
                    {c}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <Title as="h1" id={`${id}-title`} mark={section.titleMark} size="hero">
            {section.title}
          </Title>
          <p className="ld-lead aj-hero-body">{section.body}</p>
          {section.ctas?.length ? (
            <Actions>
              {section.ctas.map((c, i) => (
                <Cta
                  key={c.href + c.label}
                  href={c.href}
                  size="lg"
                  variant={
                    c.variant === "tertiary" ? "ghost" : (c.variant ?? (i ? "outline" : "primary"))
                  }
                >
                  {c.label}
                </Cta>
              ))}
            </Actions>
          ) : null}
          {section.follow ? (
            <More className="aj-follow" href={section.follow.href}>
              {section.follow.label}
            </More>
          ) : null}
        </div>
      </div>
    </section>
  );
}
