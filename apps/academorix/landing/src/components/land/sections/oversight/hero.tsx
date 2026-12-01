/**
 * The Oversight page's hero (`ovsHero`, LandOversightP1 / PhoneP1, canvas v43): the Oversight
 * lockup (the kit's, "signed by Academorix") with its "Beta · by invitation" chip, the page title
 * with its last words in the mark colour, a sentence, "Request a briefing" (lime, the page's one
 * lime action) and a quiet action, who it is for, and the national picture: the command centre of
 * an invented authority, a grid of anonymous regions, bare in its tray and cut by the section's
 * bottom edge. Phones get the board's phone crop of the same screen. The product bar above is the
 * shell's.
 */
import { Bars, Status } from "#components/land/kit/base";
import { Actions, Cta } from "#components/land/kit/cta";
import { OversightLockup } from "#components/land/kit/oversight";
import { Shot } from "#components/land/kit/shot";
import type { OvsHeroSection } from "@/src/constants/marketing/content";

import type { SectionProps } from "../types";
import { OvsIcon, OvsSec, anchorOf } from "./parts";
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
  const lockup = site.settings.land.oversight;
  return (
    <OvsSec className="ov-hero" id={id} labelledBy={headingId}>
      <Bars className="ov-hero-bars" size="sm" />
      <div className="ov-hero-top">
        <div className="ov-hero-text">
          <div className="ov-lead-line">
            <OversightLockup
              // the phone board draws the stacked lockup smaller (cap 20 instead of 28)
              className="max-md:!h-[63px] max-md:!w-[164px]"
              label={lockup.label}
              size="lg"
              stacked
              word={lockup.word}
            />
            <Status className="ov-lead-chip" kind="invitation">
              {words.invitation}
            </Status>
          </div>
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
                    variant="secondary"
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
