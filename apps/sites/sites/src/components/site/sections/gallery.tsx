import type { PublicGallerySection, PublicSiteImage } from "@academorix/domain";

import { fill, plural } from "@/src/functions/words.function";

import { contactPath } from "../authored/links";
import { FallbackLine, W } from "../authored/words";
import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { hrefIn, Section, SiteNavLink } from "../kit";
import { LightboxEnhance } from "../lightbox-enhance";
import { baseHref } from "../live/filters";
import { pageOf } from "../live/model";
import { SiteImg } from "../media";

/*
 * The gallery (canvas SiteGallery P1 and P2; content contract §2): the academy's consent-cleared
 * pictures, at most 24, in its order. The head (eyebrow, title, intro), the consent line, the
 * count, then the pictures in columns (a portrait picture stands tall), each with its description
 * under it, twelve to a page (`?photos=2`, read on the server). A picture opens in the lightbox
 * without script (`:target`): "Photo 8 of 24", Close, the picture whole, its description,
 * Previous and Next; the scrim behind it closes it too. With script, Escape closes it and focus
 * moves in and comes back (`LightboxEnhance`). After the pictures, "Want a photo taken down?"
 * with the way to the academy and its privacy page, in a band of its own.
 *
 * Pictures come only as the API vouches for them now (stored, scanned, every tagged athlete's
 * photo yes): a withdrawal takes the picture off the next render, and the count with it. No
 * picture: the section draws nothing.
 */

/** Pictures per page of the gallery. */
export const GALLERY_PAGE = 12;

/** The id the page's surface plan gives the take-down band (it sits just after the gallery). */
export const takedownId = (sectionId: string) => `${sectionId}~takedown`;

/** The fragment of picture `n` (1-based, of the whole gallery) and of its tile. */
const photoId = (s: PublicGallerySection, n: number) => `photo-${s.id}-${n}`;
const tileId = (s: PublicGallerySection, n: number) => `tile-${s.id}-${n}`;

export function GallerySection({
  s,
  ctx,
  first,
}: {
  s: PublicGallerySection;
  ctx: SiteCtx;
  first: boolean;
}) {
  const items = s.items ?? [];
  if (!items.length) return null;
  const c = ctx.words.content;
  const total = items.length;
  const pages = Math.ceil(total / GALLERY_PAGE);
  const page = pageOf(ctx.query, pages);
  const from = (page - 1) * GALLERY_PAGE;
  const shown = items.slice(from, from + GALLERY_PAGE);
  const base = baseHref(ctx);
  const pageHref = (p: number, hash = "") => `${base}${p > 1 ? `?photos=${p}` : ""}${hash}`;
  const H = first ? "h1" : "h2";
  const title = t(ctx, s.title);
  const intro = t(ctx, s.intro);
  const alt = (img: PublicSiteImage) => t(ctx, img.alt);
  /** Where picture n of the whole gallery lives: this page's fragment, or another page's. */
  const at = (n: number) => {
    const p = Math.ceil(n / GALLERY_PAGE);
    return p === page ? `#${photoId(s, n)}` : pageHref(p, `#${photoId(s, n)}`);
  };
  return (
    <>
      <Section ctx={ctx} s={s}>
        <FallbackLine ctx={ctx} s={s} />
        <div className="st-sec-h">
          <span className="st-eyebrow">{c.galleryEyebrow}</span>
          {title ? (
            <H className="st-h2">
              <W ctx={ctx} v={s.title} />
            </H>
          ) : null}
          {intro ? (
            <p className="st-lead st-muted">
              <W ctx={ctx} v={s.intro} />
            </p>
          ) : null}
        </div>
        <p className="st-formnote st-lnote">
          <Ic name="shield" />
          <span>{c.galleryNote}</span>
        </p>
        <div className="st-filterbar st-lcount">
          <span className="st-count">{plural(ctx.locale, c.photos, total)}</span>
        </div>
        <ul className="w9-gal">
          {shown.map((img, i) => {
            const n = from + i + 1;
            const words = alt(img);
            return (
              <li className={img.height > img.width ? "tall" : undefined} key={img.key}>
                <SiteNavLink
                  plain
                  aria-label={fill(c.openPhoto, { n, alt: words }, ctx.locale)}
                  href={`#${photoId(s, n)}`}
                  id={tileId(s, n)}
                >
                  <span className="st-ph">
                    <SiteImg alt="" img={img} sizes="(max-width: 767px) 50vw, 25vw" />
                  </span>
                </SiteNavLink>
                {words ? <span className="st-meta">{words}</span> : null}
              </li>
            );
          })}
        </ul>
        {pages > 1 ? (
          <div className="st-lpager">
            <span className="st-count">
              {fill(
                c.showing,
                { from: from + 1, to: from + shown.length, count: total },
                ctx.locale,
              )}
            </span>
            {page > 1 ? (
              <SiteNavLink ctx={ctx} className="st-link" href={pageHref(page - 1)}>
                <Ic name="chevronStart" size={16} />
                {c.previousPhotos}
              </SiteNavLink>
            ) : null}
            {page < pages ? (
              <SiteNavLink ctx={ctx} className="st-link" href={pageHref(page + 1)}>
                {fill(
                  c.nextPhotos,
                  { count: Math.min(GALLERY_PAGE, total - from - shown.length) },
                  ctx.locale,
                )}
                <Ic name="arrow" size={16} />
              </SiteNavLink>
            ) : null}
          </div>
        ) : null}
        {shown.map((img, i) => {
          const n = from + i + 1;
          const back = `#${tileId(s, n)}`;
          const label = fill(c.photoOf, { n, count: total }, ctx.locale);
          return (
            <div className="w9-lbw" id={photoId(s, n)} key={img.key}>
              {/* spa: the lightbox is a :target overlay (LightboxEnhance listens to the fragment) */}
              <SiteNavLink plain aria-hidden="true" className="w9-scrim" href={back} tabIndex={-1}>
                <span className="sr">{c.close}</span>
              </SiteNavLink>
              {/* aria-modal is added by LightboxEnhance only while it makes the page behind inert; without script the overlay is a plain dialog. */}
              <div aria-label={label} className="w9-lb" role="dialog">
                <div className="w9-lbnav">
                  <span className="st-small">{label}</span>
                  {/* spa: the lightbox is a :target overlay (LightboxEnhance listens to the fragment) */}
                  <SiteNavLink plain className="w9-lbbtn" data-st-lb-close href={back}>
                    <Ic name="close" size={16} />
                    {c.close}
                  </SiteNavLink>
                </div>
                <span className="st-ph st-ph-dark">
                  <SiteImg alt={alt(img)} img={img} sizes="(max-width: 767px) 100vw, 960px" />
                </span>
                {alt(img) ? <p className="st-small">{alt(img)}</p> : null}
                <div className="w9-lbnav">
                  {n > 1 ? (
                    // spa: the lightbox is a :target overlay (LightboxEnhance listens to the fragment)
                    <SiteNavLink plain className="w9-lbbtn" href={at(n - 1)}>
                      <Ic name="chevronStart" size={16} />
                      {c.previous}
                    </SiteNavLink>
                  ) : (
                    <span />
                  )}
                  {n < total ? (
                    // spa: the lightbox is a :target overlay (LightboxEnhance listens to the fragment)
                    <SiteNavLink plain className="w9-lbbtn" href={at(n + 1)}>
                      {c.next}
                      <Ic name="arrow" size={16} />
                    </SiteNavLink>
                  ) : null}
                </div>
              </div>
            </div>
          );
        })}
        <LightboxEnhance />
      </Section>
      <Takedown ctx={ctx} s={s} />
    </>
  );
}

/** "Want a photo taken down?" (canvas SiteGallery): the academy's contact and privacy pages. */
function Takedown({ ctx, s }: { ctx: SiteCtx; s: PublicGallerySection }) {
  const c = ctx.words.content;
  const contact = contactPath(ctx);
  const privacy = ctx.doc.pages.find((p) => /privacy/i.test(p.path) && p.path !== ctx.page.path);
  const raised = ctx.surfaces?.get(takedownId(s.id)) === "raised";
  return (
    <section
      aria-labelledby={`${s.id}-td-h`}
      className={raised ? "st-sec st-tight st-sec-alt" : "st-sec st-tight"}
    >
      <div className="st-wrap">
        <div className="st-split">
          <div className="st-sec-h">
            <h2 className="st-h2" id={`${s.id}-td-h`}>
              {c.takedownTitle}
            </h2>
            <p className="st-lead st-muted">{c.takedownBody}</p>
          </div>
          {contact || privacy ? (
            <div className="st-actions st-lend">
              {contact ? (
                <SiteNavLink ctx={ctx} className="st-link" href={hrefIn(ctx, contact)}>
                  {c.contactUs}
                  <Ic name="arrow" size={16} />
                </SiteNavLink>
              ) : null}
              {privacy ? (
                <SiteNavLink ctx={ctx} className="st-link" href={hrefIn(ctx, privacy.path)}>
                  {t(ctx, privacy.title) || c.privacy}
                  <Ic name="arrow" size={16} />
                </SiteNavLink>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
