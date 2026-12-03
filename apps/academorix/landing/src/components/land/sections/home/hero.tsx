import { Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { Fragment } from "react";

import type { HomeHeroSection } from "@/src/constants/marketing/content";

import { Eyebrow, Marked } from "../../kit/base";
import { Cta } from "../../kit/cta";
import { BrowserFrame, Lift } from "../../kit/frames";
import { liveShotKey } from "../../kit/live-shot";
import { shotForLocale } from "../../kit/live-shot-variants";
import { Land, LiveMoment, MotionRuntime, Stagger, WipeBars, motion } from "../../kit/motion";
import type { SectionProps } from "../types";
import { HERO_BOARD_SHOT, HeroBoardShot } from "./hero-board";
import { ShotScreen } from "./shot-parts";
import { StickyBar } from "./sticky-bar";

/** The headline's lines: one per clause, so each lands on its own (PAGE-TYPES 13). */
const clauses = (title: string) => title.split(/(?<=[,\u060C])\s+/);

/**
 * `homeHero` — the home's hero, direction C (boards LandHomeHeroC and LandHomeHeroCPhone): the
 * owner's three five o'clock questions as a very large headline, the sentence with the two actions
 * on its far side, and one light product moment (the owner's home at 17:00, in its tray) cut by the
 * hero's bottom edge, with three small parts lifted out in front of it. No carousel, no rotation,
 * no slanted panel. "Book a demo" is the page body's one lime action; the trial is the outline.
 *
 * Motion (PAGE-TYPES 13, the hero row): the headline lands clause by clause, the marker sweeps
 * "collecting?", the buttons rise, the screen wipes in behind the speed bars; then, in a loop that
 * runs only while the stage is the frame most in view, the three callouts arrive in turn and the
 * three figures on the screen roll as theirs arrives (src/styles/land/home.css, `.hhc-big`).
 *
 * An Arabic page draws the board and the three callouts in Arabic, right to left (ACA-2794: the
 * board's own words, `shotForLocale` for the callouts), and the highlighted clause stays on one line.
 *
 * The screen answers a press (owner, 26 Nov; ui.md "Frames": every product picture answers): when it
 * is the designed `home/hero-today` it is the working board (./hero-board-client: venues switch, rows
 * open their detail, local state only, back to its first state after 20 s untouched), never a
 * picture of one. The lifted callouts are decoration (`aria-hidden`, no pointer): the board says the
 * same in words and can be pressed under them.
 *
 * The announcement bar is the shell's (above the header); the phone's sticky "Book a demo" appears
 * once the hero's actions have scrolled away.
 */
export function HomeHero({ section, site }: SectionProps<HomeHeroSection>) {
  const id = section.anchor ?? section._key;
  const actionsId = `${id}-actions`;
  const lines = clauses(section.title);
  return (
    <section aria-labelledby={`${id}-heading`} className="ld-hero hh-hero" id={id}>
      <MotionRuntime />
      <div className="ld-wrap hh-wrap">
        {section.eyebrow ? <Eyebrow className="hh-eb">{section.eyebrow}</Eyebrow> : null}
        <h1 className="ld-hero-t hh-t" id={`${id}-heading`} {...motion("mark")}>
          {lines.map((line, i) => (
            <Fragment key={line}>
              {i > 0 ? " " : null}
              <Land delay={i * 60}>
                <Marked mark={section.titleMark} title={line} />
              </Land>
            </Fragment>
          ))}
        </h1>
        <div className="hh-row">
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
          <div className="hh-act" id={actionsId}>
            <Stagger
              className="ld-actions max-md:w-full max-md:flex-nowrap max-md:gap-2"
              delay={420}
            >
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
                  variant="secondary"
                >
                  {section.secondary.label}
                </Cta>
              ) : null}
            </Stagger>
            {section.note ? (
              <p className="ld-fine flex items-center gap-2">
                <Check aria-hidden="true" className="size-3.5 shrink-0 text-mark" />
                {section.note}
              </p>
            ) : null}
          </div>
        </div>
        {/* The stage itself wipes in (the screen is wider than a phone, so the wipe is watched on the
            stage, whose own box is in view) and then loops its callouts. */}
        <LiveMoment also={["wipe"]} className="hh-stage" duration={6000}>
          <div className="hh-fr">
            <BrowserFrame flush="b" theme={section.shot.theme} tray url={section.shot.url}>
              {liveShotKey(section.shot.src) === HERO_BOARD_SHOT ? (
                <HeroBoardShot locale={site.locale} theme={section.shot.theme} />
              ) : (
                <ShotScreen
                  priority
                  shot={section.shot}
                  sizes="(max-width: 767px) 1040px, 1200px"
                />
              )}
            </BrowserFrame>
          </div>
          {(section.lifts ?? []).map((l) => (
            <Lift key={l.place} className={cn("hh-lift", `hh-lift-${l.place}`)}>
              <div aria-hidden="true">
                <ShotScreen shot={shotForLocale(l.shot, site.locale)} sizes="370px" />
              </div>
            </Lift>
          ))}
          <WipeBars />
        </LiveMoment>
        {/* Inside the wrap: a direct child of .ld-hero is made relative, and the bar is fixed. */}
        <StickyBar
          href={section.primary.href}
          label={site.settings.land.sticky.label}
          text={section.primary.label}
          watchId={actionsId}
        />
      </div>
    </section>
  );
}
