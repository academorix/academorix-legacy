import type { PublicProgrammesSection, SiteLiveItem } from "@academorix/domain";

import { fill, plural } from "@/src/functions/words.function";
import { agesLine, liveItems } from "@/src/functions/v2-view.function";

import type { SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { SecHead, Section, SiteNavLink, sportName, Unavailable } from "../kit";
import { ageGroup, branchGroup, FilterBar, NoMatch, runDays, sportGroup } from "../live/filters";
import { branchesOf, contactPage, inChosenBranch, pageHref, previewOf, words } from "../live/links";
import { AGE_BANDS, ageChoices, matches, readFilter } from "../live/model";
import { ProgrammeCard } from "../live/programme-card";
import { SportGlyph, sportKind, inSiteOrder, sportsOf } from "../live/sport";

/*
 * Programmes (canvas SiteProgrammes, SiteSectionsLive, SiteHome, SiteListStates, SiteGenStates):
 * the groups the academy chose, as cards with their sport tag, ages, days and branch.
 *
 *   - Full list: sport, age and branch filters (query parameters read on the server, each row
 *     only when it splits the list), the count ("9 programmes in 4 sports"), the groups by sport
 *     under a sport head when there are two sports or more, and the "no match" state with
 *     "Clear filters" when the filters leave nothing.
 *   - Home preview (another page lists them all): the sport tiles first when the groups cover
 *     three sports or more (the multi-sport home; each tile links to that page filtered by its
 *     sport), then three groups with places and a link to the full list.
 *
 * No groups: the home page leaves the section out, any other page says new groups are coming. No
 * live data: the one "not available" line. The API keeps the floor of six.
 */

const PREVIEW = 3;

/** Sport tiles show on the home preview of a multi-sport academy (the template's three sports). */
export const TILES_FROM = 3;

/** Whether this section draws the sport tiles before its preview (page.tsx plans their ground). */
export function showsSportTiles(ctx: SiteCtx, s: Pick<PublicProgrammesSection, "id">): boolean {
  const items = liveItems(ctx.live, s.id);
  return !!items?.length && !!previewOf(ctx, "programmes") && sportsOf(items).length >= TILES_FROM;
}

/** The id the page's surface plan gives the sport tiles (they sit just before the section). */
export const tilesId = (sectionId: string) => `${sectionId}~sports`;

export function ProgrammesSection({
  s,
  ctx,
  first,
}: {
  s: PublicProgrammesSection;
  ctx: SiteCtx;
  first: boolean;
}) {
  const w = words(ctx);
  const items = liveItems(ctx.live, s.id);
  const all = previewOf(ctx, "programmes");
  const head = (
    <SecHead
      ctx={ctx}
      end={
        all && items?.length ? (
          <SiteNavLink ctx={ctx} className="st-link" href={pageHref(ctx, all)}>
            {w.allProgrammes}
            <Ic name="arrow" size={16} />
          </SiteNavLink>
        ) : null
      }
      first={first}
      intro={s.intro}
      title={s.title}
    />
  );
  if (items === null)
    return (
      <Section ctx={ctx} s={s}>
        {head}
        <Unavailable ctx={ctx} />
      </Section>
    );
  if (!items.length) {
    if (ctx.path === "/") return null;
    const contact = contactPage(ctx);
    return (
      <Section ctx={ctx} s={s}>
        {head}
        <div className="st-unavail">
          <Ic name="info" size={18} />
          <span className="grow">
            <b>{w.noGroupsTitle}</b> {w.noGroupsBody}
          </span>
          {contact && contact.path !== ctx.page.path ? (
            <SiteNavLink ctx={ctx} className="st-link" href={pageHref(ctx, contact)}>
              {w.contactUs}
            </SiteNavLink>
          ) : null}
        </div>
      </Section>
    );
  }

  if (all) {
    // A preview: groups with places first, the academy's order kept within each; the header's
    // branch choice narrows it.
    const near = inChosenBranch(ctx, items);
    const shown = [
      ...near.filter((i) => i.availability !== "full"),
      ...near.filter((i) => i.availability === "full"),
    ].slice(0, PREVIEW);
    return (
      <>
        {showsSportTiles(ctx, s) ? (
          <SportTiles allHref={pageHref(ctx, all)} ctx={ctx} items={items} sectionId={s.id} />
        ) : null}
        <Section ctx={ctx} s={s}>
          {head}
          <div className="st-grid st-c3">
            {shown.map((it) => (
              <ProgrammeCard ctx={ctx} item={it} key={it.key} register={s.register} />
            ))}
          </div>
        </Section>
      </>
    );
  }

  // The full list: filters from the address, each row only when it splits the list.
  const sports = inSiteOrder(ctx, sportsOf(items));
  const branches = branchesOf(ctx, items);
  const f = readFilter(ctx.query, {
    sports: new Set(sports),
    branches: new Set(branches.map((b) => b.key)),
  });
  const bands = ageChoices(items).map((b) => AGE_BANDS.indexOf(b));
  const shown = items.filter((i) => matches(i, f));
  // Where the chosen sport does run, whatever the branch (the "no match" line).
  const sportOnly = items.filter((i) => matches(i, { ...f, branch: null }));
  const c = ctx.words.content;
  const count = (n: number) => plural(ctx.locale, c.programmes, n);
  const shownSports = sportsOf(shown);
  const countLine =
    shownSports.length >= 2
      ? fill(
          c.programmesIn,
          {
            programmes: count(shown.length),
            sports: plural(ctx.locale, c.sportsCount, shownSports.length),
          },
          ctx.locale,
        )
      : count(shown.length);
  return (
    <Section ctx={ctx} s={s}>
      {head}
      {shown.length ? (
        <FilterBar
          ctx={ctx}
          groups={[
            sportGroup(ctx, sports, f),
            ageGroup(ctx, bands, f),
            branchGroup(ctx, branches, f),
          ]}
          sectionId={s.id}
        />
      ) : null}
      {shown.length ? (
        <>
          <p className="st-count st-lcount">{countLine}</p>
          <SportGroups ctx={ctx} first={first} items={shown} register={s.register} />
        </>
      ) : (
        <NoMatch
          branchName={branches.find((b) => b.key === f.branch)?.label ?? null}
          ctx={ctx}
          days={runDays(ctx, sportOnly)}
          f={f}
          runsAt={branchesOf(ctx, sportOnly).map((b) => b.label)}
          sectionId={s.id}
        />
      )}
    </Section>
  );
}

/** The groups under a head per sport (two sports or more), else one grid. */
function SportGroups({
  ctx,
  items,
  first,
  register,
}: {
  ctx: SiteCtx;
  items: readonly SiteLiveItem[];
  first: boolean;
  register: PublicProgrammesSection["register"];
}) {
  const sports = sportsOf(items);
  const grid = (list: readonly SiteLiveItem[]) => (
    <div className="st-grid st-c3">
      {list.map((it) => (
        <ProgrammeCard
          ctx={ctx}
          heading={sports.length >= 2 && !first ? "h4" : "h3"}
          item={it}
          key={it.key}
          register={register}
        />
      ))}
    </div>
  );
  if (sports.length < 2) return grid(items);
  const c = ctx.words.content;
  const H = first ? "h2" : "h3";
  const groups = sports.map((k) => ({
    key: k,
    list: items.filter((i) => (i.sports ?? []).find((x) => sportName(ctx, x)) === k),
  }));
  const rest = items.filter((i) => !(i.sports ?? []).some((x) => sportName(ctx, x)));
  return (
    <>
      {groups
        .filter((g) => g.list.length)
        .map((g) => {
          const kind = sportKind(g.key);
          return (
            <section aria-labelledby={`g-${g.key}`} className="st-lgroup" key={g.key}>
              <div className="st-group-h">
                <span className={kind ? `st-sport-ic p-${kind}` : "st-sport-ic"}>
                  <SportGlyph size={16} sportKey={g.key} />
                </span>
                <H className="st-h3" id={`g-${g.key}`}>
                  {sportName(ctx, g.key)}
                </H>
                <span className="st-count">{plural(ctx.locale, c.programmes, g.list.length)}</span>
              </div>
              {grid(g.list)}
            </section>
          );
        })}
      {rest.length ? grid(rest) : null}
    </>
  );
}

/**
 * The sport tiles of the multi-sport home (canvas SiteHome "Choose a sport"): one tile per sport
 * with its pictogram in the kind's colour, the ages its groups cover, its branch (or how many),
 * and how many groups; each links to the programmes page filtered by that sport. Its own band,
 * just before the preview, on the ground the page's surface plan gives it.
 */
function SportTiles({
  ctx,
  items,
  sectionId,
  allHref,
}: {
  ctx: SiteCtx;
  items: readonly SiteLiveItem[];
  sectionId: string;
  allHref: string;
}) {
  const c = ctx.words.content;
  const raised = ctx.surfaces?.get(tilesId(sectionId)) === "raised";
  const tiles = sportsOf(items).map((k) => {
    const list = items.filter((i) => (i.sports ?? []).includes(k));
    const lows = list.map((i) => i.minAge).filter((n): n is number => typeof n === "number");
    const highs = list.map((i) => i.maxAge).filter((n): n is number => typeof n === "number");
    const ages =
      lows.length === list.length && highs.length === list.length
        ? agesLine(Math.min(...lows), Math.max(...highs), {
            ages: ctx.v2.ages,
            agesTo: "",
            agesUpTo: ctx.v2.agesUpTo,
          })
        : "";
    const where = branchesOf(ctx, list);
    const place =
      where.length === 1
        ? where[0]!.label
        : where.length > 1
          ? plural(ctx.locale, c.branchesCount, where.length)
          : "";
    return { k, n: list.length, line: [ages, place].filter(Boolean).join(" · ") };
  });
  const cols = tiles.length === 4 || tiles.length >= 7 ? "st-c4" : "st-c3";
  return (
    <section
      aria-labelledby={`${sectionId}-sports-h`}
      className={raised ? "st-sec st-sec-alt" : "st-sec"}
    >
      <div className="st-wrap">
        <div className="st-sec-h">
          <span className="st-eyebrow">{c.sportsEyebrow}</span>
          <h2 className="st-h2" id={`${sectionId}-sports-h`}>
            {c.chooseSport}
          </h2>
        </div>
        {/* A grid on a desktop; on a phone a row that scrolls sideways (canvas SiteHomePhone). */}
        <div className={`st-grid ${cols} st-sports`}>
          {tiles.map((x) => {
            const kind = sportKind(x.k);
            return (
              <SiteNavLink
                ctx={ctx}
                className="st-sport"
                href={`${allHref}?sport=${encodeURIComponent(x.k)}`}
                key={x.k}
              >
                <span className={kind ? `st-sport-ic p-${kind}` : "st-sport-ic"}>
                  <SportGlyph size={16} sportKey={x.k} />
                </span>
                <span className="col g4">
                  <span className="st-h3">{sportName(ctx, x.k)}</span>
                  {x.line ? <span className="st-small st-muted">{x.line}</span> : null}
                </span>
                <span className="st-link">
                  {plural(ctx.locale, c.programmes, x.n)}
                  <Ic name="arrow" size={16} />
                </span>
              </SiteNavLink>
            );
          })}
        </div>
      </div>
    </section>
  );
}
