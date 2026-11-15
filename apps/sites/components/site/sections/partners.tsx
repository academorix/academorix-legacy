import type { PublicPartnerItem, PublicPartnersSection } from "@academorix/domain";

import { OUTBOUND_REL } from "@/lib/v2-view";

import { FallbackLine, W } from "../authored/words";
import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { Section } from "../kit";
import { Pictogram, SiteImg } from "../media";
import { blockWords, BlocksSheet } from "./blocks";

/*
 * Partners and accreditations (canvas SiteAbout "Who checks our work", SiteSectionsText "Partners
 * and accreditations"): the organisations' logos (site pictures that show no people), or the name
 * in a frame with its chosen pictogram (else the award mark) when there is no logo; a logo with a link opens the
 * organisation's site in a new tab. With both kinds the page shows two columns, "Accredited by"
 * and "Partners"; with one kind, one row. At most 12.
 */
function Item({ ctx, it }: { ctx: SiteCtx; it: PublicPartnerItem }) {
  const name = t(ctx, it.name);
  const body = it.logo ? (
    <SiteImg alt={name} img={it.logo} sizes="160px" />
  ) : (
    <>
      {/* The tile's own mark (board EditorSectionPartners): a brand pictogram the academy chose,
          else the award mark. */}
      {it.icon ? <Pictogram name={it.icon} /> : <Ic name="award" size={18} />}
      <W ctx={ctx} v={it.name} />
    </>
  );
  const cls = it.logo ? "st-logo-ph st-logo-img" : "st-logo-ph";
  return it.href ? (
    <a
      aria-label={`${name} (${ctx.v2.newTab})`}
      className={cls}
      href={it.href}
      rel={OUTBOUND_REL}
      target="_blank"
    >
      {body}
      {/* Owner rule 15 Nov: a link that leaves the site carries the mark after its words. */}
      <Ic name="ext" size={14} />
    </a>
  ) : (
    <span className={cls}>{body}</span>
  );
}

export function PartnersSection({
  s,
  ctx,
  first,
}: {
  s: PublicPartnersSection;
  ctx: SiteCtx;
  first: boolean;
}) {
  const items = (s.items ?? []).filter((it) => t(ctx, it.name));
  if (!items.length) return null;
  const w = blockWords(ctx);
  const acc = items.filter((it) => it.group === "accreditation");
  const part = items.filter((it) => it.group !== "accreditation");
  const H = first ? "h1" : "h2";
  const H3 = first || t(ctx, s.title) ? "h3" : "h2";
  const row = (list: PublicPartnerItem[]) => (
    <div className="st-partners">
      {list.map((it, i) => (
        <Item ctx={ctx} it={it} key={i} />
      ))}
    </div>
  );
  // Board EditorSectionPartners: the eyebrow "Partners" always, the academy's own title under it
  // (a heading of the third size), no intro; an older document's intro still shows under it.
  return (
    <Section className="st-tight st-pt" ctx={ctx} s={s}>
      <BlocksSheet />
      <FallbackLine ctx={ctx} s={s} />
      <div className="st-sec-h">
        <span className="st-eyebrow">
          {acc.length && !part.length ? w.accreditations : w.partners}
        </span>
        {t(ctx, s.title) ? (
          <H className="st-h3">
            <W ctx={ctx} v={s.title} />
          </H>
        ) : null}
        {t(ctx, s.intro) ? (
          <p className="st-lead st-muted">
            <W ctx={ctx} v={s.intro} />
          </p>
        ) : null}
      </div>
      {acc.length && part.length ? (
        <div className="st-split st-top">
          <div className="st-stack">
            <H3 className="st-h4">{w.accreditedBy}</H3>
            {row(acc)}
          </div>
          <div className="st-stack">
            <H3 className="st-h4">{w.partnersHead}</H3>
            {row(part)}
          </div>
        </div>
      ) : (
        row(items)
      )}
    </Section>
  );
}
