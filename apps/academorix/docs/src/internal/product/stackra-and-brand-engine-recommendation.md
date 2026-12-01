# Recommendation: Stackra UI, `@stackra/panel` and brand-engine

- Date: 2026-11-13. Written for the console revamp (`cbc6fc6270:docs/plans/console-revamp-2026-11-13.md`).
- The owner named three outside codebases: "Stackra UI" (with an empty "ui-pro"), "brand-engine" and
  `@stackra/panel`, a console builder. This page says what each is today, what Academorix could take, what it
  would cost, and what to do.
- Everything was read on this machine, read only, on 2026-11-13. Nothing was built, installed or run from
  those folders. Test counts are counts of test files, not results.
- An earlier comparison of Academorix parts against `@stackra/ui` is in
  `cbc6fc6270:docs/plans/ui-component-map-2026-11-11.md`, section 6. This page builds on it and does not repeat it.

## Summary

| Codebase | What it is | Real state | Take | Recommendation |
| --- | --- | --- | --- | --- |
| `@stackra/ui` | Figentra's own design-system components on free HeroUI v3 and HeroUI Native | large and three weeks old; tests not proven; main CI red since 2026-10-31 | ideas, and a few small patterns | **Borrow the idea only** now. Look again after the pilot |
| `ui-pro` folder in Stackra core | an empty folder | 6 folders, 0 files, not tracked by git | nothing | **Leave** |
| `@stackra/tokens` (found beside Stackra UI) | theme schema and the renderer that already produced our brand stylesheet | 155 source files, 29 test files | code: the HeroUI radius role rules and the glass fallbacks | **Borrow the code** for PR R1-01, by copy, with the licence note |
| `@stackra/panel` | the console builder: declare a resource once, one renderer draws list, view, create and edit | 528 source files, 145 test files; depends on 25 other Stackra packages and the Stackra code generator | the idea | **Borrow the idea only.** Build our own declared pages after the pilot |
| `@stackra-pro/builder-studio` | paid editor screens over the free builder kernel | 37 source files, version 0.1.0, licence still a draft | nothing now | **Leave** until the form and automation builders are planned |
| brand-engine, `brand/` | the Figentra brand repository: 18 brands, engine, CLI | active; Academorix brand approved; its tokens differ from what the product ships | the source of truth for the radius scale; nothing to install | **Leave the pull for after the pilot.** Fix the drift first |
| brand-engine, `brand-kits/` | the generated kits, Academorix among them | the product's brand files come from here; cannot be rebuilt on this machine; no remote | what we already have | **Keep as is.** Back it up. Do not regenerate before the pilot |

## Where they are

| Name | Path | Git |
| --- | --- | --- |
| Stackra core | `/Users/akouta/Projects/figentra/stackra/core` | `figentra/stackra`, branch `main` at `93d63bb6` (2026-11-10), 10 commits behind its remote |
| Stackra UI | `.../stackra/core/packages/design-system/ui` | last change 2026-11-10 |
| ui-pro | `.../stackra/core/packages/design-system/ui-pro` | not tracked |
| Stackra tokens | `.../stackra/core/packages/design-system/tokens` | last change 2026-11-09 |
| Stackra panel | `.../stackra/core/packages/experience/panel` | last change 2026-11-09 |
| Stackra Pro | `/Users/akouta/Projects/figentra/stackra/pro` | `figentra/stackra-pro`, `9c99daf` (2026-11-03), 4 behind |
| Brand repository | `/Users/akouta/Projects/brand-engine/brand` | `figentra/brand`, detached at `31386d84` (2026-11-04) |
| Brand kits | `/Users/akouta/Projects/brand-engine/brand-kits` | its only remote is a local bundle file; 10 commits ahead of it; head `5d6932c` (2026-11-10) |

The paths were recovered from the session transcript, where the owner pasted them. brand-engine also holds
`partnerships` and `video-production`, which are not part of this question.

## Stackra UI

### What it is

`@stackra/ui` 0.32.0, MIT, copyright Figentra Technologies FZ-LLC. One component contract with two
implementations: `./react` on HeroUI v3 and `./native` on HeroUI Native with Uniwind. Components take data as
props (`items`, `options`, `tone`) where HeroUI uses compound children.

### Real state

| Fact | Value | Source |
| --- | --- | --- |
| Size | 3,774 TypeScript files, about 139,500 lines without tests | counted in the folder |
| Component folders | 326 for the web, 306 for native | counted |
| Showcase registry | 304 entries, 186 marked "new" | `packages/design-system/showcase` |
| Test files | 855 | counted, not run |
| Age | first commit 2026-10-23, 128 commits | git log |
| Tests | "not proven": the repository's own state file says CI runs no tests and none are recorded | `STATE.md`, 2026-11-07 |
| CI | red on `main` since 2026-10-31 | same file |
| Published to | Figentra's own registry, `npm.stackra.figentra.com`, not npmjs | README |
| Needs | 8 other `@stackra/*` packages (config, container, contracts, i18n, icons, shortcuts, tokens, validation), `@heroui/react` 3.2.7 or later, Lucide icons | `package.json` |

The state file is six days older than the checkout, and versions moved from 0.18 to 0.32 in between. So the
project moves fast and its own record lags.

### What Academorix could take

It has parts the revamp needs: app shell, sidebar, page header, command palette, notifications panel, task
tray, data table with saved views, filter bar, bulk action bar, dashboard grid, widget frame, kiosk surface,
contextual help, coach mark, save bar, setting row, permissions matrix.

### Cost and risk

| Topic | Finding |
| --- | --- |
| Licence and ownership | No problem. MIT, and the same company owns it |
| HeroUI Pro | Direct clash. Stackra's free code never imports HeroUI Pro and rebuilds every Pro part on free HeroUI. The owner decided on 2026-11-13 to build the shell with HeroUI Pro. Using both gives two sidebars, two command palettes, two KPI parts, two sheets |
| One stack per surface | `apps/academorix/docs/src/internal/standards/ui.md` section 2 allows one component stack on the console. Stackra UI would be a second |
| API fit | Section 6 of the component map found that nearly every Academorix part has a Stackra twin but "props differ". Only five match exactly |
| What it lacks | Our confirm-by-cost parts, domain chips, eight error kinds, the picker lint, Russian, the RTL checks, Gravity icons, density across the app, the brand illustrations and avatars (same section) |
| Weight | Eight more packages, a second i18n provider, Lucide beside Gravity. The console's first load is 1269 of 1341 KiB and its total budget was raised today |
| Versions | `@heroui/react` 3.2.6 here against 3.2.7 or later there; Uniwind Pro here against free Uniwind there |
| Maturity | Three weeks old, tests unproven, API still moving |
| Timing | A component swap across 592 console files does not fit before the pilot |

### Recommendation: borrow the idea only

Do not install it for release 1. Take three ideas, in our own code:

1. Data as props for shared parts, which the console already follows by routing every part through one local
   wrapper. A later swap stays one file per part.
2. The list of shell parts as a checklist for the shared kit in the revamp.
3. The action model (an action declares what it needs and where it may appear), which the "One action system"
   board also asks for.

Look again after the pilot, with two conditions: Stackra's tests run and pass in its CI, and the owner decides
whether Academorix stays on HeroUI Pro or moves to Stackra's free rebuilds. Without that decision the two
cannot share a screen.

## The `ui-pro` folder

`packages/design-system/ui-pro` holds `assets`, `src/contracts`, `src/native` and `src/react`, all empty: 6
folders, 0 files, nothing tracked by git. There is nothing to adopt. **Leave.** The paid Stackra packages live
in a different repository (`stackra/pro`), and none of them is a component kit.

## Stackra tokens

Not named by the owner, but it sits beside Stackra UI and matters most for this revamp.

`@stackra/tokens` 0.32.0, MIT: a theme schema, a default theme, and renderers for HeroUI web CSS and Uniwind
native CSS. Our own brand file says so in its first lines: `packages/academorix/brand/assets/css/tokens.css` was "rendered
verbatim by @stackra/tokens renderStylesheet()" on 2026-09-29, by an older version.

The current version has grown the exact thing the radius plan needs. In
`src/core/functions/render-web-css.function.ts`:

| Function | Does |
| --- | --- |
| `radiusRoleRules` | puts HeroUI's button, toggle button, tabs, pagination, popovers, card, modal, toast, table, tooltip, menu rows, chip, badge and avatar on named radius roles, in `@layer components`, winning by order |
| `selectionControlRules` | keeps radio and switch round when the base radius is small |
| `structureRules` | keeps a bordered field the same height as a button |
| `materialFallbacks` | turns glass solid under reduced transparency, more contrast, or no backdrop filter |

Its comment states the same problem the owner raised: "a search field, a button and a segmented control beside
it drew three different corners".

**Recommendation: borrow the code**, by copy, into `packages/figentra/theming` in PR R1-01. Copy the selector
lists and the reasoning, not the package. Record it in `packages/figentra/theming/assets/LICENSES/NOTICE`, which
already lists vendored HeroUI material. Do not add `@stackra/tokens` as a dependency: it brings four more
Stackra packages and a second theme schema beside `semantic.ts`.

Cost: about a day inside R1-01, and our own test that the selector list matches the installed HeroUI. Risk:
the lists were written against HeroUI 3.2.x and must be checked against 3.2.6 and against HeroUI Pro, which
Stackra never covers.

## `@stackra/panel`

### What it is

The owner's "console builder". `@stackra/panel` 0.32.0, MIT. A module declares a `Resource` (one model's list,
view, create and edit pages), a `Widget`, a `Document` (a saved page or dashboard) and a `Panel`. One renderer
draws them: `ResourceListPage`, `ResourceViewPage`, `ResourceFormPage`, `Dashboard`, `SearchPalette`. It also
has saved views with grouping, totals, layout and sharing, queued export, shell slots, and actions with places
(page, row, bulk).

### Real state

| Fact | Value |
| --- | --- |
| Size | 528 TypeScript files, about 18,000 lines without tests |
| Test files | 145, not run here; same "not proven" note as above |
| Age | first commit 2026-10-25, 140 commits |
| Depends on | 25 other `@stackra/*` packages: actions, clients, container, contracts, database, model, query, iam, tenancy, navigation, experience, ui and more |
| Built around | Stackra's programming model: decorated classes, Stackra models and queries, and `stackra gen`, a generator that records each resource in a manifest |

### Fit with Academorix

Poor today. Academorix runs hand-written Encore services, typed hooks in `@academorix/api/react`, a Refine
data layer and its own packages. Panel expects Stackra models, Stackra queries, Stackra actions, Stackra
permissions and the generated manifest. Adopting it means adopting most of Stackra, on the server too. It also
renders with `@stackra/ui`, so the HeroUI Pro clash comes with it.

The canvas already takes the right line. The board "Console builder: declare a page once" says: "The first
release does not use this; pages move over after the first academy is live." It also says which pages stay
hand-made: Coach Studio, the calendar, dashboards and the Assistant.

### Recommendation: borrow the idea only

Build our own declared pages after the pilot, on what the console already has: `ResourceTable`, `CreateFlow`,
the record drawers and `defineForm`. Take these ideas from panel:

| Idea from panel | Where it lands here |
| --- | --- |
| One declaration per resource: columns, filters, form fields, actions | a `defineResource` beside `defineForm` and `defineCreateFlow`, release 2 |
| Actions declared once with their places | the action registry in PR R1-11, needed in release 1 anyway |
| Saved views that hold filters, sort, grouping, columns and layout | the list page, PR R1-12 |
| A queued export of a list | already here as background jobs |
| Shell slots a product fills | the three panel slots of the new shell (Assistant, Activity, Help) |

Do not install `@stackra/panel`. Revisit only if Academorix is ever rebuilt on Stackra as a whole, which is a
company decision and not part of this revamp.

## Stackra Pro and the builder studio

`@stackra-pro/builder-studio` 0.1.0: editor screens (block studio, form studio, automation studio) over the
free `@stackra/builder` kernel. 37 source files, 9 test files, last change 2026-11-02. The repository is
private and commercial. Its licence file is headed "DRAFT for owner and legal review". Figentra's own products
may install it under an internal licence, by its README.

The canvas has a Builders page (page, form, automation and report builders). None of it is in release 1.
**Leave** for now. When the form builder is planned, compare this package with the decision in spec 056 (D2:
build on our own versioned schema with HeroUI Pro and dnd-kit). The licence must be final first.

## brand-engine

It is two repositories in one folder.

### `brand/`: the brand repository

`figentra/brand`, marked proprietary. It holds the sources of 18 brands, the engine that builds books, decks
and kits, and the `figentra-brand` CLI. A product is meant to pin a brand in a `brand.json` file and pull
generated assets in CI with `@figentra/brand-cli` from the Figentra registry.

For Academorix it holds the approved brand (`brands/academorix`, status "approved") and its tokens.
`tokens/radius.json` is the source of the scale the owner chose: base 0.25rem, small 2 px, large 6 px, full,
field equal to base.

### `brand-kits/`: the generated kits

The Academorix kit (`brand-kits/academorix`) is where the product's brand files came from. The design canvas
uses the same kit (`heroui/web.css`, `shared/kit.css`). `packages/academorix/brand/assets/css/tokens.css` is that kit's
`heroui/web.css`, apart from formatting. This was checked with a diff.

### Three risks found

| Risk | Detail |
| --- | --- |
| The two sources disagree | The brand repository's Academorix stylesheet differs from the kit the product ships. UI font: Geist there, Barlow here. Arabic font: IBM Plex Sans Arabic there, Tajawal here. Dark surfaces: a blue-grey hue (250) there, the brand's own hue (125) here. A pull from the brand repository today would change the console's font and dark theme |
| The kit cannot be rebuilt here | The kit's README says its build reads `/Users/akouta/Projects/basalt-brand`. That folder does not exist on this machine. `packages/academorix/brand/README.md` names the same missing source. So "regenerate, never hand-edit" cannot be followed today |
| The kits have no remote | The `brand-kits` repository's only remote is a local bundle file, and it is 10 commits ahead of it. A disk failure loses the kit that the product's brand comes from |

One more point for the standard: the kit's own check fails a build on "glass" styles. The glass exception of
2026-11-13 lives in the console's stylesheet, not in the kit, so the kit's check is not affected. The exception
is recorded in `apps/academorix/docs/src/internal/standards/ui.md`.

### What Academorix could take

Nothing new to install. The product already has the kit's files. The engine and the CLI give a cleaner update
path later (a pin and a pull in CI in place of a copy by hand).

### Recommendation

- **`brand/`: leave the pull for after the pilot.** First settle which side is right on font and dark surfaces
  (open question 1). Then publish an Academorix kit from the brand repository that matches what ships, and only
  then replace the hand copy with a pin and a pull. Until then a pull is a redesign by accident.
- **`brand-kits/`: keep as is, and back it up.** Push the repository to a private remote. Do not regenerate the
  Academorix kit before the pilot.
- For the radius plan, neither needs to change. The scale is already in the product's brand file. The work is
  in the theming package, which overrides it.
- Correct the two README lines that point at `basalt-brand` when the source is settled. That is a small docs
  fix, not part of release 1.

## Timing against the launch freeze

| Item | Before the pilot | After |
| --- | --- | --- |
| Copy the radius role rules and glass fallbacks from `@stackra/tokens` | yes, inside R1-01 | |
| Action registry and saved views, built here from panel's ideas | yes, R1-11 and R1-12 | |
| Back up `brand-kits` | yes, owner or launch session, minutes | |
| Install `@stackra/ui` | no | only after the two conditions above |
| Install `@stackra/panel` | no | not planned |
| `defineResource`, our own declared pages | no | release 2 |
| Brand pull from `figentra/brand` | no | after the drift is settled |
| Builder studio | no | when the form builder is planned |

## Open questions for the owner

1. **Which Academorix brand is right: the kit the product ships (Barlow, Tajawal, hue 125) or the brand
   repository (Geist, IBM Plex Sans Arabic, hue 250)?** Recommended: the shipped kit. The canvas, the console,
   the app and the UI standard all use it. Update the brand repository to match.
2. **Does Academorix stay on HeroUI Pro for good?** Recommended: yes through the pilot and release 2. Decide on
   Stackra UI only once it is tested and stable. This is the one decision that settles Stackra UI either way.
3. **Where should `brand-kits` be pushed?** Recommended: a private repository under the `figentra`
   organisation, this week.

## Not verified

- No Stackra test was run. The test-file counts say how much is written, not that it passes.
- Stackra core is 10 commits behind its remote and Stackra Pro is 4 behind. Newer commits were not read.
- `@stackra/ui` was not rendered. Whether its shell parts look right in the Academorix brand is unknown.
- The brand repository's CLI and registry pull were not tried.
- Whether `basalt-brand` exists on another machine is unknown.
