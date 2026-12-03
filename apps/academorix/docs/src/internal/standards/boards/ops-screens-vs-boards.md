# Ops screens compared with their boards

- Issue: ACA-1060 (backlog row R1-14, "Compare the existing Ops screens with their boards"); the gaps are
  its children ACA-2631 to ACA-2639.
- Date: 2026-11-29 (refresh). The first pass read batch-22 (`1147b89fec`), the recheck batch-22b
  (`70e4baf4b5`); this refresh reads the batch-22c head (`c5d491ff2c`) plus the client fixes on branch
  `feat/unblock-o1-ops-boards-2026-11-29`.
- Code: `apps/operator/src` (Ops is `apps/academorix/ops`; there is no `apps/academorix/ops`). Routes in `src/app.tsx`, the
  rail in `src/lib/nav.ts`.
- How it was compared: a markup comparison. The text, regions, controls, states and accessible labels drawn on
  each board against the screens' JSX, message keys (English catalogue), hooks and the navigation model. No
  browser was run (box rule), so nothing here claims the visual pass (English and Arabic, light and dark, 1440
  wide and phone width). The screens that need that render check on a Mac are listed at the end.
- Words: **Matches** (drawn and built alike), **Fixed** (a code gap closed on this branch), **Left** (still
  differs or missing; the reason and the child issue are named), **Extra** (built, not drawn; kept).

## Where the boards are

The eight Ops boards are not in the repository. They are in the console design site of 18 Nov, kept outside
the repo as a hub input (`/work/hub-inputs/design-site-sites-2026-11-18.tar.gz`, `sites/design/console/b/<Board>.html`,
each drawing in the iframe `srcdoc`), read only for this comparison. Board names follow
`cbc6fc6270:docs/plans/console-revamp-map-2026-11-16.md` section 5 ("Ops"). The only Ops design sources inside the repo
are `apps/academorix/docs/src/internal/product/design/ai-sources/OpsSwitch{Night,Paper}{En,Ar}.dc.html`, which draw the AI provider switch, not any
of these eight screens. So every screen below is **board needed (in the repo)**: its board has to be brought
into the design repository before a design lane can sign it off. No board was invented here.

Only `OpsHome` has a light twin (`LightOpsHome`). The other seven boards are drawn dark only, and none is drawn
in Arabic or at phone width.

## Summary

| Screen (route, file) | Board | Fixed on this branch | Left (child issue: why) |
| --- | --- | --- | --- |
| Shared shell (`components/app-shell.tsx`) | every board's rail and top bar (`OpsRail`) | Environment line in the rail head; "Find an academy" with ⌘K, Ctrl K and `/` opening one command menu; Back and Forward named for their page (⌘[ ⌘]); platform status chip from the health answer; Help with the shortcuts; the operator's name and "Everything here is recorded"; counts on Leads, Support access and Requirement reviews from the same reads as their pages (ACA-2631); "About this page" in the top bar with the page's own text, its area, who may open and change it (ACA-2631) | ACA-2631: the second-step kind ("passkey") is not in the session answer (needs `GET /support/session` to carry it: box 1 codegen); the rail stays grouped by area (it holds many more pages than the board) |
| Home (`/`, `screens/dashboard.tsx` + `screens/health.tsx`) | `OpsHome`, `LightOpsHome` | Date · environment · checked line; figures Academies live (total · on trial), Failed payments (30 days, past-due count), Support access open (next end); "Needs attention" count and an Open action on every row to the page that deals with it; Recent releases with All releases | ACA-2632: sign-ins today, the period switch, the requests and errors chart, the services table with last incident and 30-day uptime (Better Stack), and the Assistant brief need server reads; the list keeps the name "Needs attention" |
| Academies (`/tenants`, `screens/tenants.tsx`) | `OpsAcademies` | Header counts (academies, regions live, athletes); Live, On trial and Past due tiles that filter; Export (CSV, formula cells neutralised); "Invite an academy"; pages of 25 | ACA-2633: Monthly, Last active and Owner columns and the Founding offer tile need the tenant list read to carry them; saved views and the layout and columns controls need a views model |
| Academy (`/tenants/:id`, `screens/tenant-detail.tsx`) | `OpsAcademy` | Six tabs (Overview, Subscription, Payments, Members with the count, Switches, Activity) with the tab in the address; "Change plan" in the header; plan and data region beside the lifecycle | ACA-2634 (built on lane/b2-ops-academies): AI credit and text usage tiles, the subscription invoices, the price, held price and card, "Start support session" and the Assistant brief with actions. Left: the region card waits for Regions (ACA-2639); starting the session from Ops itself is ACA-2638; a price change waiting for a second approver is ACA-2635 |
| Settings (`/flags`, `/settings`, `/operators`; `screens/flags.tsx`, `platform-settings.tsx`, `operators.tsx`) | `OpsSettings` | "Stop all AI now" and "Switch all back on" in AI features (one write of `ai.capabilities.off`, behind a reason) | ACA-2635: one page with sections, the per-environment switch matrix with override counts, the second approver for flags and settings, the AI notice acceptance count and the operators' second step and last sign-in need server work |
| Leads (`/leads`, `/invites`, `/sales-path`) | `OpsLeads` | Nothing | ACA-2636: the board's lead is a sales contact before an academy exists (New, Contacted, Demo booked, Invited, Signed up, a lead drawer that sends the invitation); today's lead is a signed-up academy. Needs a leads service and model first |
| Releases (`/releases`, `/announcements`, `/tours`) | `OpsReleases` | "What academies are told" links to the platform notice and maintenance (roster `platform_config`) and to What's new on Tours; "Past announcements" lists the newest What's new tours with a release (title, date, app, audience, off), each opening in the tour editor (ACA-2637) | ACA-2637: the release history with statuses, the scheduled maintenance notice by region, What's new by plan or region with a publish time and the seen-by counts need server reads (box 1 codegen) |
| Support (`/support`, `screens/support.tsx`) | `OpsSupport` | Figures: sessions open now, grants open now (with the next end) and grants with special-category data; "Ends within the hour"; ACA-2638 (ported by ACA-3951): the sessions table (Active / Ended / Expired), "What the academy sees" (support strip, End now for your own session, pages opened), Start a session (academy, 30 min / 1 hour / 4 hours, reason, the grant, "Medical and safeguarding pages stay hidden") and Export the log (CSV, recorded with its count), behind `support.opsSessions` (off in production) | Render check owed on a Mac; the preview shows the strip and the pages opened, not a rendering of the academy's own screens (Ops never reads member records) |
| Regions (no route) | `OpsRegions` | Nothing (no screen exists; the country review is a dialog in Subscriptions) | ACA-2639: the Regions page, region cards and moves need a region registry and a move workflow (ADR on multi-region cells first) |

## The shared shell (every board)

| Board element | Code now | Verdict |
| --- | --- | --- |
| Rail head "Academorix Ops · Staff only · production" | `ops.shell.staffOnly` with the environment from the health answer | Fixed |
| Search "Find an academy", ⌘K | Rail button and `components/command-menu.tsx` (academies and the pages the operator can see), ⌘K, Ctrl K, `/` | Fixed |
| Rail order: Health, Academies, Regions, Leads and invitations, Billing and prices, Website, Releases, Support, Requirement reviews, Platform settings | `NAV_SECTIONS` grouped by area with more pages; no Regions | Left (ACA-2631; Regions with ACA-2639) |
| Counts on rail items (Leads 4, Support 2, Requirement reviews 6, Website 3) | Website > Approvals; Leads (academies not paying yet), Support access (grants open now) and Requirement reviews (the board's queue), each from the read its page makes, none until read, "99+" beyond 99 (`lib/rail-counts.ts`, `components/rail-counts.tsx`) | Fixed (ACA-2631) |
| Operator chip "Lina Haddad · Operator · passkey", "Everything here is recorded" | The operator's own name, "Operator", capabilities, "Everything here is recorded" | Fixed, apart from the second-step kind (Left, ACA-2631: not in the session answer; needs `GET /support/session` to carry the operator's second-step kind, a box 1 codegen) |
| Top bar Back / Forward and "You are here" | Back and Forward named for their page, ⌘[ and ⌘], and the breadcrumb | Fixed |
| Top bar status "All systems normal" | Status chip from `lib/shell-status.ts`; no chip until health is read | Fixed |
| Top bar Help | Help popover with the shortcuts | Fixed |
| Page header "About this page" | "About this page" beside Help in the top bar: the page's own text (`NavItem.aboutKey`, or the Website bundle's `about`), its area, who may open and change it (the rail item's roster capability, presentation only) and "Everything here is recorded" (`components/about-page.tsx`) | Fixed (ACA-2631; in the top bar, so every page has it, also those without a page header) |
| Theme and language controls; Lock (⌘L, idle lock, lock screen) | Top bar and rail | Extra (kept; ui.md "Lock screen") |

## OpsHome: platform health

| Board element | Code now | Verdict |
| --- | --- | --- |
| Title "Platform health" | "Dashboard" (the rail's name for the page) | Left (the board folds Home and Health into one page; Ops keeps `/health` for the details, so the home keeps its rail name) |
| Date · environment · "checked 1 min ago" | `ops.dash.dateLine` from the health answer; the greeting until health is read | Fixed |
| Period switch 1 hour / 24 hours / 7 days | 7-day history squares only | Left (ACA-2632: the drawn series it switches do not exist) |
| Assistant brief with three suggested actions | none (`/ai/assistant` is its own page) | Left (ACA-2632, with the Ops assistant ACA-651 / ACA-2446) |
| Tile Academies live (12 in total · 2 on trial) | Academies live, hint total · on trial | Fixed |
| Tile Sign-ins today | none | Left (ACA-2632: no sign-in count read) |
| Tile Failed payments (1 academy past due) | Academies whose last payment failed in 30 days, hint the past-due count | Fixed (counts academies: the read carries the last failure per academy) |
| Tile Open support sessions (next one ends in 42 min) | Support access open: grants open now, hint when the next one ends | Fixed for grants; sessions are on Support (ACA-2638) |
| "Needs an operator" with a count and Remind / Retry / Open on each row | "Needs attention" with a count and an Open action per row (jobs and deliveries to Jobs, maintenance to Announcements, academies to their page) | Fixed (Retry itself stays on Jobs; Remind for a second approver needs ACA-2635) |
| Requests and errors chart, 24 hours | none | Left (ACA-2632: no request / error series) |
| Services table with status, last incident, 30-day uptime | Health block with failures by channel and job; AI providers on `/health` | Left (ACA-2632: per-service status and uptime read, Better Stack) |
| Recent releases (version, name, where, status) and All releases | Newest versions across the App Store, Google Play, the web and EAS Update from the "Live now" read, with the provider's state and time | Fixed |
| Extra built, not drawn | Setting up, Leads, Open invites and MRR tiles; growth chart; lifecycle and billing breakdowns; usage per academy; recent operator activity; open-an-academy search | Extra (kept) |

## OpsAcademies: academies

| Board element | Code now | Verdict |
| --- | --- | --- |
| Subtitle "12 academies · 1 region live · 2,140 athletes" | Header counts from the list | Fixed |
| Actions Export, Invite an academy | Export (CSV of the academies shown), "Invite an academy" to Invites (roster `support`) | Fixed |
| Figure tiles that filter: Live, On trial, Past due, Founding offer (7 of 10) | Live, On trial, Past due as pressed toggles | Fixed, apart from Founding offer (Left, ACA-2633) |
| Saved views (All, On trial, Past due, Founding offer, New view) | Filter pickers: Lifecycle, Billing, Plan, Region | Left (ACA-2633: views model) |
| Region filter | Region picker | Matches |
| Layout, sort and group, columns controls | Sort by column | Left (ACA-2633) |
| Columns Monthly, Last active, Owner | not in the tenant list read | Left (ACA-2633: server) |
| Row actions menu | Details drawer, Suspend / Reinstate with reason | Matches |
| Pages "1 to 7 of 12" | Pages of 25 with "from to of total" | Fixed |

## OpsAcademy: one academy

| Board element | Code now | Verdict |
| --- | --- | --- |
| Header: name, host, region, status, plan; More; Change plan; Start support session | Lifecycle, plan and data region beside the name; More; Change plan; Start support session opens Support on this academy's open access, or the access request when there is none | Fixed (ACA-2634); the session start inside Ops is ACA-2638 |
| Tabs: Overview, Subscription, Payments, Members (23), Switches, Activity | The six tabs, Members with the count, the tab in the address, sideways scroll on a phone | Fixed |
| Assistant brief with three actions | Brief worked out from the academy's figures (`lib/academy-brief.ts`), up to three steps: draft an internal note, open the Payments or Subscription tab, Summarise health with Academorix AI; nothing sent or changed until the operator does it | Fixed (ACA-2634) |
| Tiles: Athletes of limit, Staff logins, AI credits used, Text messages used | The four tiles; near or over an allowance says so with the warning tone (ai `opsAcademyCredits`, notifications `opsMessagingUsage`) | Fixed (ACA-2634) |
| Subscription card: waiting price change, held price, card | Plan, billing, interval, renews or ends; price per period, held price with its end and the list price now, card brand, last four and expiry (tenancy `opsBillingCard`); founding offer | Fixed (ACA-2634), apart from a price change waiting for a second approver (ACA-2635) |
| Recent payments with invoice numbers | Subscription invoices (date, amount, status in words, number linking to Stripe's hosted invoice); Stripe balance and payouts | Fixed (ACA-2634) |
| Region card with move | Data region as a fact | Left (ACA-2639) |
| Activity list | Timeline with internal notes | Matches |

## OpsSettings: platform settings

| Board element | Code now | Verdict |
| --- | --- | --- |
| One page with sections Feature switches, AI, Messaging, Payments, Security, Operators | `/flags`, `/settings`, `/operators` | Left (ACA-2635: the second approver and environment matrix come first; then one page) |
| "Changes to Production, prices and fees need a second approver" | Reason on every change | Left (ACA-2635: server) |
| Feature switches as a matrix across environments, overrides count | One value per flag for this environment | Left (ACA-2635: cross-environment read) |
| AI: "Stop all AI now" | Stop all AI now / Switch all back on in AI features, behind a reason, for operators who may change flags | Fixed |
| AI: provider check, notice version and acceptance (9 of 12), default credits by plan | Provider health on `/health`; credits by plan in plan limits | Left (ACA-2635: notice acceptance count read) |
| Operators: invite, second step (Passkey / App code), last sign-in | Roster with capabilities, added date, invite, invited-until | Left (ACA-2635: second step and last sign-in not in the roster read) |
| Search settings | `/settings` search | Matches |

## OpsLeads: sales board with the send invitation drawer

| Board element | Code now | Verdict |
| --- | --- | --- |
| A lead is a demo request or sales contact before an academy exists | A signed-up academy that does not pay yet; demo requests go to the team inbox | Left (ACA-2636: leads model) |
| Subtitle with open leads and founding places; Add a lead | Title and note; founding places on Invites | Left (ACA-2636) |
| Views and the five-stage board with contact, size, source, country, age | List / Board of four server stages | Left (ACA-2636) |
| Lead drawer with Send invitation | Invite form on `/invites` | Left (ACA-2636: opened from a lead once leads exist) |

## OpsReleases: releases and announcements

| Board element | Code now | Verdict |
| --- | --- | --- |
| Subtitle "What is running where, and what academies are told about it" | Release policy note | Left (wording follows what the page holds today) |
| Change the minimum app version | Per-platform policy with Change and "Set minimum to live version" | Matches |
| Releases table with statuses (Testing, Live, Replaced, In store review, Refused, Rolled back) | Live now per store, web and EAS channel | Left (ACA-2637: release history read) |
| Schedule a maintenance notice by start, length and region | Announcements: banner or maintenance now, optional end; linked from Releases | Fixed for the way there; Left for scheduling (ACA-2637) |
| What's new with audience by plan or region, publish time, draft, schedule | Tours: What's new slides with a role audience; linked from Releases | Fixed for the way there; Left for the audience and schedule (ACA-2637) |
| Past announcements with seen-by counts | "Past announcements" under What academies are told: the newest five What's new tours that name a release, with the title, release date, app, audience (all academies or the module, then the roles), the release version and an Off chip when switched off; each opens the tour editor (`lib/whats-new.ts`) | Fixed for the list (ACA-2637); Left for "Seen by N of M staff" (ACA-2637: needs a seen-count read over the tours' seen records, box 1 codegen) |

## OpsSupport: support sessions

| Board element | Code now | Verdict |
| --- | --- | --- |
| Lead "The only way to look inside an academy…" | Note on grants and the console's operator view | Matches in meaning |
| "2 sessions open now" | Figures: sessions open now (next end), grants open now, grants with special-category data | Fixed (ACA-2638) |
| Start a session, Export the log | Both in the header when the server says `canStart` (`support.opsSessions`, off in production, and the `support` role); the export is a CSV of the last 30 days, recorded in the operator trail with its count | Fixed (ACA-2638), flag off in production |
| Sessions table with Active / Ended / Expired | Sessions of the last 30 days: academy, operator, reason, started, ends, status chip; the open grants stay below | Fixed (ACA-2638) |
| "What the academy sees" preview, pages opened, access log | Drawer: the support strip as members see it, End now for your own active session, Continue in the console, the pages opened (medical and safeguarding redacted), Open the academy | Fixed (ACA-2638); the academy screen mock-up is not drawn (Ops never reads member records) |
| Drawer: academy, duration, reason, "Medical and safeguarding pages stay hidden" | Start dialog: academy (open grants only), 30 min / 1 hour / 4 hours, "Access granted by … until …", ends with the grant when it ends first, the reason the owner reads, the hidden-pages line | Fixed (ACA-2638); a dialog, the Ops write pattern, in place of the drawer |

## OpsRegions: regions and data residency

| Board element | Code now | Verdict |
| --- | --- | --- |
| Page "Regions", region cards, moves | none; no route, no rail item | Left (ACA-2639: region registry and move workflow) |
| Country review | `CountryReview` in Subscriptions and Requirements | Extra (billing, not residency) |

## Render check owed on a Mac

No screen is signed off visually. Each needs to be opened next to its board in English and Arabic, light and
dark, at 1440 wide and phone width, before ACA-1060 can close:

- Shell: the rail head, search button and command menu, Back / Forward, status chip, Help popover (RTL mirroring
  of the arrows and the ⌘ hints).
- Home: the seven figures (two columns on a phone), "Needs attention" with the Open actions, Recent releases.
- Academies: the filtering tiles (pressed state in both themes), Export, Invite, the pager.
- Academy: the six tabs sideways on a phone, the header with plan and region.
- Settings (`/flags`): the Stop all AI row and its dialog.
- Releases: "What academies are told".
- Support: the figures and the "Ends within the hour" chip.
- Leads and Regions: nothing changed here; they wait on ACA-2636 and ACA-2639 (Regions has no screen).
