import type { PublicFeesSection, SiteLiveItem, SiteLiveOffer } from "@academorix/domain";

import {
  dayText,
  listText,
  offerAnchor,
  offerLine,
  splitOffers,
} from "@/src/functions/offers.function";
import { anchorId } from "@/src/functions/v2-view.function";
import { fill } from "@/src/functions/words.function";

import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { Section } from "../kit";
import { wallNow } from "../live/model";

/*
 * The offers of a fees section (canvas SiteOffers, SiteOffersP1 / P2): the sibling rule, promotions
 * and early-bird offers the academy chose, as cards under the plans. Each card carries the academy's
 * own name for the offer, its terms as the API serves them (a share, an amount, a camp's two prices;
 * never worked out here), an "Applies to" chip and, while it runs and has a last day, an "Ends" chip.
 * An offer whose last day has passed sits under "Recently ended", quieter, with a dashed edge.
 * Nothing chosen (or none on now): the section draws nothing.
 */

/** The id of the offers band's own entry in the page's surface plan (page.tsx `withBands`). */
export const offersId = (sectionId: string) => `${sectionId}~offers`;

/** The offers of a fees section that are on now or recently ended, with the camps they name. */
export function sectionOffers(ctx: SiteCtx, sectionId: string) {
  const live = ctx.live;
  const sec = live?.sections.find((x) => x.sectionId === sectionId);
  if (!live || !sec?.offers?.length) return null;
  const today = wallNow(ctx.now, live.timeZone).date;
  const split = splitOffers(sec.offers, today);
  return split.live.length || split.ended.length ? { ...split, camps: sec.camps ?? [] } : null;
}

/** The pictogram of each kind of offer, as the board draws it. */
function OfferIcon({ type }: { type: SiteLiveOffer["type"] }) {
  return (
    <span className="st-pict">
      {type === "sibling" ? (
        <Ic name="people" />
      ) : type === "early_bird" ? (
        <Ic>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" />
        </Ic>
      ) : (
        <Ic>
          <path d="M4 11V8a2 2 0 0 1 2-2h13M16 3l3 3-3 3M20 13v3a2 2 0 0 1-2 2H5M8 21l-3-3 3-3" />
        </Ic>
      )}
    </span>
  );
}

function OfferCard({
  ctx,
  item,
  ended,
  names,
}: {
  ctx: SiteCtx;
  item: SiteLiveItem;
  ended: boolean;
  names: { programmes: Map<string, string>; camps: Map<string, string> };
}) {
  const o = item.offer!;
  const w = ctx.words.live;
  const scope = o.appliesTo.scope;
  const covered =
    scope === "programmes"
      ? o.appliesTo.programmes.map((k) => names.programmes.get(k)).filter((n): n is string => !!n)
      : scope === "camps"
        ? o.appliesTo.camps.map((c) => names.camps.get(c.key)).filter((n): n is string => !!n)
        : [];
  const line = offerLine(o, w, ctx.locale, { ended, names: scope === "camps" ? [] : covered });
  const about = t(ctx, item.description);
  const applies =
    scope === "all"
      ? w.offerAppliesAll
      : scope === "other"
        ? w.offerAppliesOther
        : covered.length
          ? fill(w.offerAppliesTo, { names: listText(covered, ctx.locale) }, ctx.locale)
          : w.offerAppliesAll;
  return (
    <article
      className={["st-card", "st-offer", ended ? "sx-ended" : null].filter(Boolean).join(" ")}
      id={anchorId(offerAnchor(item.key))}
    >
      <OfferIcon type={o.type} />
      <span className="col g6 grow" style={{ alignItems: "flex-start" }}>
        <h3 className="st-h3">{t(ctx, item.label)}</h3>
        {line ? <p className="st-small st-muted">{line}</p> : null}
        {about ? <p className="st-small st-muted">{about}</p> : null}
        <span className="row g6" style={{ flexWrap: "wrap" }}>
          <span className="st">
            <Ic>
              <path d="M3 12V4h8l10 10-8 8z" />
              <circle cx="7.5" cy="8.5" r="1.3" />
            </Ic>
            {applies}
          </span>
          {o.endsOn ? (
            <span className={ended ? "st" : "st st-warn"}>
              <Ic name="clock" />
              {fill(
                ended ? w.offerEnded : w.offerEnds,
                { date: dayText(o.endsOn, ctx.locale) },
                ctx.locale,
              )}
            </span>
          ) : null}
        </span>
      </span>
    </article>
  );
}

export function FeesOffers({ s, ctx }: { s: PublicFeesSection; ctx: SiteCtx }) {
  const found = sectionOffers(ctx, s.id);
  if (!found) return null;
  const w = ctx.words.live;
  // Public names by key: the programmes this site lists, and the camps this section chose.
  const programmes = new Map<string, string>();
  for (const sec of ctx.live?.sections ?? [])
    if (sec.kind === "programmes" || sec.kind === "schedule")
      for (const it of sec.items) programmes.set(it.key, t(ctx, it.label));
  const camps = new Map(found.camps.map((c) => [c.key, t(ctx, c.label)]));
  const names = { programmes, camps };
  const head = `${s.id}-offers-h`;
  // The academy's own words about its offers (board SiteOffers: "Offers don't combine. …"): a claim
  // about its business, so only its text is shown, never one written here.
  const note = t(ctx, s.offersNote);
  return (
    <Section
      ctx={ctx}
      label={w.offersTitle}
      s={{ id: offersId(s.id), anchor: undefined, spacing: s.spacing }}
    >
      <div className="st-sec-h">
        <span className="st-eyebrow">{w.offersEyebrow}</span>
        <h2 className="st-h2" id={head}>
          {w.offersTitle}
        </h2>
        {note ? <p className="st-lead st-muted">{note}</p> : null}
      </div>
      {found.live.length ? (
        <div className="st-grid st-c3">
          {found.live.map((it) => (
            <OfferCard ctx={ctx} ended={false} item={it} key={it.key} names={names} />
          ))}
        </div>
      ) : null}
      {found.ended.length ? (
        <>
          <h3 className="st-h4" style={{ marginBlock: "28px 12px" }}>
            {w.offersRecentlyEnded}
          </h3>
          <div className="st-grid st-c3">
            {found.ended.map((it) => (
              <OfferCard ctx={ctx} ended item={it} key={it.key} names={names} />
            ))}
          </div>
        </>
      ) : null}
    </Section>
  );
}
