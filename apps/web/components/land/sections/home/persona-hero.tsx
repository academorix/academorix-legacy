import { Fragment } from "react";

import type { IconKey, PersonaHeroSection } from "@/lib/marketing/content";

import { Icon } from "../../brand/icon";
import { Bars, Checks, Eyebrow, More, Slab, Title } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { Photo } from "../../kit/photo";
import { Shot, type StatusWords } from "../../kit/shot";
import type { Locale } from "@/lib/i18n/locale";
import { FoundingHomeBar } from "../founding/home-bar";
import type { SectionProps } from "../types";
import { HeroCarousel, SceneCard } from "./hero-carousel";
import { holoCardView } from "./holo/card-model";
import { StickyBar } from "./sticky-bar";

type Persona = PersonaHeroSection["personas"][number];

/** The tab's glyph for each person (presentation, not content). */
const PERSONA_ICON: Record<Persona["key"], IconKey> = {
  owner: "home",
  coach: "stopwatch",
  frontDesk: "briefcase",
  medical: "heartPulse",
  parent: "persons",
  athlete: "medal",
};

/** How the scene's main screen is laid out on the stage. */
function sceneKind(p: Persona) {
  if (p.card) return "card";
  const f = p.shot?.frame;
  if (f === "browser" || f === "window") return "browser";
  if (f === "tablet") return "tablet";
  return "phones";
}

/** The cast photo behind a scene, darkened toward the screens, with the lime slant and the bars. */
function Backdrop({
  p,
  locale,
  first,
  sizes,
  phone,
}: {
  p: Persona;
  locale: Locale;
  first: boolean;
  sizes: string;
  phone?: boolean;
}) {
  return (
    <>
      <div aria-hidden="true" className={phone ? "hs-pbg" : "hs-bg"}>
        {p.photo ? (
          <Photo fill alt="" id={p.photo} locale={locale} priority={first} sizes={sizes} />
        ) : null}
        <span className="hs-shade" />
      </div>
      <span aria-hidden="true" className="hs-slab" />
      <Bars className="hs-bars" size={phone ? "sm" : "lg"} />
    </>
  );
}

/** One persona's composed scene on the wide stage. */
function Scene({
  p,
  i,
  section,
  locale,
  words,
}: {
  p: Persona;
  i: number;
  section: PersonaHeroSection;
  locale: Locale;
  words: StatusWords;
}) {
  const kind = sceneKind(p);
  const first = i === 0;
  return (
    <>
      <Backdrop first={first} locale={locale} p={p} sizes="(max-width: 767px) 1px, 720px" />
      <div className={`hs-dev hs-${kind}`}>
        {kind === "card" && p.card && section.cardLabels ? (
          <SceneCard
            label={{
              back: section.cardLabels.showBack,
              front: section.cardLabels.showFront,
            }}
            pbLabel={section.cardLabels.pb}
            slide={i}
            view={holoCardView(p.card, section.cardLabels)}
          />
        ) : kind === "phones" ? (
          <>
            {p.overlay ? (
              <div className="hs-ph-back">
                <Shot caption={false} shot={p.overlay} sizes="(max-width: 767px) 1px, 200px" />
              </div>
            ) : null}
            {p.shot ? (
              <div className="hs-ph-front">
                <Shot
                  caption={false}
                  priority={first}
                  shot={p.shot}
                  sizes="(max-width: 767px) 1px, 240px"
                />
              </div>
            ) : null}
          </>
        ) : p.shot ? (
          <Shot
            caption={false}
            priority={first}
            shot={p.shot}
            sizes="(max-width: 767px) 1px, 560px"
            words={words}
          />
        ) : null}
      </div>
    </>
  );
}

/** One persona's scene in the phone's own hero: the app rising from the bottom edge. */
function PhoneScene({ p, i, locale }: { p: Persona; i: number; locale: Locale }) {
  const shot = p.phoneShot ?? p.shot;
  const framed = shot?.frame === "phone" || shot?.frame === "android" ? "phone" : "wide";
  return (
    <>
      <Backdrop first={i === 0} locale={locale} p={p} phone sizes="(max-width: 767px) 100vw, 1px" />
      {shot ? (
        <div className={`hs-pdev hs-p${framed}`}>
          <Shot
            caption={false}
            priority={i === 0}
            shot={shot}
            sizes="(max-width: 767px) 80vw, 1px"
          />
        </div>
      ) : null}
    </>
  );
}

/**
 * `personaHero` — the home's first screen (owner spec, 14 Nov evening): the one hero line, the
 * lead and the actions, then "See it as": six persona scenes on a stage of fixed ratio that advance
 * every 6 s, each the person's cast photo with the brand's slant and speed bars behind the screens
 * they use. On a phone the hero is its own composition inside the first screen: a short sentence,
 * the two actions in a row, the persona chips and the app rising from the bottom edge.
 *
 * The founding offer's bar sits above it while the offer is open (the founding area's part).
 * Actions: the lime "Book a demo" shows in the hero on a phone only (on wider screens the header
 * carries it), the trial is the grey action and "Explore the platform" a quiet link.
 */
export function PersonaHero({ section, site }: SectionProps<PersonaHeroSection>) {
  const id = section.anchor ?? section._key;
  const actionsId = `${id}-actions`;
  const primary = section.ctas.find((c) => c.variant === "primary");
  const buttons = section.ctas.filter((c) => c.variant !== "tertiary");
  const links = section.ctas.filter((c) => c.variant === "tertiary");
  const words = site.settings.land.status;
  const carousel = section.carousel ?? {
    label: section.personasLabel ?? section.title,
    previous: "",
    next: "",
    pause: "",
    play: "",
  };
  return (
    <>
      <FoundingHomeBar locale={site.locale} />
      <section aria-labelledby={`${id}-heading`} className="ld-hero home-hero" id={id}>
        <Slab className="max-md:hidden" tone="soft" />
        <Bars className="abs end-(--ld-gutter) top-(--ld-sec) max-[899px]:hidden" size="lg" />
        <div className="ld-wrap home-hero-wrap">
          <div className="home-hero-copy">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            <Title as="h1" id={`${id}-heading`} mark={section.titleMark} size="hero">
              {section.title}
            </Title>
            <p className="ld-lead text-muted max-md:hidden">{section.body}</p>
            <p className="ld-body text-muted md:hidden">{section.bodyShort ?? section.body}</p>
            <div className="flex w-full flex-col items-start gap-3 md:gap-4" id={actionsId}>
              <Actions className="max-md:w-full max-md:flex-wrap max-md:gap-2">
                {buttons.map((c) => (
                  <Cta
                    key={c.href + c.label}
                    className={
                      c.variant === "primary" ? "max-md:flex-1 md:hidden" : "max-md:flex-1"
                    }
                    href={c.href}
                    size="lg"
                    track={c.variant === "primary" ? "cta.home.hero.demo" : "cta.home.hero.trial"}
                    variant={c.variant === "primary" ? "primary" : "secondary"}
                  >
                    {c.label}
                  </Cta>
                ))}
                {links.map((c) => (
                  <More key={c.href} className="max-md:hidden md:ms-2" href={c.href}>
                    {c.label}
                  </More>
                ))}
              </Actions>
              {section.note ? <p className="ld-fine">{section.note}</p> : null}
            </div>
            {section.bullets?.length ? (
              <Checks className="max-md:hidden" items={section.bullets} />
            ) : null}
          </div>
          <HeroCarousel
            captions={section.personas.map((p) => p.shot?.caption)}
            controls={carousel}
            label={carousel.label}
            panels={section.personas.map((p) => (
              <Fragment key={p.key}>
                <p className="ld-h3">{p.headline}</p>
                <Checks items={p.points} />
                <More href={p.href}>{p.linkLabel ?? p.label}</More>
              </Fragment>
            ))}
            phones={section.personas.map((p, i) => (
              <PhoneScene key={p.key} i={i} locale={site.locale} p={p} />
            ))}
            scenes={section.personas.map((p, i) => (
              <Scene key={p.key} i={i} locale={site.locale} p={p} section={section} words={words} />
            ))}
            tabs={section.personas.map((p) => ({
              key: p.key,
              label: p.label,
              icon: <Icon className="size-[18px] shrink-0" name={PERSONA_ICON[p.key]} />,
            }))}
            tabsLabel={section.personasLabel}
          />
          {/* Inside the wrap: a direct child of .ld-hero is made relative, and the bar is fixed. */}
          {primary ? (
            <StickyBar
              href={primary.href}
              label={site.settings.land.sticky.label}
              text={primary.label}
              watchId={actionsId}
            />
          ) : null}
        </div>
      </section>
    </>
  );
}
