import type { SiteCtaSectionV2 } from "@academorix/domain";

import { FallbackLine, W } from "../authored/words";
import { t, type SiteCtx } from "../ctx";
import { Btn, Section, type SectionTone } from "../kit";

/*
 * Call to action (canvas SiteSectionsText "Call to action", the band that ends SiteHome, SiteAbout,
 * SiteEvents and SiteContact): the academy's question and line at the start, one or two buttons at
 * the end. Brand by default; the first button is the academy's accent fill (ink on a brand slab, owner
 * rule 5), the second is a line on a band and a ghost on a plain ground (raised by the page's surface plan).
 */
const TONE: Record<NonNullable<SiteCtaSectionV2["tone"]>, SectionTone> = {
  plain: "plain",
  dark: "ink",
  brand: "brand",
};

export function CtaSection({
  s,
  ctx,
  first,
}: {
  s: SiteCtaSectionV2;
  ctx: SiteCtx;
  first: boolean;
}) {
  const tone = s.tone ?? "brand";
  const band = tone !== "plain";
  const H = first ? "h1" : "h2";
  return (
    <Section className="st-cta" ctx={ctx} s={s} tone={TONE[tone]}>
      <FallbackLine ctx={ctx} s={s} />
      <div className="st-cta-words">
        {t(ctx, s.title) ? (
          <H className="st-h2">
            <W ctx={ctx} v={s.title} />
          </H>
        ) : null}
        {t(ctx, s.body) ? (
          <p className="st-lead">
            <W ctx={ctx} v={s.body} />
          </p>
        ) : null}
      </div>
      {s.link || s.secondary ? (
        <div className="st-actions" data-st-primary="">
          <Btn ctx={ctx} link={s.link} look="fill" />
          <Btn ctx={ctx} link={s.secondary} look={band ? "line" : "ghost"} />
        </div>
      ) : null}
    </Section>
  );
}
