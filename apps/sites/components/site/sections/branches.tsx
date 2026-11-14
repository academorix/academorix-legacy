import type { PublicBranchesSection } from "@academorix/domain";

import { liveItems } from "@/lib/v2-view";

import type { SiteCtx } from "../ctx";
import { SecHead, Section, sportName, Unavailable } from "../kit";
import { FilterBar, type FilterGroup } from "../live/filters";
import { words } from "../live/links";
import { PlaceRows, StaticMap } from "../live/map";
import { mapPins, sportChoices } from "../live/model";
import { isKnownSport, SportGlyph } from "../live/sport";

/*
 * Where the academy trains (canvas SiteBranches, SiteHome, SiteSectionsLive): the static map with
 * numbered pins beside the list (number, public name, address, sports, the place's own page, Get
 * directions), and a sport filter when the places offer different sports. A place without a
 * location is listed with a hollow number and no pin; with no location at all the list stands
 * alone. The words are the academy's; the sports come from the registry.
 */
export function BranchesSection({
  s,
  ctx,
  first,
}: {
  s: PublicBranchesSection;
  ctx: SiteCtx;
  first: boolean;
}) {
  const w = words(ctx);
  const items = liveItems(ctx.live, s.id);
  if (items === null)
    return (
      <Section ctx={ctx} s={s}>
        <SecHead ctx={ctx} first={first} title={s.title} />
        <Unavailable ctx={ctx} />
      </Section>
    );
  // Nothing chosen any more (a place archived): the section leaves the page quietly.
  if (!items.length) return null;
  const pins = mapPins(items);
  const sports = sportChoices(items, isKnownSport);
  const groups: FilterGroup[] = [
    {
      label: w.sport,
      all: w.allSports,
      choices: sports.map((k, i) => ({
        n: i + 1,
        label: sportName(ctx, k) ?? "",
        icon: <SportGlyph sportKey={k} />,
      })),
    },
  ];
  const marks = sports.length
    ? new Map(
        items.map((it) => [
          it.key,
          sports.flatMap((k, i) => ((it.sports ?? []).includes(k) ? [i + 1] : [])),
        ]),
      )
    : undefined;
  const map = <StaticMap ctx={ctx} items={items} marks={marks} pins={pins} />;
  const rows = <PlaceRows ctx={ctx} items={items} marks={marks} pins={pins} />;
  const located = pins.some((p) => p.x !== null);
  return (
    <Section ctx={ctx} s={s}>
      <SecHead ctx={ctx} first={first} title={s.title} />
      <div className={marks ? "st-fl" : undefined}>
        {marks ? <FilterBar groups={groups} sectionId={s.id} /> : null}
        {located ? (
          <div className="st-split st-top st-lsplit">
            {map}
            {rows}
          </div>
        ) : (
          rows
        )}
      </div>
    </Section>
  );
}
