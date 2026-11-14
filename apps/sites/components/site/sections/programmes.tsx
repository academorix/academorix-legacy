import type { PublicProgrammesSection } from "@academorix/domain";

import { liveItems } from "@/lib/v2-view";

import type { SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { SecHead, Section, Unavailable } from "../kit";
import { FilterBar, filterClasses, type FilterGroup } from "../live/filters";
import { contactPage, pageHref, previewOf, words } from "../live/links";
import { ageChoices, inBand } from "../live/model";
import { ProgrammeCard } from "../live/programme-card";

/*
 * Programmes (canvas SiteProgrammes, SiteSectionsLive, SiteHome, SiteListStates): the groups the
 * academy chose, as cards, with an age filter when it splits the list. On the home page,
 * when another page lists them all, a preview of three groups with places and a link there. No
 * groups: the home page leaves the section out, any other page says new groups are coming. No
 * live data: the one "not available" line. Grouping by sport waits for the sport of each group in
 * the live data (a backend gap); the API keeps the floor of six.
 */

const PREVIEW = 3;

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
          <a className="st-link" href={pageHref(ctx, all)}>
            {w.allProgrammes}
            <Ic name="arrow" size={16} />
          </a>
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
            <a className="st-link" href={pageHref(ctx, contact)}>
              {w.contactUs}
            </a>
          ) : null}
        </div>
      </Section>
    );
  }

  if (all) {
    // A preview: groups with places first, the academy's order kept within each.
    const shown = [
      ...items.filter((i) => i.availability !== "full"),
      ...items.filter((i) => i.availability === "full"),
    ].slice(0, PREVIEW);
    return (
      <Section ctx={ctx} s={s}>
        {head}
        <div className="st-grid st-c3">
          {shown.map((it) => (
            <ProgrammeCard ctx={ctx} item={it} key={it.key} register={s.register} />
          ))}
        </div>
      </Section>
    );
  }

  // The age filter (bands that split the list; at most four, under FILTER_MAX). Days are the
  // timetable's (its day links); sport and branch wait for the live data (backend gaps).
  const ages = ageChoices(items);
  const groups: FilterGroup[] = [
    {
      label: w.age,
      all: w.anyAge,
      choices: ages.map((b, i) => ({
        n: i + 1,
        label:
          b.max === null
            ? w.agesFrom.replace("{min}", String(b.min))
            : b.min === 0
              ? ctx.v2.agesUpTo.replace("{max}", String(b.max))
              : ctx.v2.ages.replace("{min}", String(b.min)).replace("{max}", String(b.max)),
      })),
    },
  ];
  const filtered = ages.length > 0;
  const marks = (it: (typeof items)[number]) =>
    filterClasses(ages.flatMap((b, i) => (inBand(it, b) ? [i + 1] : [])));
  return (
    <Section ctx={ctx} s={s}>
      {head}
      <div className={filtered ? "st-fl" : undefined}>
        {filtered ? <FilterBar groups={groups} sectionId={s.id} /> : null}
        <div className={filtered ? "st-grid st-c3 st-lgrid" : "st-grid st-c3"}>
          {items.map((it) => (
            <ProgrammeCard
              className={filtered ? marks(it) : undefined}
              ctx={ctx}
              item={it}
              key={it.key}
              register={s.register}
            />
          ))}
        </div>
      </div>
    </Section>
  );
}
