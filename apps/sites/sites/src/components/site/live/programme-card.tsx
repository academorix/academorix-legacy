import type { SiteLink as SiteLinkValue, SiteLiveItem } from "@academorix/domain";

import { latestLine } from "@/src/functions/latest.function";
import { fill } from "@/src/functions/words.function";
import { agesLine, daysLine } from "@/src/functions/v2-view.function";

import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { isVerifiedCoach, PhotoMark } from "../marks";
import { SiteImg, StaffCharacter } from "../media";
import { Availability, Btn, isOutbound, Price, SiteLink, SiteNavLink, sportName } from "../kit";
import { generatedHref, siteBranches, words } from "./links";
import { SportTag } from "./sport";

/*
 * One programme (canvas SiteProgrammes / SiteSectionsLive): the sport tag (registry name and the
 * kind's colour) beside the availability, the academy's public label, the group's ages, weekly
 * days and branch, its fee when the academy shows fees (else "Ask us about fees"),
 * the availability as a word with an icon, the academy's register link and the group's own
 * generated page. A full group goes quiet and offers no register button. Never a count.
 * A team whose scores show (never under 9) adds the board's line "Latest: won 3 to 1 on 8 Nov"
 * (canvas TeamWebsiteSwitches, public view); the words are the catalogue's, the figures the item's.
 */

/** "Ages 8 to 10" from the group's ages, or "". */
export const agesOf = (ctx: SiteCtx, item: Pick<SiteLiveItem, "minAge" | "maxAge">) =>
  agesLine(item.minAge, item.maxAge, { ages: ctx.v2.ages, agesTo: "", agesUpTo: ctx.v2.agesUpTo });

/** The public name of the site's branch with this key, or "". */
export const branchName = (ctx: SiteCtx, key: string | null | undefined): string =>
  (key && siteBranches(ctx).find((b) => b.key === key)?.label) || "";

/** A fee, "Free" for zero, or the "ask us" line. */
export function FeeLine({ ctx, fee }: { ctx: SiteCtx; fee: SiteLiveItem["fee"] }) {
  if (!fee) return <span className="st-small st-muted">{words(ctx).askFees}</span>;
  if (fee.amountMinor === 0)
    return (
      <p className="st-price">
        <b>{words(ctx).priceFree}</b>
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
  heading?: "h2" | "h3" | "h4";
}) {
  const w = words(ctx);
  const label = t(ctx, item.label);
  const ages = agesOf(ctx, item);
  const days = daysLine(item.slots ?? [], ctx.locale);
  const about = t(ctx, item.description);
  const full = item.availability === "full";
  const H = heading;
  const coach = item.coach ?? null;
  const coachName = coach ? t(ctx, coach.label) : "";
  // The server's mark for this coach (by their public key); none sent, none drawn.
  const verified = !!coach && isVerifiedCoach(ctx, coach.key);
  const sport = (item.sports ?? []).find((k) => sportName(ctx, k));
  const where = branchName(ctx, item.branch) || t(ctx, item.place);
  const latest = latestLine(ctx.words.live, ctx.locale, item.latest);
  return (
    <article className={["st-card", full ? "st-full" : null, className].filter(Boolean).join(" ")}>
      {item.availability || sport ? (
        <div className="st-card-top">
          {sport ? <SportTag ctx={ctx} sportKey={sport} /> : null}
          <Availability ctx={ctx} value={item.availability} />
        </div>
      ) : null}
      <H className="st-h3">{label}</H>
      {ages || days || where || latest ? (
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
          {where ? (
            <li>
              <Ic name="pin" />
              {where}
            </li>
          ) : null}
          {latest ? (
            <li>
              <Ic name="trophy" />
              {latest}
            </li>
          ) : null}
        </ul>
      ) : null}
      {coach && coachName ? (
        // The team's coach (board TeamWebsiteSwitches, "What the public page shows"): only while the
        // team shows its coach and that coach said yes; the approved official photo with its mark.
        <div className="row g8">
          <span className="w4-ph" style={{ "--w4-s": "28px" } as React.CSSProperties}>
            {coach.photo ? (
              <>
                <SiteImg
                  alt={fill(ctx.words.kinds.photoOf, { name: coachName }, ctx.locale)}
                  avatar
                  img={coach.photo}
                  sizes="28px"
                />
                {verified ? <PhotoMark small /> : null}
              </>
            ) : (
              <StaffCharacter kitColour={ctx.academy.brand} label={coachName} seed={coach.key} />
            )}
          </span>
          <span className="st-small">
            {fill(ctx.words.content.coachLine, { name: coachName }, ctx.locale)}
            {verified ? <span className="sr">{` ${ctx.words.content.verifiedCoach}`}</span> : null}
          </span>
        </div>
      ) : null}
      {about ? <p className="st-small st-muted">{about}</p> : null}
      <FeeLine ctx={ctx} fee={item.fee ?? null} />
      {full && register ? (
        // A full group (canvas SiteProgrammes, SiteBranch): only the waiting list, which the
        // academy's register flow takes.
        <div className="st-card-foot">
          <SiteLink className="st-link" ctx={ctx} link={register}>
            {ctx.words.content.joinWaitlist}
            {isOutbound(register.href) ? null : <Ic name="arrow" size={16} />}
          </SiteLink>
        </div>
      ) : (register && !full) || details ? (
        <div className="st-card-foot">
          {register && !full ? <Btn ctx={ctx} link={register} look="ghost" small /> : null}
          {details ? (
            <SiteNavLink
              ctx={ctx}
              aria-label={fill(w.detailsOf, { name: label }, ctx.locale)}
              className="st-link"
              href={generatedHref(ctx, "programme", item.key)}
            >
              {w.details}
              <Ic name="arrow" size={16} />
            </SiteNavLink>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
