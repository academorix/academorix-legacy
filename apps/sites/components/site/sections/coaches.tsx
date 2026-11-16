import type { PublicCoachesSection, SiteLiveItem } from "@academorix/domain";

import { fill, plural } from "@/lib/words";
import { liveItems } from "@/lib/v2-view";

import { FallbackLine, W } from "../authored/words";
import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { Section, sportName, Unavailable } from "../kit";
import { FilterBar, sportGroup } from "../live/filters";
import { matches, readFilter } from "../live/model";
import { branchName } from "../live/programme-card";
import { SportTag, inSiteOrder, sportsOf } from "../live/sport";
import { SiteImg, StaffCharacter } from "../media";

/*
 * Coaches (canvas SiteCoaches; content contract §4): the staff the academy chose who said yes to
 * "Show me on the academy website" themselves (the API decides; a withdrawal takes the coach off
 * the next render). The head (eyebrow, title, intro), a sport filter when the coaches cover two
 * sports or more (a query parameter read on the server) with the count at the end of its row,
 * then a card per coach: the APPROVED official photo with the small verified mark, or the staff
 * default drawn character (never a grey circle, never "Photo needed"), the name the academy chose,
 * the role line and the sports. Families and athletes never appear here. No coach to show: the
 * section draws nothing.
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
  return (
    <Section ctx={ctx} s={s}>
      <FallbackLine ctx={ctx} s={s} />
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
              <span aria-label={c.verifiedPhoto} className="w4-ver" role="img">
                <Ic name="check" />
              </span>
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
