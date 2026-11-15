import type { IconKey, PersonaHeroSection } from "@/lib/marketing/content";

import { Bars, Eyebrow, More, Picto, Slab, Title } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { Shot } from "../../kit/shot";
import { FoundingHomeBar } from "../founding/home-bar";
import type { SectionProps } from "../types";
import { Face } from "./face";
import { HeroCarousel } from "./hero-carousel";
import { StickyBar } from "./sticky-bar";

type Persona = PersonaHeroSection["personas"][number];

/** The tab's pictogram for each person (presentation, not content). */
const PERSONA_ICON: Record<Persona["key"], IconKey> = {
  owner: "home",
  coach: "stopwatch",
  frontDesk: "briefcase",
  medical: "heartPulse",
  parent: "persons",
  athlete: "medal",
};

/** How the scene's screen sits on the stage: a page, the station or a phone. */
function sceneKind(p: Persona) {
  const f = p.shot?.frame;
  if (f === "browser" || f === "window") return "browser";
  if (f === "tablet") return "tablet";
  return "phone";
}

/** The person on the scene's chip: their photo (staff) or drawn character, name and role. */
function Who({ p, first }: { p: Persona; first: boolean }) {
  if (!p.person) return null;
  return (
    <span className="hs-who">
      <Face avatar={p.person.avatar} photo={p.person.photo} priority={first} size={40} />
      <span className="min-w-0">
        <b>{p.person.name}</b>
        <small>{p.person.line}</small>
      </span>
    </span>
  );
}

/** One persona's scene on the wide stage (LandHeroScenes): who it is and the screen they use. */
function Scene({ p, i }: { p: Persona; i: number }) {
  const kind = sceneKind(p);
  const first = i === 0;
  return (
    <>
      <Who first={first} p={p} />
      {p.shot ? (
        <div className={`hs-dev hs-${kind}`}>
          <Shot
            caption={false}
            priority={first}
            shot={p.shot}
            sizes={
              kind === "phone"
                ? "(max-width: 767px) 1px, 260px"
                : "(max-width: 767px) 1px, (max-width: 1199px) 60vw, 660px"
            }
          />
        </div>
      ) : null}
    </>
  );
}

/** One persona's screen in the phone's own hero: the app rising from the bottom edge. */
function PhoneScene({ p, first }: { p: Persona; first: boolean }) {
  const shot = p.phoneShot ?? p.shot;
  if (!shot) return null;
  const framed = shot.frame === "phone" || shot.frame === "android" ? "phone" : "wide";
  return (
    <div className={`hs-pdev hs-p${framed}`}>
      <Shot
        caption={false}
        priority={first}
        shot={shot}
        sizes={
          framed === "phone" ? "(max-width: 767px) 320px, 1px" : "(max-width: 767px) 92vw, 1px"
        }
      />
    </div>
  );
}

/**
 * `personaHero` — the home's first screen (owner spec, 14 Nov evening; canvas v22 LandHomeP1,
 * LandHeroScenes and LandHomePhoneP1). The one hero line, the lead and the actions, then "See it
 * as": six persona tabs beside a stage of fixed ratio where each person's scene (their chip, the
 * brand's slant and speed bars, the screen they use in its frame) advances every 6 s. On a phone
 * the hero is its own composition inside the first screen: a short sentence, the two actions in a
 * row, the persona chips and the app rising from the bottom edge.
 *
 * The founding offer's bar sits above it while the offer is open (the founding area's part).
 */
export function PersonaHero({ section, site }: SectionProps<PersonaHeroSection>) {
  const id = section.anchor ?? section._key;
  const actionsId = `${id}-actions`;
  const primary = section.ctas.find((c) => c.variant === "primary");
  const secondary = section.ctas.find((c) => c.variant === "secondary");
  const links = section.ctas.filter((c) => c.variant === "tertiary");
  const personas = section.personas;
  const carousel = {
    label: section.carousel?.label ?? section.personasLabel ?? section.title,
    pause: section.carousel?.pause ?? "",
    play: section.carousel?.play ?? "",
    count: section.carousel?.count ?? "{n} / {total}",
  };
  const byKey = new Map(personas.map((p, i) => [p.key as string, i]));
  const ordered = (section.phoneOrder ?? [])
    .map((k) => byKey.get(k))
    .filter((i): i is number => i !== undefined);
  const phoneOrder = [...ordered, ...personas.map((_, i) => i).filter((i) => !ordered.includes(i))];
  const phoneFirst = phoneOrder[0] ?? 0;

  return (
    <>
      <FoundingHomeBar locale={site.locale} />
      <section aria-labelledby={`${id}-heading`} className="ld-hero home-hero" id={id}>
        <Slab className="home-hero-slab" tone="soft" />
        <Bars className="abs end-(--ld-gutter) top-(--ld-sec) max-[899px]:hidden" size="lg" />
        <div className="ld-wrap home-hero-wrap">
          <div className="home-hero-copy">
            {section.eyebrow ? (
              <Eyebrow className="max-md:hidden">{section.eyebrow}</Eyebrow>
            ) : null}
            <Title as="h1" id={`${id}-heading`} mark={section.titleMark} size="hero">
              {section.title}
            </Title>
            <p className="ld-lead text-muted max-md:hidden">{section.body}</p>
            <p className="ld-lead text-muted md:hidden">{section.bodyShort ?? section.body}</p>
            <div className="flex w-full flex-col items-start gap-3 md:gap-4" id={actionsId}>
              <Actions className="max-md:w-full max-md:flex-nowrap max-md:gap-2">
                {primary ? (
                  <Cta
                    className="max-md:flex-1 max-md:justify-center"
                    href={primary.href}
                    size="lg"
                    track="cta.home.hero.demo"
                  >
                    {primary.label}
                  </Cta>
                ) : null}
                {secondary ? (
                  <Cta
                    className="max-md:flex-1 max-md:justify-center"
                    href={secondary.href}
                    size="lg"
                    track="cta.home.hero.trial"
                    variant="outline"
                  >
                    {section.secondaryShort ? (
                      <>
                        <span className="md:hidden">{section.secondaryShort}</span>
                        <span className="max-md:hidden">{secondary.label}</span>
                      </>
                    ) : (
                      secondary.label
                    )}
                  </Cta>
                ) : null}
                {links.map((c) => (
                  <More key={c.href} className="max-md:hidden md:ms-2" href={c.href}>
                    {c.label}
                  </More>
                ))}
              </Actions>
              {section.note ? <p className="ld-fine max-md:hidden">{section.note}</p> : null}
            </div>
          </div>
          <HeroCarousel
            controls={carousel}
            label={carousel.label}
            phoneOrder={phoneOrder}
            phones={personas.map((p, i) => (
              <PhoneScene key={p.key} first={i === phoneFirst} p={p} />
            ))}
            scenes={personas.map((p, i) => (
              <Scene key={p.key} i={i} p={p} />
            ))}
            stage={
              <>
                <span aria-hidden="true" className="hs-slab" />
                <Bars className="hs-bars" size="sm" />
              </>
            }
            tabs={personas.map((p) => ({
              key: p.key,
              label: p.label,
              line: p.line,
              icon: <Picto icon={PERSONA_ICON[p.key]} />,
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
