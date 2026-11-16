import type { PublicHeroSection } from "@academorix/domain";

import { anchorId } from "@/lib/v2-view";

import { t, type SiteCtx } from "../ctx";
import { Btn } from "../kit";
import { SiteImg } from "../media";

/*
 * The hero (canvas SiteHome, SiteSectionsText §hero): background brand (the academy's colour with
 * the slanted speed bars), pattern (the same band, quieter), plain (the pale ground, Clean) or
 * photo (the academy's consent-cleared picture under the ink scrim, through `/~img`, loaded first
 * when the hero opens the page); layout start, center or split. The first button is always the
 * academy's accent fill (ink on the brand band, owner rule 5 of 15 Nov) and the second one a line.
 * The page's first hero carries the page's `h1`.
 */
export function Hero({ s, ctx, first }: { s: PublicHeroSection; ctx: SiteCtx; first: boolean }) {
  const title = t(ctx, s.title);
  const eyebrow = t(ctx, s.eyebrow);
  const subtitle = t(ctx, s.subtitle);
  // A photo background shows only with its picture (the API drops a picture that isn't public
  // now: the hero then falls back to the brand band, never an empty dark box).
  const photo = s.background === "photo" && s.image ? s.image : null;
  const band = !photo && (s.background ?? "brand") !== "plain";
  const cls = [
    "st-hero",
    photo ? "st-hero-photo" : band ? "st-hero-brand" : "st-hero-plain",
    s.layout === "center" ? "st-hero-centre" : null,
  ]
    .filter(Boolean)
    .join(" ");
  const H = first ? "h1" : "h2";
  const dark = band || !!photo;
  return (
    <section className={cls} data-section={s.id} id={anchorId(s.anchor)}>
      {photo ? (
        <div className="st-ph st-ph-dark">
          <SiteImg alt={t(ctx, photo.alt)} img={photo} priority={first} sizes="100vw" />
        </div>
      ) : null}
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
          <div className="st-actions" data-st-primary="">
            <Btn ctx={ctx} link={s.cta} look="fill" />
            <Btn ctx={ctx} link={s.secondary} look={dark ? "line" : "ghost"} />
          </div>
        ) : null}
      </div>
    </section>
  );
}
