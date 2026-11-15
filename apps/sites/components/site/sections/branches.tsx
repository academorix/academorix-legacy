import { SITE_MAP_PROVIDER, type PublicBranchesSection } from "@academorix/domain";

import { CONTENT } from "@/lib/strings/content";
import { liveItems } from "@/lib/v2-view";

import type { SiteCtx } from "../ctx";
import { SecHead, Section, Unavailable } from "../kit";
import { FilterBar, sportGroup } from "../live/filters";
import { PlaceRows, StaticMap } from "../live/map";
import { MapConsent } from "../live/map-consent";
import { mapPins, matches, readFilter, sportChoices } from "../live/model";
import { isKnownSport } from "../live/sport";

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
  // The sport filter (a query parameter read on the server) when the places offer different
  // sports; a place filtered out leaves the list and the map, and the pins keep their numbers.
  const sports = sportChoices(items, isKnownSport);
  const f = readFilter(ctx.query, { sports: new Set(sports), branches: new Set() });
  const pins = mapPins(items);
  const shown = items.filter((i) => matches(i, f));
  const keep = new Set(shown.map((i) => i.key));
  const map = (
    <MapConsent ctx={ctx} provider={SITE_MAP_PROVIDER}>
      <StaticMap ctx={ctx} items={shown} pins={pins.filter((p) => keep.has(p.key))} />
    </MapConsent>
  );
  const rows = <PlaceRows ctx={ctx} items={shown} pins={pins} />;
  const located = pins.some((p) => p.x !== null && keep.has(p.key));
  return (
    <Section ctx={ctx} s={s}>
      <SecHead ctx={ctx} first={first} title={s.title} />
      <FilterBar ctx={ctx} groups={[sportGroup(ctx, sports, f)]} sectionId={s.id} />
      {located ? (
        <div className="st-split st-top st-lsplit">
          {map}
          {rows}
        </div>
      ) : (
        <>
          {rows}
          {/* canvas SiteGenStates "Branches with no location yet" */}
          <p className="st-meta st-lnote">{CONTENT[ctx.locale].mapLater}</p>
        </>
      )}
    </Section>
  );
}
