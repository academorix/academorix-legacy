/**
 * The Oversight page's hero (`ovsHero`, LandOversightP1 / PhoneP1): the strip of Oversight's parts
 * with this one lit, the label, the page title with its last words in the mark colour, a sentence,
 * "Request a briefing" (lime) and a quiet action, who it is for, and the national picture: the
 * command centre of an invented authority, a grid of anonymous regions, cut by the section's
 * bottom edge. Phones get the board's phone crop of the same screen. The product bar above is the
 * shell's.
 */
import { Bars } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { Shot } from "../../kit/shot";
import type { OvsHeroSection } from "@/lib/marketing/content";

import type { SectionProps } from "../types";
import { OvsIcon, OvsLabelLine, OvsSec, anchorOf } from "./parts";
import { OvsStickyBar } from "./sticky-bar";

/** The title with its `mark` words in the mark colour (the board's `em`). */
function HeroTitle({ title, mark }: { title: string; mark?: string }) {
  const i = mark ? title.indexOf(mark) : -1;
  if (!mark || i < 0) return title;
  return (
    <>
      {title.slice(0, i)}
      <span className="text-mark">{mark}</span>
      {title.slice(i + mark.length)}
    </>
  );
}

export function OvsHero({ section, site }: SectionProps<OvsHeroSection>) {
  const words = site.settings.land.status;
  const id = anchorOf(section);
  const headingId = `${id}-heading`;
  const actionsId = `${id}-actions`;
  const [primary, secondary] = section.ctas;
  const current = section.parts.find((p) => p.current);
  return (
    <OvsSec className="ov-hero" id={id} labelledBy={headingId}>
      <Bars className="ov-hero-bars" size="sm" />
      <div className="ov-hero-top">
        <div className="ov-hero-text">
          <div aria-label={section.partsLabel} className="ov-parts" role="list">
            {section.parts.map((p) => (
              <span
                key={p.label}
                aria-label={p.current ? `${p.label}, ${section.currentLabel}` : p.label}
                className={p.current ? "ov-part on" : "ov-part"}
                role="listitem"
              >
                <OvsIcon name={p.icon} />
              </span>
            ))}
            {current ? (
              <span aria-hidden="true" className="ov-parts-l">
                {current.label}
              </span>
            ) : null}
          </div>
          <OvsLabelLine label={section.label} />
          <h1 className="ov-h1" id={headingId}>
            <HeroTitle mark={section.titleMark} title={section.title} />
          </h1>
          <p className="ov-lead">{section.body}</p>
          {primary || secondary ? (
            <div id={actionsId}>
              <Actions className="ov-hero-actions">
                {primary ? (
                  <Cta
                    href={primary.href}
                    size="lg"
                    track="oversight.hero.briefing"
                    variant="primary"
                  >
                    {primary.label}
                  </Cta>
                ) : null}
                {secondary ? (
                  <Cta
                    href={secondary.href}
                    size="lg"
                    track="oversight.hero.privacy"
                    variant="outline"
                  >
                    {secondary.label}
                  </Cta>
                ) : null}
              </Actions>
            </div>
          ) : null}
        </div>
        <ul aria-label={section.audienceLabel} className="ov-aud">
          {section.audience.map((a) => (
            <li key={a.title}>
              <span className="ov-aud-i">
                <OvsIcon name={a.icon} />
              </span>
              <b>{a.title}</b>
              <span>{a.text}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="ov-hero-shot">
        <span aria-hidden="true" className="ov-glow" />
        <Shot
          caption={false}
          className={section.phoneShot ? "ov-wide-only" : undefined}
          priority
          shot={section.shot}
          sizes="(max-width: 767px) 92vw, (max-width: 1440px) 84vw, 1200px"
          words={words}
        />
        {section.phoneShot ? (
          <Shot
            caption={false}
            className="ov-phone-only"
            shot={section.phoneShot}
            sizes="(max-width: 767px) 92vw, 1px"
            words={words}
          />
        ) : null}
      </div>
      {primary ? (
        <OvsStickyBar
          href={primary.href}
          label={section.stickyLabel}
          text={primary.label}
          watchIds={[actionsId, primary.href.startsWith("#") ? primary.href.slice(1) : null]}
        />
      ) : null}
    </OvsSec>
  );
}
