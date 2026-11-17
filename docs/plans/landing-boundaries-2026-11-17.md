# apps/web (the landing): boundary crossings against the product map (17 Nov 2026)

Read-only scan of `apps/web` (app, components, lib, scripts, styles, `package.json`) against `PRODUCT-BOUNDARIES.md` and
`PRODUCT-RESTRUCTURE-PLAN.md` (`.claude/worktrees/`). The scan moved nothing; the contract step that followed
(commits e2f579301, 4dd4a4656, b4fd51167, f0e8b6861, 8498f4d6b) built the five doors marked **done** below, and the
**Status** notes were added on 17 Nov. Paths are relative to `apps/web/`.

**Map facts used.** apps/web is one of the three shells (console, mobile, website); the landing owns marketing pages, not
product logic. Platform (kernel, design system, sign-in, forms, analytics) is shared by every product. Academorix keeps
the core (people, billing rules, messaging, marketing, reports, the Assistant). Names changing: Video becomes Vision,
Operations becomes Workforce, Front desk becomes Desk (code `academy/front-desk`), Sites is split out of the marketing
service, Shop and Showcase are split, Venue, Care and Competitions are new. Rules: a product is reached only through its
contracts; no product holds another's data; Figentra Pay owns taking money later; Notify, Geo, Tamo are seams.

**Headline.** No code import from `apps/console`, `apps/operator`, `apps/mobile`, `apps/studio` or `apps/sites` exists.
Every reference to them is a comment, a string or a hand-kept mirror. The crossings are packages, service calls, names
and knowledge.

## 1. Imports from `@academorix/*` packages (7 packages)

| # | Package | Where (examples) | Owner per map | Recommendation |
|---|---|---|---|---|
| P1 | `analytics`, `analytics/web` (4+1 imports) | `lib/analytics.tsx:11,23`, `components/land/states/consent.tsx:3` | Platform | Keep: shell concern |
| P2 | `forms`, `forms/schemas` (3) | `lib/forms/handler.ts:32`, `lib/forms/schemas.ts:13`, `lib/forms/persist.ts:19` | Platform (forms are kernel) | Keep |
| P3 | `emails` (2) | `lib/forms/deliver.ts:15`, `lib/forms/acknowledge.ts:9` | Platform (later Notify seam) | Keep; route via the notify seam later **Status: owed to build lane: the notify seam does not exist yet; `lib/forms/deliver.ts` and `acknowledge.ts` are already the only callers of `@academorix/emails`.** |
| P4 | `theming` (1) | `components/land/sections/white-label/try-colour.tsx:3` | Platform (design system) | Keep |
| P5 | `brand/*` (25 files: pictograms, illustrations, sport-patterns, ai-mark) | `components/land/kit/*`, `lib/marketing/sport-cards.ts:28` | Platform (brand) | Keep |
| P6 | `api`, `api/http` (15+6) | `lib/website/client.ts:21-30`, `app/api/help/route.ts:1-2`, `lib/pay/api.ts:1-2` | Platform (generated client) plus the type of each owning service | Keep for `resolveAppEnv` and `resolveApiMode`; types of one product's wire (`PublicCatalogue`, `ShareSnapshot`) are contract types: keep, but import from the contract entry when `packages/<product>/contracts` exists |
| P7 | `domain` (63 imports in about 60 files) | see section 5 | Academorix core, with sport, price and add-on knowledge | Route through a contract (section 5) **Status: done in part (K1, K2, K9, K10 now enter through `lib/marketing/plan-facts.ts` and `residency.ts`); owed to build lane: the rest (sports, money, integrations) stays direct until `@academorix/domain` publishes a contract entry.** |

## 2. References to other apps (0 imports, 4 hand-kept links)

| # | file:line | What crosses | Owner per map | Recommendation |
|---|---|---|---|---|
| A1 | `lib/marketing/content/schema/land/*.ts` (about 25 files, e.g. `home.ts:3`), `scripts/content-boundary.test.mjs:13` | Section types hand-mirrored in `apps/studio/schemaTypes/sections/land/`, and the Studio seed imports the content snapshot | Sites/CMS content is the website shell's own pair (`apps/web` + `apps/studio` are both the website shell) | Keep; one generated source later, not a product move |
| A2 | `lib/marketing/ai-crawlers.ts:7`, `scripts/json-ld.test.mjs:289` | Duplicated crawler list and JSON-LD rules of `apps/sites/lib/seo.ts`, `apps/sites/lib/ld.ts` | Sites (product) owns the academy-site copy; landing owns its own | Move later with the Sites split: one shared Platform helper |
| A3 | `lib/marketing/desktop-release.ts:5`, `lib/marketing/site.ts:94-97`, `components/land/sections/apps/release.ts:28` | Reads `release.json` that `apps/console/scripts/desktop-publish.mjs` writes; names `tauri.conf.json` | Desk (desktop app, plan section 2) | Route through a contract: the release manifest is the contract; keep it a pure fetch **Status: done (8498f4d6b): `lib/marketing/desktop-release.ts` is the only reader of `release.json`; the download page used to fetch it a second time.** |
| A4 | `app/.well-known/assetlinks.json/route.ts:3`, `app/.well-known/apple-app-site-association/route.ts:3,25`, `lib/marketing/seo.ts:113` (ASC id from `apps/mobile/eas.json`), `components/join/join-route.tsx:3,45`, `components/auth/magic-link-route.tsx:5`, `components/share/share-route.tsx:14` | Bundle ids, magic-link and join paths of `apps/mobile` copied into the shell | Mobile shell | Keep: universal links must live on the web host. Route through one shared constants file when `apps/mobile` exports it |

## 3. Calls to services and endpoints (11)

| # | file:line | Call | Owner per map | Recommendation |
|---|---|---|---|---|
| S1 | `lib/website/client.ts:74,108,140-165` | `GET /website/public/{catalogue,status,providers,promotions}`, `POST .../fallback-report` (`services/platform/website`) | Academorix core (Ops website control, prices catalogue) | Keep: already a public read contract with a code fallback |
| S2 | `lib/pay/api.ts:51`, `app/api/pay/[token]` | `GET/POST /commerce/pay-links/:token[/intent]` (`services/money/commerce`) | Pay seam (family billing stays Academorix) | Route through the payments seam contract; fine for now **Status: owed to build lane: the payments seam client does not exist; `lib/pay/api.ts` is already the only caller of the pay-link endpoints.** |
| S3 | `components/pay/pay-form.tsx:158` | Loads `js.stripe.com`, Stripe Payment Element on the academy's connected account | Pay seam: "no processor call outside `PaymentProvider`" | Move later: the boundary check will list it; the Figentra Pay switch replaces it with the seam's client |
| S4 | `lib/recognition/client.ts:6-7,166`, `lib/recognition/server.ts:1-2`, `app/[locale]/{check,c}` | `GET /recognition/public/check`, `/certificate/:token` (`services/recognition`) | Workforce (recognition becomes Workforce; credentials) | Route through its contract: the file already says so (TODO at `client.ts:9`); move the client to `packages/workforce` with the page content staying here **Status: owed to Workforce lane: the client moves to `packages/workforce` with the restructure; the generated client has no recognition functions yet (TODO at `client.ts:9`).** |
| S5 | `lib/forms/persist.ts:34,111` | `POST /public/marketing/website-leads` (`services/comms/marketing`, `LeadKind` demo, dpa, beta) | Academorix marketing (leads); Sites is being split out of this service | Keep; re-check the path after the Sites split |
| S6 | `lib/share/resolve.ts:2,30`, `components/share/share-route.tsx` | `GET /public/shares/:token` | Academorix core (share links; the athlete card belongs to Showcase) | Keep as a public read; name its owner once Showcase is split |
| S7 | `app/api/help/route.ts:35,58` | `POST /assistant/public/help` (flag `ai.publicHelp`) | Academorix Assistant (AI engine later Tamo seam) | Keep: shell proxy, no logic |
| S8 | `lib/forms/deliver.ts:71,123` | `https://api.resend.com/emails` direct from the landing | Platform notifications (later Notify) | Route through a notify seam; today a vendor call outside any contract **Status: owed to build lane: the notify seam does not exist; `lib/forms/deliver.ts` is the only Resend caller.** |
| S9 | `lib/sanity/{client,queries}.ts` | Sanity content dataset | Website shell (CMS) | Keep |
| S10 | `components/land/sections/oversight/briefing-form.tsx:88` | Posts `/api/forms/oversight`; **no such route exists** in `app/api/forms/` | Oversight (own product, its briefing leads) | Route through a contract: it needs a lead kind in the owning service; owed to the Oversight lane **Status: owed to Oversight lane: the leads endpoint and lead kind do not exist.** |
| S11 | `app/api/geo/route.ts:11` | Reads `cf-ipcountry` for display currency only | Shell (edge). Not Figentra Geo | Keep |

## 4. Names the map is changing

| # | file:line | Present name | Map name | Recommendation |
|---|---|---|---|---|
| N1 | `lib/marketing/product-bar.ts:172,353,506,555,2471` (Front desk); `:184,518,577,724` (Staff and workforce); `:978` `/product/websites`; `:1377` topic "Vision" | Front desk, Staff, Websites | Desk, Workforce, Sites | Move later with the restructure: rename the label, keep the URL (`/product/front-desk`, `/product/staff`) with a redirect when the owner confirms the address |
| N2 | `components/land/kit/family.tsx:5,32-43` (`FAMILY_PRODUCTS`, 10 names), `lib/marketing/content/docs/site.ts:527-538`, `content/{ar,ru}/land/shell.ts:256-267` | "Video by Academorix", ten products | Vision; fifteen products (adds Venue, Care, Competitions, Workforce, Identity; Pay, Studio, Sites, Shop, Showcase, Community, Desk, Oversight, Planner stay) | Move later: needs the design lane's glyphs (`hero-*` lockups, done) and the owner's word on which products the site shows |
| N3 | `lib/marketing/content/addon-status-overlay.ts:20-37`, `docs/land/pricing.ts:1014`, `docs/land/addons-prices.ts:70-71` | `operations` card id, page `workforce`; `video-analysis` slug (`docs/land/addons.ts:515`) | Workforce; Vision | Move later with the price book id rename (build lane): until then keep the CARD_SLUG bridge |
| N4 | `lib/marketing/product-bar.ts:912` (`/product/messaging`), `docs/land/integrations.ts:94` "Messaging" | Messaging | Messaging stays Academorix core (Notify is only a seam) | Keep |
| N5 | `app/[locale]/oversight`, `components/land/sections/oversight/*`, `content/docs/land/oversight.ts:14` | Oversight (marketing page, "Beta, by invitation") | Oversight, own product and app | Keep: the landing hosts the page; content belongs to Oversight's brief |
| N6 | `lib/marketing/product-bar.ts` (no Venue, Care, Competitions, Identity page); Planner only in `family.tsx:5` | Absent | New products | Move later: pages are design-lane work; no code now |

Also `docs/land/addons-pages-studio.ts:2-3`, `schema/land/addons-studio.ts:2,5` still say "Operations" in comments.
Counts of the old words in code and content (not live shots): Video 38 files, Front desk 34, Studio 63, Oversight 34, Shop 31, Showcase 19.

## 5. Product knowledge the landing owns

| # | file:line | What it holds | Owner per map | Recommendation |
|---|---|---|---|---|
| K1 | `lib/marketing/prices/book.ts:22-33,179` | Price book fallback (`ACADEMY_PLAN_IDS`, `ADD_ONS`, `METERS`, `PACKS`, `VIDEO_PACKS`, founding), overlaid by the public catalogue | Academorix core (billing rules); Pay for charge only | Route through a contract: the catalogue endpoint (S1) is the contract; the code table stays only as the fallback **Status: done (f0e8b6861): `lib/marketing/prices/book.ts`, the example month and the social cards read the price book through `lib/marketing/plan-facts.ts`.** |
| K2 | `components/land/sections/pricing/{comparison,plan-cards,estimator}.tsx`, `home/{pricing,plan-price}.tsx`, `founding/offer.ts:22`, `roles/facts.ts:5` | Plan ids, allowances, trial days, estimator maths | Academorix core | Route through the catalogue contract; keep `money` helpers **Status: done (4dd4a4656): plan cards, comparison, home pricing, founding offer and role facts read plan facts through `lib/marketing/plan-facts.ts`; the estimator and `money` stay direct.** |
| K3 | `lib/marketing/content/addon-status-overlay.ts:20` and `lib/website/status.ts` | Add-on status chips (Live, Beta, Coming) per slug, overlay of the backend status | Academorix core (Ops status); each add-on page belongs to its product | Keep: overlay already reads from `/website/public/status` |
| K4 | `lib/marketing/sport-terms.ts:18,23-263` | Arabic and Russian sport terminology; file says it belongs in `@academorix/domain` | Academorix core (sport registry) | Move later: into the domain's per-locale `terminology`, then delete here |
| K5 | `lib/marketing/sport-cards.ts:26`, `components/land/kit/player-card.tsx:29` | `CARD_CONFIGS`, tiers, `overallRating`, `formatSwimTime` (the player card) | Showcase (card), until Registry/Identity exists Academorix | Move later with the Showcase split; the card maths should come from a Showcase package |
| K6 | `components/land/sections/sports/sections.tsx:9`, `lib/marketing/content/sport-counts.ts:8`, `content/docs/{sports,pages}.ts` | `REGISTRY_SPORTS`, sport facts, counted numbers | Academorix core | Keep: counted, not typed; revisit if the registry becomes a contract |
| K7 | `lib/marketing/live-shots/**` (602 generated files in 22 areas), `styles/land/live-shots.css`, `scripts/land-live.mjs`, `scripts/land-shot.mjs:46` | Console, phone and product screens captured as markup from design-canvas boards (canvas not in repo) | Each shot belongs to the product whose screen it shows (Vision, Desk, Workforce, Shop, Studio ...), drawn by the design lane | Route through a contract: key shots by product (`addons/video-*` becomes `vision/*`) when the artifacts are rebuilt; never hand-edit **Status: owed to design lane: shots are generated from canvas boards (not on this box); product keys change when the artifacts are rebuilt.** |
| K8 | `components/land/sections/integrations/catalogue.ts:22,256` | `INTEGRATIONS` provider catalogue (Twilio, Resend ...) | Academorix core, provider status from S1 | Keep; the connector names stay vendor names |
| K9 | `components/land/sections/ai/tokens.ts:12`, `home/pricing.tsx:8` | AI credits per month, video analyses and minutes per unit | Vision (video meters), Assistant | Route through the catalogue contract (K1) **Status: done (b4fd51167): `components/land/sections/ai/tokens.ts` reads allowances through `lib/marketing/plan-facts.ts`.** |
| K10 | `components/land/sections/trust/{places,heroes,pages}.tsx`, `orgs/security.tsx:8` | `dataRegion`, `defaultDataRegion`: residency claims | Platform (kernel region config) | Route through the domain contract; legal wording stays content **Status: done (e2f579301): the trust pages and the security page read the region table through `lib/marketing/residency.ts`.** |
| K11 | `components/join/join-route.tsx:22` | `normalizeReferralCode` | Academorix core (growth) | Keep |
| K12 | `lib/marketing/product-bar.ts` (3671 lines, hand-maintained, header says GENERATED then edited) | The whole product map of the site: groups, topics, Help links, `board:` ids of the design canvas | Website shell, but it encodes product membership | Move later: regenerate from the Hub's product capsule data when products are final; until then keep |

## 6. Counts

| Kind | Crossings | Of which keep | Route through a contract | Move later |
|---|---|---|---|---|
| Packages (section 1) | 7 | 5 | 2 (P3, P7) | 0 |
| Other apps (section 2) | 4 (0 code imports) | 2 | 1 | 1 |
| Services and endpoints (section 3) | 11 | 6 | 4 | 1 |
| Names (section 4) | 6 | 2 | 0 | 4 |
| Knowledge in the landing (section 5) | 12 | 4 | 5 | 3 |
| **Total** | **40** | 19 | 12 | 9 |

**Status of the 12 "route through a contract" crossings (17 Nov).** 5 done: A3, K1, K2, K9, K10. 7 not done: P7 is
done in part (K1, K2, K9 and K10 are its done part; sports, money and integrations stay direct until
`@academorix/domain` publishes a contract entry) and 6 are untouched: P3, S2, S4, S8, S10, K7. By owner lane, the 7
are owed to: the build lane 4 (P3 and S8 need the notify seam, S2 the payments seam, P7 the domain contract entry),
the Workforce lane 1 (S4, the recognition client moves with the restructure), the Oversight lane 1 (S10, the leads
endpoint and lead kind), the design lane 1 (K7, canvas product keys).

Owed from the "move later" rows: N3 (price book id rename, build lane), N2 and N6 (design lane and owner: which
products the site shows). Nothing here blocks the landing work in hand.
