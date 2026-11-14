import type { PublicFeesSection } from "@academorix/domain";

import { liveItems } from "@/lib/v2-view";

import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { SecHead, Section, Unavailable } from "../kit";
import { words } from "../live/links";
import { FeeLine } from "../live/programme-card";

/*
 * Fees (canvas SiteOffers, SiteSectionsLive): the plans the academy chose, each with its public
 * label, the price from integer minor units with its cadence (a month, a term, a year; zero shows
 * Free) and the academy's line, then its own note ("Prices include VAT"). The site never works out
 * a discount. Typed offers (sibling, early bird) and camps with prices are not in the published
 * data yet (a backend gap). Nothing chosen: "Ask us about fees".
 */
export function FeesSection({
  s,
  ctx,
  first,
}: {
  s: PublicFeesSection;
  ctx: SiteCtx;
  first: boolean;
}) {
  const items = liveItems(ctx.live, s.id);
  const note = t(ctx, s.note);
  const cols =
    items && items.length >= 4 ? "st-c4" : items && items.length === 2 ? "st-c2" : "st-c3";
  return (
    <Section ctx={ctx} s={s}>
      <SecHead ctx={ctx} first={first} title={s.title} />
      {items === null ? (
        <Unavailable ctx={ctx} />
      ) : !items.length ? (
        <p className="st-unavail">
          <Ic name="info" size={18} />
          <span>{words(ctx).askFees}</span>
        </p>
      ) : (
        <ul className={`st-grid ${cols}`}>
          {items.map((it) => (
            <li className="st-card" key={it.key}>
              <h3 className="st-h3">{t(ctx, it.label)}</h3>
              <FeeLine ctx={ctx} fee={it.fee ?? null} />
              {t(ctx, it.description) ? (
                <p className="st-small st-muted">{t(ctx, it.description)}</p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {note ? <p className="st-meta st-lnote">{note}</p> : null}
    </Section>
  );
}
