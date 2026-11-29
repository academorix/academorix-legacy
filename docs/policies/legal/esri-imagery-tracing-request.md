# Request to Esri: tracing a venue over World Imagery (ACA-1212, V11 / V27)

Status: **Draft for counsel review.** Not legal advice. The owner may send part A as it stands.

| | |
|---|---|
| Who reviews it | Esri (ArcGIS Location Platform support, or Esri's licensing / contracts team; for the UAE, Esri's regional distributor may route it). Before sending, the owner reads it |
| Who sends it | The owner, from the Esri account that holds our Location Platform API key, so the reply is tied to the account |
| What we need back | A **written** answer to each question in part A, from an Esri address, naming who answers and their role. A plain "yes" or "no" to questions 1 and 2 is the key answer |
| By when | TO SET |
| Where the reply goes | Filed on Linear ACA-1212 (PDF or the email exported as PDF). This is the "provider's written yes" the backlog calls V27 |

## What we do until the reply is filed

- **Tracing on the academy's own picture stays on.** A manager can put a site plan, an architect's drawing or a
  drone photo the academy owns under the plan and trace over it. That picture stays in the manager's browser only;
  it is never uploaded and never part of the venue
  (`apps/console/src/components/dashboard/venue/editor/types.ts`, `Underlay`).
- **Looking at World Imagery stays on.** The venue map shows Esri World Imagery as a base map with the attribution
  "Powered by Esri" (`services/academy/facilities/map-imagery.ts`).
- **Tracing over World Imagery is built behind a flag that stays off** until Esri's written yes is filed. This is the
  CTO decision of 26 Nov 2026 on ACA-1212. TO CONFIRM: the flag's key, once the venue-build lane adds it.

---

## Part A: the letter to send

> **Subject:** ArcGIS Location Platform: may users digitise outlines over World Imagery, and may we store the result?
>
> Hello,
>
> We are Figentra Technologies FZ-LLC, a company in the United Arab Emirates. Our product is Academorix, software for
> sports academies. We use an ArcGIS Location Platform API key with the Basemaps privilege only. Our web console
> loads the World Imagery base map through the Basemap Styles API (style `arcgis/imagery`, v2) and shows "Powered by
> Esri" on the map.
>
> We want to add one feature and need Esri's written answer first.
>
> **The feature.** A signed-in academy manager opens their own venue (a sports ground, a club, a school site) on
> the map with World Imagery shown. They click around the edge of the site, the pitches and the buildings, by hand,
> to draw outlines. We then save **only the shapes they drew**, never the imagery:
>
> - the site outline as a list of points, converted to metres in a local plan frame;
> - one point (latitude and longitude) for the site, and the compass bearing of the plan;
> - rectangles for pitches, courts and buildings, in metres.
>
> These shapes are saved in the academy's own account in our database (drafts and published versions). They are
> used to draw the academy's venue as a flat plan and as a generated 3D scene inside our product, for that
> academy's signed-in staff and members. We never save, cache, proxy or export imagery tiles. The browser loads tiles
> directly from Esri each time.
>
> **Questions**
>
> 1. **Digitising.** Under our ArcGIS Location Platform terms, may our users trace (digitise) outlines by hand over
>    World Imagery shown in our application? Please answer yes or no first.
> 2. **Storing the result.** May we store the resulting geometry (not the imagery) in our own database, with the
>    academy's account, **for as long as the academy keeps its account**, including after our Esri subscription
>    or key changes?
> 3. **Who owns the result.** Does Esri or any imagery provider claim any right in a shape a user drew over the
>    imagery? Do we need to show any attribution next to the stored shape when the imagery is no longer shown?
> 4. **Showing the result.** May the stored shape be shown (as a plan or a 3D scene, without the imagery) to the
>    academy's members inside our product? And on a public page of the academy, if we add one later?
> 5. **Assisted tracing.** If later a tool suggests outlines (for example snapping or edge detection) from the
>    imagery shown in the browser, is that still allowed? We would not send imagery to any AI model or keep it.
>    TO CONFIRM before sending: drop this question if we have no plan for it.
> 6. **Tiles through our own server.** Some academies use their own web address. For them we plan to pass tile
>    requests through our server (no storage, no caching beyond the HTTP request) so the key's referrer rule still
>    holds. Is that allowed under the Basemap Styles and tile terms? If not, what is?
> 7. **Attribution.** Is "Powered by Esri" on the map enough while imagery is shown, or must we show the imagery
>    sources' credit line too?
> 8. **Region.** Are there limits for use in the UAE, or for imagery of places where children train?
> 9. **Terms to cite.** Which document and clause give the answer (for example the Esri Master Agreement or the
>    Location Platform terms of use), so we can keep a record?
>
> If any of this needs a different plan or licence, please tell us which and its price.
>
> Thank you. Please reply to this case, or to `hello@academorix.com`.
>
> [Sender name and role — TO CONFIRM]
> Figentra Technologies FZ-LLC (Academorix)

---

## Part B: for us only (do not send) — the facts behind the letter

| Fact | Where it comes from |
|---|---|
| Key: ArcGIS Location Platform public API key, Basemaps privilege only, referrers `*.academorix.com`, `*.academorix.online`, `localhost`; expires 19 Nov 2027 (renewal ACA-1913) | `services/academy/facilities/map-imagery-core.ts` header; ACA-1212 comment of 20 Nov |
| The key is the Encore secret `EsriApiKey` (Infisical name `ESRI_API_KEY`), read only through `readAppSecret`, never logged or audited | `services/academy/facilities/map-imagery.ts`; `services/academy/facilities/AGENTS.md` |
| Imagery style `arcgis/imagery` on `basemapstyles-api.arcgis.com` styles v2; the key travels as `token` | `map-imagery-core.ts` `imageryStyleUrl` |
| The key goes only to a signed-in person with `facilities.view`, on an Academorix host or localhost; other hosts get `available: false` | `map-imagery.ts`, `map-imagery-core.ts` `imageryAllowedFor` |
| Attribution shown: "Powered by Esri" | `map-imagery.ts`; `apps/console/src/components/dashboard/map/venue-map.tsx` |
| Custom domains need a server-side tile route (a separate piece) | `map-imagery-core.ts` header; ACA-1914 |
| Venue model: plot outline in metres, one `pin` (lat, lng), `bearingDeg`; rectangles for spaces; no field for a person | `packages/academorix/venue/src/model.ts`; ADR 0058 section 1 |
| Stored per academy in facilities: `venue_models` (draft) and `venue_versions` (published, append-only), RLS ENABLE + FORCE | ADR 0058 section 1 |
| Every venue read today needs sign-in (`auth: true`) | `services/academy/facilities/venues.ts`, `venue-live.ts` |
| The academy's own tracing picture stays in the browser, never uploaded | `apps/console/src/components/dashboard/venue/editor/types.ts`, `local-data-core.ts` |
| "Draft from a picture" takes only the academy's own picture, never a provider's map or satellite picture | `services/academy/facilities/venue-draft-picture.ts` header |
| Satellite tracing on a provider's picture is not built yet | ADR 0058, "Not built yet" |

Not in the letter on purpose: the key's value. It is not needed for these questions.

## Part C: what we do with the reply

| Esri's answer | What follows |
|---|---|
| **Yes** to 1 and 2 | The owner files the reply on ACA-1212. The venue-build lane turns the flag on for staging, then production. Any condition Esri sets (attribution beside stored shapes, a limit on public pages) is built first |
| Yes to 1, **no** or limits on 2 | The flag stays off. We ask what storage is allowed (for example only while the key is active). The owner decides |
| **No** to 1 | The flag stays off. Tracing on the academy's own picture stays the only way. An imagery source that allows it is a separate decision |
| No reply | The flag stays off. Ask again after 30 days |
