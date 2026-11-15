/**
 * The Enterprise page's hero (`entHero`, LandEnterpriseP1 / PhoneP1): label, the page title with its
 * last words in the mark colour, a sentence, the lime "Talk to us" and a quiet action, who the page
 * is for, and the scene. On wide screens the scene is one tilted composition of two window frames
 * (the organization home behind, the command centre in front) with a pill on each; on phones the
 * two frames sit stacked, as the phone board crops them. Then a second band: the scene's caption,
 * the audience list (phones and tablets) and three statements in place of figures.
 */
import { Icon } from "../../brand/icon";
import { Bars } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { Shot } from "../../kit/shot";
import type { EntAudience, EntHeroSection } from "@/lib/marketing/content";

import type { SectionProps } from "../types";
import { EntLabel, EntSec } from "./parts";

function Audience({
  items,
  label,
  className,
}: {
  items: EntAudience[];
  label: string;
  className?: string;
}) {
  return (
    <ul aria-label={label} className={`en-aud ${className ?? ""}`}>
      {items.map((a) => (
        <li key={a.title}>
          <span aria-hidden="true" className="en-aud-i">
            <Icon name={a.icon} />
          </span>
          <b>{a.title}</b>
          <span>{a.text}</span>
        </li>
      ))}
    </ul>
  );
}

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

export function EntHero({ section, site }: SectionProps<EntHeroSection>) {
  const words = site.settings.land.status;
  const id = section.anchor ?? section._key;
  const headingId = `${id}-heading`;
  const [primary, secondary] = section.ctas;
  return (
    <>
      <EntSec className="en-hero" flushBottom id={id} labelledBy={headingId}>
        <Bars className="en-hero-bars" size="sm" />
        <div className="en-hero-top">
          <div className="en-hero-text">
            <EntLabel label={section.label} />
            <h1 className="ld-display en-h1" id={headingId}>
              <HeroTitle mark={section.titleMark} title={section.title} />
            </h1>
            <p className="ld-lead en-lead">{section.body}</p>
            <Actions className="en-hero-actions">
              {primary ? (
                <Cta href={primary.href} size="lg" track="enterprise.hero.talk" variant="primary">
                  {primary.label}
                </Cta>
              ) : null}
              {secondary ? (
                <Cta
                  href={secondary.href}
                  size="lg"
                  track="enterprise.hero.security"
                  variant="outline"
                >
                  {secondary.label}
                </Cta>
              ) : null}
            </Actions>
          </div>
          <Audience
            className="en-aud-wide"
            items={section.audience}
            label={section.audienceLabel}
          />
        </div>

        {/* wide screens: one tilted composition; its box is fixed by its aspect ratio */}
        <div className="en-scene">
          <div className="en-tilt">
            <div className="en-f1">
              <Shot
                caption={false}
                priority
                shot={section.scene.back}
                sizes="(max-width: 1439px) 60vw, 860px"
                words={words}
              />
            </div>
            <div className="en-f2">
              <Shot
                caption={false}
                shot={section.scene.front}
                sizes="(max-width: 1439px) 36vw, 520px"
                words={words}
              />
            </div>
            {section.scene.backPin ? (
              <span aria-hidden="true" className="en-tagpin en-pin1">
                <i />
                {section.scene.backPin}
              </span>
            ) : null}
            {section.scene.frontPin ? (
              <span aria-hidden="true" className="en-tagpin en-pin2">
                <i />
                {section.scene.frontPin}
              </span>
            ) : null}
          </div>
          <span aria-hidden="true" className="en-scene-fade" />
        </div>

        {/* phones: the two frames stacked, as LandEnterprisePhoneP1 draws them */}
        <div className="en-pscene">
          <div className="en-p1">
            <Shot caption={false} shot={section.phoneScene.back} sizes="94vw" words={words} />
          </div>
          <div className="en-p2">
            <Shot caption={false} shot={section.phoneScene.front} sizes="72vw" words={words} />
          </div>
        </div>
      </EntSec>

      <EntSec className="en-hero-after" label={section.saysLabel} tight>
        <p className="ld-cap">{section.caption}</p>
        <Audience
          className="en-aud-narrow"
          items={section.audience}
          label={section.audienceLabel}
        />
        <div className="en-says">
          {section.says.map((s) => (
            <div key={s.title} className="en-say">
              <p className="ld-h2 en-say-t">{s.title}</p>
              <p className="en-say-x">{s.text}</p>
            </div>
          ))}
        </div>
      </EntSec>
    </>
  );
}
