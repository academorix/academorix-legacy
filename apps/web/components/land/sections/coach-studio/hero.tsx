import { LOCALE_META } from "@/lib/i18n/locale";
import type { StudioLayerKey, StudioLayersHeroSection, StudioSport } from "@/lib/marketing/content";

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

/**
 * The layer the hero shows as active, in lime (ui.md "Layer stacks on a Night band", owner round 2):
 * the drill's runs and arrows, the layer a coach draws on. Every sport has it.
 */
const ACTIVE: StudioLayerKey = "runs";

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
 * layers listed under the stage, top to bottom). The server draws the finished picture, the stack
 * apart (`--p: 0`). With scripts and motion, the page's scroll drives it (owner, 16 Nov): the stage
 * is pinned and the board starts as one combined flat board, tilts, then layers 02 to 07 lift apart
 * in order, each label arriving as its layer settles; scrolling back closes them. Reduced motion
 * and no script keep the finished stack, every label in place, with no pin. The scroll engine is
 * `kit/scroll-scrub`, the poses are CSS (`styles/land/coach-studio.css`, "scroll scrub"). The sport
 * switch plays through the sports as a live moment (`./sport-switch`) and keeps the scroll position.
 */
export function StudioLayersHero({ section, site }: SectionProps<StudioLayersHeroSection>) {
  const id = section.anchor ?? section._key;
  /** Right to left: the callouts stand at the left, the art is never mirrored (see `Stack`). */
  const mirror = LOCALE_META[site.locale].dir === "rtl";
  const pane = (sport: StudioSport) => {
    const top = [...sport.layers].reverse();
    const n = (key: string) =>
      String(sport.layers.findIndex((l) => l.key === key) + 1).padStart(2, "0");
    return {
      stage: (
        <>
          <div className="csl-hero-desk csl-drive">
            <Stack
              active={ACTIVE}
              board={sport.board}
              label={sport.stackLabel}
              labels="all"
              layers={sport.layers}
              mirror={mirror}
              over={<EditorBar sport={sport} />}
              pose={DESK}
              settle={settleFlat(DESK.w, DESK.h, sport.board)}
              tags
              uid={`${id}-${sport.key}-d`}
              words={section.words}
            />
          </div>
          <div className="csl-hero-phone csl-drive">
            <Stack
              active={ACTIVE}
              board={sport.board}
              label={sport.stackLabel}
              labels="nums"
              layers={sport.layers}
              mirror={mirror}
              over={<EditorBar sport={sport} />}
              pose={PHONE}
              settle={settleFlat(PHONE.w, PHONE.h, sport.board)}
              uid={`${id}-${sport.key}-m`}
            />
          </div>
        </>
      ),
      /** The phone's list of the layers, under the pinned stage (always there, whatever the scroll). */
      legend: (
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
      ),
    };
  };

  const built = section.sports.map((s) => ({ key: s.key, ...pane(s) }));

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
          {section.lede ? <p className="ld-lead">{section.lede}</p> : null}
          {section.ctas?.length ? (
            <Actions className="csl-hero-actions">
              {section.ctas.map((c) => (
                <Cta
                  key={c.href + c.label}
                  href={c.href}
                  size="lg"
                  variant={c.variant === "primary" ? "primary" : "secondary"}
                >
                  {c.label}
                </Cta>
              ))}
            </Actions>
          ) : null}
        </header>

        <SportSwitch
          closeLabel={site.settings.land.pbar.close}
          initial={section.sport}
          label={section.sportsLabel}
          panes={built.map((b) => ({ key: b.key, node: b.stage }))}
          rest={built.map((b) => ({ key: b.key, node: b.legend }))}
          sports={section.sports.map((s) => ({ key: s.key, label: s.label }))}
        />
      </div>
    </section>
  );
}
