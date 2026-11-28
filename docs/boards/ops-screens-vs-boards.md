# Ops screens compared with their boards

- Issue: ACA-1060 (backlog row R1-14, "Compare the existing Ops screens with their boards").
- Date: 2026-11-28. Checker lane, no owner input (CTO decision of 26 Nov).
- Boards: the console design site of 18 Nov (`/work/hub-inputs/design-site-sites-2026-11-18.tar.gz`,
  `sites/design/console/b/<Board>.html`, each board's drawing in the iframe `srcdoc`). Board names follow
  `docs/plans/console-revamp-map-2026-11-16.md` section 5 ("Ops").
- Code: `apps/operator/src` on the batch-22b head (`70e4baf4b5`). The first pass read batch-22
  (`1147b89fec`); the Ops changes in between (Ops > Tours, the lock screen and ⌘L, the second-factor
  dialog, typography roles) were read again and are reflected below.
- How it was compared: the text, regions, controls and accessible labels drawn on each board against the
  screens' JSX, message keys (English catalogue), hooks and the Ops navigation model (`lib/nav.ts`). No
  browser was run (box rule). The visual pass the revamp map asks for (English and Arabic, light and dark,
  1440 wide and phone width) is still owed per screen and is not claimed here.
- Words: **Matches** (drawn and built alike), **Differs** (built, but not as drawn), **Missing** (drawn,
  not built), **Extra** (built, not drawn; keep unless a board says otherwise).

## Summary

| Board | Screens today | Verdict | Biggest gaps |
| --- | --- | --- | --- |
| `OpsHome` (+ `LightOpsHome`) | `/` dashboard, `/health` | Differs | No Assistant brief, no sign-ins figure, no requests/errors chart, no per-service table with 30-day uptime, no recent releases |
| `OpsAcademies` | `/tenants` | Differs | No figure tiles, saved views, monthly, last active and owner columns, export or "Invite an academy" action; no pages |
| `OpsAcademy` | `/tenants/:id` | Differs | One long page instead of six tabs; no Assistant brief with usage figures, payments table with invoices, region card with move, or "Change plan" / "Start support session" in the header |
| `OpsSettings` | `/flags`, `/settings`, `/operators` | Differs | Three pages instead of one with sections; no per-environment switch matrix, AI section ("Stop all AI now"), or second step / last sign-in on operators |
| `OpsLeads` | `/leads`, `/invites`, `/sales-path` | Differs | Leads are signed-up academies, not sales leads; no New / Contacted / Demo booked / Invited / Signed up board, no "Add a lead", no lead drawer that sends the invitation |
| `OpsReleases` | `/releases`, `/announcements`, `/tours` | Differs | No release history with statuses, no scheduled maintenance notice by region; "What's new" is edited under Tours with a role audience only, no plan or region audience, publish time or seen-by counts |
| `OpsSupport` | `/support` | Missing (mostly) | Screen lists support grants only; no sessions table, "Start a session" drawer, "What the academy sees" preview or log export |
| `OpsRegions` | none (country review is a dialog in Subscriptions) | Missing | No Regions page, no region cards, no moves between regions, no Regions item in the navigation |

The shell parts every board shares are compared once, below, before the boards.

## The shared shell (every board)

| Board element | Code today | Verdict |
| --- | --- | --- |
| Rail head "Academorix Ops · Staff only · production" | `ops.app.title`; no environment line | Differs: the environment is not in the rail |
| Search "Find an academy", ⌘K | Search lives on the dashboard only (`ops.dash.openAcademy`) | Missing in the rail and as a shortcut |
| Rail order: Health, Academies, Regions, Leads and invitations, Billing and prices, Website, Releases, Support, Requirement reviews, Platform settings | `NAV_SECTIONS`: Overview, Academies (Academies, Leads, Sales path, Requirements, Invites), Revenue, Website, Platform (Flags, Platform settings, Starter policies, Releases, Tours, Announcements, History, Health, Jobs), AI, Support (Tickets, Support, Verification), Admin (Operators) | Differs: the rail is grouped by area with many more items; no Regions; "Leads and invitations" is two items; the board's single "Platform settings" is three |
| Counts on rail items (Leads 4, Support 2, Requirement reviews 6, Website 3) | Only Website > Approvals has a badge (`badge: "approvals"`) | Missing for Leads, Support, Requirement reviews |
| Operator chip "Lina Haddad · Operator · passkey", "Everything here is recorded" | `ops.shell.operator` and capabilities list | Differs: no second-step kind, no "recorded" line |
| Top bar Back / Forward buttons and "You are here" | Breadcrumbs only | Missing back and forward |
| Top bar status "All systems normal" | none | Missing (health is a page, not a top bar chip) |
| Top bar Help | none | Missing |
| Page header "About this page" button | none | Missing |
| Theme and language controls | `ThemeSegment`, `LanguageMenu` in the top bar | Extra (not drawn on these boards; keep) |
| Lock | Rail "Lock" button, ⌘L / Ctrl+L, idle lock and the Ops lock screen (`screens/lock.tsx`) | Extra (not drawn on these boards; keep, ui.md "Lock screen") |

## OpsHome: platform health

| Board element | Code today | Verdict |
| --- | --- | --- |
| Title "Platform health", date · environment · "checked 1 min ago" | Dashboard title "Dashboard", "Signed in as"; health block shows environment and checked time | Differs: wording and placement |
| Period switch 1 hour / 24 hours / 7 days | none (7-day history only, `HealthHistory`) | Missing |
| Assistant brief with three suggested actions, "Nothing is sent or changed until you approve" | none on the dashboard (`/ai/assistant` is a separate page) | Missing |
| Tiles: Academies live, Sign-ins today, Failed payments, Open support sessions | Tiles: Academies, Live, Setting up, Trial, Leads, Paying / MRR, Open invites | Differs: no sign-ins, failed payments or open support sessions tiles; server has no sign-in count read |
| "Needs an operator" list (approval, failed job with retry, past due with open) | "Needs attention" list (`Attention`) with severities | Matches in purpose; differs in actions: no Remind / Retry buttons on rows |
| Requests and errors chart, 24 hours, error rate | none | Missing; no request / error series read |
| Services table: API, Database, File storage, Email, Text messages, Payments, AI provider; status, last incident, 30-day uptime | Health block with failures by channel and job; AI providers on `/health` | Differs: no per-service rows, no last incident, no uptime (uptime lives in Better Stack) |
| Recent releases (version, name, where, Live / Testing / In review) | Releases is its own page | Missing on home |
| Extra built, not drawn | Growth chart, academies by lifecycle and billing, usage per academy, recent operator activity, open-an-academy search | Extra (keep) |

## OpsAcademies: academies

| Board element | Code today | Verdict |
| --- | --- | --- |
| Subtitle "12 academies · 1 region live · 2,140 athletes" | Static intro text (`ops.page.tenants`) | Differs: no counts |
| Actions Export, Invite an academy | none on this page (invites are `/invites`) | Missing |
| Figure tiles that filter: Live, On trial, Past due, Founding offer (7 of 10) | none | Missing |
| Saved views (All, On trial, Past due, Founding offer, New view) | Filter pickers: Lifecycle, Billing, Plan, Region | Differs: filters exist, views do not |
| Region filter chip "Region: UAE" | Region picker | Matches |
| Layout, sort and group, columns controls | `ListScreen` sort by column; no layout or column picker | Differs |
| Columns: Academy + host, Region, Plan (+ Founding), Status, Athletes, Monthly, Last active, Owner (photo), Actions | Academy, Address, Lifecycle, Billing, Plan, Trial ends, Athletes / limit, Actions | Differs: no Monthly, Last active, Owner; region shown only in the details drawer |
| Row actions menu | Details drawer, Suspend / Reinstate with reason | Matches in kind |
| Pages "1 to 7 of 12", 7 per page | Whole list in one table | Missing |

## OpsAcademy: one academy, subscription and payments

| Board element | Code today | Verdict |
| --- | --- | --- |
| Header: name, host, region, status, plan chips; More; Change plan; Start support session | Page header with lifecycle chip and a More menu (Mark live, Suspend, Workbench, Erasure) | Differs: no Change plan or Start support session button; region and plan not in the header |
| Tabs: Overview, Subscription, Payments, Members (23), Switches, Activity | One page of sections: Overview, Plan and subscription, Academorix Pay, Owners, Admins and finance, Support access, Modules, Feature flags, Timeline | Differs: the content is mostly there, laid out as one scroll |
| Assistant brief from the academy's figures with three actions | "Summarise health" AI action (`useOperatorAcademyAiHealth`) | Differs: on demand, no suggested actions |
| Tiles: Athletes of limit, Staff logins, AI credits used, Text messages used | "Usage against the plan" facts | Differs: no AI credit or text message figures |
| Subscription card: waiting price change, plan and price, renews, price held until, paid by card | Plan, billing, interval, renews; founding offer section | Differs: no pending approval note, held price or card |
| Recent payments table with invoice numbers | Balance and payouts read from Stripe (payouts, not the academy's own invoices) | Differs: subscription invoices not shown |
| Region card: "Moving is a migration… two-person approval", Open the region | Data region as a fact | Missing (needs `OpsRegions`) |
| Activity list | Timeline with internal notes | Matches |

## OpsSettings: platform settings

| Board element | Code today | Verdict |
| --- | --- | --- |
| One page with sections Feature switches, AI, Messaging, Payments, Security, Operators | `/flags` (feature flags, plan limits, AI features), `/settings` (every platform setting, grouped, searchable), `/operators` (roster) | Differs: split over three pages |
| "Changes to Production, prices and fees need a second approver" note; "1 change waiting for approval by Qossai" | Reason required on every change; no second approver on flags or settings | Missing: two-person approval for flags and settings (Ops has it for Website changes and website words only) |
| Feature switches as a matrix: Development, Staging, Production, academy overrides count | One value per flag for the current environment; overrides on the academy page | Differs: environments are not side by side; no overrides count |
| AI: provider check now, notice version and acceptance (9 of 12), default credits by plan, "Stop all AI now" | AI features switch off one feature at a time (`/flags`); provider health on `/health` | Differs: no stop-all, no notice acceptance count |
| Operators: invite, second step (Passkey / App code), last sign-in, invited and not signed in | Roster with capabilities, added date, invite dialog | Differs: no second step kind or last sign-in column |
| Search settings | `/settings` search | Matches |

## OpsLeads: sales board with the send invitation drawer

| Board element | Code today | Verdict |
| --- | --- | --- |
| Meaning of a lead: a demo request or sales contact before an academy exists | A signed-up academy that does not pay yet (`useOperatorLeads`); demo requests go to the team inbox (`ops.leads.note`) | Differs in meaning; the board needs a sales lead model (map row `OpsPipeline`: "a sales board beyond operatorLeads: to check") |
| Subtitle "10 open leads · founding offer: 7 of 10 used"; Add a lead | Title and note; founding places on `/invites` | Missing: Add a lead; founding count not here |
| Views: Open leads, Demo requests, Demo booked, Invited | List / Board switch | Differs |
| Board columns New, Contacted, Demo booked, Invited, Signed up; cards with contact, size, source, country, age | Board columns setup, exploring, activated, lapsed (server-computed stage); cards with academy, athletes, trial end | Differs: other stages, no contact, source or age |
| Lead drawer: contact, email, size, country, source, demo time; Send invitation with plan, founding offer and expiry; recent invitations | Invite form on `/invites` (founder email, note, expiry, language, founding offer) and invite list with statuses | Differs: the invite flow exists but is not opened from a lead |

## OpsReleases: releases and announcements

| Board element | Code today | Verdict |
| --- | --- | --- |
| Subtitle "What is running where, and what academies are told about it" | `ops.page.releases` note on minimum and force-update versions | Differs |
| Action "Change the minimum app version" | Per-platform release policy with Change and "Set minimum to live version" | Matches in kind |
| Releases table: version, name, date, where (Staging, Production, Mobile build, Branded app), status (Testing, Live, Replaced, In store review, Refused by Apple, Rolled back) | Live versions per store / web / console and EAS Update channels | Differs: no release history or statuses |
| Schedule a maintenance notice: start, length, region, preview strip, "seen from 24 hours before" | `/announcements`: banner or maintenance mode now, optional end time | Differs: no scheduled start, length, region or advance strip |
| "What's new" announcement: title, rich body with @ mentions, audience (all, a plan, a region), publish time, console preview, save draft, schedule | Ops > Tours (`/tours`, `/tours/:id`): What's new is a tour kind with slides (one picture, words in English and Arabic), on / off, order and an audience by role, saved with a reason; slide preview beside the editor | Differs: slides instead of a rich body; no plan or region audience, publish time, draft or schedule |
| Past announcements with "Seen by 184 of 231 staff" | none | Missing |

## OpsSupport: support sessions with the start a session drawer

| Board element | Code today | Verdict |
| --- | --- | --- |
| Lead "The only way to look inside an academy: granted by its owner, timed, with a reason, and logged" | `ops.page.support`: active grants, soonest expiry first | Differs |
| "2 sessions open now", Start a session, Export the log | none | Missing |
| Sessions table: academy, operator, reason, started, ends, Active / Ended / Expired | Grants table: academy, scope, member, granted by, reason, special category, expires | Differs: grants are shown, sessions are not |
| "What the academy sees": the console with the support strip, End now, pages opened in this session, open the access log | none (`useSupportGrantActivity` exists in the API package) | Missing |
| Drawer: academy, duration 30 min / 1 hour / 4 hours, required reason (10 to 500 characters, the owner sees it), grant shown, "Medical and safeguarding pages stay hidden" | none in Ops (sessions start from the console's operator view, `ops.support.note`) | Missing |

## OpsRegions: regions and data residency

| Board element | Code today | Verdict |
| --- | --- | --- |
| Page "Regions", "Each region is its own copy of the platform. An academy lives in exactly one." | none; no route, no nav item | Missing |
| Region cards: UAE (live, environment, academies, last backup, storage), Saudi Arabia (live, asked-to-be-told count), Demo (fake data only, EU Ireland, sign-up never offers it) | Data region shown as a fact on academies (`DataRegionName`) | Missing; no region read in `@academorix/api/react` |
| Move an academy; moves table (from / to, asked by, step, window, actions; Open / Done / All) | none | Missing; the map row says "regions and residency beyond the country review: to check" |
| Country review (payer's country against billing country) | `CountryReview` chip and dialog inside Subscriptions and Requirements | Extra relative to this board: it is billing, not residency |

## The gaps, each filed as its own piece

Each gap below is filed as its own Linear issue under ACA-1060 (through the Linear ledger on 28 Nov), titled
exactly as the bold line. None is started here. A piece with a server gap needs the server part first.

1. **Ops shell: rail search with ⌘K, back and forward, status chip, Help, About this page, rail counts,
   environment line.** Client only, apart from the rail counts for Leads, Support and Requirement reviews.
2. **Ops home: Assistant brief, the four drawn tiles, requests and errors chart, services table with 30-day
   uptime, recent releases.** Server gaps: sign-in count, request / error series, per-service uptime (Better
   Stack read). Related: ACA-651 / ACA-2446 (Ops assistant).
3. **Ops academies list: figure tiles, saved views, Monthly / Last active / Owner columns, export, Invite an
   academy, pages.** Server gap: last active and owner on the tenant list read.
4. **Ops academy page: six tabs, Change plan and Start support session, AI credit and text usage tiles,
   subscription invoices.** Server gap: usage counters and invoices on the operator tenant read.
5. **Ops platform settings: one page with sections, environment matrix, stop all AI, second approver,
   operator second step and last sign-in.** Server gap: two-person approval for platform settings and flags,
   cross-environment flag read. Builds on ACA-1036 (`/settings`).
6. **Ops leads: a sales lead model (New, Contacted, Demo booked, Invited, Signed up) with the send-invitation
   drawer.** Server gap: leads service (map row `OpsPipeline`). Related: ACA-650 (R1-32 sales boards);
   ACA-1012 built today's four-stage board of signed-up academies.
7. **Ops releases: release history, scheduled maintenance notice by region, What's new by plan or region
   with publish time and seen-by counts.** Server gap: release log, scheduled notices, announcement audience
   and seen-by reads. Builds on Ops > Tours (ACA-1540).
8. **Ops support: sessions list, start a session from Ops, What the academy sees preview, log export.** Server
   gap: operator support session list and start endpoint.
9. **Ops regions: Regions page, region cards and moves between regions.** Server gap: region registry and
   move workflow (ADR on multi-region cells first).
