import type { SiteHeroSectionV2 } from "@academorix/domain";

import { anchorId } from "@/lib/v2-view";

import { t, type SiteCtx } from "../ctx";
import { Btn } from "../kit";

/*
 * The hero (canvas SiteHome, SiteSectionsText §hero): background brand (the academy's colour with
 * the slanted speed bars), pattern (the same band, quieter) or plain (the pale ground, Clean); layout
 * start, center or split. On a brand band the filled button turns light and the second one is a
 * line. The page's first hero carries the page's `h1`.
 */
export function Hero({ s, ctx, first }: { s: SiteHeroSectionV2; ctx: SiteCtx; first: boolean }) {
  const title = t(ctx, s.title);
  const eyebrow = t(ctx, s.eyebrow);
  const subtitle = t(ctx, s.subtitle);
  const band = (s.background ?? "brand") !== "plain";
  const cls = [
    "st-hero",
    band ? "st-hero-brand" : "st-hero-plain",
    s.layout === "center" ? "st-hero-centre" : null,
  ]
    .filter(Boolean)
    .join(" ");
  const H = first ? "h1" : "h2";
  return (
    <section className={cls} data-section={s.id} id={anchorId(s.anchor)}>
      {band ? (
        <div aria-hidden="true" className="st-bars">
          <span />
          <span />
          <span />
        </div>
      ) : null}
      <div className="st-wrap">
        {eyebrow ? (
          <span className={band ? "st-eyebrow st-boxed" : "st-eyebrow"}>{eyebrow}</span>
        ) : null}
        {title ? <H className="st-hero-t">{title}</H> : null}
        {subtitle ? <p className="st-lead">{subtitle}</p> : null}
        {s.cta || s.secondary ? (
          <div className="st-actions">
            <Btn ctx={ctx} link={s.cta} look={band ? "light" : "fill"} />
            <Btn ctx={ctx} link={s.secondary} look={band ? "line" : "ghost"} />
          </div>
        ) : null}
      </div>
    </section>
  );
}
