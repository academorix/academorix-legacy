import type { PublicQuotesSection } from "@academorix/domain";

import { CONTENT } from "@/lib/strings/content";

import { gridCols } from "../authored/head";
import { FallbackLine, W } from "../authored/words";
import { t, type SiteCtx } from "../ctx";
import { Section } from "../kit";

/*
 * Reviews (canvas SiteHome "What parents say", SiteAbout P2, SiteSectionsText "Guardian quote";
 * content contract §3): the academy's quotes as cards, each with the slanted quote mark, the words
 * and a role attribution ("Parent of a U10 swimmer"). Families and athletes are never named: the
 * public view carries the words and the role only, and only reviews whose guardian's permission
 * was recorded. The head says so ("Shared with each parent's written permission"), except on the
 * home page where the board leaves it out. No review: the section draws nothing.
 */
export function QuotesSection({
  s,
  ctx,
  first,
}: {
  s: PublicQuotesSection;
  ctx: SiteCtx;
  first: boolean;
}) {
  const items = (s.items ?? []).filter((i) => t(ctx, i.quote));
  if (!items.length) return null;
  const c = CONTENT[ctx.locale];
  const H = first ? "h1" : "h2";
  return (
    <Section ctx={ctx} s={s}>
      <FallbackLine ctx={ctx} s={s} />
      <div className="st-sec-h">
        <span className="st-eyebrow">{c.familiesEyebrow}</span>
        {t(ctx, s.title) ? (
          <H className="st-h2">
            <W ctx={ctx} v={s.title} />
          </H>
        ) : null}
        {ctx.path === "/" ? null : <p className="st-lead st-muted">{c.reviewsNote}</p>}
      </div>
      <ul className={`st-grid ${gridCols(items.length)} st-lquotes`}>
        {items.map((it, i) => (
          <li key={i}>
            <figure className="st-quote">
              <span aria-hidden="true" className="st-qmark">
                <i />
                <i />
              </span>
              <blockquote>
                <W ctx={ctx} v={it.quote} />
              </blockquote>
              {t(ctx, it.role) ? (
                <figcaption>
                  <W ctx={ctx} v={it.role} />
                </figcaption>
              ) : null}
            </figure>
          </li>
        ))}
      </ul>
    </Section>
  );
}
