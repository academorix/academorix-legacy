# apps/academorix/landing — agent guide (the landing, academorix.com)

Read this file, `README.md` (environment, deploy), `src/components/land/README.md` (how a page is built, the owner's
page rules) and `apps/academorix/docs/src/internal/standards/ui.md` first. Decisions are in `apps/academorix/docs/src/internal/adr/0067` to `0070` (Proposed; renumbered
from 0050 to 0053 on 18 Nov). Design source: the design lane's `PAGE-TYPES.md` (sections 11 to 25) and the canvas boards.

## What it is

Next.js 16 (App Router, React 19) on Cloudflare Workers through OpenNext (`wrangler.jsonc`, `open-next.config.ts`:
prerendered pages in KV, tag cache in D1). Words and sections live in Sanity (project `8h1qe8ww`, dataset
`production`); prices, status chips, promotions and the price catalogue come from the `services/sites/website`
public endpoints (`lib/website`). Ops > Website is the one door for editing them (ADR 0070).

## Structure

```text
app/[locale]/…            one route tree for every language; app/api/* handlers (forms, help, geo, pay, revalidate, draft-mode)
                          public utility pages: pay/[token], check, check/[number], c/[token] (noindex, rendered per request)
components/land/
  kit/                    Section, Head, Cta, More, Shot, LiveShot, frames, Rail, motion, SiteLink, Photo, player card,
                          enter runtime (enter-client.ts, enter-format.ts), kanban (kanban.tsx, kanban-client.tsx),
                          provider marks (provider.tsx, provider-marks.ts) …
  shell/                  root-shell, top stack (banner + header, one controller), menus, product bar, footer, language menu,
                          plain-shell.tsx (the marker of a transactional page)
  sections/<area>/        one folder per area; sections/registry.tsx maps a section `_type` to its component
  states/ brand/ util/    error and consent states; wordmark, pictogram, AI mark; small shared parts
                          (util/related-products.tsx: the one related row that ends a product page)
  routes/ doc-page.tsx page-route.tsx      the route glue (routes/certificate-route.tsx: the three check addresses)
components/pay/           the invoice pay page (pay-route.tsx, pay-form.tsx, pay-notice.tsx)
lib/marketing/content/    loader (index.ts), schema/ (types), docs/ (English snapshot), ar/ + ru/ (TypeScript
                          dictionaries), dictionaries.ts (the twelve asset languages), translate.ts, local.ts;
                          per area: schema/land.ts + schema/land/<area>.ts, docs/land/<area>.ts, ar/land/<area>.ts, ru/land/<area>.ts
src/functions/marketing/photos.function.ts   the photo library (public/photos/img-NNN.webp; `<Photo id>`)
lib/marketing/prices/     price tokens, the price table, the one money function (ADR 0067)
src/functions/marketing/plan-facts.function.ts   the one door to plan facts: plan ids and limits, AI and video allowances, trial days, the founding
                          offers and the price-book versions, re-exported from `@academorix/domain` (the tables the public
                          catalogue serves); no maths, that stays in prices/ and money (crossings K1, K2, K9)
src/functions/marketing/residency.function.ts    the one door to the data-region table (`dataRegion`, `defaultDataRegion`), re-exported from
                          `@academorix/domain`; the legal wording around it stays content (crossing K10)
src/functions/marketing/desktop-release.function.ts  the only reader of the desktop `release.json` (the download page and the app links use it)
src/functions/marketing/sport-terms.function.ts  Arabic and Russian sport words (event, venue, squad, position); English elsewhere (rule 12)
lib/marketing/live-shots/ GENERATED frames (index.ts + generated/): never edit
lib/website/              the public website endpoints (client.ts: 60 s Next cache, 4 s timeout, fallback report)
src/functions/i18n/locale.function.ts        the fifteen locales and their URL helpers (ADR 0068)
lib/pay/                  the pay link client (api.ts) and the pure page state (state.ts)
lib/recognition/          the public certificate check: client.ts (typed, never throws), server.ts (origin + edge
                          headers), format.ts, private-path.ts (masks /c/<token> and /check/<number>)
src/functions/edge-headers.function.ts       the edge proof the Worker sends to the API (server only)
lib/sanity/               GROQ queries, normalisers, generated sanity.types.ts
src/styles/globals.css        imports brand tokens, theme, patterns, fonts, then land.css and styles/land/<area>.css
public/i18n/<code>.json   the twelve asset-language dictionaries (static assets, never bundled); the counts per
                          language (kept, missing, no longer on the site) come from scripts/land-i18n-missing.mjs
public/shots/<area>/      product shots; public/photos/ the photo library
apps/academorix/cms/src/constants/schema-types/sections/land(.ts|/<area>.ts)   the Sanity mirror of every new section type (outside this app)
scripts/                  generators, guards and node tests (see Tests)
```

## Rules

1. **Words are content.** No user-visible word, label, alt text or `aria-label` is written in a component: it comes
   from a Sanity document or site copy through the loader (`getPage`, `getAll`, `getNavigation`,
   `getSiteSettings`). Components never import the snapshot (`content/local.ts`, `content/docs`, `ar`, `ru`):
   `scripts/__tests__/content-boundary.test.mjs` fails on it. The snapshot is the seed for the Studio import and the data of
   tests (`SANITY_DISABLED=1`); at runtime Sanity is the only source, and only the "redesign defaults" in
   `content/index.ts` read the snapshot until the dataset is re-seeded. Last-resort words (when even the content layer fails) are in
   `states/last-resort.tsx`, plus one default label in `src/functions/marketing/product-bar.function.ts`.
   **Shape guard:** a dataset page, sport, solution, resource or legal document is used only if every section type in it
   is in `RENDERABLE_SECTION_TYPES` (`content/shape.ts`, generated from the section registry: run
   `node scripts/gen-section-types.mjs` after adding or removing a section component; `content-shape-guard.test.mjs`
   fails when stale); an old-shaped one is served as its snapshot document, so deploy and seed import work in either order.
2. **Prices are never typed.** A price in a document or dictionary is a token (`{{price:KEY}}`, `{{amount:KEY}}`,
   `{{currency}}`; grammar in `src/constants/marketing/prices/tokens.constant.ts`) filled by the loader from the price book in code,
   overlaid by the public catalogue (`GET /website/public/catalogue`), in the visitor's price region. A component
   gets a number from `src/constants/website/catalogue.constant.ts` or `lib/marketing/prices`, never a literal; plan ids, allowances, trial
   days and founding offers are read through `src/functions/marketing/plan-facts.function.ts`, never imported from `@academorix/domain`.
   `scripts/__tests__/prices-in-content.test.mjs` fails on a literal amount (the invented sample figures are listed with their
   reason). Money is integer minor units, printed by the one money function in `src/constants/marketing/prices/money.constant.ts`:
   currency code first, every decimal ("AED 249.00"), Latin digits in every language, a no-break space between code
   and figure. Do not write another `Intl.NumberFormat(... currency)`.
3. **One lime action per page body.** The page's primary is lime (`<Cta variant="primary">` sets `data-volt`; the
   header's action steps down to outline while it is in view). **Start free trial is never lime**: it is the
   ghost secondary. A lime closing slab carries an ink button. Buttons inside product frames are part of the frame.
4. **Grounds B** (owner, 15 Nov: "B is good"): one ground per page (Paper in light, Night in dark), no grey
   alternate band, at most three stages (inverse, lime slab, one picture band), stages are panels with 24 px of
   ground around them, no boxed page, no rails. Cards are `surface` plus a `border` hairline. Tokens are in
   `src/styles/land.css` sections 0b to 0d. Dark uses the lifted surfaces: they are a local copy of the brand set until
   `@academorix/brand` carries it (`land.css` 0c: delete the block then).
5. **Tokens only** in components and layout CSS: `bg-surface`, `text-muted`, `bg-accent`, `text-mark`,
   `border-separator`. Colour literals are allowed only in token files and the artwork named in ADR 0067 (the player
   card, an invented academy's skin on the white-label page, device hardware, provider marks and flags,
   generated frames). Lime is a fill with ink on it, never text on a light ground (`text-mark` / `text-link`).
6. **External links go through `SiteLink`** (`kit/link.tsx`), `More` or `Cta`: new tab, `rel="noopener noreferrer"`,
   the external mark, sr-only "(opens in a new tab)" (owner, 15 Nov night). Never `<a href="https://…">` in a
   component; `mailto:`, `tel:`, `sms:` stay plain. A server component imports `isExternal` from `kit/link-host`.
7. **Frames come from generated live shots.** A product screen is `<Shot>` / `<LiveShot name="<area>/<name>">`
   (markup captured from the design canvas, ADR 0069); never port canvas markup by hand and never draw a console
   screen in JSX. Frames follow `src/components/land/README.md` "Frames" (anchor body, own first line, no bezel on a
   lifted element, no chips in a toolbar). People in frames are the fictional cast.
8. **Motion plays once, in view, and respects reduced motion.** Everything moves without a hover (owner, 16 Nov):
   the kit-level enter runtime does it for frames, cards and big numbers, so a page never has to ask (section
   "The enter runtime" below). Use the kit primitives (`kit/motion.tsx`,
   `MotionRuntime`, `data-motion`, `Rail`); entrances play once, `live` loops run for the one element in view with
   the tab visible; only transform, opacity and clip-path move; nothing a visitor must read depends on motion;
   `prefers-reduced-motion` shows the settled state. No layout shift: reserve every box (CLS 0 at 1440 and 390).
   The `/ai` journey reads its easings and durations from the `--aj-*` tokens at the top of `src/styles/land/ai.css`
   (`--aj-ease-*`, `--aj-dur-*`, mapped to the brand `--ease-*` and `--motion-*` where one fits); the few numbers
   JavaScript needs are mirrored in `sections/ai/motion.ts`: change a number and its token together.
9. **Right to left is real.** Logical properties only (`ms-`, `pe-`, `start-`, `text-start`, `border-s`); a physical
   one needs an `rtl-physical:` reason; arrows mirror (`rtl:-scale-x-100`); Arabic display type is upright, never
   capitals; Latin digits. `check-rtl` is in `lint`.
10. **Illustrations are the brand set.** No `<svg>` written in a component: icons from `@gravity-ui/icons`,
    pictograms `<Pictogram>`, drawings `SpotIllustration`, AI `<AiMark>` (brand lime and speed bars, never a sparkle or
    purple). A diagram that is not an illustration is listed with its reason in `packages/academorix/cli/src/config/check/illustration-allowlist.json`;
    `check-illustrations` skips `generated` folders. Three files (`kit/motion.tsx`, `sections/addons/e-signatures/sign-mark.tsx`,
    `sections/addons/video-analysis/index.tsx`: a chart, a signature, a tactics board) wait for three owner-approved allowlist
    lines (`.claude/worktrees/LANDING-ILLUSTRATION-ALLOWLIST-LINES.md`); lint is red at that check until they are added.
11. **Native elements.** Pressables are HeroUI, a kit part, or a real `a` / `button` / `summary`: never a clickable
    `div`, `span` or `li`, no `cursor-pointer` (`check-cursors`). A native `<dialog>` with `showModal()` and the
    `.ld-scrim` is allowed for overlays (ADR 0067). A select is the searchable picker, not a raw `<select>`.
12. **Locales** (ADR 0068): English unprefixed, then `ar` and `ru` (TypeScript dictionaries, prerendered) and twelve
    on-demand languages from `public/i18n/<code>.json`, all but English and Arabic flagged Beta
    (`src/functions/i18n/locale.function.ts` `LOCALE_META`). The list is also in `next.config.mjs`; `locale-table.test.mjs` keeps
    them equal, and `services/sites/website/src/modules/site_control/__tests__/locales.test.ts` keeps the service's `SITE_LOCALES`,
    `WEBSITE_LOCALES` of `@academorix/api` and this list equal (ids, order, Beta flags). Dictionaries are exact English
    string -> translation; a missing string shows English. The twelve dictionaries are complete: the site renders
    10,321 English strings (17 Nov) and each dictionary holds exactly those, translated and given a consistency pass
    (the 231 stale entries each held were pruned on 17 Nov; `land-i18n-missing.mjs` reports 0 missing and 0 "no longer
    on the site" for all twelve). What is still open is the native readers, the frame dictionaries (frames show the board's English text)
    and the Sanity imports (section "Languages tooling"). A new hand-written copy table is for `en`, `ar`, `ru` only
    (`copyLocale`). A changed or new English string falls back to English in the twelve until a translation delta is
    merged: do not edit `public/i18n` by hand. Sport words are the exception that lives in code:
    `src/functions/marketing/sport-terms.function.ts` gives `ar` and `ru` their own events, venue, squad and position words
    (`siteTerminology(sport, locale)`; English for every other locale). The sport pages' SEO descriptions in `ar` and
    `ru` and the universal card (`sportCard(slug, locale)`, `src/functions/marketing/sport-cards.function.ts`) read it, and
    `scripts/__tests__/sport-terms.test.mjs` checks both.
13. **Ops owns what Ops owns.** Promotions, status chips, providers, the price catalogue, redirects and page
    publishing are edited in Ops > Website. Read them only through `lib/website` (server only, `readPublic`
    reports a fallback). Sport facts, product frames, form behaviour and legal approval stay in code. The two
    counting beacons of the website service need the edge proof (section "Public pages and the edge proof").
14. **No secrets in the repo.** Public values are `NEXT_PUBLIC_*` (README table); secrets are Worker secrets a human
    sets. Never write a key, token or licence value into a file, a log or a document.
15. **Analytics and errors.** Only `@academorix/analytics` (`src/components/analytics/analytics.tsx`), only after consent, only catalogued
    events, no personal data; errors only through `src/functions/error-reporting.function.ts`. No inline third-party script.
16. **Copy.** Plain, sentence case, no em dashes, no exclamation marks, no emoji; status ("Beta", "Coming") is a
    field and a chip, never typed into a title. No headline figures, no customer logos (owner, 15 Nov). Personal data
    is stored in Qatar (Doha), on Google Cloud; a move to the UAE is planned; AI processing in the EU or US is the one
    exception: say it in those words (DPA v1.0 §8, ACA-2108). The UAE move is never dated (legal v2.2, ACA-2523): in
    every locale the copy says only "a move to the UAE is planned", with no `uae` token. A region that is not live yet
    and has a date carries it as a token (`{{opens:ksa}}` for a chip, `{{opensOn:ksa}}` in a sentence; `ksa`,
    `eu`), filled from one `PUBLIC_LAUNCH_DATE` in `src/constants/marketing/regions/rollout.constant.ts` ("date to be announced"
    until the owner sets it, ACA-2318): never a typed "Planned", "Coming" or "Target" date. The registry's region and the hosting country's
    flag are read through `src/functions/marketing/residency.function.ts`, never typed.
17. **Accessibility.** One h1 (the hero's), headings in order, a name on every interactive element, colour never the
    only signal, skip link and `<main id="main">`, focus visible, two-decimal money read in order. Keyboard focus has
    one global ring: `:where(:focus-visible)` in `src/styles/globals.css` (2px in `--focus`, 2px offset, zero specificity,
    base layer), so any deliberate state still wins and a stop never goes without. A card with a clipping edge opts in
    with `data-card-focus` and gets the ring inset on the card. A pressable group (a chip row, tabs) shows hover and a
    pressed step (`scale: var(--press-scale)`, not under reduced motion) on each unselected option. The phone menu
    marks the link of the page being read with `aria-current="page"` (`shell/mobile-menu.tsx`). The shell has every
   state: the header's sign in link and the language menu trigger and rows show a pressed step, Tab leaving the open
   language list closes it, and closing the announcement bar moves focus to the header's first link.
   `MarkTitle` and `DocCard` take a `look` prop, never `style` (a `style` prop on our own components trips
   `react/style-prop-object`).
18. **Legal and consent text fails closed** (CTO rulings of 29 Nov 2026, ACA-2837). A language shows its own words
    for legal and consent text only when `@academorix/i18n` records a native review for it (`legalTextWords` "own":
    Arabic today); every other language reads the approved English. `src/constants/marketing/content/legal-text.constant.ts` names the
    landing's legal texts by landing key (`LANDING_LEGAL_TEXTS`: the consent banner, a form's permission and privacy
    lines, the DPA section and sub-processor list, the e-signature and ad-consent wording, the legal notices, plus every
    text naming the data host); the loader puts the English back there (`withLegalEnglish`, dataset documents too) and
    drafts a pinned legal page with no translation (`dictionaryFor`). The element that draws such text takes
    `legalLangAttrs(locale)` (`lang="en" dir="ltr"`; `LegalText` / `LegalSpan` in client components, which read
    `legal-words.ts`, never the key lists). On a consent tick box only the words are marked (`<LegalText>` around the
    label and its error): the check box, its row and the form keep the page's direction (right to left in Persian and
    Urdu); the consent banner marks its words, never its layout. A marketing line that says where academy data is
    hosted, stored or processed is a hosting claim: tag its landing key in `LANDING_LEGAL_TEXTS.hostingClaims` (one tag
    per key, with its reason), never widen the Doha pattern; it then reads English in every machine-translated language
    and goes native with its language's review. The dictionaries carry no legal entry (`node scripts/land-legal.mjs
    --write`; the assembler and `gen-dictionary-assets.mjs` apply it), and `scripts/land-legal.test.mjs` holds all of it
    with the shared detector (`legal-detector.json` `landing`) and a wording sweep that refuses an untagged hosting line.

## The enter runtime, the header and shared kit parts (16 to 17 Nov)

**The enter runtime** (owner, 16 Nov: W1, W2, W3; `src/components/land/kit/enter-client.ts`, started once by `MotionRuntime`;
pure number rules in `kit/enter-format.ts`; styles in `src/styles/land/enter.css`). It makes everything on a page move when
it comes into view, without hover. The kit does it, so no section asks for it and a page that is re-captured or
re-written keeps it. Rules: never under `prefers-reduced-motion`; every hidden start state
applies only under `<html data-motion-ready>` and only to an element the script marked, so with no script the
settled page shows; an entrance plays **once per page load** (`data-ld-in` is never removed; a reload replays);
only `opacity`, `translate` / `scale` and an SVG dash offset move, so no box changes size. What is inside the first
window when the runtime starts is marked entered at once (`data-in` before `data-motion-ready` is set, `data-ld-in` in
the enter runtime) and its finite entrance animations are finished in the same task (`finishEntrances`, so nothing painted
settled is hidden and replayed, never visible, hidden, visible); only what is below the fold gets the hidden start state.
The hero's own load-time entrance therefore shows settled at once. Details: `cbc6fc6270:docs/plans/landing-shell-states-2026-11-17.md`.

- **Frames.** `LiveShot` sets `data-ld-frame` on the box that holds a generated screen. About 900 px before it is in
  view the script reads the screen once and marks parts, never editing the generated markup: a KPI number counts up,
  bars and progress fills grow from their start edge (from the right in RTL), a chart's line draws and its area fades in
  and its points pop, columns grow from their foot, check marks and a signature draw as strokes (the signature in real
  time, then the "Signed" stamp), and rows, cards and chips come in with a 46 ms stagger (at most 44 parts). The
  screen's static chrome (rail, top bar, tabs, headers) stays still. A frame under a speed-bar wipe waits for it.
- **The frame itself and cards.** `figure.ld-shot` and the window, phone or stage around a screen enter from 26 px
  below; a block with its own surface (a shadow, or a hairline and a radius on a fill) enters from 18 px below, a row
  cascading 55 ms apart. `data-ld-enter` on any element asks for the same (`data-ld-enter="mark"` is the app mark's pop and
  slanted bar). `data-ld-still` opts a part out. Header, nav, footer, dialogs and anything with its own entrance
  (`data-motion`, the pinned journeys) are left alone.
- **Count-up** (`enter-format.ts`). Only a plain number that is the whole text (an optional sign or currency code in
  front; digits with a thousands comma and up to two decimals; `%`, `k`, `M`, `x` behind) and that is big type (18 px in
  a frame, 28 px on a page, or a KPI-like class at 13 px in a frame). Dates, times, ranges, ids, years, phone numbers
  and **prices on a page never count**. The format is kept at every step and the last step is the original text
  (`countAt(c, 1) === c.raw`); the box keeps its width and a page number keeps its real value for a screen reader
  (an sr-only copy). `data-ld-nocount` opts a number out. Tests: `scripts/__tests__/enter-format.test.mjs`.
- **Shadows never cut.** `--ld-shadow-safe` (80 px, `enter.css`; 48 px was less than the 76 px a drawer shadow reaches
  below) is the safe space around a framed element. A frame (`[data-ld-frame]`) clips with a `clip-path` that is open by
  that space on every side, the foot included, so no layout box changes. A hero scene (`.mod-hero-scene`, `.hd-scene`)
  is open on every side too (the shot's own root is the crop). Trays, bleeds and `.mod-sec` no longer clip at the top or
  foot (the page's `.ld-page` clips the sideways overflow). A box with a shadow bigger than 80 px sets its own larger
  space (the sports hero tablet throws 56 px and 96 px shadows, so its foot is 140 px; some cards that hang below
  their screen get 160 to 240 px). Fix a cut by giving the clipping box the safe space, never by removing the shadow.
  - **Open-clip groups.** The generated screen root (`.axl`) clips at its own box, which cuts the shadow of a window or
    card it holds. Three groups are open: phone stages (`.axl.ld-phone`, always), plain splits (`.mod-split-s.is-plain`,
    which have no tray, so the column, the frame and the root are all open), and the list of bare screens at the end of
    `enter.css` (`[data-ld-frame]:is([data-shot="area/name"], ...) > .axl { overflow: visible }`, 24 shots;
    `scripts/__tests__/shadow-clip-lists.test.mjs` fails on a name that is no longer a generated live shot or is listed twice in
    one selector). Rule for a
    new bare screen: a screen that stands whole on the page ground (a window or cards lifted on it, nothing of the
    board continuing past its box) is added to that list, alphabetically, when the sweep reports its shot name as a cut;
    a screen whose board does continue past its box (a table cut mid-row) keeps the root's clip, because that edge is a
    crop on purpose. The sweep reports a "spill" when a listed screen lets board content out: take it off the list.
  - **`data-shot`.** `LiveShot` (`kit/live-shot.tsx`) sets `data-shot="<area>/<name>"` on the frame, so CSS can name one
    screen and the sweep prints it in each finding (`[tours-run/msg-hero]`).
  - **`.ld-stagebox`.** The wrapper of a stage shot in `kit/shot.tsx` (`overflow-hidden`, rounded 16 px) cut the shadow of
    every window and card a captured scene holds. It has a class now; where a page already flattens its corners
    (`.sp-stage`, `.sp-crop` in `sports.css`, `border-radius: 0`) it clips open by the safe space like any frame.
  - **Trays.** `.mod-tray`, `.mod-split-s.is-tray`, `.tg-split-s.is-tray` and `.is-wide` do not clip; the screen inside
    rounds its own corners to the tray radius (`--tray-r`) and crops what runs on with its own root.
  The checker is `scripts/shadow-sweep.mjs` (below). The CSS groups are labelled "Shadow fixes, group A" and "group B"
  in `enter.css`.
- **Layout shift.** A font face that a frame draws must be preloaded, or it arrives after the first paint and moves the
  frame's lines. `shell/font-preload.tsx` preloads Barlow and Barlow Condensed (six files) on every Latin page for the
  headline and body. The three Geist faces (500, 700 and Mono 400: frame captions, labels and figures) are preloaded
  only on `/product/marketing`, `/product/messaging` and `/product/payments`, in every Latin locale, by
  `shell/geist-preload.tsx` (`GEIST_ROUTES`, the one list). Those three measured a layout shift without the preload
  (0.0258, 0.0141 and 0.0070 at 1440; every other page stayed at or under 0.0044, and nothing passed 0.0010 at 390).
  Add a route there only with a measurement above 0.005. Result: 0.0000 on those three at 1440 and 390, and at most
  0.0044 on any other measured page. Measured in Chromium with a `PerformanceObserver` for `layout-shift` entries
  (those without recent input) while scrolling the whole page top to bottom. `scripts/__tests__/font-preload.test.mjs` reads the
  rule (six links, nine on a listed route).

**The top stack** (`shell/top-stack.tsx`, `shell/top-stack-state.ts`, `src/styles/land/glass.css`; ui.md "The landing's top
stack and its adaptive glass", ACA-2449). The banner and the header are one sticky box (`.ld-stack`); the page's sub-nav
(product bar, add-on navigation) pins under it. One controller writes `<html data-head="hide|show">` (`decideHead`:
hides only on a scroll down past the hero, returns on any scroll up, 10 px hysteresis both ways; stays while a menu is
open or focus is inside; ignores the overscroll bounce and a sub-nav's own scroll), the measured `--ld-stack-h`, and
`data-stack-tone` (the tone of the section on a 1 px line under the bars, from its `data-tone="light|dark|media"` or its
`.dark` / `.light` scope). The stack slides by `translate`; the pinned sub-nav follows with `translate: 0
var(--ld-stack-y)`, so nothing under them moves. The bars take the tone's glass recipe (`.ld-glass`) and text tokens; the
scroll-spies use `useLineWatch` (an IntersectionObserver on the bars' foot). Reduced motion: no slide. No bar reads the
scroll or the stage under it on its own.

**One kanban** (`kit/kanban.tsx`, server; `kit/kanban-client.tsx`, the glide and the phone's column tabs;
`src/styles/land/kanban.css`). Content type `KanbanBoard` (`src/constants/marketing/content/schema/land/modules.constant.ts`: `KanbanColumn`,
`KanbanCard`, `KanbanChip`, `KanbanSession`, tones neutral, warn, info, accent, ok, bad) with its Studio mirror, set as
`board` on a module hero or a module figure (the `shot` stays the fallback). It is the console's board (design boards
ViewsRule, EnrolmentViews, TasksViews, IssuesViews): column head with the status word and its count, a 3 px bar, cards of
name, one meta line, the owner's initials, a date and one chip (icon and words). A card with `moveFrom` glides from its old
column once when the board is mostly in view, from 768 px wide; on a phone it is one column at a time with tabs. Never
a picture of a board and never a second pattern.

**Provider marks** (`kit/provider.tsx`, `kit/provider-marks.ts`). `providerMarkFor(name)` returns the approved mark or
`null`; a provider without one is written as plain text in the body face, never a typed word on a tile and never a
letter or a drawn stand-in (`ProviderTile` renders nothing without a mark). The approved sets are the open-licensed
Simple Icons marks (version 13, CC0) and the official files in `public/logos/providers/` (Encore,
Unifonic, Footbar). Google Calendar has its mark. **No approved mark exists in the code for** Microsoft 365, Microsoft
Entra ID, Google Workspace, Okta, OpenStreetMap, UAE PASS, Zendesk, Freshdesk and Tawk.to, so a page that names one
writes it as plain text. Adding a mark is an owner approval (the file is downloaded from the provider's brand page; the
approval is asked in `OWNER-CHECKLIST.md`), then one entry in `provider-marks.ts`. Marks are shown unaltered, in a
neutral tile, with "Works with" wording, never as a partnership. Intercom is out of the stack (not in the
integrations catalogue, no mark, never named as a provider or subprocessor); a page does not list it.

**One related row** (`util/related-products.tsx`: the component `<RelatedFor path locale />`, the async function `relatedFor`
that a section awaits when it wraps or replaces the row, and `RelatedProducts`; styles `src/styles/land/related.css`).
It replaced Previous / Next on every product page (owner, 16 Nov: "feels like e-commerce or a blog"): three plain
cards from the product bar's sibling group, the pages after this one wrapping round, from the navigation document, with
the group's "See all" link; no arrows, no direction words. The founding line's tokens are filled from the price book.
The old `PrevNextFor` and `kit/prev-next.tsx` are deleted; nothing draws Previous / Next any more.

## Public pages and the edge proof

These are utility pages for a payer or a stranger, not marketing pages. They share three rules: **plain shell**, the
**token is the credential** (generic title, `robots: noindex, nofollow`, `referrer: no-referrer`, rendered at request
time: `dynamicParams = true` on the pay page, `force-dynamic` on the check pages; the metadata never resolves the token), and **no personal data in a log**.

- **Plain shell** (`shell/plain-shell.tsx`). A page renders `<PlainShell />`, a hidden marker; `src/styles/land/flows.css`
  ("plain public shell") finds it with `:has()` and hides the announcement bar, the header's menus and actions, the
  phone menu and the help chat. Only the logo, the language menu and the footer stay. Used by the pay page and the
  certificate check.
- **Pay page** `/pay/<token>` (`src/components/pay/pay-route.tsx`, `pay-form.tsx`, `pay-notice.tsx`; route handler
  `app/api/pay/[token]/intent`, unchanged). One 520 px column, the academy first. Its state is decided by the pure
  `src/functions/pay/state.function.ts` from two answers only: whether commerce still resolves the link and Stripe's `redirect_status`.
  States: `ready`, `declined` (live link, a failed payment came back), `paid` (`succeeded`), `processing`, `gone`
  (paid, cancelled, expired or replaced all come back as one answer), `error` (a `redirect_status` it does not know:
  never guessed, never "paid"). Nothing here marks an invoice paid; settlement is the signed webhook. Stripe's own
  words use `stripeLocale()`. Its words are a typed copy table in `pay-route.tsx` (`en`, `ar`, `ru`; rule 12).
  The card step is decided by `cardStep()` in `src/functions/pay/state.function.ts` (`loading`, `ready`, `loadFailed`, `notSetUp`) and
  never guesses paid or failed: a Stripe.js or intent failure shows an error notice with Try again, which reloads
  before the form is ready; a `confirmPayment` that throws shows a neutral line (reload to see the status) and keeps
  Pay usable. Tests: `scripts/__tests__/pay-state.test.mjs` (state, copy keys, form; runs without the domain package) and
  `scripts/__tests__/pay-route.test.mjs` (needs `@academorix/domain` built).
- **Certificate check** (`src/components/land/routes/certificate-route.tsx`, `src/components/land/sections/flows/certificate-check.tsx`,
  words in `docs/land/certificate-check.ts`, `noIndex: true`). Addresses: `/check` (the form; `?number=` redirects to the
  next address, so it works without JavaScript), `/check/<number>` (a typed number: award, academy, dates, **never a
  name, group or age band**: the client drops `holder` even if the service sends it) and `/c/<token>` (the QR link: the
  name exactly as printed, only here). States: form, valid, revoked (with the withdrawal date), not found (an unknown or
  malformed number or token, answered as HTTP 200 by the service), "too many checks" (429, with the retry
  countdown from `Retry-After`) and "not available" (the service is down or not deployed). The typed client is
  `src/functions/recognition/client.function.ts` (never throws; the number and token are never logged, never in an error, never cached); the
  server door is `src/functions/recognition/server.function.ts`. The endpoints are the contract in
  `.claude/worktrees/PUBLIC-CERTIFICATE-CHECK-CONTRACT.md`; the generated `@academorix/api` client has no such functions
  yet (a `TODO(build lane)` in the client says what to replace). Tests: `scripts/__tests__/recognition-client.test.mjs`.
- **Private paths are masked.** `src/functions/recognition/private-path.function.ts` `maskPrivatePath` turns `/c/<token>` into `/c/:token`,
  `/check/<number>` into `/check/:number`, `/pay/<token>` into `/pay/:token`, `/join/<token>` into `/join/:token`,
  `/s/<token>` into `/s/:token` and `/documents/sign/<id>` into `/documents/sign/:id` (with or without a language
  prefix), and drops the query and hash of those addresses (`?redirect_status=...`); `/auth/magic?token=...` loses its
  query. `src/components/analytics/analytics.tsx` page tracking and the `click` event's `href` (`maskClickHref`: internal addresses only) and
  `src/functions/error-reporting.function.ts` (request URL and transaction) all use it. A new credential-in-the-path page must be added to
  the `ROUTES` table of that one rule, with a case in `scripts/__tests__/recognition-client.test.mjs`. The same pages (and `/auth/magic`, in every language prefix) send `Referrer-Policy: no-referrer` as a response header from the one `headers()` function of `next.config.mjs` (the Worker applies it; there is no `_headers` file), so a click to another site never carries the address; `scripts/__tests__/referrer-policy.test.mjs` guards it. `isPrivatePath(pathname)` (same file, same patterns) says whether an address is private: on a private path the landing loads and fires **no destination** (GA4, Meta Pixel, Google Ads, PostHog), because gtag.js and the pixels read the real address themselves. Every destination adapter in `src/components/analytics/analytics.tsx` goes through `guardDestination` (`src/functions/analytics-private-guard.function.ts`): nothing boots on a private path, the consent answer is kept and applied on the next public page, an already loaded library gets `ga-disable-<id>` or `fbq('consent','revoke')`, and a loaded destination meeting a private path (a link click, a router push, Back or Forward, a back-forward cache restore) forces a full page load, after which nothing starts. Back, Forward and a cache restore are caught by `watchHistoryNavigation` (capture-phase `popstate` and persisted `pageshow` on the window, installed before any destination can load; the opt-out flags and the reload are applied synchronously in the handler). Paths are normalised before the rule tests them (repeated slashes, percent-decoding per segment, encoded slash, dot segments; case-insensitive match). **Residual risk, owed to the analytics package lane (owner checklist item 18):** a destination already loaded can still read the private address in the instant between the history change and its own handler, and GA4's enhanced measurement "page changes based on browser history events" is a property setting this app cannot switch off; the proper fix is an explicit masked `page_location` on every destination event in `@academorix/analytics`. Guarded in `scripts/__tests__/analytics-rules.test.mjs`. **CTA clicks on a private page (WEB-T10, lead ruling 19 Nov: privacy over measurement)** are never tracked there: with analytics on, `CtaClicks` only counts the click by its `data-cta` id in this tab's `sessionStorage` (`src/functions/analytics-private-cta.function.ts`: ids and counts, capped), and `PrivateCtaTally` sends the count from the next public page as `click` events with `area: "private_page"` and no href. A click that leaves for another origin and never returns is not counted.
- **The explainer** `/trust/how-academies-are-verified` is an ordinary, indexed page document
  (`docs/land/verification.ts`, `pageRoute("how-academies-are-verified")`): the Verified mark, what Academorix checks
  and what the public never sees. It has no endpoint.
- **Edge proof** (`src/functions/edge-headers.function.ts`). The Worker's `EDGE_WORKER_SHARED_SECRET` (a Worker secret a human sets; same
  value as the API's `EdgeWorkerSharedSecret`) is sent as `X-Academorix-Edge-Proof`. `edgeForwardHeaders()` adds the
  visitor's `CF-Connecting-IP` as `X-Forwarded-For` so the rate limit counts the visitor, not the Worker (pay link, help
  chat, certificate check); `edgeProofHeader()` sends the proof alone for the render's counting beacon
  `POST /website/public/fallback-report` (`src/functions/website/client.function.ts`). Since 17 Nov the website service requires it on both
  beacons (`BEACON_NEEDS_EDGE_PROOF` is on): without the binding the counts stay empty and nothing breaks. The landing does
  not send `redirect-hit` yet (the redirect reader is not in `apps/academorix/landing`); when it does, it sends the same header.

## Languages tooling

- `scripts/land-i18n-assemble.mjs [--run <dir>] [--lang hi,ur] [--report <file>]` builds `public/i18n/<code>.json`
  (`{ "strings": { English: translation }, "marks": {} }`) from a translation run (`master.json` and
  `out/<lang>/chunk-NN.json`, default run `.claude/workflows-tmp/i18n-site`; run folders `zh-Hans` and `pt-BR` become
  the assets `zh-hans.json` and `pt-br.json`). It skips an entry whose placeholders, tags, links or numbers differ from
  the English or that uses non-Latin digits, and lists it in the report. Output is deterministic. Test:
  `scripts/__tests__/land-i18n-assemble.test.mjs`. The dictionaries are static assets served lazily from the `ASSETS` binding
  and are never bundled into the Worker.
- **Translation delta** (after the English copy settles): `mise exec -- node --experimental-transform-types
  scripts/land-i18n-missing.mjs --lang all --out <run dir>` writes `master.json`, `summary.json` (missing per language)
  and `todo/<lang>/chunk-NN.json` (at most 150 `{ id, en, ctx }` each; `--marks` adds the lime accent words, which the
  dictionaries never carried). Then one agent per language (Sonnet 5.5 high, the owner's
  `TRANSLATION-STANDARD.md`) writes `out/<lang>/chunk-NN.json` as `{ "<id>": "<translation>" }`; then
  `node scripts/land-i18n-missing.mjs --check <run dir> [--lang hi,ur]` (exit 1 on a missing id, a changed
  `{{price:…}}` / `{x}` token, tag, link or number, or a non-Latin digit); then
  `node scripts/land-i18n-assemble.mjs --run <run dir> --lang <codes>`. The export seeds `out/<lang>/chunk-000.json`
  with what the dictionary already has, so the assembler keeps it. Assemble before re-exporting. Test:
  `scripts/__tests__/land-i18n-missing.test.mjs` (in the second chain of `pnpm test`). `scripts/land-i18n-display-words.json`
  (`[{ "en", "why" }]`) is the reviewed allow-list of lowercase display words (such as `net` after an amount) that the
  export treats as prose although `translate()` takes a lowercase single word for an identifier; add a word there, never loosen the rule.
- **Studio seed per language.** `pnpm --filter @academorix/cms seed` writes one `landing-<code>-full.ndjson` for each of
  the thirteen other languages (ru, hi, ur, bn, ml, fil, fa, zh-hans, fr, es, pt-br, de, tr) by running every English
  document through that language's dictionary (so the seed equals what the site renders), then
  `landing-translation-metadata.ndjson` (one `translation.metadata` per page linking all fifteen; imported LAST with
  `--replace`). The seed prints coverage per language and fails only on a broken placeholder or price token in a
  Beta language. `cd apps/academorix/cms && mise exec -- pnpm run test` is the content validator; run it when schema or
  seed-facing content changes. The owner runs the imports (`OWNER-CHECKLIST.md`, "Fifteen languages in Sanity").
- **One list in four places:** `apps/academorix/landing/src/functions/i18n/locale.function.ts` (`LOCALE_META`), `WEBSITE_LOCALES` in
  `packages/academorix/api/src/core/comms/website.ts`, `SITE_LOCALES` in `services/sites/website/src/modules/site_control/functions/locales.function.ts`, and
  `apps/academorix/cms/src/constants/env.constant.ts` `LANGUAGES`; plus `next.config.mjs` and the Ops list `apps/academorix/ops/src/functions/website/site-languages.function.ts`.
  Page-level status in Ops covers all fifteen; the **wording** an Ops editor writes (promotion copy, status notes,
  provider wording, header button labels) stays `en`, `ar`, `ru`, and the other twelve read English (`asLocale`).
- **Fonts.** Latin, Arabic and the Roboto Cyrillic fallback are self-hosted; Devanagari, Bengali, Malayalam, Han and the
  Urdu / Persian Arabic faces are not yet (`src/styles/fonts.css` names the `@fontsource` packages to add: Noto Sans
  Devanagari, Bengali, Malayalam, SC, Arabic, and Vazirmatn), so those pages use the device's own face.

## Price tokens and the shape guard (reference)

- Tokens (`src/constants/marketing/prices/tokens.constant.ts`): `{{price:KEY}}` the amount with its code ("AED 29.00"), `{{amount:KEY}}` the
  figure alone, `{{currency}}` the code. A key is a dotted path: `plan.<plan>.month|overage`, `addon.<addon>.<plan>[.setup|.unit]`,
  `meter.<meter>`, `pack.<pack>`, `founding.<offer>.month|list|saving`, `example.<line>`. Own domain is priced on every plan, so
  pages write `addon.own_domain.starter`. `resolve.ts` fills a string in the visitor's currency only when every token in it
  has an amount there, else in AED, never converted; a missing key prints nothing and is reported. `book.ts` is the code
  price book overlaid by the public catalogue; `money.ts` is the one money function. Keep every token when you edit or
  translate a string; a dictionary entry holds the same token as its English key.
- The shape guard (`content/shape.ts`, rule 1) is generated: after adding or removing a section component run
  `node scripts/gen-section-types.mjs`; `content-shape-guard.test.mjs` fails when it is stale.

## Shadow sweep

`mise exec -- node apps/academorix/landing/scripts/shadow-sweep.mjs [--base http://localhost:3178] [--route /product/schedule ...]
[--widths 1440,390] [--min 3] [--json out.json]`, from the repository root against a running server, Chromium from the e2e
package. For each English route in `scripts/route-urls.baseline.txt`, at 1440 and 390 px with reduced motion, it finds
every element that paints an outer `box-shadow` and reports a shadow that a clipping ancestor (overflow, `clip-path`,
`contain: paint`) or the page width cuts while the element itself is whole. The generated `.axl` screen's own root counts
as a clipping ancestor (clips inside the screen are not swept). Not cuts: a clip that paints its own edge (a fill different
from the ground behind it, an image, a border), an edge that something crosses (a crop on purpose: a table cut mid-row), a
side where the element is flush with the clip, and the entries of `ALLOW` in the script (each with its reason). A screen
root that is open but lets board content out is a "spill". A crashed browser is relaunched and a failed route retried once,
then listed as `unswept`; the last line is `swept / unswept / findings (/ allowed)`. Exit 1 on a finding or an unswept
route. Fix a cut by giving the clipping box `--ld-shadow-safe`, never by removing the shadow; a bare generated screen whose
root cuts is added to the open list at the end of `enter.css` (`LiveShot` sets `data-shot`).

Details. The sweep recovers from a crashed browser: it relaunches Chromium, retries the failed route once, and lists it
under `unswept` if it fails again (an unswept route is not a pass). The screen root (`.axl`) counts as a clipping
ancestor; before this it was skipped by mistake. An inset hairline ring (`box-shadow: inset 0 0 0 1px <colour>`) counts
as the box's own edge (a card or a stage), so what it holds stops at that line like inside any card and is not a cut.
Each finding prints the route, width, shot name, the clipping element (`by`), how many px are cut and on which side
(`start`, `end`, `top`, `bottom`, or `spill`).

**Allow list** (`ALLOW` at the top of the script). A cut that is drawn on purpose goes in as an object with a `match`
function over the finding (`f.side`, `f.by`, `f.px`, `f.el`, `f.route`, `f.width`) and a `reason` sentence; a matching
finding is counted under `allowed` with its reason and does not fail the run. Keep the match narrow (a side, a few px and
a class) and the list short; first try the safe space or the open list, and add an entry only for a cut that is a design
choice. Today: the hero phone stage (the phone body and its floating cards leave the screen's box on purpose), a grow
hero window that bleeds against the viewport edge (the last 6 px of a faint tail), and a phone crop at phone width that
ends against the page edge (4 px of tail).

**The last line** is `swept N / unswept N / findings N / allowed N (R routes x W widths)`, with the `allowed` part
only when something matched. A clean run reads `unswept 0 / findings 0` and exits 0.

**Chunks of 20.** A full run covers every route at two widths and is long. Run it in chunks of about 20 routes (repeat
`--route`, or use several runs and a `--json` file each), so a failure costs one chunk and the totals add up, and
read the `swept` count of each chunk against the routes you gave it.

## Tests and gates

```bash
pnpm --filter @academorix/landing typecheck
pnpm --filter @academorix/landing lint        # oxlint + check-cursors + check-rtl + check-illustrations + check-states + check-words + check-pickers
pnpm --filter @academorix/landing test        # node:test files in scripts/*.test.mjs (content boundary, prices in
                                          # content, locale table and parity, dictionaries, live-shot anchors,
                                          # add-on status, pricing catalogue, forms, SEO, share, fonts, OG, enter-format
                                          # count-up rules, shadow clip lists, sport terms, the redirect
                                          # list of next.config.mjs, font preload, plan facts and residency
                                          # (plan-facts.test.mjs), pay-route, pay-state, recognition-client,
                                          # land-i18n-assemble, land-form-machine, check-pickers)
pnpm --filter @academorix/landing build:cf && pnpm --filter @academorix/landing smoke:cf   # OpenNext build + workerd smoke
pnpm academorix e2e landing                          # Playwright, apps/e2e/src/__tests__/landing (navigation, pricing, rtl, links, seo, a11y, ai …)
node scripts/check-states.mjs components/land/sections/<area>    # every link / button has hover + focus (in lint, over components/land)
```

`check-states` (`scripts/check-states.mjs`) is in `lint` over `components/land` (0 findings, 0.2 s). It reads the
marketing stylesheets (`src/styles/land.css`, `styles/land/*.css`): a class counts when some rule for it has hover and
focus-visible. A deliberate exception, or a link styled by a descendant rule, takes a comment on the line above:
`// states: <reason>` (in JSX, `{/* states: <reason> */}`).

`check-pickers` (`scripts/check-pickers.mjs`, in `lint`, test `scripts/__tests__/check-pickers.test.mjs`) keeps rule 11 true. The threshold is seven options (ui.md: more than seven gets
the search field) and the script reads the files with the TypeScript parser, as `check-words` does, so a word in a string
or comment is never a finding and a scan of no files fails. A native `<select>` never passes, a HeroUI `Select` passes
only for a file listed in `scripts/check-pickers-allow.json` with a reason and `maxOptions` of seven or fewer (options
written in the file are counted and must fit; or `exception: true`, today the footer language and currency pill only), and a
listed file that no longer imports `Select` fails as stale. Adding a `Select` means adding its entry with the reason;
a longer list is a `ComboBox` (`sections/integrations/category-match.ts` holds its pure search, tested by `scripts/__tests__/category-picker.test.mjs`). The findings it was built from are in `cbc6fc6270:docs/plans/landing-states-pickers-2026-11-17.md`.
The axe scan (`apps/e2e/src/__tests__/landing/a11y.test.ts`) is report only.
Budgets: Lighthouse accessibility 95 and SEO 100 (`lighthouse.config.json`; `pnpm academorix ci local` runs it, no workflow does); there is no per-route CSS or JS budget yet
(`globals.css` imports every area stylesheet for every route; ADR 0067 sets the goal).

Every landing form posts through `src/functions/forms/post.function.ts` (`sendForm` is the one request, `postForm` reads the answer into `sent`, `already`, `invalid`, `limit` or `failed`); `submitForm`, `submitLeadForm`, `submitDemo` and `submitApplication` are thin adapters that keep their own failure names, and `scripts/__tests__/post-form.test.mjs` proves each against its old code row by row (HIGH RISK, forms): change none of them without a new oracle row.

The shared state of a landing form is the pure reducer `src/components/land/kit/land-form-machine.ts` with the hook `kit/use-land-form.ts` over it (built and tested by `scripts/__tests__/land-form-machine.test.mjs`). The beta form (`sections/apps/beta-form.tsx`), the two contact forms (`sections/orgs/contact-form.tsx`, `sections/company/contact-form.tsx`), the Oversight briefing form and the DPA form use it; the newsletter (`sections/library/subscribe-form.tsx`), the add-on notify dialog (`sections/addons/shared/notify.tsx`), the founding application, the demo form and the certificate check keep their own state. Moving another form over is its own HIGH RISK commit proved by an idle-state html-snapshot and a browser comparison.

### Commits

The commit-msg hook runs commitlint: the first line (header) is at most 100 characters and conventional (`fix(web): ...`,
`feat(web): ...`, `test(web): ...`, `docs: ...`). Put proofs, hashes, counts and risk labels in the body after a blank line,
then the `Co-Authored-By` trailer. A rejected commit is not made: fix the message, never bypass the hook.

### Proof tools (no product code)

Three scripts prove that a refactor moved nothing; each has a browserless `node:test` file in `scripts/` (wired into `test`).

- `node scripts/html-snapshot.mjs --base http://localhost:4081 --out <dir> [--routes /a,/b | --file routes.txt] [--langs en,ar]`
  fetches the server-rendered HTML of every route in every language (English unprefixed) from a running server, strips the
  volatile parts (`__next_r`, the dev compile counter, `_next/static` hashes, `dpl=`, nonces, `data-nextjs-*`), and writes
  `<lang>__<route>.html` and `.txt` (visible text) plus `index.json` (sha256 per file). A route is fetched until two answers
  in a row agree (a cold dev compile orders preloads differently). `node scripts/html-snapshot.mjs --diff <dirA> <dirB>`
  prints identical or different per file with the first differing line and exits 1 on any difference. Take one snapshot
  before and one after a change; the diff must be empty.
- `node scripts/css-cascade-proof.mjs <before> <after>` (two style folders, or git refs of `apps/academorix/landing/src/styles`) expands every
  rule to (layer, conditions, selector, property, value, important, position) and fails when a move or merge swaps two
  rules that could win over each other: same property family (shorthand and longhands together), same layer and
  importance, different value, equal specificity, subjects that can match one element. Exit 0 proven, 1 altered or edited
  or layer order changed, 2 only "unproven" (different class names only: markup decides). `--merge-candidates [dir]` lists
  groups of identical declaration blocks and rates each merge `safe`, `unproven` or `clash`; its last line also prints the
  sweep plan's older heuristic count (58 groups, 321 lines on the tree of 17 Nov) as a sanity check.
- `node scripts/computed-style-compare.mjs record --base http://localhost:4086 --out <dir> [--routes /a,/b | --file routes.txt] [--widths 1440,390]`
  opens every route at every width in Chromium (reduced motion, fixed page clock, only localhost requests allowed), walks every
  element under `<body>` and writes `<route>__<width>.json`: per element path (`body>div:3>header:1`) the computed value of
  about 58 visual properties, the rounded rect, and the same values for `::before` and `::after` that generate content.
  `node scripts/computed-style-compare.mjs compare <dirBefore> <dirAfter> [--ignore ignore.json]` exits 0 when identical, 1 with the
  first differing elements and properties (`ignore.json` is `{ "<file>.json": ["<element path>"] }`).
- **How a CSS merge is proven.** Copy `apps/academorix/landing/src/styles` to a scratch folder before the first edit. Merge only groups that
  `--merge-candidates` rates `safe`, one file pair at a time, then run `css-cascade-proof.mjs <copy> apps/academorix/landing/src/styles`: exit 0 is
  required, on exit 1 or 2 the batch is reverted (a `safe` rating does not check the members against each other, the proof does).
  Then prove the screens with `computed-style-compare.mjs`: start `next dev` on your lane port, visit every route once (a cold dev
  compile renders unstyled), `record` the unchanged tree twice (the two folders must be identical, or list the elements that change
  on their own in `ignore.json`; use pages that render the classes you merged, at 1440 and 390, and the Arabic routes for any
  `[lang="ar"]` rule), then `record` again after the merge and `compare` against the unchanged run. Any difference reverts the batch.
  `html-snapshot.mjs` is not part of this recipe: it compares server-rendered HTML, which a CSS-only change cannot alter; keep it for
  markup and content changes.

## Regenerating things

- **Frames** (needs the design canvas on this machine; CI cannot rebuild them): `mise exec -- node apps/academorix/landing/scripts/land-shot.mjs grab <Board> <index> <area>/<name>`
  then `… land-live.mjs build` (rewrites `lib/marketing/live-shots/*` and `src/styles/land/live-shots.css`),
  then `land-shot-themes.mjs`. `LAND_CANVAS` names the lasting canvas folder, never a temporary copy.
- **Add-on page words:** `node scripts/land-addons-docs.mjs [content-dir]` writes `docs/land/addons.ts` and
  `land-addons-price-report.json`; prices become tokens, an amount the price book lacks stops the run.
- **Dictionaries (twelve languages):** `node scripts/land-i18n-assemble.mjs [--run <dir>] [--lang hi,ur]` builds
  `public/i18n/<code>.json` from a translation run; `node --experimental-transform-types scripts/land-i18n.mjs
  <slug>` lists what `ar` / `ru` still lack.
- **Sanity:** `pnpm --filter @academorix/cms seed` writes the NDJSON import files (never touches the dataset; the
  owner runs the imports); `pnpm --filter @academorix/cms typegen` rewrites `src/types/sanity/sanity.types.type.ts`. A new
  section type goes in `schema/land/<area>.ts` and the Studio mirror `apps/academorix/cms/src/constants/schema-types/sections/land/`.
- **Share-card assets:** `node scripts/gen-og-assets.mjs` (`og-assets.test.mjs` fails on drift).

## Never

Edit `lib/marketing/live-shots/**`, `src/styles/land/live-shots.css`, `src/types/sanity/sanity.types.type.ts` or
`public/i18n/*.json` by hand; add a literal price; add a hex colour outside the artwork list; write a user-visible
word in a component; add a second money formatter, link component or frame.
