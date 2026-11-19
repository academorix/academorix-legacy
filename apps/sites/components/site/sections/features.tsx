import { isSitePictogram, type SiteFeaturesSectionV2 } from "@academorix/domain";

import { gridCols, Head } from "../authored/head";
import { Body, FallbackLine, W } from "../authored/words";
import { t, type SiteCtx } from "../ctx";
import { Section, type SectionTone } from "../kit";
import { Pictogram } from "../media";

/*
 * Features (canvas SiteSectionsText "Features, with pictograms", SiteAbout "What we believe"): a
 * head, then the academy's points as cards (st-card st-feat) in a grid of two, three or four. Tone
 * plain (the page's planned ground, raised by preference), dark (the ink band) or brand (the
 * academy's colour). Each point opens on its pictogram when the academy picked one (st-pict: a name
 * of the brand pictogram set, `items[].icon`, never an uploaded icon), then a title and a short
 * line.
 */
const TONE: Record<NonNullable<SiteFeaturesSectionV2["tone"]>, SectionTone> = {
  plain: "plain",
  dark: "ink",
  brand: "brand",
};

export function FeaturesSection({
  s,
  ctx,
  first,
}: {
  s: SiteFeaturesSectionV2;
  ctx: SiteCtx;
  first: boolean;
}) {
  const items = s.items.filter((i) => t(ctx, i.title) || t(ctx, i.body));
  const titled = !!t(ctx, s.title);
  const H = titled ? "h3" : "h2";
  return (
    <Section ctx={ctx} s={s} tone={TONE[s.tone ?? "plain"]}>
      <FallbackLine ctx={ctx} s={s} />
      <Head ctx={ctx} first={first} intro={s.intro} title={s.title} />
      <ul className={`st-grid ${gridCols(items.length)} st-feats`}>
        {items.map((it, i) => (
          <li className="st-card st-feat" key={i}>
            {isSitePictogram(it.icon) ? (
              <span className="st-pict">
                <Pictogram name={it.icon} />
              </span>
            ) : null}
            {t(ctx, it.title) ? (
              <H className="st-h3">
                <W ctx={ctx} v={it.title} />
              </H>
            ) : null}
            <Body className="st-small st-muted" ctx={ctx} v={it.body} />
          </li>
        ))}
      </ul>
    </Section>
  );
}
