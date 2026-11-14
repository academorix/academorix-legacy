import { generatedItems, generatedKey, hasGeneratedSource } from "@/lib/generated-pages";
import { placesLd, sportNames, tx } from "@/lib/v2-view";

import { t } from "../ctx";
import { Btn, sportName } from "../kit";
import { Crumbs, LivePage, liveMetadata, resolveLive } from "../live/generated";
import { Directions, StaticMap } from "../live/map";
import type { GeneratedPage } from "./types";

/*
 * The generated branch page (decision G; canvas SiteBranch, SiteBranchPhone): `/branches/<key>`
 * for each place of a published branches section. The quick answer first (the academy's line,
 * the address, the sports), the academy's main call to action and "Get directions", the place on
 * the static map with its number from the list. A key the live data does not hold is a 404.
 * JSON-LD (a SportsActivityLocation) only when the place has a name and an address. The groups,
 * times and trials at this place wait for the place of each group in the live data (a backend
 * gap), as do the place's phone and opening hours.
 */
export const branchPage: GeneratedPage = {
  kind: "branch",
  matches: (path, doc) =>
    generatedKey(path, "branch") !== null && hasGeneratedSource(doc, "branch"),
  needsLive: true,
  render: (input) => {
    const hit = resolveLive(input, "branch");
    if (!hit) return null;
    const all = generatedItems(input.found.v2, input.live, "branch").map((g) => g.item);
    const n = all.findIndex((i) => i.key === hit.key) + 1;
    const it = hit.item;
    return (
      <LivePage
        hit={hit}
        input={input}
        kind="branch"
        ld={(ctx, org) =>
          placesLd(
            [
              {
                name: t(ctx, it.label),
                address: t(ctx, it.address),
                location: it.location ?? null,
              },
            ],
            org,
          )
        }
      >
        {(ctx) => {
          const label = t(ctx, it.label);
          const address = t(ctx, it.address);
          const about = t(ctx, it.description);
          const sports = sportNames(it.sports, (k) => sportName(ctx, k));
          const list = new Intl.ListFormat(ctx.locale, { style: "long", type: "conjunction" });
          // One place: its pin in the middle, with its number from the list.
          const pin = [{ key: it.key, n, x: 50, y: 56 }];
          const map = (
            <StaticMap className="st-lmap-one" ctx={ctx} current={it.key} items={[it]} pins={pin} />
          );
          return (
            <section aria-labelledby="page-h" className="st-sec st-tight st-sec-alt">
              <div className="st-wrap">
                <div className={it.location ? "st-split st-wide" : undefined}>
                  <div className="st-stack">
                    <Crumbs ctx={ctx} hit={hit} />
                    {sports.length ? (
                      <span className="st-eyebrow">{list.format(sports)}</span>
                    ) : null}
                    <h1 className="st-h1" id="page-h">
                      {label}
                    </h1>
                    {about || address || sports.length ? (
                      <div className="st-answer">
                        {about ? <p>{about}</p> : null}
                        {address || sports.length ? (
                          <dl>
                            {address ? (
                              <div>
                                <dt>{ctx.labels.address}</dt>
                                <dd>{address}</dd>
                              </div>
                            ) : null}
                            {sports.length ? (
                              <div>
                                <dt>{ctx.v2.sports}</dt>
                                <dd>{list.format(sports)}</dd>
                              </div>
                            ) : null}
                          </dl>
                        ) : null}
                      </div>
                    ) : null}
                    <div className="st-actions">
                      <Btn ctx={ctx} link={ctx.doc.header.button} look="ghost" />
                      <Directions ctx={ctx} item={it} />
                    </div>
                  </div>
                  {it.location ? map : null}
                </div>
              </div>
            </section>
          );
        }}
      </LivePage>
    );
  },
  metadata: (input) => {
    const hit = resolveLive(input, "branch");
    if (!hit) return null;
    const about =
      tx(hit.item.description, input.locale, input.fallback) ||
      tx(hit.item.address, input.locale, input.fallback);
    return liveMetadata(input, hit, "branch", about);
  },
};
