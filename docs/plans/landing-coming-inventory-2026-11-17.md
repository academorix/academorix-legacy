# Landing: remaining "Coming" labels, inventory of 17 Nov 2026

Written by the landing lane while `review/coming-decisions.json` (the design lane list: 273 remove, 37 keep, 17 ask, 2 drop) was not available on the build box. Each row was decided by the owner rules (everything ships on day one; Oversight stays "Beta, by invitation"; a label the owner has not answered stays). REMOVE rows were applied in commit `49f72d441`; KEEP and ASK rows are untouched. When the design lane list arrives, compare it with this file first.

# Coming inventory, apps/web, English (17 Nov 2026)

Scope: apps/web/lib/marketing/content/docs/** (except docs/land/integrations.ts), content/{index,navigation,addon-status-overlay,schema}*, components/land/**, lib/marketing/*.ts. Excludes public/i18n and the ar/ru integration files. `review/coming-decisions.json` is not on the box: decisions follow the brief rules; unsure = ASK (left as is).
Line format: `DECISION | file:line | what`. Paths are under apps/web/. Lines are as of the commit that carries this work.

## REMOVE (applied)
REMOVE | lib/marketing/product-bar.ts (10 sport pages, "AI and analysis" topic) | `coming: true` removed on all ten (AI is day one; sport page sections already had no label)
REMOVE | lib/marketing/content/docs/land/modules.ts:708 | "...are on the way." -> "...are included." (ar, ru updated)
REMOVE | lib/marketing/content/docs/land/modules.ts:713 | alt "...all marked coming" -> dropped (ar, ru updated)
REMOVE | lib/marketing/content/docs/land/modules.ts:1441 | staff seo description: "...inventory follow after launch" -> Workforce add-on and Inventory on every plan (ar, ru updated)
REMOVE | lib/marketing/content/docs/land/modules.ts:1451 | staff hero body, same reword (ar, ru updated)
REMOVE | lib/marketing/content/docs/land/orgs.ts:421 | caption "the reveal screen is coming" -> "a reveal needs a reason and is logged too" (ar, ru updated)
REMOVE | lib/marketing/content/docs/land/trust.ts:860 | "Identity checks for adults are coming as an add-on" -> "are an add-on" (price token kept; ar, ru updated)
REMOVE | lib/marketing/content/docs/land/trust.ts:861 | "UAE background checks follow as an add-on" -> "are an add-on" (ar, ru updated)
REMOVE | lib/marketing/content/docs/land/trust.ts:870 | caption "Identity and background checks are Coming." -> "are an add-on." (ar, ru updated)
REMOVE | components/land/sections/addons/{email-sender,whatsapp-number,shop,showcase-studio,live-streaming,ads-connector,store-app}/index.tsx + addons/README.md | stale header comments said "Coming add-on / Tell me when it is ready" (comments only, now say Live on day one)

## KEEP
KEEP | lib/marketing/content/docs/land/oversight.ts (Beta chips, "Beta, by invitation") | owner rule
KEEP | lib/marketing/content/docs/land/orgs.ts:~460 SSO `status: "beta"` | Beta chip
KEEP | lib/marketing/content/docs/land/trust.ts:317,334,1101,1147,1226,1237 (+1082 map label, 321/326/335 "opens after sign-off", 1226-1242 ZATCA/EU points) | Saudi Arabia and EU data regions: infrastructure not built yet, registry status "coming", target December 2026 (a dated technical fact, not a product label)
KEEP | lib/marketing/content/docs/land/platform.ts:~1190 "Saudi and EU regions to come" | same
KEEP | lib/marketing/content/docs/land/tours-run.ts:383 | "E-invoices for Saudi Arabia (ZATCA)" chip: follows the Saudi region (trust page says "ZATCA e-invoices follow with it")
KEEP | lib/marketing/content/docs/land/company.ts:24,619,654 | Brand guide PDF does not exist yet: a missing file, not a product
KEEP | lib/marketing/content/docs/pages.ts:577,616 and docs/land/apps.ts:101,185 | desktop installer "Coming soon / is coming soon": shown only while no installer manifest exists (runtime fallback in lib/marketing/desktop-release.ts). Same mechanism as the Google Play ASK; revisit with it
KEEP | lib/marketing/content/docs/site.ts:304,318 | `noOverage` / `upgradeInstead` "coming soon": branch only when a plan has no overage price; every plan has one, so unreachable (could be reworded later)
KEEP | lib/marketing/content/docs/site.ts:491 | `land.status.coming` is the word used by every remaining Coming chip (ASK items below); remove with the last one
KEEP | lib/marketing/content/docs/site.ts:466,471 | webinar "Upcoming", "Ask us to tell you when it's scheduled": a date not set, not a product
KEEP | lib/marketing/content/docs/land/ai.ts:186 | `statusWords.coming`: the word for a chip no step carries (ai.ts says no Coming chip)
KEEP | lib/marketing/content/docs/land/modules.ts:1085 | "Coming tomorrow": a trial session date
KEEP | lib/marketing/content/docs/land/addons-pages-b.ts:216,224 | "Not yet" step of the store build timeline (example academy status)
KEEP | lib/marketing/content/docs/land/addons-pages-b.ts:414, addons.ts:526 | "you are told when it is ready" (video analysis result): a job finishing
KEEP | lib/marketing/content/docs/land/roles.ts:2621 | "Do you hold any certifications? Not yet.": a true statement
KEEP | lib/marketing/content/docs/land/trust.ts:974-977 + safety.ts:200 + trust.ts:584 | certification roadmap (certificates not held)
KEEP | lib/marketing/content/docs/land/tours-grow.ts:2244 | "no courier in the first version": scope fact
KEEP | lib/marketing/content/docs/pages.ts:353, docs/sports.ts:576,607,656 | "Planned card" / roadmap sports from the registry (none today)
KEEP | lib/marketing/content/docs/legal.ts:197 | terms: generic "beta, preview or coming soon" disclaimer
KEEP | lib/marketing/content/docs/land/orgs.ts:194-195, modules.ts:213,219,1494, tours-run.ts:482,486,791,1310,1497, sports.ts:1444,1447,1863, roles.ts:2621 | plain-language "not yet marked / not yet due / not yet read / passed or not yet": not a status
KEEP | "coming" in the ordinary sense: pages.ts:65, sports.ts:56,352,362,1443, modules.ts:289, roles.ts:700,740,771,984,1349,1521,3131, tours-grow.ts:554, safety.ts:504, addons-pages-d.ts:315, addons-pages-b.ts:558 ("start coming from your name"), "on the way" in the sense of transit: orgs.ts:460, addons.ts:246, addons-pages-brand.ts:345, trust.ts:778, tours-run.ts:319, tours-grow.ts:1729 | not status words
KEEP | "soon" as a time word: addons-pages-d.ts:589,674 ("Expiring soon"), addons-pages-brand.ts:321, white-label.ts:414 ("as soon as"), components demo/booking-client, day-scene | not status words
KEEP | schema/**, components/land/** (kit/base.tsx, product-bar*.tsx, sections/*), lib/website/status.ts, lib/marketing/product-bar.ts types | mechanism only: every label is read from content or the site settings; no component types the word "Coming" (checked). Only the comment-level text above was stale.

## ASK (left exactly as is)
ASK | lib/marketing/content/docs/land/platform.ts:364 | Accounting apps chip "Coming" (QuickBooks, Xero, Odoo)
ASK | lib/marketing/content/docs/land/platform.ts:667-672,~680-695 | "Coming next / What follows launch" checklist (accounting apps, TikTok in Ads, support desks, Saudi and EU regions, Branded store app on own accounts, ZATCA, Android listing); lede says "carries a Coming chip until it ships". Whole section waits on the provider/Google Play/Branded store app answers
ASK | lib/marketing/content/docs/land/tours-grow.ts:288,360 | WordPress plugin and Shopify app (Widgets)
ASK | lib/marketing/content/docs/land/tours-grow.ts:459-460 | marketing hero "Coming" row: TikTok (Ads row)
ASK | lib/marketing/content/docs/land/tours-grow.ts:1413-1415 | QuickBooks, Xero, Odoo tiles
ASK | lib/marketing/content/docs/land/tours-grow.ts:1434 | TikTok tile (Ads and social)
ASK | lib/marketing/content/docs/land/tours-grow.ts:1453-1455 | Zendesk, Freshdesk, Tawk.to tiles
ASK | lib/marketing/content/docs/land/tours-run.ts:594,595,600,653 | accounting apps "are on the way", chip, alt, checklist item
ASK | lib/marketing/content/docs/land/tours-run.ts:862,891 | "Items marked Coming follow the first release" + Media day portraits chip
ASK | lib/marketing/content/docs/land/tours-run.ts:974,1118,1192,1200 | Android on Google Play (chip, "follows the first release", "is coming")
ASK | lib/marketing/content/docs/land/home.ts:1007 | "The store listings open with the first release" (Google Play)
ASK | lib/marketing/content/docs/land/roles.ts:2245 | Media day portraits chip
ASK | lib/marketing/content/docs/land/roles.ts:2370,2431,2432,2439,2444,2601 | School invoices with a purchase order number ("Coming", "soon the school", "on the way", "is coming")
ASK | lib/marketing/content/docs/land/roles.ts:2585 | Accounting apps chip (schools page)
ASK | lib/marketing/content/docs/land/oversight.ts:12,452,458,466 | Oversight pilot, national stage, pricing "Coming"
ASK | lib/marketing/content/docs/land/trust.ts:1020 | "A full, subscribable list is coming" (providers lede): not in the owner's answered list and the feature is not confirmed
ASK | lib/marketing/content/docs/land/integrations.ts + ar/ru integrations + components/land/sections/integrations/catalogue.ts (WhatsApp, own Resend, support desks, Intercom note) | excluded from this task (another agent / decided later)

## Status wiring check (data, no tests run)
- `OWNER_LIVE_SLUGS = ADDON_SLUGS`: all 16 add-ons (incl. Own email sender, Workforce, Shop, Showcase studio) resolve to `shipped`; `statusOf` order is record, owner list, price book, content.
- A read-only node scan of the built docs (`DOCS` + `PRICING_PAGES`) found no `status: "coming"`, no `notify`, no `comingNote` on any add-on page, related card or pricing card. Pricing table rows call `row()` without a status.
- `scripts/addon-status.test.mjs` data agrees (all 16 Live, "Book a demo", no wait words). Product bar default action is "Book a demo"; no topic or sibling carries `coming` now (the 10 sport AI topics were the last).
- Shop, Showcase, Academorix ID, Status page: no Coming in docs, navigation or product bar.
- OWED (services lane, outside apps/web): `lib/website/status.ts` lets the Ops record override the document, and `services/platform/website/migrations/1_website.up.sql` still seeds the ten `/sports/<sport>#ai-and-analysis` topic chips as `coming` (migration 5 flipped Shop, status, white label, own email sender, ads, onboarding, staff topics but not these). Until a migration (like 5) sets them `live`, the sport product bars will still show Coming on "AI and analysis" at run time.
