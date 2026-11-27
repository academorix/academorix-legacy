import type { PublicMapSection } from "@academorix/domain";

import { FallbackLine, W } from "../authored/words";
import { t, type SiteCtx } from "../ctx";
import { ExtLink } from "../ext";
import { Ic } from "../icons";
import { Section } from "../kit";
import { blockWords, OutLine, BlocksSheet } from "./blocks";

/*
 * Map link (canvas EditorEmbedBlocks "A button that opens the place in the visitor's maps app"):
 * the place, the academy's line and one button to the Google Maps, Apple Maps or OpenStreetMap
 * link it pasted, in a new tab. A link only: no map frame, no tiles, no script.
 */
export function MapSection({
  s,
  ctx,
  first,
}: {
  s: PublicMapSection;
  ctx: SiteCtx;
  first: boolean;
}) {
  if (!s.url) return null;
  const w = blockWords(ctx);
  const H = first ? "h1" : "h2";
  const label = t(ctx, s.label) || w.openInMaps;
  const place = t(ctx, s.place);
  return (
    <Section className="st-block" ctx={ctx} s={s}>
      <BlocksSheet />
      <FallbackLine ctx={ctx} s={s} />
      <div className="st-card st-dl">
        <span aria-hidden="true" className="st-pict">
          <Ic name="fold" />
        </span>
        <div className="st-stack grow">
          <span className="st-eyebrow">{w.findUs}</span>
          {t(ctx, s.title) ? (
            <H className="st-h3">
              <W ctx={ctx} v={s.title} />
            </H>
          ) : null}
          {place ? (
            <ul className="st-facts">
              <li>
                <Ic name="pin" size={16} />
                <W ctx={ctx} v={s.place} />
              </li>
            </ul>
          ) : null}
          {t(ctx, s.body) ? (
            <p className="st-small st-muted">
              <W ctx={ctx} v={s.body} />
            </p>
          ) : null}
          <OutLine>{w.opensMaps}</OutLine>
        </div>
        <ExtLink
          className="st-btn"
          href={s.url}
          label={`${label}${place ? `: ${place}` : ""}`}
          v2={ctx.v2}
        >
          <Ic name="fold" size={18} />
          {label}
        </ExtLink>
      </div>
    </Section>
  );
}
