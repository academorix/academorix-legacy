# website

Ops > Website backend: promotions, status chips, providers and the versioned price catalogue, the content
bridge (pages, structure, redirects, activity, fallbacks) over Sanity, and the public endpoints the marketing
site uses. See `AGENTS.md` for the rules (and the PII table) and `migrations/` for the tables. Owner runbook:
`apps/academorix/docs/src/internal/runbooks/website-control.md`.

## Operator endpoints (auth: operator, second factor; read = any operator, write = capability `website`)

| Method + path | Purpose | Step-up | Reason |
| --- | --- | --- | --- |
| GET `/website/operator/promotions` | list (`state`, `kind`, `path`, `q`), clash info | | |
| GET `/website/operator/promotions/:id` | one | | |
| GET `/website/operator/promotions/:id/history` | change history | | |
| GET `/website/operator/placeholders` | live values of `{price}` `{months}` `{placesLeft}` … for the editor preview | | |
| POST `/website/operator/promotions` | create a draft (`key` + fields) | | |
| PUT `/website/operator/promotions/:id` | edit a draft; editing a live one makes a new draft revision | | |
| POST `.../:id/submit` | draft -> submitted | | |
| POST `.../:id/approve` | submitted -> approved (a different operator) | yes | yes |
| POST `.../:id/reject` | submitted -> rejected | | yes |
| POST `.../:id/pause`, `/resume`, `/end` | approved <-> paused, end | yes | yes |
| GET `/website/operator/status`, `/status/history` | chips, history | | |
| PUT `/website/operator/status` | set a chip | yes | yes |
| GET `/website/operator/providers`, `/providers-history` | providers with locked product status, owner gaps | | |
| PUT `/website/operator/providers/:key` | edit site fields | yes | yes |
| GET `/website/operator/catalogue` | overview: flag, in force, versions | | |
| POST `/website/operator/catalogue/import` | version 1 from the code book, as a draft | | |
| POST `/website/operator/catalogue/versions` | new draft from the current version (`basedOn`, `note`) | | |
| GET/PUT `/website/operator/catalogue/versions/:version` | read (with problems) / edit a draft (`set` by dotted key, or `content`) | | |
| GET `.../versions/:version/diff`, `/checks`, `/validate`, `/stripe-dry-run` | changed keys, the six publish checks, blocking problems, Stripe report | | |
| POST `.../versions/:version/submit`, `/approve`, `/reject`, `/schedule`, `/cancel` | the state machine | approve, schedule, cancel | approve, reject, schedule, cancel |
| GET `/website/operator/catalogue/history` | change history | | |

## Content bridge: the content engine (Sanity)

- `content-store.ts`: the one interface (`ContentStore`) and the in-memory `FakeContentStore`.
- `content-sanity.ts`: Sanity over HTTP, token = Encore secret `SanityOpsToken` (an **Editor** token, created and
  set by the owner; no value is ever in this repo), read only through `readAppSecret`.
- `content-source.ts`: provider-mode convention (`lib/provider-mode.ts`: local = live). Only `encore test` and
  preview environments use the fake (`content-fixture.ts`: a hand-kept sample of the landing snapshot's
  documents, ids and addresses; not generated). Local, development, staging and production use Sanity; without
  the token the bridge answers `website_content_unavailable` (503), it never falls back to the fake there. For
  local work set the token for the local environment, or use a preview.
- Sanity facts it relies on: page documents are `page | sport | solution | resource | legal`, ids
  `<type>-<slug>` (`-ar`, `-ru` for translations), `language` on each, drafts are `drafts.<id>`; the navigation
  is the singleton `navigation-<language>` (`menus[]`, `productBar[]`, `footer`, `ctas`).

## Content operator endpoints (same auth as above)

| Method + path | Purpose | Step-up | Reason |
| --- | --- | --- | --- |
| GET `/website/operator/content-overview` | Website overview: page counts, structure, redirects, fallbacks, recent | | |
| GET `/website/operator/pages` | list with languages and status; filters `q type language languageStatus status editedBy`, `limit`, `cursor` | | |
| GET `/website/operator/pages/:docType/:slug` | sections in order, history, what a publish would do | | |
| GET `.../pages/:docType/:slug/publish-preview?locales=` | summary of changes and the checks | | |
| POST `.../publish` | make the drafts live (`locales`, `reason`) | yes | optional |
| POST `.../restore` | a published version becomes a new draft (`locale`, `revision`, `reason`) | yes | required |
| POST `.../schedule`, `.../unschedule` | publish at a time (`at`); the cron publishes what is due | yes | optional |
| GET `/website/operator/redirects` | list with checks, 30-day hits, counts; filters `q filter` | | |
| GET `.../redirects/check?from&to&excludeId` | the live checks as you type | | |
| POST `.../redirects`, PUT/DELETE `.../redirects/:id` | add, edit, remove | yes | optional |
| POST `.../redirects/import-preview`, `.../redirects/import` | CSV `from,to[,type]` | import | optional |
| GET `/website/operator/structure`, `.../structure/check` | the site map, link check | | |
| PUT `.../structure` | save edits to a DRAFT of the navigation | | |
| POST `.../structure/publish` | publish the draft; refused while a link reaches nothing | yes | optional |
| POST `.../structure/discard` | drop the draft | | |
| GET `/website/operator/activity` | who changed or published what; filters `type actor result q since` | | |
| GET `/website/operator/fallbacks` | "served from fallback" report | | |

Public (no sign-in, rate limited): GET `/website/public/redirects` (the document the landing edge reads, cached
60 s), POST `/website/public/redirect-hit {from}`, POST `/website/public/fallback-report {kind, path, locale?}`.
The two POSTs are counted per path and day with no personal data. They accept only short, fixed shapes
(`from`/`path` at most 200 characters of `[a-z0-9/_-.~%]`, `kind` from a closed list, `locale` one of the fifteen site language ids, anything else counted without one), keep at
most 300 path+locale rows per kind and day (the rest count under `/other`), and the rows are purged after 90 days
(cron `website-content-counts-retention`). Both POSTs need the landing's edge proof (header `x-academorix-edge-proof` = the secret `EdgeWorkerSharedSecret`,
checked constant-time like marketing's website-leads; `BEACON_NEEDS_EDGE_PROOF` in `limit-rule.ts`, on): a call
without it answers `not_found` (`website_not_found`) and counts nothing, so only our own landing writes counters
(apps/academorix/landing sends it on `fallback-report`; the Worker needs the `EDGE_WORKER_SHARED_SECRET` binding). They are not in `services/endpoints.json` (the hooks
registry): every registry write must carry an idempotency key (`hooks-generator.mjs`), a counting beacon does
not, and no screen calls them (the landing edge uses plain `fetch`).

## Languages (fifteen)

The site has fifteen languages (`locales.ts`; the id is the URL prefix and the content engine's `language`:
en ar hi ur bn ml fil fa ru zh-hans fr es pt-br de tr; every one but en and ar is Beta). Two lists, two jobs:

- PAGE-LEVEL status covers all fifteen: the Pages list and filters, page detail (sections, preview paths
  `/hi/pricing`), publish / schedule `locales`, structure (one `navigation-<language>` document each), activity,
  fallback counters and the overview's `missingByLocale` (`LOCALES` in `content-rule.ts`). A page's documents in
  Sanity are `<enId>-<language>` (the engine's `language` field; a document with none counts as English).
- WORDING an editor writes in Ops stays English, Arabic and Russian (promotion copy, status notes, provider
  wording, header button labels): `LOCALES` in `promotion-rule.ts`. EVERY OTHER language reads the English
  words: `asLocale` answers `en` for any other id (or none) and never throws, `GET /website/public/promotions`
  picks the visitor's language words when that language has text, else English (the response says which in
  `locale`), and the landing (`apps/academorix/landing/src/functions/website/promotions.function.ts`) sends `copyLocale(locale)` (en / ar / ru).
  Page paths drop any of the fifteen language prefixes (`normalizePath`).
- The list is mirrored in `packages/academorix/api/src/core/comms/website.ts` (`WEBSITE_LOCALES`) and the landing
  (`apps/academorix/landing/src/functions/i18n/locale.function.ts`); `locales.test.ts` fails on any difference in ids, order or Beta flags.

## Migrations (`migrations/`, in order; a seeded row has `changed_by` null and a migration never touches an edited one)

1. `1_website.up.sql`: the tables (promotions, status chips, providers, append-only `website_changes`, catalogue
   versions) and 60 seeded status chips from the landing map (43 pages: 40 Live, `/oversight` Beta by invitation, `/product/shop`
   and `/status` Coming; 17 topics, all Coming). Nothing is made live by it.
2. `2_seed_providers_and_promotion.up.sql`: 31 provider site rows from the owner's rules (this included Intercom,
   whose seeded row migration 6 deletes) and the draft `founding_announcement` bar (no start date, so it cannot go live by accident).
3. `3_managed_sms_subprocessors.up.sql`: Unifonic and Twilio are subprocessors (managed accounts).
4. `4_content.up.sql`: redirects, counting table, page schedules; seeds the 12 redirects of `next.config.mjs`.
5. `5_owner_answers_2026_11_16.up.sql`: Stripe and Cloudflare subprocessors, Resend ours, `resend_byo`, the `/founding`
   exclusion of the bar, 16 add-on page chips Live and nine page and topic chips flipped to Live.
6. `6_drop_intercom.up.sql`: deletes the `intercom` provider row the system seeded (`changed_by IS NULL`;
   Intercom is not an integration, provider or subprocessor). A row an operator edited is kept as they left it
   and never read (every read goes through `PROVIDERS`); safe where the row is absent; `website_changes`
   history is left as it is (ACA-1092).
7. `7_sport_ai_topics_live.up.sql`: the ten `/sports/<sport>#ai-and-analysis` topic chips become Live where
   `changed_by IS NULL` and the status is still Coming.
8. `8_sport_ai_topics_history.up.sql` (ACA-1309): the history migration 7 left out. One `website_changes` row
   per chip still as migration 7 left it (action `owner_decision`, coming to live, the nil user as actor since no
   operator made it, the owner's decision as reason and approval, dated with the chip's `changed_at`), and the
   same reason on the chip where it was empty. Only the ten keys; idempotent; an edited chip is left alone.
10. `10_provider_locations.up.sql`: the processing locations of Resend, WhatsApp and Google Calendar, read from
   each provider's own page (ACA-1088), written only where `changed_by IS NULL` and no location is set. The text,
   source pages and read date are `LOCATION_FROM_SOURCE` (`provider-locations.ts`); its test keeps the two equal.
   (Migration 9, `9_founding_offer_free_months.up.sql`, is the founding offer's, ACA-2135.)
11. `11_drop_chatwoot.up.sql` (ACA-2838): the retired self-hosted chat's seeded provider row is deleted, only
   where `changed_by IS NULL` (an operator's edit stays); idempotent.
12. `12_video_ai_chip_not_live.up.sql` (ACA-1087, WEB-4; CTO decision 26 Nov on the owner's ruling of 25 Nov:
   all AI is on day one, video AI is off): the seeded provider and status wording is confirmed as it stands, the ten
   sport AI chips stay Live, and `/pricing/add-ons/video-analysis` goes back to Coming. One `website_changes` row
   (action `owner_decision`, live to coming, the nil user as actor, the owner's decision as reason and approval)
   and the same reason on the chip; only that key, only while it is as migration 5 left it (Live,
   `changed_by IS NULL`); idempotent.
13. `13_ads_connector_coming.up.sql` (CTO decision, 28 Nov): the Ads connector is off sale until it connects
   something (`launchState: "soon"`), so the code caps its two chips (`/product/marketing#ads`,
   `/pricing/add-ons/ads-connector`) at Coming. Both are set to Coming with one `owner_decision` history row
   each (the nil user as actor, the CTO's decision as reason and approval), whatever `changed_by` says: the
   code ceiling outranks an edit, as `setWebsiteStatus` does. Only those two keys; idempotent.

## Provider processing locations (`provider-locations.ts`, ACA-1088)

CTO decision of 26 Nov 2026 (the owner's "apply all recommendations"; the CTO confirms in place of the owner):
each location comes from the provider's published data-location or sub-processor page plus our own account's
region; where a region can be chosen, the one closest to the UAE is recorded, with a follow-up when our account
is not shown to be on it. `GET /website/operator/providers` returns `locationSource` (pages, read date, region
choice, follow-up) next to the location while the row still says the read text; an operator's own location
claims no source. Read on 27 Nov 2026:

| Provider | Location | Source | Follow-up |
| --- | --- | --- | --- |
| Resend | United States (account data and logs); email sent from Ireland (AWS eu-west-1) | https://resend.com/docs/dashboard/domains/regions | confirm our verified domain's sending region is eu-west-1 (set in the Resend dashboard, not in this repo) |
| WhatsApp (Meta Cloud API) | UAE with Cloud API local storage (AE); contact data and transit in Meta's data centres | https://developers.facebook.com/docs/whatsapp/cloud-api/overview/local-storage, https://developers.facebook.com/docs/whatsapp/cloud-api/reference/registration | register our number with `data_localization_region` AE (WhatsApp is Coming, no number yet) |
| Google Calendar | Google's global data centres (no region choice for Calendar) | https://cloud.google.com/terms/data-processing-addendum/ (section 10.1), https://www.google.com/about/datacenters/locations/ | none |

The same list feeds the sub-processor list (ACA-105, `apps/academorix/docs/src/internal/policies/sub-processors.md`).

## Provider catalogue (`provider-catalogue.ts`, 30 providers, no Intercom)

The list and each provider's PRODUCT status come from the code and are locked; an operator edits only the site
fields in `website_providers` (wording, show on site, subprocessor facts). Groups: payments, messaging,
accounting, support desks, sign-in, automation, AI, infrastructure.

- Live: Stripe, Unifonic, Twilio, Resend (ours), Expo, UAE PASS, Zapier, Webhooks and API, Google Calendar,
  Footbar, Anthropic, Amazon Bedrock, AWS, Cloudflare, Twenty, GlitchTip.
- Coming: WhatsApp, Resend with your own account (`resend_byo`), QuickBooks, Xero, Odoo, Zoho, Zendesk, Freshdesk,
  Tawk.to, Meta, TikTok, Snapchat, Buffer, YouTube. Each is `soon` in the integrations catalogue (`INTEGRATIONS`) or declared
  Coming next to the code that would prove it.
- Intercom: not in the catalogue, no seeded row (migration 6), never named on the site; declined by the owner on
  23 Nov 2026, so it has no processing-location entry either (ACA-2884).
- The self-hosted support chat (retired 29 Nov 2026, ACA-2838): not in the catalogue, its seeded row removed
  (migration 11), never named on the site.
- Subprocessors from the code (`SUBPROCESSOR_FROM_CODE`): Unifonic and Twilio yes (managed accounts), Twenty and GlitchTip
  never (self-hosted). The seeds add Anthropic, Amazon Bedrock, Expo, Resend, AWS, Stripe and Cloudflare. Where
  Stripe and Cloudflare process is not known yet and stays empty; Resend, WhatsApp and Google Calendar carry the
  location read from the provider's own page (migration 10, ACA-1088).

## Status chips (76 seeded: 73 Live, 1 Beta by invitation, 2 Coming since migration 12)

- Pages: all Live except `/oversight`, Beta by invitation (owner decision, stays). `/product/shop` and `/status` were
  seeded Coming and are Live since migration 5.
- Add-ons: the 16 `/pricing/add-ons/<slug>` pages (migration 5) and the topics that stand for an add-on
  (`/white-label#white-label`, `/white-label#own-email-sender`, `/product/marketing#ads`, `/product/setup#guided-onboarding`),
  Live: every add-on is day one, except the Ads connector, off sale until it connects something (CTO, 28 Nov):
  `/pricing/add-ons/ads-connector` and `/product/marketing#ads` say Coming (migration 12) and cannot be set higher.
- Staff topics `#rota`, `#tasks-and-checklists`, `#inventory`: Live (migration 5).
- The ten sport topics `/sports/<sport>#ai-and-analysis`: Live (migration 7; full AI scope is day one).
- Coming today: the two Ads connector chips (migration 12). A chip is Coming when an operator sets it, or when the
  code ceiling says so (`codeCeiling` in `status-rule.ts`: a chip tied by `ADD_ON_CHIPS` to an add-on whose
  `launchState` is `soon` or `after_launch`). Every other add-on is `live` in the price book (ACA-1542; the two SMS
  sender IDs too, at price on request); the Ads connector is `soon` (CTO, 28 Nov). The landing reads the chip over
  the price book, except that the price book's Coming always wins.

## Rules

- Publish is refused (`website_content_blocked`) while a link in the draft reaches nothing (an internal link
  must be a published page, a redirect source or an app route: `APP_ROUTE_PREFIXES`), a required field is empty
  (title, seo title and description, a hero's title) or a price is typed into the words (a currency next to
  digits). "Every language has the same sections" only informs. Nothing to publish = `website_content_state`.
- Redirects: a loop cannot be saved; a repeated `from` is refused; a chain or an unpublished target only warns
  (the check returns `suggestedTo`, the end of the chain).
- Structure: a link that reaches nothing blocks the publish; a page with no product bar, beside pages of its
  menu that have one, only warns.
- Audit: `website_changes` (subjects `page`, `structure`, `redirect`) and the operator trail: the address,
  languages, field names, version numbers and the typed reason. Never words. The Activity feed merges those
  with the content engine's own history; the Ops token's own writes are not repeated from the engine.
  A page publish writes its history row first, then commits to Sanity; a refusal adds `publish_failed`.
- Scheduled publish (cron `website-publish-due-pages`, every minute, `jobs.ts`): runs as the operator who
  scheduled, only while they still hold `website` (else the schedule is dropped: `schedule_dropped`), and is
  recorded in the history and the operator trail like a manual publish (`scheduled_publish`). A blocked page is
  dropped with `schedule_failed`.

## The six publish checks (price catalogue)

1. complete: every plan, add-on, pack, meter, trial and founding offer is present, in whole minor units.
2. governance: the code's own rules (`catalogueProblems`: G2 / G3 / G4, plan prices vs `ACADEMY_PLANS`, add-on seats).
3. charged: plan prices, founding terms and trial equal what billing charges (until billing reads the record).
4. stripe: the Stripe dry run is clean (unique lookup keys, whole positive amounts). A failed dry run blocks.
5. effective_date: the 1st of a month at 00:00 Dubai time, at least 30 days away.
6. second_operator: approved by a different operator than the submitter.

Submit and approve enforce 1-4; schedule enforces all six. Prices change at midnight Dubai time (UTC+4).

## Public endpoints (no sign-in, `Cache-Control: public, max-age=60`, rate limited per visitor)

`GET /website/public/promotions?path=&locale=&currency=`, `GET /website/public/catalogue`,
`GET /website/public/status`, `GET /website/public/providers`, plus the redirects document and the two
counting POSTs described under the content bridge. The PII table (including the content tables) is in `AGENTS.md`.

Promotion prices (ACA-2488): `currency` is AED (default), SAR, USD, QAR, KWD, BHD or OMR (any case; anything
else answers in AED). `text` is the sentence in that currency and `textByCurrency` carries it in all seven, so
the landing draws the visitor's currency from one read. `{list}` in AED, SAR and USD comes from the catalogue in
force; in QAR, KWD, BHD and OMR from the Gulf price book on the version a checkout quotes that currency on
(`billingCatalogueAt`, the stored versions laid over the code's books; QAR follows AED, D11), the rule the
landing's pricing tables use. Never a conversion; the dinars and the rial are written with three decimals
(`formatFixed`). A currency the sentence cannot be written in is absent from `textByCurrency`. The editor's
preview (`GET /website/operator/placeholders?currency=`) takes the same seven.

## Owner steps (the click-by-click version is `apps/academorix/docs/src/internal/runbooks/website-control.md`)

1. Put an operator on the roster with `website` (Ops > Roster; the roster capability list now has it).
2. The seeded promotion `founding_announcement` is a DRAFT with no start date. To show it: an operator with
   `website` edits it (add a start; add Arabic and Russian words), submits it, and a DIFFERENT operator approves.
3. Version 1 of the price catalogue: an operator runs `POST .../catalogue/import`, then submit, a second
   operator approves, schedule. Nothing reads the record until step 4.
4. The flag `billing.catalogue.fromRecord` is ON in staging and production since ACA-1543 (OFF in
   development). It decides for both the public site and billing (tenancy), and changes nothing until step 3
   is done: the import equals the code (parity test `billing-catalogue.test.ts` in the domain package).
5. Provider site fields (Unifonic and Twilio are subprocessors because the code sends through Academorix's managed accounts; the self-hosted support tools are locked to "never"; both are shown locked in Ops): seeds mark Anthropic, Amazon Bedrock, Expo, Resend and AWS as subprocessors. Resend,
   WhatsApp and Google Calendar have the location read from the provider's page (migration 10, ACA-1088; the
   CTO confirmed it, and Ops shows the source and read date next to it). Owner answers of 2026-11-16 (migration 5): Stripe and Cloudflare are
   subprocessors (yes) but where they process is NOT known, so their locations stay empty and they stay in the
   Ops "owner gaps" report until the owner fills them (never guess one). Resend is our own email provider
   (Live, a subprocessor); "connect your own Resend" is the separate `resend_byo` entry (Coming). WhatsApp is
   Coming, Google Calendar is Live. Intercom is out of the stack (owner, 15 and 16 Nov): no provider entry, and
   migration 6 deletes the seeded row. Fill the locations from Ops.
6. Add-ons that say Live (migration 5): every add-on is day one (owner, 2026-11-16), so chips
   `/pricing/add-ons/<slug>` for all sixteen pages (Workforce is the old Operations: `/pricing/add-ons/workforce`)
   are seeded Live (Video analysis went back to Coming in migration 11: video AI is off on day one), as are the topic chips that stand for an add-on (`/white-label#white-label`,
   `/white-label#own-email-sender`, `/product/marketing#ads`, `/product/setup#guided-onboarding`,
   `/product/staff#{rota,tasks-and-checklists,inventory}`), `/product/shop` and `/status` (a real page, no chip
   next to it in the footer); migration 7 adds the ten sport AI topics. The price book now says `launchState: "live"` for every add-on (ACA-1542; the two SMS sender IDs are
   Live at "price on request", D4), so `OWNER_LIVE_OVERRIDES` is gone and no chip has a ceiling; the "not built" ceiling in
   `status-rule.ts` stays for an add-on that ships later. The landing reads them over the price book. The founding bar never shows on the page its link
   leads to (`/founding`): the seed excludes it and `public.ts` drops a bar whose link equals the page.

## Billing reads the stored catalogue (ACA-1543, move 1)

Billing (tenancy) takes plan prices, founding offers and the trial length from the stored catalogue.
`BILLING_READS_RESOLVER` is true. What it means, in one place:

- **How.** `POST /internal/website/billing-catalogue` (`billing-catalogue.ts`) hands tenancy every approved,
  scheduled version while the flag is on (an empty list while it is off). Tenancy (`tenancy/billing-catalogue.ts`)
  caches that list 30 s and lays it over the code with `billingCatalogueFrom` (`@academorix/domain`,
  `billing-catalogue.ts`). The public catalogue's yearly amounts use the same price books.
- **Code stays the seed and fallback.** Flag off, no version in force, a version that does not parse, or the
  website service unanswered (the last list read is kept; none yet = the code): the code's price books, offers
  and trial are charged, as before.
- **Version numbers.** The code's price-book versions keep their numbers. A stored version whose plan prices
  differ from the version before it becomes price-book version `100 + its catalogue version`, starting at its
  exact instant (midnight in Dubai). A version that only changes words, allowances or add-ons adds nothing, so
  pins do not move. A subscription pinned to a derived version while the flag is later turned off cannot be
  quoted (`tenancy_price_book_version_unavailable`): never turn the flag off once a derived version is pinned.
- **What the catalogue prices.** The Gulf (`high`) book's AED, SAR and USD plan prices; QAR follows AED where the
  two have the same digits. KWD, BHD, OMR, EGP and the `low` book's USD are still authored in the code. An
  owner-set yearly price is dropped for a plan whose monthly price moved.
- **Still pinned to the code.** The AED list price (`plan: <p> AED price differs from ACADEMY_PLANS`): the
  console's Enterprise "from" line, the landing's AED figures and Ops' revenue figure still read
  `ACADEMY_PLANS`. Lift that rule when those readers read the catalogue. Add-ons, packs and meters are not
  charged from the record yet (organization seats too); the trial's plan, card rule and allowances stay the code's
  (only `trial.days` may differ, 1 to 90).
- **Founding offers.** Stored offers replace the code's of the same key; a key the stored version lacks stays.
  Cap, deadline, lock length and prices are read from the offer in force. Editing `lockMonths` changes when
  existing holders' lock ends (`offerActive` recomputes it); the price an academy already pays stays on its Stripe price.
- **The trial.** A new academy's trial length is the version in force at sign-up (15 days by default); the length and
  the end are stored with the trial (`tenant_plans.trial_days`, filled at sign-up, backfilled to 15 for trials that
  were running), so a running trial never moves and its reminders (five days before the end and the day before it:
  10 and 14 of 15) are worked out from its own length, not today's.
- **Proof.** `packages/academorix/domain/src/core/billing/__tests__/billing-catalogue.test.ts` (parity: the stored import equals the code
  for every plan, add-on, pack, meter, quote and market) and `tenancy/billing-reads-catalogue.test.ts` (no reader
  call forgets the catalogue).

Existing subscribers keep their price: a subscription pins its quote (book, version, currency) and
`priceQuote` honours the pin while that version exists; a founding academy keeps its offer for `lockMonths`
from the grant (`offerActive`, `offerLockedUntil`); a re-quote (`tenancy/ops.ts`, `country-guard.ts`) moves
a subscription to the target book at its founding price inside the lock. A new catalogue version creates
new Stripe prices (lookup keys carry version and amount); it never edits one.

Stripe sync (not built): `stripeCatalogueObjects(book, version)` builds the objects; `catalogueStripeDryRun`
reports what would be created. The real sync would create them through the billing provider
(`tenancy/billing-provider.ts`, next to `price()`), on approval or at the effective date.

## Content-engine owner steps

7. `SanityOpsToken`: sanity.io/manage -> project `8h1qe8ww` -> API -> Tokens -> Add API token, name `Academorix
   Ops`, permission **Editor**. Put it in Infisical first, then run the repo's sync script (never a direct
   `encore secret set`); local work and tests do not need it. Unset = the Pages, Structure and Redirects
   screens answer "the content engine is not set up".
8. Keep the Sanity webhook of the landing (`/api/revalidate`) on create, update and delete: a publish from Ops
   changes the dataset like a publish from the Studio, so the landing refreshes the same way.
9. The landing edge (apps/academorix/landing) reads `GET /website/public/redirects`, counts uses with `redirect-hit` and says it
   served a fallback with `fallback-report`. The 12 redirects of `apps/academorix/landing/next.config.mjs` that do not use
   patterns are seeded (migration 4); the pattern ones (`case-studies/*`, `webinars/*`, `help/*`, host
   redirects, `/en` prefix) stay in `next.config.mjs`.
10. The dataset must hold the redesign's documents and `productBar` before the structure link check can pass
    (the landing still serves some pages from its snapshot until the seed is imported).
