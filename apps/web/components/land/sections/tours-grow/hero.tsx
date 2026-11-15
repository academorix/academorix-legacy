import { cn } from "@heroui/styles";

import type { GrowHeroSection } from "@/lib/marketing/content";

import { Icon } from "../../brand/icon";
import { Actions, Cta } from "../../kit/cta";
import { SmartLink } from "../../util/smart-link";
import { MarkTitle, Pic } from "../modules/parts";
import type { SectionProps } from "../types";
import { GrowLockup } from "./lockup";
import { Chip, GrowLabel, sectionId, Tile } from "./parts";

/**
 * `growHero` — a capability page's own hero (boards LandModuleWebsites / Marketing / Reports /
 * Apps / Setup / Shop, canvas-v21-4): the label or the product's "by Academorix" lockup (+ a chip),
 * the words on the reading-start side, the scene beside them bleeding off the far
 * edge, and (Apps) a wide screen under both that the hero's bottom edge cuts. The product bar
 * sits in the top padding, as on the board; the phone gets its own composition of the scene.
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
      <div className="ld-wrap tg-hero-grid">
        <div className="mod-hero-t tg-hero-t">
          {section.lockup ? (
            <span className="tg-hero-lockup">
              <GrowLockup label={section.lockupLabel ?? section.title} lockup={section.lockup} />
              <Chip settings={settings} status={section.lockupStatus} />
            </span>
          ) : (
            <GrowLabel note={section.eyebrowNote} settings={settings}>
              {section.eyebrow}
            </GrowLabel>
          )}
          <h1 className="mod-h1 tg-h1" id={`${id}-heading`}>
            <MarkTitle mark={section.titleMark} style={section.markStyle} title={section.title} />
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
                    c.variant === "tertiary" ? "ghost" : (c.variant ?? (i ? "outline" : "primary"))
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
                        <Tile settings={settings} tile={{ name: t.name }} />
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
        <div className="tg-hero-scene">
          <div className={cn(section.phoneShot && "max-md:hidden")}>
            <Pic priority shot={section.shot} sizes="(max-width: 1279px) 60vw, 820px" />
          </div>
          {section.phoneShot ? (
            <div className="md:hidden">
              <Pic priority shot={section.phoneShot} sizes="94vw" />
            </div>
          ) : null}
        </div>
      </div>
      {section.wide ? (
        <div className="ld-wrap">
          <div className="tg-hero-wide">
            <Chip className="tg-corner" settings={settings} status={section.wideStatus} />
            <Pic shot={section.wide} sizes="(max-width: 1279px) 94vw, 1200px" />
          </div>
        </div>
      ) : null}
    </section>
  );
}
