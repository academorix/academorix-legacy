import type { PublicCoachesSection, SiteLiveItem } from "@academorix/domain";

import { howVerifiedLink, landingOrigin } from "@/src/functions/app-links.function";
import { markDay } from "@/src/functions/intl.function";
import { fill, plural } from "@/src/functions/words.function";
import { liveItems } from "@/src/functions/v2-view.function";

import { FallbackLine, W } from "../authored/words";
import { academyMark, t, type SiteCtx } from "../ctx";
import { ExtLink } from "../ext";
import { Ic } from "../icons";
import { Section, sportName, Unavailable } from "../kit";
import { FilterBar, sportGroup } from "../live/filters";
import { matches, readFilter } from "../live/model";
import { branchName } from "../live/programme-card";
import { SportTag, inSiteOrder, sportsOf } from "../live/sport";
import { isVerifiedCoach, MarksSheet, PhotoMark } from "../marks";
import { SiteImg, StaffCharacter } from "../media";
import { SiteNavLink } from "../nav-link";

/*
 * Coaches (canvas SiteCoaches; content contract §4): the staff the academy chose who said yes to
 * "Show me on the academy website" themselves (the API decides; a withdrawal takes the coach off
 * the next render). The head (eyebrow, title, intro), a sport filter when the coaches cover two
 * sports or more (a query parameter read on the server) with the count at the end of its row,
 * then a card per coach: the APPROVED official photo with the small verified mark, or the staff
 * default drawn character (never a grey circle, never "Photo needed"), the name the academy chose,
 * the role line and the sports. Families and athletes never appear here. No coach to show: the
 * section draws nothing.
 *
 * Verification marks (board VerifiedMarksPublic): the SERVER sends them in `live.marks` and this
 * file only draws them, never works one out. On the Coaches page (any page but the home page) a
 * "Verified academy" chip with the day it was checked stands above the head and a panel under the
 * cards says what it covers, with the link to how academies are verified (an external link). On
 * every coaches section a coach the server marked gets the shield on the photo and a "Verified
 * coach" chip. No mark sent, no mark drawn; no document, number or check result exists here.
 */
export function CoachesSection({
  s,
  ctx,
  first,
}: {
  s: PublicCoachesSection;
  ctx: SiteCtx;
  first: boolean;
}) {
  const items = liveItems(ctx.live, s.id);
  const c = ctx.words.content;
  const H = first ? "h1" : "h2";
  const head = (
    <div className="st-sec-h">
      <span className="st-eyebrow">{c.coachesEyebrow}</span>
      {t(ctx, s.title) ? (
        <H className="st-h2">
          <W ctx={ctx} v={s.title} />
        </H>
      ) : null}
      {t(ctx, s.intro) ? (
        <p className="st-lead st-muted">
          <W ctx={ctx} v={s.intro} />
        </p>
      ) : null}
    </div>
  );
  if (items === null)
    return (
      <Section ctx={ctx} s={s}>
        {head}
        <Unavailable ctx={ctx} />
      </Section>
    );
  if (!items.length) return null;
  const sports = inSiteOrder(ctx, sportsOf(items));
  const f = readFilter(ctx.query, { sports: new Set(sports), branches: new Set() });
  const shown = items.filter((i) => matches(i, f));
  const count = plural(ctx.locale, c.coachCount, shown.length);
  const academy = academyMark(ctx);
  const lead = academy && ctx.page.path !== "/" ? academy : null;
  const day = markDay(lead?.checkedOn, ctx.locale);
  const panel = `${s.id}-verified`;
  return (
    <Section ctx={ctx} s={s}>
      <FallbackLine ctx={ctx} s={s} />
      {lead ? (
        <div className="w10-mrow">
          <MarksSheet />
          <SiteNavLink
            plain
            aria-label={c.verifiedAcademyAria}
            className="st st-ok w10-ac"
            href={`#${panel}`}
          >
            <Ic name="shield" />
            {c.verifiedAcademy}
          </SiteNavLink>
          {day ? (
            <span className="st-small st-muted">
              {fill(c.checkedOn, { date: day }, ctx.locale)}
            </span>
          ) : null}
        </div>
      ) : null}
      {head}
      <FilterBar
        ctx={ctx}
        end={<span className="st-count st-lend">{count}</span>}
        groups={[sportGroup(ctx, sports, f)]}
        sectionId={s.id}
      />
      <ul className="st-grid st-c3 st-lcoaches">
        {shown.map((it) => (
          <li key={it.key}>
            <CoachCard ctx={ctx} heading={first ? "h2" : "h3"} item={it} />
          </li>
        ))}
      </ul>
      {lead ? (
        <aside aria-label={c.verifiedPanel} className="st-card w10-panel" id={panel}>
          <span className="st st-ok">
            <Ic name="shield" />
            {c.verifiedAcademy}
          </span>
          <p className="st-small">
            {c.verifiedAcademyWhat}
            {day ? ` ${fill(c.verifiedLast, { date: day }, ctx.locale)}` : ""}
          </p>
          <ExtLink
            className="st-link"
            rel="noopener noreferrer"
            href={howVerifiedLink(landingOrigin(process.env.ACADEMORIX_APP_ENV))}
            v2={ctx.v2}
          >
            {c.verifiedHow}
          </ExtLink>
        </aside>
      ) : null}
    </Section>
  );
}

/** One coach's card (also the generated programme page's "Who coaches this group"). */
export function CoachCard({
  ctx,
  item,
  heading,
}: {
  ctx: SiteCtx;
  item: SiteLiveItem;
  heading: "h2" | "h3";
}) {
  const c = ctx.words.content;
  const name = t(ctx, item.label);
  const role = t(ctx, item.description);
  const H = heading;
  const sports = (item.sports ?? []).filter((k) => sportName(ctx, k));
  // The branch the coach works at, when the live data names one of the site's branches.
  const where = branchName(ctx, item.branch);
  // The server's mark for this coach (by the coach's public key); none sent, none drawn.
  const verified = isVerifiedCoach(ctx, item.key);
  return (
    <article className="st-card w9-coach">
      <div className="w9-coach-h">
        <span className="w9-av">
          {item.photo ? (
            <>
              <SiteImg
                alt={fill(c.photoOfName, { name }, ctx.locale)}
                avatar
                img={item.photo}
                sizes="88px"
              />
              {verified ? <PhotoMark /> : null}
            </>
          ) : (
            <StaffCharacter
              kitColour={ctx.academy.brand}
              label={fill(c.drawnCharacter, { name }, ctx.locale)}
              seed={item.key}
            />
          )}
        </span>
        <div className="col g4 st-lstart">
          <H className="st-h3">{name}</H>
          {role ? <span className="st-small st-muted">{role}</span> : null}
          {verified ? (
            <span className="row g6 st-lwrap">
              <span className="st st-ok">
                <Ic name="shield" />
                {c.verifiedCoach}
              </span>
            </span>
          ) : null}
          {sports.length ? (
            <span className="row g6 st-lwrap">
              {sports.map((k) => (
                <SportTag ctx={ctx} key={k} sportKey={k} />
              ))}
            </span>
          ) : null}
        </div>
      </div>
      {where ? (
        <ul className="st-facts">
          <li>
            <Ic name="pin" />
            {where}
          </li>
        </ul>
      ) : null}
    </article>
  );
}
