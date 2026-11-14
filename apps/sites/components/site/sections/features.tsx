import type { SiteFeaturesSectionV2 } from "@academorix/domain";

import { gridCols, Head } from "../authored/head";
import { Body, FallbackLine, W } from "../authored/words";
import { t, type SiteCtx } from "../ctx";
import { Section, type SectionTone } from "../kit";

/*
 * Features (canvas SiteSectionsText "Features", SiteAbout "What we believe"): a head, then the
 * academy's points in a grid of two, three or four. Tone plain, dark (the ink band) or brand (the
 * academy's colour). Each point is a title and a short line; a pictogram per point is not in the
 * document yet (backend gap), so none is drawn.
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
    <Section s={s} tone={TONE[s.tone ?? "plain"]}>
      <FallbackLine ctx={ctx} s={s} />
      <Head ctx={ctx} first={first} intro={s.intro} title={s.title} />
      <ul className={`st-grid ${gridCols(items.length)} st-feats`}>
        {items.map((it, i) => (
          <li className="st-feat" key={i}>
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
