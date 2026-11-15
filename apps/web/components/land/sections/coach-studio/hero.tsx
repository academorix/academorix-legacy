import type { StudioLayersHeroSection, StudioSport } from "@/lib/marketing/content";

import { AiMark } from "../../brand/ai-mark";
import { Title } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { FamilyLockup } from "../../kit/family";
import { MotionRuntime } from "../../kit/motion";
import type { SectionProps } from "../types";
import { SportSwitch } from "./sport-switch";
import { settleFlat, Stack, type Pose } from "./stack";

/** The desktop hero stage (board LandCoachStudioLayersP1): 1200 × 760, every layer named. */
const DESK: Pose = { w: 1200, h: 760, cx: 430, cy: 564, rx: 55, rz: -40, s: 1.04, gap: 72 };
/** The phone hero stage (board LandCoachStudioLayersPhoneP1): a still, numbered. */
const PHONE: Pose = { w: 350, h: 360, cx: 210, cy: 242, rx: 55, rz: -40, s: 0.452, gap: 56 };

/** The editor bar over a stage: the compact Studio lockup, the drill and the surface. */
function EditorBar({ sport }: { sport: StudioSport }) {
  return (
    <span aria-hidden="true" className="csl-ebar">
      <FamilyLockup form="compact" product="studio" size={14} />
      <i />
      <b>{sport.drill}</b>
      <span>{sport.surface}</span>
    </span>
  );
}

/**
 * `studioLayersHero` — the page's top (boards LandCoachStudioLayersP1 and PhoneP1): the Studio
 * lockup with its plan chip, the head, the sport switch, and the picked sport's board pulled apart
 * into its seven layers (desktop: every layer named on a leader line; phone: numbered, with the
 * layers listed under the stage, top to bottom). The stack rests apart (`--p: 0`); on arrival it
 * opens from the flat board (`--p` 1 to 0, `styles/land/coach-studio.css`), then the drill's runs are
 * drawn. The sport switch plays through the sports as a live moment (`./sport-switch`).
 */
export function StudioLayersHero({ section, site }: SectionProps<StudioLayersHeroSection>) {
  const id = section.anchor ?? section._key;
  const pane = (sport: StudioSport) => {
    const top = [...sport.layers].reverse();
    const n = (key: string) =>
      String(sport.layers.findIndex((l) => l.key === key) + 1).padStart(2, "0");
    return (
      <>
        <div className="csl-hero-desk csl-drive" data-motion="rise">
          <Stack
            board={sport.board}
            label={sport.stackLabel}
            labels="all"
            layers={sport.layers}
            over={<EditorBar sport={sport} />}
            pose={DESK}
            settle={settleFlat(DESK.w, DESK.h, sport.board)}
            tags
            uid={`${id}-${sport.key}-d`}
            words={section.words}
          />
        </div>
        <div className="csl-hero-phone">
          <div className="csl-drive" data-motion="rise">
            <Stack
              board={sport.board}
              label={sport.stackLabel}
              labels="nums"
              layers={sport.layers}
              over={<EditorBar sport={sport} />}
              pose={PHONE}
              settle={settleFlat(PHONE.w, PHONE.h, sport.board)}
              uid={`${id}-${sport.key}-m`}
            />
          </div>
          <ul aria-label={section.legendLabel} className="csl-legend">
            {top.map((l) => (
              <li key={l.key}>
                <b aria-hidden="true" className="csl-n">
                  {n(l.key)}
                </b>
                <b className="csl-t">
                  {l.key === "ai" ? <AiMark className="size-4 text-(--ai-ink)" /> : null}
                  {l.title}
                </b>
                <small>{l.note}</small>
              </li>
            ))}
          </ul>
        </div>
      </>
    );
  };

  return (
    <section aria-labelledby={`${id}-heading`} className="ld-sec dark ld-band csl-hero">
      <MotionRuntime />
      <span aria-hidden="true" className="csl-guides" />
      <div className="ld-wrap csl-hero-wrap">
        <header className="csl-hero-head">
          <p className="by-lead">
            <FamilyLockup
              className="max-[899px]:hidden"
              form="horizontal"
              label={section.lockupLabel}
              locale={site.locale}
              product="studio"
              size={22}
            />
            <FamilyLockup
              className="min-[900px]:hidden"
              form="horizontal"
              label={section.lockupLabel}
              locale={site.locale}
              product="studio"
              size={16}
            />
            {section.badge ? <span className="ld-st">{section.badge}</span> : null}
          </p>
          <Title as="h1" id={`${id}-heading`} mark={section.titleMark} size="display">
            {section.title}
          </Title>
          {section.lede ? (
            <p className={section.ledeShort ? "ld-lead max-[899px]:hidden" : "ld-lead"}>
              {section.lede}
            </p>
          ) : null}
          {section.ledeShort ? (
            <p className="ld-lead min-[900px]:hidden">{section.ledeShort}</p>
          ) : null}
          {section.ctas?.length ? (
            <Actions className="csl-hero-actions">
              {section.ctas.map((c) => (
                <Cta
                  key={c.href + c.label}
                  href={c.href}
                  size="lg"
                  variant={c.variant === "primary" ? "primary" : "outline"}
                >
                  {c.label}
                </Cta>
              ))}
            </Actions>
          ) : null}
        </header>

        <SportSwitch
          initial={section.sport}
          label={section.sportsLabel}
          panes={section.sports.map((s) => ({ key: s.key, node: pane(s) }))}
          sports={section.sports.map((s) => ({ key: s.key, label: s.label }))}
        />
      </div>
    </section>
  );
}
