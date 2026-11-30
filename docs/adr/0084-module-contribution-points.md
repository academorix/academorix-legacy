# 0084 — Module contribution points: every module declares what it adds; gen writes the registries; shells and the assistant only register them

- Status: Proposed (ACA-2961, ACA-2959, ACA-2962, ACA-2963). The CTO reviews it. Nothing is built or moved by this
  ADR. The build is after the Window B merge, one product per wave, with the edge wave ideally before ACA-2928 w3
  (section 11)
- Date: 2026-12-01
- Deciders: the owner (1 Dec 2026: "split each AI tools, actions, capabilities per module so each module defines
  its stuff and the app registers them. One rule: no one module has multiple modules' logic. Total isolation and
  microservice architecture", then "this is applicable for all other stuff, e.g. settings, reports, widgets, UI
  components and so on"); the CTO (widened brief, 1 Dec ~07:00Z; edge needs ~07:30Z; locale namespaces ~08:45Z);
  drafted by Claude
- Builds on: ACA-2850 (product isolation, rules 1 to 7, approved 29 Nov), ADR 0054 (AI writes behind approval
  cards, generated tools off by default, never special-category), ADR 0037 (client UI tools and the typed route
  registry), ADR 0050 (the API catalogue from code, `defineAction`), ADR 0053 (apps catalogue row and `assertApp`),
  spec 049 (settings Definitions Files), ACA-2856 (one command registry for menus), ADR 0083 (the shared assistant
  widget, on `design/aca-2942-ai-widget-2026-11-30`, not yet on development); for edge needs (section 9): ACA-2088
  (the edge Worker), ACA-2177 (one host, one owner), ACA-2171 (single-level staging hosts), ACA-2928 (maintenance
  mode and the host moves), the runway v2 schema (`ci/schemas/runway.v2.schema.json`) and the runbook
  `docs/runbooks/edge.md`; for locale namespaces (section 10): ADR 0085 ("One i18n system for every surface",
  ACA-2963; drafted on `docs/adr-0085-i18n-2026-12-01`, not yet on development), the repo-layout standard
  (`docs/standards/repo-layout.md` section 3, `assets/lang/<locale>/<module>.json`) and the locale-coverage ratchet
  (`tools/scripts/locale-coverage-baseline.mjs`)
- Follows Stackra: ADR 0111 ("the module is the unit of contribution; services and apps only host modules"),
  ADR 0350 (slots, inert contributions), ADR 0360 (one AI spine, approval modes, the never-bypass floor), ADR 0436
  (products ship packages, shells register them), ADR 0099 (risk L0 to L4), ADR 0080 with `@stackra/i18n`
  (`assets/lang/<locale>/<namespace>.json` catalogues, `<namespace>::<path>` keys, gen's loaders in
  `#stackra/i18n`). Read from the local `stackra/core`
  checkout at `de40b3c75` (26 Nov); re-check against origin before the build
- Adds: rule 8 to ACA-2850, "everything a module contributes mounts through the generated manifest"

## Context

A module adds things to the product in many places: settings, settings pages, navigation entries, routes,
commands and menus, help pages, reports, dashboard widgets, search results, notification kinds, email and PDF
templates, set-up steps and go-live requirements, AI tools, and the items ACA-2850 rule 5 already scans
(permissions, flags, crons, topics, events, locale namespaces, analytics events, meters, monitors). An app or a
service also needs things from the edge: its hosts per environment, its routes, Cloudflare Access, whether it joins
maintenance mode, headers and cache. Today most of
these are listed in a central file owned by a shell or a platform service, and that file names other modules'
items. The assistant is the extreme case: `services/insights/assistant/agent/tools` holds the hand-written AI
tools and the rules for development, scheduling, attendance, commerce, finance, front desk, people, reports,
facilities, Studio and video analysis. The edge is the infra case: `apps/edge/src/table.ts`, `owned.ts` and
`detach.ts` name every app's hosts by hand, and the same hosts are written again in each app's `wrangler.jsonc` and
`runway.yaml`. The words are the widest case: one catalogue per language in `@academorix/i18n` holds every product's
text, keyed by the shell that shows it (`console.*`, `mobile.*`, `ops.*`) instead of the module that owns it, and
several apps and services keep their own word tables beside it.

That breaks three things:

1. **Isolation.** A product can't be carved out (ACA-2850's carve test) while a shell or the assistant carries its
   items and its logic. The product map on development counts 1,549 crossings and 162 shell mounts
   (`tools/scripts/data/product-map.json`).
2. **Drift.** Each central list is hand-kept, so a new module item is a change in two or three places (the module,
   the console list, the mobile list, the desktop menu, the assistant), and the lists drift apart: the console has
   23 UI routes for the assistant, the phone 28, and the desktop menu hard-codes "Register an athlete".
3. **Review.** A reviewer can't see a module's whole surface in the module, and can't refuse a widget, a menu or
   an AI tool declared outside the module that owns its data.

Two parts already work the target way and show it is practical:

- **Settings** (spec 049): each module writes its own Definitions File; the platform keeps the store, the
  resolution chain, history and audit; there is no runtime registration. Only the list of files is still central
  (`services/platform/settings/definitions.ts`, 28 hand-kept entries).
- **Generated AI tools** (ADR 0054, ACA-2721): `tools/scripts/action-catalogue.mjs` scans every endpoint into
  `docs/api/actions.json`, `tools/scripts/mcp-manifest.mjs` keeps the rows that may be tools, and
  `pnpm ai:tool-table` writes `services/insights/assistant/generated/tool-table.ts` (395 rows, all off behind
  `ai.tools.generated`). `ActionMeta.tool` (`services/lib/kit/action-meta.ts`) is already the seed of a per-action
  AI declaration.

Stackra decided the same rule for itself (ADR 0111): a feature module declares everything it contributes in its own
folders, gen collects the contributions per module and records the owning module, and services and apps only host
modules. The owner's 29 Nov ruling is that Academorix follows Stackra's standard exactly, so this ADR applies 0111
to Academorix, with one deviation for AI exposure (section 5.1).

### Inventory: today's central registries (development `2372d44708`, read-only greps, 1 Dec)

Counts are from greps over the files and are approximate where a file mixes kinds. "Belongs to" names the products
and modules whose items the file lists.

| # | Registry (path) | What it holds | Owner today | Entries | Belongs to |
| - | --- | --- | --- | --- | --- |
| 1 | `services/platform/settings/definitions.ts` | the list of settings Definitions Files (spec 049); the files themselves live in their modules | platform/settings | 28 files, about 285 keys | platform 9 files (identity 55 keys, tenancy 29, notifications 23, config 7, support 6, ai 5, files 2, forms 1, verification 0); academorix 10 (commerce 55, marketing 17, scheduling 10, people 9, attendance 6, finance 5, messaging 5, development 2, assistant 1, calendar-sync 1); care 2 (safety 4, documents 1); one each for community, showcase, desk, venue, studio, vision, workforce |
| 2 | `apps/console/src/components/dashboard/settings/registry.ts` | the console's settings pages, in 7 groups | console | 41 pages | tenancy and identity (organisation, users, security, domains, plan, requirements), commerce (payments, wallets, invoicing, memberships, pricing, referrals, booking policies), care (safeguarding, documents), sites (website, visibility, widgets), notifications, ai, scheduling (seasons, calendar, locations), audit, privacy |
| 3 | `apps/console/src/components/dashboard/nav.ts` | the console's information architecture | console | 128 items, modules M1 to M11 | every product |
| 4 | `apps/console/src/app/router.tsx` | the console's route table | console | 364 paths, 191 lazy screen imports (2,007 lines); 162 shell mounts in the product map | every product |
| 5 | `apps/console/src/components/platform/command-center/registry.ts`, `use-commands.tsx` | the ⌘K command centre: built-ins, then commands derived from `NAV`, the settings registry and page-registered commands | console | derived from rows 2 and 3, plus page commands | every product |
| 6 | `apps/desktop/src/constants/menu.constant.ts` | the desktop window menu | desktop | 12 page items, 9 shell items, 7 top menus | shell items plus hard-coded domain items (register an athlete: people; today's schedule: scheduling; reception: front desk); ACA-2856 is the target |
| 7 | `apps/console/src/components/dashboard/help/registry.ts` | in-product help: which help keys each page has, and its Related links | console | 112 pages | every product (keyed by nav id) |
| 8 | `packages/academorix/domain/src/reports/catalog.ts`, `apps/console/src/components/dashboard/reports/reports-catalogue-model.ts` | the report catalogue, filters, schedules | domain package, console | 7 reports | attendance, commerce and finance (revenue, arrears), people (retention, enrolment funnel), workforce (coach utilisation), venue (occupancy) |
| 9 | `apps/console/src/components/dashboard/analytics/*-dashboard.tsx` | dashboards composed in the console from several modules' widgets | console | 7 dashboards (academy, enrolment, finance, front desk, marketing, medical, safeguarding) | academorix, pay, desk, care |
| 10 | `packages/academorix/domain/src/search.ts` | the command-centre search kinds; the console fans out to each service's `/search` | domain package | 9 kinds | people (athlete, guardian, lead), scheduling (team, session), care (document), tenancy (staff), commerce (invoice), shop (order) |
| 11 | `packages/academorix/domain/src/requirements.ts`, `apps/operator/src/lib/requirements.ts` | go-live requirements (ACA-2165) and the Ops review queue | domain package, Ops | 13 requirements | tenancy and legal (terms, DPA, founding agreement, privacy notice), verification (trade licence, identities, signatory, business), pay (payout details), notifications (SMS sender name), workforce (background checks), care (safeguarding lead) |
| 12 | `apps/console/src/components/dashboard/setup/setup-model.ts`, `apps/console/src/components/onboarding/*` | the set-up journey and onboarding steps | console | about 20 model files | tenancy, pay (Stripe gate), sites (brand), scheduling (branches, sizes), integrations |
| 13 | `services/platform/notifications/templates.ts` | the notification kinds: name, category, channels, email template | platform/notifications | 82 kinds in 12 categories | account 21, staff 17, payments 14, schedule 10, documents 5, safeguarding 3, progress 3, announcements 3, messages 2, rsvp 2, attendance 1, marketing 1 |
| 14 | `packages/academorix/emails/src/emails/` | email templates (React Email) | emails package | 40 templates | identity (sign-in, reset, magic link …), pay (payment due, failed, receipt), care (pickup notice, incident report, document request), people (lead, registration, trial reminder), messaging, marketing, assistant, Ops |
| 15 | `services/platform/notifications/whatsapp-assistant-templates.ts` | WhatsApp templates for the assistant channel | platform/notifications | 10 | assistant |
| 16 | `services/insights/assistant/agent/tools/` (`names.ts`, `index.ts`) | the hand-written AI tools, their rule files and inputs | assistant | 36 files, 44 tool names, 11 rule files | development (athlete goals), scheduling (schedule, sessions, teams), attendance (marking), commerce (booking, billing, invoices, reminders), finance, front desk (trials, leads, check-in), people (lookup, family), reports (overview, trends, write-ups), facilities (venue), studio (boards), video analysis (match stats and events) |
| 17 | `services/insights/assistant/agent/*-facts.ts`, `studio-boards.ts`, `match-reports.ts`, `match-context.ts` | domain facts the assistant builds itself | assistant | about 8 files | vision, studio, development |
| 18 | `services/insights/assistant/generated/tool-table.ts` | generated AI tools (ADR 0054), off by default | assistant (generated from `docs/api/mcp-manifest.json`) | 395 rows | every service (already generated per row; lives in the assistant) |
| 19 | `services/insights/assistant/mcp/billing-tools.ts` | the guardian billing tools of the MCP server | assistant | 5 tools | commerce |
| 20 | `packages/academorix/domain/src/ui-routes.ts`, `apps/console/src/components/platform/ui-tools/registry.ts`, `apps/mobile/lib/ui-tools/registry.ts` | the UI registry for AI client tools (ADR 0037) | domain package, console, mobile | 23 routes, 14 sheets, 5 lists; 28 routes on the phone | every product |
| 21 | `packages/academorix/domain/src/integrations.ts`, `apps/console/src/components/dashboard/settings/connectors/registry.ts` | third-party connectors | domain package, console | 9 integrations | calendar-sync, wearables, webhooks, SMS, pay |
| 22 | `packages/academorix/api/src/flags.ts` | feature flags and module flags (rule 5 item) | api package | 132 flags, 163 module-flag keys | every product |
| 23 | `packages/academorix/iam/src/permissions.ts` | the permission catalogue (rule 5 item) | iam package | 160 keys | every product |
| 24 | `packages/figentra/analytics/src/core/catalog.ts`, `events.ts` | the typed analytics events (rule 5 item) | analytics package | 59 events | every product |
| 25 | `apps/operator/src/lib/nav.ts`, `command-menu.ts`, `module-flags.ts`, `templates-data.ts` | the Ops console's navigation, commands, module switches and templates | Ops | nav 416 lines, commands 72 lines | platform, sites, tenancy, every product's module switch |
| 26 | `tools/scripts/data/product-units.json`, `product-map.json` | the placement table and the generated product map | tools | 407 units in 17 products | the source of truth for "who owns which unit" |
| 27 | `apps/edge/src/table.ts`: `TABLES`, `ROUTES`, `BINDINGS`, `PENDING_WORKERS`, `EXCLUDED_HOSTS`, `EDGE_WORKER` | the edge's host → app table per environment, and every zone route it may own with its fallback, probe and expected answer (ACA-2088) | edge (build-lane) | `TABLES` production: 9 exact hosts, 1 redirect, 2 families, 8 reserved, slug and custom domains → console; staging: 6 exact hosts, 2 families. `ROUTES`: 22 production, 14 staging. 7 bindings, 5 excluded hosts, 1 pending Worker (staging Oversight) | web (apex, www, apps., apps-staging), console (auth., console., go., the `<slug>` catch-all, academies' own domains), docs (help., the docs. redirect), operator (ops.), pitch, sites (the two families), oversight (staging; reserved in production); excluded hosts of the Encore gateway (api.), downloads, assets and investors; reserved support, crm, errors |
| 28 | `apps/edge/src/owned.ts`: `OWNED` | the routes the edge actually attaches, per environment | edge | staging 6, production 2 | docs, sites, operator, console, web (staging); console and operator (production, the ACA-2928 maintenance move) |
| 29 | `apps/edge/src/detach.ts`: `DETACH_PENDING` | hosts the edge owns that an app Worker still also serves as a Custom Domain (ACA-2177) | edge | staging 4, production 2 | web, console, docs, operator |
| 30 | `apps/edge/wrangler.jsonc`: `env.declared-production`, `env.declared-staging`, `EDGE_EXCLUDED_HOSTS` | the declared (never deployed) route blocks and a second copy of the excluded hosts | edge | 30 pattern lines, 5 excluded hosts per block | as row 27 |
| 31 | `apps/edge/src/maintenance.ts`: `SWITCHED_APPS`, `NEVER_SWITCHED` | which apps switch to the outage page in maintenance mode, and hosts that never switch (ACA-2928) | edge | 3 apps, 2 hosts | console, operator, oversight; the status page (Better Stack) |
| 32 | `apps/*/wrangler.jsonc` `custom_domain` entries; `apps/*/runway.yaml` `environments.<env>.hosts` | each app's own hosts, written a second and third time beside rows 27 to 29 | each app | 20 Custom Domain lines in 7 apps (console 5, docs 5, web 4, operator 3, oversight, pitch and sites 1 each); `hosts` in 20 runway files | the app that serves the host |
| 33 | `apps/console/worker/custom-host.ts`: `PLATFORM_SUFFIXES` | our own domains, never an academy's own domain; a copy of the edge's list | console | 6 suffixes | platform |

| 34 | `packages/figentra/i18n/locales/<code>.json` (15 files) | the product catalogue: one flat file per language, every key fully dotted | i18n package | `en` 37,899 keys under 41 first segments; `ar` 37,899, `ru` 37,569, `es` and `pt-BR` 37,553, `fr` 37,536, `hi` and `ur` 37,322, `de`, `tr`, `fa` and `fil` 34,890, `bn` 25,596, `ml` 7,331, `zh-Hans` 7,318 | keyed by shell, not by module: `console` 21,727 (website 2,517, settings 1,539, commerce 1,339, care 1,069, studio 993, ops 927, finance 834, enrollment 729, athletes 675, development 625 …), `mobile` 6,713, `ops` 3,127, `help` 1,477, `marketing` 1,083, `setting` 986, `auth` 569, then 34 small segments (`nav`, `error`, `theming`, `settings`, `support`, `assistant`, `ai`, `notifications`, `familyConsent`, `consent` …) shared by every product |
| 35 | `packages/figentra/i18n/locales/<code>/oversight.json`, `locales/oversight-coverage.json` | Oversight's own module catalogue and the coverage manifest its language picker reads | i18n package (written for Oversight) | `en` 9,629, `ar` 9,629, `ru` 262 | oversight; already one namespace per module, in the wrong unit |
| 36 | `packages/figentra/i18n/definitions/` (`locales.ts`, `index.ts`), `check.config.json`, `readiness.config.json`, `scripts/split-catalogs.mjs` | the locale list and the message key types; the coverage scopes, the shell files that must read every string from the catalogue, the English-only legal keys (ACA-2125); a dry-run splitter by first key segment | i18n package | 15 locales; 11 full and 3 partial targets | platform (the locale list stays the package's; the key types and scopes name every product's keys) |
| 37 | `apps/web/public/i18n/<code>.json`, `apps/web/lib/i18n/` | the landing's own catalogue, outside the package | web | 14 files; `ar` 12,952 entries | web (landing), with product-page sections for every product |
| 38 | word tables beside the catalogue: `packages/academorix/emails/src/i18n.ts`; `apps/sites/lib/words.ts`, `last-good-words.ts`, `locales.ts`; `apps/docs/lib/i18n.ts`; `apps/operator/src/lib/website/catalogue-words.ts`, `i18n.ts`; `services/insights/assistant/approvals/words.ts`; `apps/edge/src/state-page.ts` `WORDS`, `apps/edge/src/outage-words.json` | words a unit keeps in its own code or JSON | each unit | emails 262 lines; sites 211; docs 46; Ops website 61; assistant approvals 316 (the approval-card wording of every module whose writes it approves); edge state page `en` and `ar`, outage words in 15 languages | emails (every product's templates), sites, docs, Ops, assistant (every approving module), edge |

Rows 1, 18 and 26 are already partly module-owned or generated. Every other row is a hand list in a shell or a
shared package that names other modules' items. Rows 27 to 33 are the edge's hand lists (section 9). Rows 34 to 38
are today's catalogues and word tables (section 10); the Shopify extension's `locales/` (30 files) stays as it is,
because Shopify requires that format. After Window B the edge files move to `workers/platform/edge/src/functions/`
(`table.function.ts`, `owned.function.ts`, `detach.function.ts`) and the i18n package to its Window B home; the rows
follow them.

## Decision

### 1. The rule (ACA-2850 rule 8)

**A module declares everything it contributes, next to its own code. Gen writes the registries and the product
manifest. Shells only register what gen produced. No central file lists another module's items, and no module
carries another module's logic.**

- A **module** is a Stackra feature module: after Window B, `services/<product>/<service>/src/modules/<m>/` on the
  server and the product package's `./react` and `./native` entries on the client (ACA-2850 rule 6).
- A **shell** is any host: the console, the mobile app, the desktop app, Ops, Oversight, academy sites, the landing,
  and on the server the settings, notifications, search and set-up hosts and the assistant (chat, MCP, widget).
- A shell keeps its own chrome: the app menu, sign-in and sign-out, Window and Help menus, the panel frame, the
  assistant's agent core. It never keeps a list of module items.

### 2. How a module declares

One declaration per file, in the owning module, literals only (gen reads the text and never runs it; a function,
a variable or a call is refused, as `gen-service.mjs` does today). Until Window C the declaration uses the
Academorix kit's `define*` form; Window C converts each one mechanically to Stackra's class form
(`class X extends Kind({...})`) with the same fields. A contribution never changes because of the conversion.

| Kind | Declared in the module as | Registered by | Notes |
| --- | --- | --- | --- |
| Settings | `<module>.settings.ts` (today's `settings-definitions.ts`, `defineSettings`) | the settings service; the settings pages of each shell | unchanged content; the central list of files (row 1) is generated |
| Settings page | `<name>.settings-page.ts`: id, group, label key, the settings keys it shows, permission | console and mobile settings shells | replaces row 2 |
| Screen (route) | Stackra `Route` in the module's `./react` / `./native` entry: key `<module>_<stem>`, path, page, permission, module flag | console, mobile, Ops, desktop, Oversight route tables | replaces row 4; mobile route files stay one-line re-exports (rule 6) |
| Navigation entry | Stackra `Menu`: key, placement (group, order), label key, pictogram, permission, flag | sidebar, Ops nav, mobile tabs | replaces rows 3 and 25 |
| Command, menu item, shortcut | `<name>.command.ts`: id, label key (all 15 languages), placement (palette group; desktop File › New, Go …), shortcut, permission, flag; no personal data in a label (ACA-2856) | the ⌘K centre, the desktop menu, tray and Dock, the shortcuts sheet | replaces rows 5 and 6 |
| Help page | on the `Route`: help keys and Related route keys | the help drawer | replaces row 7 |
| Report and export | `<name>.report.ts`: key, label key, the query action that answers it, columns, filters, permission (and `reports.finance` / `reports.export` as today) | the reports hub | replaces row 8 |
| Dashboard widget | `<name>.widget.ts`: key, the query action that answers it (its data contract), sizes, the slot it may fill (`console.home`, `console.finance`, `mobile.today` …), permission | the dashboards and home screens | replaces row 9; slots follow Stackra ADR 0350 |
| Search provider | `<name>.search.ts`: kind, the module's search query, permission, the hit shape from `@academorix/domain` | global search (command centre) | replaces row 10 |
| Set-up step, requirement | `<name>.requirement.ts` / `<name>.setup-step.ts`: key, source (agreement, review, derived), the gate, which academy kinds it applies to, permission | the set-up journey, the requirements centre, the Ops review queue | replaces rows 11 and 12 |
| Notification kind | `<kind>.notification.ts`: key, category, channels, persona, mandatory, consent kind, template ref | the notifications service | replaces row 13 |
| Email and PDF template | the template component in the module's package (`emails/`, `documents/`), built on the brand kits (`@academorix/emails`, `@figentra/pdf`) | the notifications service; the PDF renderer | replaces row 14; the kits stay shared |
| Connector | `<name>.connector.ts`: id, capability, the module's status query | settings › Connectors | replaces row 21 |
| AI tool, action, capability | the `ai` block on the module's own `defineAction` / `defineQuery` (section 4) | the assistant registry (chat, MCP, widget) | replaces rows 16 to 20 |
| UI tool for the assistant (ADR 0037) | on the `Route` or the sheet: `uiTool` id and its record kind | the assistant's UI tools on every client | replaces row 20's lists |
| Locale namespace | the module's words in `assets/lang/<locale>/<namespace>.json` at its unit's root (the repo-layout standard), and one `<namespace>.locale.ts` declaration in the module: namespace id, the surfaces that load it, `visibility` (section 10) | every shell's i18n loader, the email and PDF renderers, the server-side translator, the edge | replaces rows 34 to 38; the i18n system itself is ADR 0085's |
| Permission, flag, module flag, cron, topic, event, analytics event, meter, monitor | as rule 5 scans them today, declared in the module (`<name>.permission.ts`, `<name>.flag.ts` …) in the wave that moves the product | the platform | the central catalogues (rows 22 to 24) become generated roll-ups |
| Edge needs: hosts, routes, Access, maintenance, headers, cache | the `edge:` block of the unit's own `runway.yaml` (section 9); declared per runway unit (an app or a service), not per module | the edge Worker (the bundled generated table) and the deploy scripts | replaces rows 27 to 33 |

A contribution that needs data uses a query or action **of its own module**. When an item must combine several
modules' data (a dashboard tile, the owner's "today" overview), it belongs to the module that owns that read model
(today: reports, which keeps its snapshot from events), never to a shell and never to the assistant.

### 3. Gen writes the registries and the product manifest

- **One gen step, `contributions`,** in the Window C gen registry (`academorix gen contributions [--check]`), and
  later in `@stackra/gen` (its `dependencyContributionsOf` walk) with no change to any declaration.
- **Per unit** it writes `<unit>/.generated/contributions.json`: every contribution with its kind, key, owning
  product, unit and module, and source file. This is that unit's part of the product manifest (rule 5), using
  Stackra's manifest sections where they exist (`ui.routes`, `ui.menus`, `ui.resources`) and the same shape for the
  rest.
- **The aggregate step** writes `.generated/registries/<kind>.json` and, for each shell, a typed registry in the
  shell's own `.generated/` (`apps/console/.generated/commands.registry.ts`,
  `services/insights/assistant/.generated/ai.registry.ts`, …). A shell imports only these files and the products'
  contract entries.
- **Keys** are dotted snake case and stable: `<product>.<module>.<name>`, and an AI tool keeps the model-visible
  tool name it has today. A rename carries the old key (Stackra's `@Renamed`), so saved views, evals and prompts
  keep working.
- `--check` fails CI when a committed registry is stale, exactly as `ai:tool-table:check` and `settings:gen` do
  today. The existing chain (`action-catalogue.mjs` → `mcp-manifest.mjs` → `ai-tool-table.mjs`) becomes the AI part
  of this step: its refusals (ADR 0054 "As built") stay and run on every `ai` block.
- No runtime registration (spec 049 R7). Every registry is built, committed and drift-checked.

### 4. AI: the `ai` block, the agent core, one registry

#### 4.1 The `ai` block on `defineAction`

Each AI tool, action and capability is declared on the action or query that does the work, in the module that owns
its data (the owner's 16 Nov decision). `ActionMeta.tool` grows into `meta.ai`; Window C carries it onto the
Stackra `Action({...})` unchanged. Fields:

| Field | Meaning |
| --- | --- |
| `name` | the tool's name as the model sees it, lower snake, unique across the registry |
| `description` | one sentence for the model, as a catalogue key (translated) |
| `kind` | `read`, `draft` or `approved_act` |
| `input` | a reference to the request's zod schema (`meta.input`); gen refuses an argument named for a tenant, academy or scope, or for a never line (ADR 0054) |
| `output` | the allow-list of response fields (derived by gen from the answer schema, narrowed only by the declaration) and, when a rule needs logic, the module's own **model view** (section 4.3) |
| `permission` | the action's own permission (`permission.key`), never restated: the registry copies it |
| `risk` | L0 to L4 (`meta.risk`, Stackra ADR 0099); L3 and L4 are never a tool |
| `approval` | `none` (reads), `card` (every write: the server-built approval card), `card_step_up` (a write that also needs a fresh step-up, for example money or a message to someone outside the academy) |
| `dataClasses` | the classes of data it touches (`schedule`, `attendance`, `money`, `contact`, `progress`, `media` …), from a closed list |
| `personal` | `none`, `pii` or `special`; gen refuses `special` (section 6) |
| `minors` | `true` when it can touch an under-18's data: the consent rule applies and its wave needs an adversarial verify |
| `consent` | the consent kind it needs (family AI "yes", photo consent …), or none |
| `channels` | the channels it may be offered on: `in_app`, `widget`, `mcp`, `whatsapp`, `telegram`, `apple`, `email` |
| `audience` | the personas and roles it is meant for (coach, family, athlete, owner, finance, front desk); presentation only, the permission decides |
| `entitlement` | the ADR 0053 app key (`meta.app`), the module flag (`meta.module`), and its own feature flag if any |
| `eval` | the id of its eval case; gen fails a tool without one (ADR 0054 decision 6) |
| `default` | always `false`: a tool is switched on by the academy's own list and the owner's flags, never by the declaration |

A hand-written tool today composes several endpoints and a rule file. In its wave it becomes one or more `ai` blocks
on the owning module's actions; the rule file becomes that module's model view.

#### 4.2 The assistant keeps only the agent core

`services/insights/assistant` keeps:

- the planner and the loop (turns, tool calls, the model adapters through `services/platform/ai`);
- the generated registry reader and the gate (today's `generated-gate.ts`, generalised);
- approvals (the cards, `ConfirmedWrite`, redeem), consent, the AI access log and audit;
- the channel adapters (in-app, widget, MCP, WhatsApp, Telegram, Apple, email) and their rules;
- metering and budgets (ACA-2751), threads, retention, erasure;
- the generic UI tools (ADR 0037), fed by the routes and sheets the modules declare;
- help answers from the docs corpus (`guide`), which is content, not a module's data.

It keeps **no hand-written domain tool, no domain rule file and no domain facts builder**. Rows 16, 17 and 19 of
the inventory move to their modules.

#### 4.3 Where the logic runs: in the owning module

- The core calls a tool through a **generated dispatcher** (`.generated/ai.dispatch.ts`) that maps each tool to the
  owning product's contract client (`@academorix/<product>/contracts`, ACA-2850 rules 1 and 3). The call runs as the
  caller: the module's action reads the session, checks its own permission and scope, and answers.
- When a tool needs more than an allow-list (count a child without an AI "yes" instead of naming them, first names
  only, never a date of birth), the module declares an **agent-facing query** (`actors: ["agent"]`) that returns
  the minimised model view. The rule runs in the module that owns the data; the core still cuts the answer to the
  registry's allow-list (`pickAllowed`) and runs `guardModelFacts` as the floor.
- A composite tool lives in the module that owns the composed read model (section 2), or is split into one tool per
  module and the planner combines them. The assistant never joins two modules' data in its own code.

#### 4.4 One registry for chat, MCP and the widget

The chat agent, the MCP server (`tools/list`, `tools/call`) and the widget (ADR 0083) read the same generated
registry and the same gate. A test asserts that the three see the same entries for the same caller and channel
policy. The entry schema:

```ts
interface AiRegistryEntry {
  key: string;            // "<product>.<module>.<action>", stable
  name: string;           // the model-visible tool name
  product: string; unit: string; module: string;
  action: string;         // the owning action's catalogue key (docs/api/actions.json)
  kind: "read" | "draft" | "approved_act";
  description: string;    // catalogue key
  input: SchemaRef;       // the zod export
  output: { allow: readonly string[]; view: string | null };
  permission: string; permissions: readonly string[];
  risk: "L0" | "L1" | "L2";               // L3 and L4 never reach the registry
  approval: "none" | "card" | "card_step_up";
  dataClasses: readonly string[];
  personal: "none" | "pii";               // "special" never reaches the registry
  minors: boolean; consent: string | null;
  channels: readonly AssistantChannel[];
  audience: readonly string[];
  entitlement: { app: string | null; module: string | null; flag: string | null };
  eval: string;
  hash: string;           // of the declaration; drift-checked
}
```

#### 4.5 How a channel filters (server side, on every turn)

The offered list is computed on the server for each turn, never cached, never from the message or tool input. In
this order:

1. the registry entries whose `channels` include the channel;
2. the **channel policy**, owned by the core, one table:
   - `email`: reads only. No write kind is offered, a forced write is refused as a tool not offered, and identity
     never issues a write session for an email grant (ACA-2738, CTO ruling 4, 30 Nov);
   - `whatsapp`, `telegram`, `apple`: writes only through the linked chat's write grant after Approve and a fresh
     step-up (ACA-2718);
   - `mcp`: the connector grant's scopes (ACA-2716) and the academy's tool switch (`ai.academy.tools`); paying,
     refunds, permissions, exports, mass messages and deletes are never scopes;
   - `widget`: as `in_app`, except that on a host with `canApprove: false` an approval becomes "approve in the
     console / in the app" (ADR 0083); signed out, the widget gets no registry entry at all, only public pages;
3. the product's entitlement (`assertApp`), the module flag for the academy, the entry's feature flag,
   `ai.tools.generated` and the academy's own list (`ai.tools.generated.on`);
4. the caller's permissions from their AuthData, their AI permissions, the academy's AI policy for their roles;
5. the exclusions: a role with no AI; consent missing for a `minors` entry; the risk policy (reads L0 to L1, drafts
   to L2, acts L2 behind the card).

### 5. Filtering is on the server, for every kind

- The client never decides what a caller may see. The signed-in config payload (`GET /me/config`,
  `services/platform/config`) adds the **visible contribution ids** per kind, computed on the server from the same
  generated registries and the caller's permissions, the academy's entitlements, module flags and feature flags,
  and the active scope. A shell renders what is both in its generated registry and in that answer; it never
  recomputes a permission (AGENTS rule 5).
- The contributed action or query still checks its own permission, tenant and scope on every call. Hiding is
  presentation; the action's check is the guard.
- Locale namespaces are the one kind that is not filtered by permission: words are public text, bundled per surface,
  and carry no personal or sensitive data (section 10.1).

#### 5.1 One deviation from Stackra

Stackra ADR 0360 decision 4 makes every user action a tool by default (`tool: false` to opt out). Academorix keeps
**opt-in**: an action is a tool only with an `ai` block, and every tool is off until the academy lists it and the
owner's flags are on (ADR 0054; the owner, 16 Nov: "never propose exposing every action to the AI"). Reason:
children's data and the legal terms for AI (legal v1.0.2, the DPIA addendum). This is flagged to the owner as a
deviation, per the 29 Nov ruling.

### 6. Security

- **Authorization stays in the owning module's action.** Tenant and scope come from the session (identity's
  `switchTenant`, the academy host hint checked against the caller's memberships, ADR 0014); a contribution, an
  `ai` input or a page never names a tenant, academy or scope, and gen refuses one that does. The server re-checks
  inside the action on every call, also for a tool call and a widget's page context.
- **Special-category data never reaches a model.** Gen refuses an `ai` block on an action that is `meta.sensitive`,
  that belongs to a never-tool service (`care/medical`, safeguarding in `care/safety`, `comms/messaging` bodies,
  pickup people, documents, `platform/ocr`), or whose input or output names a never line (consents, custody, medical
  notes, identity documents). The denylist test of ADR 0054 runs over the generated registry. The same lines hold
  for every other kind: no personal data in a command label, a menu, a search subtitle beyond what the caller's list
  shows, or a notification preview of safeguarding.
- **A module only contributes about its own data.** The boundary check (section 7) refuses an `ai` block, a widget,
  a report or a search provider whose action or query is not in the declaring module's own unit.
- **Audit.** The core records every tool call with ids only (who, tool, channel, outcome, the approval id); the
  module's action records its own audit line as today. Neither records a value of special-category or free text.
- **Approvals and step-up flow through the generic core.** The core builds the card from the registry entry and the
  module's answer; the approval token is single-use and bound to the tool, the exact arguments and the person; the
  module's action re-checks the `ConfirmedWrite` and uses the token's Idempotency-Key, so a replay writes once and
  the model can never approve its own write. `card_step_up` entries need a fresh step-up through identity before the
  write session opens. L3 and L4 actions are never tools.
- **Minors.** A `minors: true` entry is offered only with the academy's AI switch on and the guardian's consent
  (legal v1.0.2), never to an athlete under 18 as the caller, and its wave gets an adversarial verify.
- **Generated tools stay behind the privacy review** (owner, 16 Nov): moving a tool to the registry changes where it
  is declared, not whether it is on.

### 7. The boundary check: `contribution-boundaries`

A repo-check adapter, `tools/scripts/checks/contribution-boundaries.mjs` (after Window B,
`academorix check contribution-boundaries` in `packages/academorix/cli`), beside `product-boundaries`. It blocks
from the first wave, against a baseline that may only shrink (the ACA-2850 rule 1 policy). Rules:

| Rule | Fails when |
| --- | --- |
| `assistant-imports-domain` | a file of `services/insights/assistant` imports anything but its own core, `services/platform/ai`, `.generated/` registries and products' `./contracts` entries (no service folder, no `@academorix/domain` rule module of a product, no `~encore/clients` of a domain service outside the generated dispatcher) |
| `shell-imports-module-internals` | a shell (an app, or a host service: settings, notifications, search, set-up) imports a module's internals instead of a generated registry or a product's public entry |
| `central-list` | a shell or shared file lists items that belong to another module (each inventory row is baselined and must reach zero) |
| `contribution-duplicate-id` | one key or one tool name is declared twice, or is both in a generated registry and in a remaining hand list |
| `contribution-foreign-data` | a contribution's action or query is not in the declaring module's own unit, or its data classes are not owned by that product (from the product manifest) |
| `contribution-unowned` | gen cannot determine a contribution's owning module (Stackra ADR 0111 enforcement) |
| `ai-never-line` | an `ai` block on a sensitive action, a never-tool service, a special field, or with L3 / L4 risk |
| `edge-host-two-owners` | two units' `edge:` blocks claim one host, family, route pattern, or the slug or custom-domain catch-all in one environment (section 9.2) |
| `edge-hand-host-list` | a host list is written by hand outside `.generated/edge/` (section 9.5) |
| `locale-foreign-namespace` | code in one module reads a key of a namespace another module owns: a key literal or typed key path (`I18n.<ns>…`, `"<ns>::…"`), or an import of another unit's `assets/lang`; a `public` namespace (section 10.3) and a key handed over by a generated registry entry are allowed |
| `locale-undeclared` | an `assets/lang/<locale>/<namespace>.json` with no declaration, a declaration with no English file, or a language file with keys the English file does not have |

`turbo boundaries` tags back the import rules at package level. CI runs the check on every pull request; the hourly
gates do not change.

### 8. What stays where

- The platform keeps the engines: the settings store and chain, the notification dispatcher, the search fan-out, the
  requirements state, the AI core, the shells' chrome.
- Shared kits stay shared: `@academorix/emails` (brand components), `@figentra/pdf`, `@academorix/ui`, the hit and
  card shapes in `@academorix/domain`.
- A product's contributions live in its own units and travel with them in a carve (ACA-2850's carve test builds each
  product alone, its registries included).

### 9. Edge needs: each unit declares what it needs from the edge (ACA-2962)

The same rule, applied to infra. The edge Worker is a shell: it keeps its engine (host resolution, dispatch by
service binding, the maintenance switch and the outage page, the branded 404) and keeps **no host list**. Each
runway unit (an app or a service with a `runway.yaml`) declares what it needs from the edge; runway generates the
edge table; the edge bundles it.

#### 9.1 The `edge:` block in `runway.yaml`

A new optional block in the runway v2 schema (`ci/schemas/runway.v2.schema.json`, which sets
`additionalProperties: false`, so the schema gains the block before any unit uses it). Literals only, per
environment (`staging`, `production`), declared by the unit that serves the host:

| Field | Meaning | Replaces |
| --- | --- | --- |
| `hosts` | exact hosts; families (`suffix`, `join` `.` or `-`); `slug: true` for the `<slug>.academorix.com` catch-all; `customDomains: true` for academies' own domains. Only one unit may claim `slug` or `customDomains` in an environment | `TABLES.exact`, `families`, `slugApp`, `customDomains` (row 27); the unit's `environments.<env>.hosts` (row 32), which becomes derived |
| `routes` | the zone route patterns, each with `probe`, `expect` (`2xx-3xx`, `404`, `below-500`), `zone` when not the main zone, and a state: `owned` (attached to the edge), `declared` (catalogued, not attached), `retired` | `ROUTES` (row 27), `OWNED` (row 28), the `declared-*` blocks (row 30) |
| `fallback` | where a route goes when it is taken off the edge: `custom_domain` (no Worker, the unit's own Custom Domain answers) or a Worker name | `EdgeRoute.fallback` |
| `binding` | the service binding name; derived from the unit when omitted | `BINDINGS` |
| `access` | `none`, or the Cloudflare Access need: the Access application and policy by name (never an id, token or secret), and the break-glass path | today's knowledge in `apps/operator/worker/access.ts` and the runbook |
| `maintenance` | `switch` (answers the outage page while maintenance is on), `never`, or `own_page` (the academy websites) | `SWITCHED_APPS`, `NEVER_SWITCHED` (row 31) |
| `headers` | response headers the edge adds or strips, by name (for example `X-Robots-Tag` on staging) | nothing yet: only the edge's own pages set headers (`src/index.ts`); a unit cannot ask for any |
| `cache` | cache rules per path prefix (`bypass` or a TTL); never on an authenticated path, and the generator refuses one | nothing yet: only the edge's own pages set a cache rule (`src/index.ts`) |
| `redirects` | permanent host → host redirects (`docs.` → `help.`) | `TABLES.redirects` |
| `reserved` | hosts the unit reserves that nobody serves yet (branded 404 from the edge) | `TABLES.reserved` |
| `excluded` | hosts that stay out of the edge (the Encore gateway's `api.`, downloads, assets, investors), declared by the unit that serves them | `EXCLUDED_HOSTS`, `EDGE_EXCLUDED_HOSTS` (rows 27, 30) |

Not declared, because Cloudflare already knows it: whether a unit's Worker exists in an environment
(`PENDING_WORKERS`, read at deploy time as `tools/scripts/cf-edge-bindings.mjs` does today) and what is still
attached (section 9.3). `PLATFORM_SUFFIXES` (rows 27 and 33) becomes one generated constant that the edge and the
console both import.

#### 9.2 Runway generates `.generated/edge/`, with one host, one owner

- One runway step, `runway gen edge [--check]` (on today's `tools/scripts/runway-lib.mjs` and `check-runway.mjs`;
  after Window B, the CLI's runway commands), reads every unit's `edge:` block and writes `.generated/edge/`:
  `table.<env>.json` (the host table and routes in the shape `table.ts` exports today), `bindings.<env>.json`, the
  `declared-*` route blocks the edge's `wrangler.jsonc` reads, and `manifest.json` (a version, a content hash, and
  the owning unit of every host and pattern).
- **One host, one owner** runs at gen time and fails the build when two units claim the same host, family, route
  pattern, or the slug or custom-domain catch-all in one environment (`edge-host-two-owners`, section 7). It is
  today's `tools/scripts/edge-domain-check.mjs` static mode moved onto the declarations. The same step also fails
  when a unit's `wrangler.jsonc` `custom_domain` entry names a host its own `edge:` block does not declare.
- `--check` fails CI when the committed `.generated/edge/` is stale, like every other registry in section 3. Gen
  never calls Cloudflare and needs no credential.

#### 9.3 Detach-pending comes from Cloudflare's live state

- `DETACH_PENDING` (row 29) is deleted, not generated. At deploy time the edge job reads the zone's Worker routes
  and every Worker's Custom Domains with the deploy's own token, **read-only** (GET only), and computes the hosts the
  edge owns that an app Worker still also serves. The answer goes into the deploy log and the job summary and is
  never committed.
- The rule stays the runbook's: in production a host may be attached twice only during the 24-hour watch after its
  move, timed from the move's deploy record. After the watch the next edge deploy fails and names the host, until
  the detach change (the app's `custom_domain` entry out of its `wrangler.jsonc`) lands. In staging the pending
  hosts are reported until the owner's runbook steps are done. The tool never detaches anything itself.
- Gen, unit tests and the static check never read Cloudflare. The live read happens only in the deploy job.

#### 9.4 The edge bundles the generated table; a signed KV copy only for fast switches

- The edge **bundles** `.generated/edge/table.<env>.json` at build time. That copy is the one reviewed in the pull
  request, tested (`host-matrix.json`, `edge.test.ts`, the browser specs) and approved for production through
  `approve-production`. It is the source of truth and always the fallback.
- A **signed, versioned copy in KV** serves only fast switches (a host back off the edge, a unit out of maintenance
  mode), so a switch does not wait for a rebuild, as the maintenance switch works today. It sits under its own key
  beside the maintenance keys (which do not change). It holds only a table that gen produced from a reviewed commit,
  with its version, its content hash and a signature. It is **written only by the deploy job with the deploy token**:
  no person, no Ops screen and no other Worker writes it, and in production the same `approve-production` approval
  applies.
- The edge accepts the KV copy only when the signature verifies against the public key bundled with it, the version
  is newer than the bundled one, and the table passes the same one-host-one-owner validation. It reads KV at most
  once per 15 seconds per isolate (as `maintenance.ts` does) and keeps the last good copy; a missing, unreadable,
  older or badly signed copy means the bundled table answers. The signing key is a CI secret whose name is chosen in
  the build and whose value a human sets.
- R2 is not used: it is for files. KV is for small config read at the edge.

#### 9.5 Hand-written host lists cannot come back

`edge-hand-host-list` (section 7) fails when, outside `.generated/edge/` and test fixtures:

- a hostname under our zones (`academorix.com`, `academorix.site`, `academorix.online`, `academorix.app`,
  `academorix.dev`) appears as a literal in the edge's source or in the edge deploy and check scripts
  (`tools/scripts/cf-edge-routes.mjs`, `cf-edge-bindings.mjs`, `edge-host-check.mjs`, `edge-domain-check.mjs`);
- a constant named like today's lists (`OWNED`, `DETACH_PENDING`, `TABLES`, `ROUTES`, `EXCLUDED_HOSTS`,
  `PENDING_WORKERS`, `SWITCHED_APPS`, `NEVER_SWITCHED`) is declared again;
- the edge's `wrangler.jsonc` carries a route pattern that is not generated.

Its baseline is rows 27 to 33 and reaches zero in the edge wave (section 11).

#### 9.6 What does not change

- A production change is still a pull request plus the owner's approval (`approve-production`); a declaration is
  the change, never a KV write by hand.
- An unknown host gets the safe default, the branded 404. `api.` stays DNS-only, never through a Worker.
- The maintenance switch (its KV namespace, its two keys and their writers) and the Ops Worker's own Access check
  on every request stay as they are. The `access` field declares the need and the deploy job reports a host whose
  Access application is missing (read-only); creating an Access application stays a separate step.

### 10. Locale namespaces: each module owns its words (ACA-2963)

The same rule, applied to text. ADR 0085 decides the i18n **system**: one `@academorix/i18n` for every runtime (with
its `./edge` entry), the one locale list, `negotiate()`, the formats, the fonts, the pseudo-locale, the coverage
ratchet, the translation track and the guards against inline translations, hand-written locale lists, home-made
Accept-Language parsers and right-to-left lists. This section decides only how a module **contributes** its words,
how gen indexes them, and how one module is kept out of another's words. Where the two meet: the catalogue index of
section 10.2 is the one input ADR 0085's loaders read, and ADR 0085 keeps no second list of namespaces.

#### 10.1 The declaration

- **The words** sit in `assets/lang/<locale>/<namespace>.json` at the unit's root (the repo-layout standard and
  Stackra ADR 0080), nested by path, ICU messages. English is the source and is required; any other language may
  hold part of a namespace, and a missing entry falls back along ADR 0085's chain. A regional overlay holds only the
  entries that differ.
- **The declaration** is one `<namespace>.locale.ts` in the module (`defineLocaleNamespace({...})`; Window C
  converts it to Stackra's class form), literals only:

| Field | Meaning |
| --- | --- |
| `id` | the namespace: `<module>` by default, unique in its product; its full id is `<product>.<module>`, or `<product>.<module>.<part>` when a module splits a large namespace (for example its legal texts) |
| `surfaces` | where it is loaded: `console`, `mobile`, `ops`, `oversight`, `desktop`, `sites`, `web`, `docs`, `emails`, `pdf`, `push`, `assistant`, `server`, `edge`; gen bundles it only there |
| `visibility` | `module` (the default: only the owning module's code names its keys) or `public` (section 10.3) |
| `legal` | the keys that are legal or consent text and the rule that holds them (for example ACA-2125's English-only data-hosting claims); the coverage ratchet, the review packs and the legal-text tests read this instead of `check.config.json`'s central list |

- **Keys in code** are `<namespace>::<path>` through gen's typed tree (`I18n.<namespace>.<path>`), never a free
  string. A shell shows a contribution's text from the key its registry entry carries (a menu's or a command's label,
  a notification's title, a widget's heading); that key is the owning module's, and the shell never writes it.
- **Not catalogue entries:** the academy's own words for its levels (`tenantLabelOverrides`, runtime tenancy data),
  and a record's own per-locale text (a programme or product name: a translated field on the record, Stackra
  ADR 0162).
- **No personal data in words.** A name, a date or a child's detail is an ICU argument filled at render time.
  Catalogues are public text bundled to clients and never filtered by permission, so they carry no academy name, no
  tenant-specific word and nothing that would matter if a family app bundle held it.

#### 10.2 Gen builds the catalogue index and the bundles

- The `contributions` step (section 3) reads every declaration and every `assets/lang` file and writes the
  **catalogue index**, `.generated/registries/locale-namespaces.json`: per namespace its owning product, unit and
  module, its surfaces and visibility, the locales present with their entry counts and coverage against English, its
  legal keys, and a content hash per file.
- **Per shell** it writes the loaders in the shell's own `.generated/` (in `#stackra/i18n` after Window C): the
  namespaces whose `surfaces` name that shell and whose product the shell registers, the shell's own chrome
  namespace and the `public` ones. One bundle per surface, split per namespace: the edge loads only the edge pages'
  words, the family app does not carry the console's, and a carved product takes its words with it.
- `--check` fails when the index or a loader is stale. Gen refuses, for every namespace (today's
  `oversight-catalogs.mjs` rules, generalised): an entry a language has that English lacks, an ICU message whose
  arguments differ from English, plural categories the language does not have, and a namespace id declared twice
  (`contribution-duplicate-id`).
- The coverage reports (`readiness.mjs`, `tracker.mjs`, the review packs, `locale-coverage-baseline.mjs`) read the
  index instead of the flat files. A move never changes a language's coverage numbers.

#### 10.3 Public namespaces

Some words every surface needs: common actions (Save, Cancel), error codes and validation messages, status words,
the locale names. Each such namespace is declared `public` by the platform module that owns it (the i18n package
for the common words and locale names, the error contract's module for the error codes). `public` is a short,
reviewed list read from the index; a new public namespace is an ADR 0085 change the CTO reviews. A product's own
words are never public: a word two products both need is either a platform common word or written in each
product's own namespace.

#### 10.4 The boundary

`locale-foreign-namespace` and `locale-undeclared` (section 7). A module shows another module's text only through
that module's contract (a label its query returns) or a generated registry entry; it never names another module's
key, and it never imports another unit's `assets/lang`. The assistant follows the same rule: the approval-card
wording (row 38) moves to the module whose action the card approves, and the card takes the key from the registry
entry. Server-side text (notifications, emails, PDFs, push, SMS and WhatsApp templates, export headers, error
messages) is rendered from the owning module's namespace in the recipient's language, chosen by ADR 0085's
`negotiate()` chain.

### 11. Migration plan

**Before:** Window B merged (files move), the gen registry of Window C available. Nothing moves before that. The
edge wave (below) needs only Window B, because runway's generator exists today. ADR 0085's first steps (the `./edge`
entry and `negotiate()`) do not wait for this ADR.

**Wave 0, the mechanism (no product moves):**

- the `contributions` gen step, per-unit outputs and the aggregate, `--check` in CI;
- the declaration types for every kind in section 2, and `meta.ai` on the kit;
- the visible-ids answer in `GET /me/config`;
- the assistant's registry reader and generated dispatcher beside today's hand list;
- `contribution-boundaries` with today's baseline (the inventory rows), blocking new entries only;
- the locale namespace declaration, the catalogue index and the per-shell loaders beside today's flat catalogues
  (the loaders read the generated namespaces and the flat files, and `contribution-duplicate-id` fails a key that is
  in both); `locale-foreign-namespace` and `locale-undeclared` with rows 34 to 38 as their baseline; and a
  read-only **key-ownership map**: every flat key, the files that read it, and their units and modules from the
  product map (see "Locale namespaces in the waves" below);
- a **parity snapshot** per kind: the ids each shell shows for a fixed set of personas, written before the first
  wave and compared after every wave.

**Then one product per wave,** in this order (ACA-2959's order, with the kernel first because it hosts the
registers):

| Wave | Product | What moves (main items) | Children's data |
| --- | --- | --- | --- |
| 1 | platform and id | settings list (row 1) generated; identity, tenancy, notifications, config, support, ai, files, forms, verification contributions; the host services read registries | yes (account, members): adversarial verify |
| 2 | academorix (core academy) | people, scheduling, attendance, development, reports, marketing, messaging settings pages, nav, routes, commands, reports, widgets, search, requirements, notifications, emails; the AI tools of rows 16 and 17 for these modules | yes: adversarial verify |
| 3 | pay | commerce and finance contributions; booking, billing, invoice and reminder tools; the 5 MCP billing tools | yes (family billing): adversarial verify |
| 4 | care | safety, documents, medical contributions (pages, notifications, requirements, the dashboards); no AI tool can move here, by section 6 | yes, special category: adversarial verify |
| 5 | venue and planner | facilities contributions; `venue_bookings`, `venue_occupancy` | no |
| 6 | vision | video-analysis contributions; `video_match_stats`, `video_match_events`, the facts builders | yes (match footage of children): adversarial verify |
| 7 | studio | Studio contributions; `my_boards`, board facts | yes (boards name players): adversarial verify |
| 8 | competitions | competitions contributions | yes: adversarial verify |
| 9 | shop | shop contributions, the order search | no |
| 10 | sites | sites contributions (website settings pages, widgets, the academy site's assistant entries) | no |
| 11 | desk, showcase, community, workforce | each one's contributions; front-desk tools | yes (desk, community): adversarial verify |
| 12 | oversight | Oversight's own shell and contract package (ADR 0060) register the same way | no child's name by design (ADR 0061); verify the suppression stays |

**The edge wave (E), beside the product waves.** It needs only the Window B merge (runway's generator exists
today, so it does not wait for wave 0) and should land **before ACA-2928 w3**, so that w3's host moves (auth., go.
and the academy hosts) are declarations in the console's `runway.yaml` instead of edits to `owned.ts`. If w3 has
to go first, its moves are hand edits and wave E's parity snapshot takes them in. Risk HIGH (production routing).
Steps:

1. the `edge:` block in the runway v2 schema; `runway gen edge` and `--check`; `edge-host-two-owners` blocking;
2. each unit's `edge:` block written from rows 27 to 33, and a **parity test**: the generated table resolves every
   host of `apps/edge/test/host-matrix.json` (plus the reserved, excluded, slug and custom cases) exactly as the hand
   table does, in both environments, on every pull request until the switch;
3. the deploy job computes detach-pending from the live read (section 9.3), first in report mode beside
   `DETACH_PENDING`, until the two agree;
4. **the switch, one commit per environment, staging first:** the edge imports the generated table, and `table.ts`
   loses its lists, `owned.ts` and `detach.ts` are deleted, the `declared-*` blocks are generated, and
   `edge-hand-host-list` goes from report to blocking. No commit has the hand table and the generated table both
   live. Production follows with the owner's approval, after the staging watch;
5. the signed KV copy (section 9.4) last, once the bundled table is live in production; until then a fast switch is
   a normal edge deploy.

Its verify (on Lukas's test track, as for every HIGH item): the parity test in both environments; two units
claiming one host fail gen; a stale `.generated/edge/` fails `--check`; a KV copy with a bad signature, an older
version, a duplicate host or no key falls back to the bundled table; KV unreadable keeps the last good copy;
maintenance mode switches exactly the hosts it switches today; Ops still needs Access on every path; an unknown host
still answers the branded 404.

**Done for wave E:** rows 27 to 33 are generated or gone; `edge-hand-host-list` is blocking at a zero baseline;
detach-pending is computed only from the live read; the edge serves the bundled generated table in staging and in
production; a host moves by changing one `runway.yaml`.

**Locale namespaces in the waves (ACA-2963).** They ride the product waves; there is no separate words wave.

1. In each product wave, the product's keys leave the flat catalogue (row 34) for its modules' `assets/lang`, using
   the key-ownership map: a key one module reads goes to that module; a key several modules read is decided in the
   wave (a platform `public` word, or one copy per module); a key nothing reads is listed for the CTO and deleted
   only with his yes.
2. One commit per namespace moves its keys **in all 15 languages at once** (never English alone), rewrites the reads
   to the typed key, and deletes the keys from the flat files.
3. A **catalogue parity check** runs on every move: per language, the merged catalogue (generated plus flat) renders
   the same messages as before through the key rename map, the counts match, and the locale-coverage ratchet holds.
   The legal-text tests in `packages/figentra/i18n/src/check/` (family consent wording, data-hosting claims, the AI
   notices) move with their namespace and stay green.
4. Words are not children's data, so a words move adds no adversarial verify of its own; the wave's verify covers its
   other kinds as before.
5. The translation track of ACA-2963 (about 106,000 missing entries) is not blocked: a translation lands in whichever
   file holds the key at that time, and a move carries every language. A namespace move and a translation batch for
   the same keys never ride the same train.
6. The other catalogues follow their owners: Oversight's (row 35) moves unchanged into the Oversight units in wave
   12; the landing's (row 37) in wave 10 with sites; the emails' word table (row 38) splits by template as the
   templates move (row 14); the assistant's approval words go to each approving module in that module's wave; the
   edge's state page and outage words become the edge's own chrome namespace in wave E or with ADR 0085's `./edge`
   entry, whichever lands first.

**Done for locale namespaces:** the flat `locales/<code>.json` files are gone (only `public` platform namespaces
remain, as namespace files); rows 34, 35, 37 and 38 are generated or gone, and row 36 keeps only the locale list
(its scopes and legal keys come from the index); `locale-foreign-namespace` and `locale-undeclared` block at a zero
baseline; every shell loads only the namespaces the index gives it; no language's coverage went down.

**Side by side, never registered twice:**

- In a wave, each item moves in one commit: the declaration is added in the module and the hand entry is deleted in
  the same commit. A shell's registry is `generated ∪ remaining hand list` only while the hand list is non-empty, and
  `contribution-duplicate-id` fails the build if a key or tool name is in both.
- For AI tools on children's data the switch is a flag, not a second registration: the registry builder takes each
  tool name from exactly one source, picked by the wave's flag `contributions.<product>` (for example
  `contributions.academorix`), read on the server. Off (the production default until the wave is verified) serves
  the hand-written tool; on serves the module's. A test asserts the offered list never holds a name twice in either
  state. The hand-written file is deleted in the wave's last commit, after the flag is on in production with the
  owner's yes.
- The tests move with the item: each hand tool's tests (`role-set.test.ts`, `role-set-world.test.ts`, the evals and
  their planted names) become the module's tests and must stay green; the eval set and the denylist run over the
  generated registry.

**Done for a wave:** the parity snapshot is unchanged (same ids, same counts, same visibility for every persona);
the product's inventory rows are gone from the hand lists; its tests and evals are green in the module;
`contribution-boundaries` baseline went down by the wave's rows; for children's data, the adversarial verify passed
(isolation across academies, a caller without the permission, a guardian without consent, an under-18 caller, every
channel, a replayed and a self-approved write, planted names that must never reach the model).

**Done for the programme:** the assistant has no domain tool, rule or facts file; chat, MCP and the widget read one
registry; no central file lists another module's items (every inventory row is generated or gone); every word lives
in its owning module's namespace;
`contribution-boundaries` is green at a zero baseline; ACA-2850's carve test builds each product with its own
contributions.

## Alternatives considered

1. **Keep the hand-written tools and lists (today, ADR 0054's tool set).** Rejected: the assistant and the shells
   carry other products' logic (the owner's rule), every module change touches two or three places, and no product
   can be carved.
2. **Every action is a tool by default (Stackra ADR 0360 decision 4).** Rejected for Academorix: children's data and
   the AI legal terms; kept opt-in (section 5.1).
3. **Runtime registration** (each service registers its items at start, or publishes them to a registry service).
   Rejected: spec 049 already chose no runtime registration; a build-time registry is reviewable, drift-checked and
   the same in every environment, and Encore stays one app.
4. **Runtime micro-frontends for screens.** Rejected by ACA-2850 rule 6: build-time packages.
5. **A mechanism per kind** (settings its own, commands ACA-2856's own, AI its own). Rejected: the kinds share
   ownership, gen, the check, the server filter and the carve; one mechanism is one thing to learn and verify.
6. **The assistant calls any catalogued endpoint without a declaration** (a generic HTTP tool over
   `docs/api/actions.json`). Rejected: no curation, no model view, no place for the minors rules.
7. **One shared "contributions" package that every module edits.** Rejected: it is today's central list under a new
   name.
8. **Keep the edge's hand tables and check them harder** (today's `edge.test.ts` and `edge-domain-check.mjs`).
   Rejected: every host is still written three times (the edge, the app's `wrangler.jsonc`, its `runway.yaml`), and a
   host move stays an edge change instead of the owning unit's.
9. **KV (or a registry service) as the edge table's source of truth.** Rejected: a KV write is not reviewed, tested
   or approved like a pull request, and production routing would change without the owner's approval. KV holds only
   a signed copy of a reviewed table, for fast switches, with the bundled table as the fallback.
10. **R2 for the edge table.** Rejected: R2 is for files; a small config read on every isolate belongs in KV.
11. **Keep `DETACH_PENDING` by hand, with the check that fails when it goes stale.** Rejected: Cloudflare already
    holds the fact; a hand copy is one more list to keep and the owner's question was why it is kept by hand.
12. **Keep one flat catalogue per language, keyed by shell (today).** Rejected: no product can be carved with its
    words, a module's text is split across `console.*`, `mobile.*` and `ops.*`, every surface loads every word, and a
    reviewer can't see a module's text in the module.
13. **One namespace per shell** (`console`, `mobile`, `ops`, as `split-catalogs.mjs` would cut today). Rejected: it
    files the words by who shows them, not who owns them, so the same module's text stays in three places.
14. **A translation service as the source of truth, fetched at run time.** Rejected: unreviewed text would reach
    production without a pull request, offline and edge use would need a network call, and the drift checks would
    have nothing to compare. A translation service may later sync to and from the namespace files; the files stay the
    source.
15. **Every namespace readable by every module.** Rejected: it is today's shared catalogue under a new layout; a
    module would come to depend on another's wording. Only the short `public` list is shared.

## Consequences

- A module's whole surface is reviewable in the module, and a reviewer can refuse an item declared outside its
  owner (Stackra ADR 0111).
- Adding a menu item, a widget, a report or an AI tool needs no change to a shell or the assistant.
- The assistant gets smaller and generic; a module that leaves takes its AI tools with it, and the assistant keeps
  working on the contract client.
- Cost: every product needs a wave, and each endpoint that backs a contribution is converted to the split
  `defineAction` / `defineQuery` format in its wave (wire unchanged, generator already exists). The 638 raw `api()`
  endpoints that back nothing keep their later conversion (after launch, owner 29 Nov).
- Cost: the parity snapshot and the duplicate check add CI time; the gen step adds one drift check.
- Risk: moving AI tools near children's data. Mitigated by the flag per wave, the adversarial verify, and the
  unchanged denylist and evals.
- Window C must keep the fields when it converts `define*` to Stackra classes; this ADR's tables are the field list.
- The widget ADR 0083 and ACA-2856 read their lists from this mechanism instead of building their own.
- The edge: a host move is a one-line change in the owning unit's `runway.yaml`, reviewed with that unit; two
  owners for one host are caught at gen time instead of in production; the detach watch can't go stale. Cost: the
  runway schema grows a block, the deploy job gains a read-only Cloudflare read, and the signed KV copy adds a
  signing key and a verification path to the edge's request path (read at most once per 15 seconds per isolate).
- Risk: production routing. Mitigated by the parity test, staging first, one environment per switch commit, the
  owner's approval for production, and the bundled table as the fallback for every KV failure.
- Words: a module's text is reviewed and translated in the module, a carved product takes its words with it, and
  each surface loads only its own namespaces (the edge and the family app get much smaller catalogues). Cost: about
  38,000 keys in 15 languages are rekeyed over the waves, every read is rewritten to a typed key, and the parity check
  and index add CI time. Risk: a lost or mistranslated message in a move. Mitigated by moving all languages in one
  commit, the parity check, the unchanged coverage ratchet and the legal-text tests.

## Revival trigger

Revisit if Stackra's gen changes how it records contributions (ADR 0111 or 0350 amended), if the owner moves to
"every action is a tool by default", or if a product is carved out and a shell must read a published registry from
another repository at run time (Figentra OS registry, Stackra ADR 0436). For the edge: revisit if Cloudflare's
precedence between a zone route and a Custom Domain changes (ACA-2032), or if the edge moves off Workers routes. For
locale namespaces: revisit if ADR 0085 is amended to a different catalogue layout, if Stackra ADR 0080 changes its
catalogue or key form, or if a translation service becomes the source of truth.
