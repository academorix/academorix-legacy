/**
 * `aiJourneyHero` — the page's one h1 beside a carousel of sports: each sport's athlete (their drawn
 * 3D character, never a realistic photo of a child: ACA-2814) dissolves into the brand's bars, with
 * one thing Academorix AI prepared for it on a card. The words
 * are rendered here on the server; the carousel is a client island (`HeroCarousel`). The first photo
 * is the page's largest paint.
 */
import { CircleCheck } from "@gravity-ui/icons";

import type { AiJourneyHeroSection } from "@/src/constants/marketing/content/schema/land/ai.constant";
import { LOCALE_META, copyLocale } from "@/src/functions/i18n/locale.function";
import { PHOTOS, type PhotoId } from "@/src/functions/marketing/photos.function";

import { Eyebrow, More, Title } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { hasPhoto } from "../../kit/photo";
import { castPortrait } from "../../kit/player-card";
import type { SectionProps } from "../types";
import { HeroCarousel, type HeroSlide } from "./hero-carousel";

export function AiJourneyHero({ section, site }: SectionProps<AiJourneyHeroSection>) {
  const id = section.anchor ?? section._key;
  const slides: HeroSlide[] = section.slides
    .flatMap((s): HeroSlide[] => {
      const words = {
        key: s.sport,
        name: site.sportNames[s.sport] ?? s.sport,
        subject: s.subject,
        moment: s.moment,
        aiTitle: s.aiTitle,
        aiBody: s.aiBody,
        aiLabel: s.aiLabel,
      };
      // A child is their drawn 3D character (ACA-2814); decorative: the sport tab and the moment
      // beside it say what the slide shows.
      const character = castPortrait(s.character);
      if (character) return [{ ...words, src: character, alt: "", focus: s.focus ?? "50% 18%" }];
      const photoId = s.photo?.photo;
      if (!hasPhoto(photoId)) return [];
      const meta = PHOTOS[photoId as PhotoId];
      return [
        {
          ...words,
          src: meta.src,
          alt: meta.alt[copyLocale(site.locale)],
          focus: s.focus ?? meta.focus,
        },
      ];
    })
    .slice(0, 6);
  return (
    <HeroCarousel
      aiName={section.aiName ?? "Academorix AI"}
      id={id}
      label={section.carouselLabel}
      labelledBy={`${id}-title`}
      pauseLabel={section.pauseLabel}
      playLabel={section.playLabel}
      rtl={LOCALE_META[site.locale].dir === "rtl"}
      slides={slides}
    >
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
                c.variant === "tertiary" ? "ghost" : (c.variant ?? (i ? "secondary" : "primary"))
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
    </HeroCarousel>
  );
}
