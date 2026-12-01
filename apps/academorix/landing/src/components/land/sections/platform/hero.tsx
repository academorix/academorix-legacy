/**
 * `platformHero` — the `/product` overview's own hero (LandProductOverview, canvas v43): the label
 * and the display line on the reading-start side, the lede and the actions on the far side, the
 * small speed bars in the corner, then a grid of tiles, one per capability. Each tile is a link
 * to the capability's home page (a capability still coming is a paler tile, not a link) and
 * draws one small moment of sample data; on a phone the moment gives way to its one-chip summary.
 * Server component.
 *
 * The tiles are links, so the moment inside one is drawn still (`Moment still`): no drawn button or
 * switch in a link (ui.md "Frames": a picture that cannot answer is drawn without controls). The
 * tile itself answers a press: it opens the capability's page.
 *
 * Motion (PAGE-TYPES 8 and 13): the display line lands, the actions rise, the tiles of the platform
 * map rise 60 ms apart and each draws its moment once (bars grow from the baseline, the level and
 * progress bars fill, the board's run is drawn); `src/styles/land/platform.css`.
 */
import { cn } from "@heroui/styles";

import type { Locale } from "@/src/functions/i18n/locale.function";
import type { PlatformHeroSection, PlatformTile } from "@/src/constants/marketing/content";

import { Bars } from "#components/land/kit/base";
import { Actions, Cta, type CtaVariant } from "#components/land/kit/cta";
import { Land, MotionRuntime, motion } from "#components/land/kit/motion";
import { SmartLink } from "#components/land/util/smart-link";
import type { SectionProps } from "../types";
import { Chip, Moment, Pill, Tile } from "./parts";

/** The title with its mark word in the mark colour (the board's `em`), not on the lime slab. */
function MarkedTitle({ title, mark }: { title: string; mark?: string }) {
  const i = mark ? title.indexOf(mark) : -1;
  if (!mark || i < 0) return title;
  return (
    <>
      {title.slice(0, i)}
      <em className="pf-em">{mark}</em>
      {title.slice(i + mark.length)}
    </>
  );
}

const VARIANT: Record<string, CtaVariant> = {
  primary: "primary",
  secondary: "secondary",
  tertiary: "ghost",
};

function TileCard({ tile, locale }: { tile: PlatformTile; locale: Locale }) {
  const inner = (
    <>
      <span className="pf-th">
        <Tile icon={tile.icon} small />
        <b className="pf-tt">{tile.title}</b>
        {tile.chip ? <Chip chip={tile.chip} /> : null}
      </span>
      <span className="pf-tm">
        <Moment still locale={locale} moment={tile.moment} />
      </span>
      <Pill className="pf-one" pill={tile.summary} />
    </>
  );
  return (
    <li className="pf-tli">
      {tile.href ? (
        <SmartLink
          aria-label={tile.title}
          className="ld-feat pf-tile"
          href={tile.href}
          icon={false}
        >
          {inner}
        </SmartLink>
      ) : (
        <div className="pf-tile soon">{inner}</div>
      )}
    </li>
  );
}

export function PlatformHero({ section, site }: SectionProps<PlatformHeroSection>) {
  const id = section.anchor ?? section._key;
  return (
    <section aria-labelledby={`${id}-heading`} className="ld-sec pf-sec pf-hero" id={id}>
      <MotionRuntime />
      <Bars className="abs pf-hero-bars" size="sm" />
      <div className="ld-wrap">
        <div className="pf-hero-head">
          <div className="flex min-w-0 flex-col items-start gap-6">
            {section.eyebrow ? (
              <p className="pf-label">
                <b>{section.eyebrow}</b>
                {section.eyebrowNote ? (
                  <>
                    <span aria-hidden="true">·</span>
                    {section.eyebrowNote}
                  </>
                ) : null}
              </p>
            ) : null}
            <h1 className="ld-display pf-h1" id={`${id}-heading`}>
              <Land>
                <MarkedTitle mark={section.titleMark} title={section.title} />
              </Land>
            </h1>
          </div>
          <div className="flex min-w-0 flex-col items-start gap-6">
            <p className="pf-lead">{section.body}</p>
            {section.ctas.length ? (
              <div {...motion("stagger")}>
                <Actions>
                  {section.ctas.map((c, i) => (
                    <Cta
                      key={c.href + c.label}
                      href={c.href}
                      size="lg"
                      variant={VARIANT[c.variant ?? (i ? "secondary" : "primary")] ?? "secondary"}
                    >
                      {c.label}
                    </Cta>
                  ))}
                </Actions>
              </div>
            ) : null}
          </div>
        </div>
        <ul
          aria-label={section.tilesLabel}
          className={cn("pf-tiles")}
          {...motion("stagger", "rise")}
        >
          {section.tiles.map((t) => (
            <TileCard key={t._key ?? t.title} locale={site.locale} tile={t} />
          ))}
        </ul>
      </div>
    </section>
  );
}
