import { cn } from "@heroui/styles";

import type { GrowHeroSection } from "@/src/constants/marketing/content";

import { Icon } from "../../brand/icon";
import { Actions, Cta } from "../../kit/cta";
import { FamilyLockup } from "../../kit/family";
import { shotForLocale } from "../../kit/live-shot-variants";
import { MotionRuntime, Wipe } from "../../kit/motion";
import { SmartLink } from "../../util/smart-link";
import { MarkTitle, Pic } from "../modules/parts";
import type { SectionProps } from "../types";
import { Chip, GrowLabel, sectionId, Tile } from "./parts";
import { ReachStage } from "./reach";

/**
 * `growHero` — a capability page's own hero (boards LandModuleWebsites / Marketing / Reports /
 * Apps / Setup / Shop, canvas-v21-4): the label or the product's "by Academorix" lockup (+ a chip),
 * the words on the reading-start side, the scene beside them bleeding off the far
 * edge, and (Apps) a wide screen under both that the hero's bottom edge cuts. The product bar
 * sits in the top padding, as on the board; the phone gets its own composition of the scene.
 *
 * Motion (PAGE-TYPES 8 and 13): the marked word of the h1 sweeps once the line is in, the scene
 * wipes in behind the speed bars and then plays its one live moment (`src/styles/land/tours-grow.css`).
 *
 * A hero with `reach` (Marketing, ACA-2940, hero A "One yes, every channel") draws the reach stage
 * from its own words in place of the captured scene (`./reach.tsx`). A Coming tile of the works
 * rows carries its Coming chip and is dimmed: a channel that is Coming is never drawn as sending.
 */
export function GrowHero({ section, site }: SectionProps<GrowHeroSection>) {
  const id = sectionId(section);
  const settings = site.settings;
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn("mod-hero is-split tg-hero", section.wide && "has-wide")}
      id={id}
    >
      <MotionRuntime />
      <div className={cn("ld-wrap tg-hero-grid", section.reach && "has-reach")}>
        <div className="mod-hero-t tg-hero-t" data-motion="mark">
          {section.lockup ? (
            <span className="tg-hero-lockup">
              <FamilyLockup
                className="tg-lockup"
                form="stacked"
                label={section.lockupLabel ?? section.title}
                locale={site.locale}
                product={section.lockup}
                size={24}
              />
              <Chip settings={settings} status={section.lockupStatus} />
            </span>
          ) : (
            <GrowLabel note={section.eyebrowNote} settings={settings}>
              {section.eyebrow}
            </GrowLabel>
          )}
          <h1 className="mod-h1 tg-h1" id={`${id}-heading`}>
            <MarkTitle mark={section.titleMark} look={section.markStyle} title={section.title} />
          </h1>
          <p className="ld-lead text-muted">{section.body}</p>
          {section.ctas?.length ? (
            <Actions>
              {section.ctas.map((c, i) => (
                <Cta
                  key={c.href + c.label}
                  href={c.href}
                  size="lg"
                  variant={
                    c.variant === "tertiary"
                      ? "ghost"
                      : (c.variant ?? (i ? "secondary" : "primary"))
                  }
                >
                  {c.label}
                </Cta>
              ))}
            </Actions>
          ) : null}
          {section.note ? (
            <p className={cn("ld-fine tg-hero-note", section.noteLead && "has-lead")}>
              {section.noteIcon ? (
                <Icon className="tg-hero-note-i" name={section.noteIcon} />
              ) : null}
              <Chip settings={settings} status={section.noteStatus} />
              <span>
                {section.noteLead ? <b>{section.noteLead}</b> : null}
                {section.noteLead ? " " : null}
                {section.note}
              </span>
            </p>
          ) : null}
          {section.works?.length ? (
            <div className="tg-hero-works">
              {section.works.map((row) => (
                <div key={row.label} className="tg-hero-works-row">
                  <span className="ld-fine">{row.label}</span>
                  <ul aria-label={row.label} className="tg-tiles">
                    {row.tiles.map((t) => (
                      <li key={t.name}>
                        <Tile settings={settings} tile={t} />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : null}
          {section.chips?.length ? (
            <ul className="tg-hero-chips">
              {section.chips.map((c) => (
                <li key={c.href}>
                  <SmartLink className="ld-chip" href={c.href} icon={false}>
                    {c.icon ? <Icon name={c.icon} /> : null}
                    {c.label}
                  </SmartLink>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        {section.reach ? (
          <div className="tg-hero-scene is-reach">
            <ReachStage reach={section.reach} />
          </div>
        ) : (
          <div className="tg-hero-scene">
            <Wipe
              also={["live"]}
              bg="var(--background)"
              className={cn(section.phoneShot && "max-md:hidden")}
            >
              <Pic priority shot={section.shot} sizes="(max-width: 1279px) 60vw, 820px" />
            </Wipe>
            {section.phoneShot ? (
              <Wipe also={["live"]} bg="var(--background)" className="md:hidden">
                <Pic priority shot={shotForLocale(section.phoneShot, site.locale)} sizes="94vw" />
              </Wipe>
            ) : null}
          </div>
        )}
      </div>
      {section.wide ? (
        <div className="ld-wrap">
          <div className="tg-hero-wide">
            <Chip className="tg-corner" settings={settings} status={section.wideStatus} />
            <Wipe also={["live"]} bg="var(--background)" delay={160}>
              <Pic shot={section.wide} sizes="(max-width: 1279px) 94vw, 1200px" />
            </Wipe>
          </div>
        </div>
      ) : null}
    </section>
  );
}
