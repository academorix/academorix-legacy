import type { SiteLink as SiteLinkValue, SiteLiveItem } from "@academorix/domain";

import { fill } from "@/lib/strings/frame";
import { agesLine, daysLine } from "@/lib/v2-view";

import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { Availability, Btn, Price } from "../kit";
import { generatedHref, words } from "./links";

/*
 * One programme (canvas SiteProgrammes / SiteSectionsLive): the academy's public label, the
 * group's ages and weekly days, its fee when the academy shows fees (else "Ask us about fees"),
 * the availability as a word with an icon, the academy's register link and the group's own
 * generated page. A full group goes quiet and offers no register button. Never a count.
 */

/** "Ages 8 to 10" from the group's ages, or "". */
export const agesOf = (ctx: SiteCtx, item: Pick<SiteLiveItem, "minAge" | "maxAge">) =>
  agesLine(item.minAge, item.maxAge, { ages: ctx.v2.ages, agesTo: "", agesUpTo: ctx.v2.agesUpTo });

/** A fee, "Free" for zero, or the "ask us" line. */
export function FeeLine({ ctx, fee }: { ctx: SiteCtx; fee: SiteLiveItem["fee"] }) {
  if (!fee) return <span className="st-small st-muted">{words(ctx).askFees}</span>;
  if (fee.amountMinor === 0)
    return (
      <p className="st-price">
        <b>{words(ctx).free}</b>
      </p>
    );
  return <Price ctx={ctx} fee={fee} />;
}

export function ProgrammeCard({
  ctx,
  item,
  register,
  className,
  details = true,
  heading = "h3",
}: {
  ctx: SiteCtx;
  item: SiteLiveItem;
  register: SiteLinkValue | null | undefined;
  /** Extra classes (the filter marks). */
  className?: string;
  /** Link to the group's generated page. */
  details?: boolean;
  heading?: "h2" | "h3";
}) {
  const w = words(ctx);
  const label = t(ctx, item.label);
  const ages = agesOf(ctx, item);
  const days = daysLine(item.slots ?? [], ctx.locale);
  const about = t(ctx, item.description);
  const full = item.availability === "full";
  const H = heading;
  return (
    <article className={["st-card", full ? "st-full" : null, className].filter(Boolean).join(" ")}>
      {item.availability ? (
        <div className="st-card-top">
          <Availability ctx={ctx} value={item.availability} />
        </div>
      ) : null}
      <H className="st-h3">{label}</H>
      {ages || days ? (
        <ul className="st-facts">
          {ages ? (
            <li>
              <Ic name="people" />
              {ages}
            </li>
          ) : null}
          {days ? (
            <li>
              <Ic name="clock" />
              {days}
            </li>
          ) : null}
        </ul>
      ) : null}
      {about ? <p className="st-small st-muted">{about}</p> : null}
      <FeeLine ctx={ctx} fee={item.fee ?? null} />
      {(register && !full) || details ? (
        <div className="st-card-foot">
          {register && !full ? <Btn ctx={ctx} link={register} look="ghost" small /> : null}
          {details ? (
            <a
              aria-label={fill(w.detailsOf, { name: label })}
              className="st-link"
              href={generatedHref(ctx, "programme", item.key)}
            >
              {w.details}
              <Ic name="arrow" size={16} />
            </a>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
