import { Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type { HomeHeroSection } from "@/lib/marketing/content";

import { Eyebrow, Title } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { BrowserFrame, Lift } from "../../kit/frames";
import { FoundingHomeBar } from "../founding/home-bar";
import type { SectionProps } from "../types";
import { ShotScreen } from "./shot-parts";
import { StickyBar } from "./sticky-bar";

/**
 * `homeHero` — the home's hero, direction C (boards LandHomeHeroC and LandHomeHeroCPhone): the
 * owner's three five o'clock questions as a very large headline, the sentence with the two actions
 * on its far side, and one light product moment (the owner's home at 17:00, in its tray) cut by the
 * hero's bottom edge, with three small parts lifted out in front of it. No carousel, no rotation,
 * no slanted panel. "Book a demo" is the page body's one lime action; the trial is the outline.
 *
 * The founding offer's bar sits above it while the offer is open (the founding area's part), and
 * the phone's sticky "Book a demo" appears once the hero's actions have scrolled away.
 */
export function HomeHero({ section, site }: SectionProps<HomeHeroSection>) {
  const id = section.anchor ?? section._key;
  const actionsId = `${id}-actions`;
  return (
    <>
      <FoundingHomeBar locale={site.locale} />
      <section aria-labelledby={`${id}-heading`} className="ld-hero hh-hero" id={id}>
        <div className="ld-wrap hh-wrap">
          {section.eyebrow ? <Eyebrow className="hh-eb">{section.eyebrow}</Eyebrow> : null}
          <Title as="h1" className="hh-t" id={`${id}-heading`} mark={section.titleMark} size="hero">
            {section.title}
          </Title>
          <div className="hh-row">
            {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
            <div className="hh-act" id={actionsId}>
              <Actions className="max-md:w-full max-md:flex-nowrap max-md:gap-2">
                <Cta
                  className="max-md:flex-1 max-md:justify-center"
                  href={section.primary.href}
                  size="lg"
                  track="cta.home.hero.demo"
                >
                  {section.primary.label}
                </Cta>
                {section.secondary ? (
                  <Cta
                    className="max-md:flex-1 max-md:justify-center"
                    href={section.secondary.href}
                    size="lg"
                    track="cta.home.hero.trial"
                    variant="outline"
                  >
                    {section.secondary.label}
                  </Cta>
                ) : null}
              </Actions>
              {section.note ? (
                <p className="ld-fine flex items-center gap-2">
                  <Check aria-hidden="true" className="size-3.5 shrink-0 text-mark" />
                  {section.note}
                </p>
              ) : null}
            </div>
          </div>
          <div className="hh-stage">
            <div className="hh-fr">
              <BrowserFrame flush="b" theme={section.shot.theme} tray url={section.shot.url}>
                <ShotScreen
                  priority
                  shot={section.shot}
                  sizes="(max-width: 767px) 1040px, 1200px"
                />
              </BrowserFrame>
            </div>
            {(section.lifts ?? []).map((l) => (
              <Lift key={l.place} className={cn("hh-lift", `hh-lift-${l.place}`)}>
                <ShotScreen shot={l.shot} sizes="370px" />
              </Lift>
            ))}
          </div>
          {/* Inside the wrap: a direct child of .ld-hero is made relative, and the bar is fixed. */}
          <StickyBar
            href={section.primary.href}
            label={site.settings.land.sticky.label}
            text={section.primary.label}
            watchId={actionsId}
          />
        </div>
      </section>
    </>
  );
}
