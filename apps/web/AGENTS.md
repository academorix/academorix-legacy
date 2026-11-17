# apps/web — agent guide (the landing, academorix.com)

Read this file, `README.md` (environment, deploy), `components/land/README.md` (how a page is built, the owner's
page rules) and `docs/standards/ui.md` first. Decisions are in `docs/adr/0050` to `0053` (Proposed; numbers may
change at merge). Design source: the design lane's `PAGE-TYPES.md` (sections 11 to 25) and the canvas boards.

## What it is

Next.js 16 (App Router, React 19) on Cloudflare Workers through OpenNext (`wrangler.jsonc`, `open-next.config.ts`:
prerendered pages in KV, tag cache in D1). Words and sections live in Sanity (project `8h1qe8ww`, dataset
`production`); prices, status chips, promotions and the price catalogue come from the `services/platform/website`
public endpoints (`lib/website`). Ops > Website is the one door for editing them (ADR 0053).

## Structure

```text
app/[locale]/…            one route tree for every language; app/api/* handlers (forms, help, geo, pay, revalidate, draft-mode)
                          public utility pages: pay/[token], check, check/[number], c/[token] (noindex, rendered per request)
components/land/
  kit/                    Section, Head, Cta, More, Shot, LiveShot, frames, Rail, motion, SiteLink, Photo, player card,
                          enter runtime (enter-client.ts, enter-format.ts), kanban (kanban.tsx, kanban-client.tsx),
                          provider marks (provider.tsx, provider-marks.ts) …
  shell/                  root-shell, announcement bar, header (headroom), menus, product bar, footer, language menu,
                          plain-shell.tsx (the marker of a transactional page)
  sections/<area>/        one folder per area; sections/registry.tsx maps a section `_type` to its component
  states/ brand/ util/    error and consent states; wordmark, pictogram, AI mark; small shared parts
                          (util/related-products.tsx: the one related row that ends a product page)
  routes/ doc-page.tsx page-route.tsx      the route glue (routes/certificate-route.tsx: the three check addresses)
components/pay/           the invoice pay page (pay-route.tsx, pay-form.tsx, pay-notice.tsx)
lib/marketing/content/    loader (index.ts), schema/ (types), docs/ (English snapshot), ar/ + ru/ (TypeScript
                          dictionaries), dictionaries.ts (the twelve asset languages), translate.ts, local.ts
lib/marketing/prices/     price tokens, the price table, the one money function (ADR 0050)
lib/marketing/live-shots/ GENERATED frames (index.ts + generated/): never edit
lib/website/              the public website endpoints (client.ts: 60 s Next cache, 4 s timeout, fallback report)
lib/i18n/locale.ts        the fifteen locales and their URL helpers (ADR 0051)
lib/pay/                  the pay link client (api.ts) and the pure page state (state.ts)
lib/recognition/          the public certificate check: client.ts (typed, never throws), server.ts (origin + edge
                          headers), format.ts, private-path.ts (masks /c/<token> and /check/<number>)
lib/edge-headers.ts       the edge proof the Worker sends to the API (server only)
lib/sanity/               GROQ queries, normalisers, generated sanity.types.ts
styles/globals.css        imports brand tokens, theme, patterns, fonts, then land.css and styles/land/<area>.css
public/i18n/<code>.json   the twelve asset-language dictionaries (static assets, never bundled; 10,496 strings each)
scripts/                  generators, guards and node tests (see Tests)
```

## Rules

1. **Words are content.** No user-visible word, label, alt text or `aria-label` is written in a component: it comes
   from a Sanity document or site copy through the loader (`getPage`, `getAll`, `getNavigation`,
   `getSiteSettings`). Components never import the snapshot (`content/local.ts`, `content/docs`, `ar`, `ru`):
   `scripts/content-boundary.test.mjs` fails on it. The snapshot is the seed for the Studio import and the data of
   tests (`SANITY_DISABLED=1`); at runtime Sanity is the only source, and only the "redesign defaults" in
   `content/index.ts` read the snapshot until the dataset is re-seeded. Last-resort words (when even the content layer fails) are in
   `states/last-resort.tsx`, plus one default label in `lib/marketing/product-bar.ts`.
   **Shape guard:** a dataset page, sport, solution, resource or legal document is used only if every section type in it
   is in `RENDERABLE_SECTION_TYPES` (`content/shape.ts`, generated from the section registry: run
   `node scripts/gen-section-types.mjs` after adding or removing a section component; `content-shape-guard.test.mjs`
   fails when stale); an old-shaped one is served as its snapshot document, so deploy and seed import work in either order.
2. **Prices are never typed.** A price in a document or dictionary is a token (`{{price:KEY}}`, `{{amount:KEY}}`,
   `{{currency}}`; grammar in `lib/marketing/prices/tokens.ts`) filled by the loader from the price book in code,
   overlaid by the public catalogue (`GET /website/public/catalogue`), in the visitor's price region. A component
   gets a number from `lib/website/catalogue.ts` or `lib/marketing/prices`, never a literal.
   `scripts/prices-in-content.test.mjs` fails on a literal amount (the invented sample figures are listed with their
   reason). Money is integer minor units, printed by the one money function in `lib/marketing/prices/money.ts`:
   currency code first, every decimal ("AED 249.00"), Latin digits in every language, a no-break space between code
   and figure. Do not write another `Intl.NumberFormat(... currency)`.
3. **One lime action per page body.** The page's primary is lime (`<Cta variant="primary">` sets `data-volt`; the
   header's action steps down to outline while it is in view). **Start free trial is never lime**: it is the
   ghost secondary. A lime closing slab carries an ink button. Buttons inside product frames are part of the frame.
4. **Grounds B** (owner, 15 Nov: "B is good"): one ground per page (Paper in light, Night in dark), no grey
   alternate band, at most three stages (inverse, lime slab, one picture band), stages are panels with 24 px of
   ground around them, no boxed page, no rails. Cards are `surface` plus a `border` hairline. Tokens are in
   `styles/land.css` sections 0b to 0d. Dark uses the lifted surfaces: they are a local copy of the brand set until
   `@academorix/brand` carries it (`land.css` 0c: delete the block then).
5. **Tokens only** in components and layout CSS: `bg-surface`, `text-muted`, `bg-accent`, `text-mark`,
   `border-separator`. Colour literals are allowed only in token files and the artwork named in ADR 0050 (the player
   card, an invented academy's skin on the white-label page, device hardware, provider marks and flags,
   generated frames). Lime is a fill with ink on it, never text on a light ground (`text-mark` / `text-link`).
6. **External links go through `SiteLink`** (`kit/link.tsx`), `More` or `Cta`: new tab, `rel="noopener noreferrer"`,
   the external mark, sr-only "(opens in a new tab)" (owner, 15 Nov night). Never `<a href="https://…">` in a
   component; `mailto:`, `tel:`, `sms:` stay plain. A server component imports `isExternal` from `kit/link-host`.
7. **Frames come from generated live shots.** A product screen is `<Shot>` / `<LiveShot name="<area>/<name>">`
   (markup captured from the design canvas, ADR 0052); never port canvas markup by hand and never draw a console
   screen in JSX. Frames follow `components/land/README.md` "Frames" (anchor body, own first line, no bezel on a
   lifted element, no chips in a toolbar). People in frames are the fictional cast.
8. **Motion plays once, in view, and respects reduced motion.** Everything moves without a hover (owner, 16 Nov):
   the kit-level enter runtime does it for frames, cards and big numbers, so a page never has to ask (section
   "The enter runtime" below). Use the kit primitives (`kit/motion.tsx`,
   `MotionRuntime`, `data-motion`, `Rail`); entrances play once, `live` loops run for the one element in view with
   the tab visible; only transform, opacity and clip-path move; nothing a visitor must read depends on motion;
   `prefers-reduced-motion` shows the settled state. No layout shift: reserve every box (CLS 0 at 1440 and 390).
9. **Right to left is real.** Logical properties only (`ms-`, `pe-`, `start-`, `text-start`, `border-s`); a physical
   one needs an `rtl-physical:` reason; arrows mirror (`rtl:-scale-x-100`); Arabic display type is upright, never
   capitals; Latin digits. `check-rtl` is in `lint`.
10. **Illustrations are the brand set.** No `<svg>` written in a component: icons from `@gravity-ui/icons`,
    pictograms `<Pictogram>`, drawings `SpotIllustration`, AI `<AiMark>` (brand lime and speed bars, never a sparkle or
    purple). A diagram that is not an illustration is listed with its reason in `ci/scripts/illustration-allowlist.json`;
    `check-illustrations` skips `generated` folders. Three files (`kit/motion.tsx`, `sections/addons/e-signatures/sign-mark.tsx`,
    `sections/addons/video-analysis/index.tsx`: a chart, a signature, a tactics board) wait for three owner-approved allowlist
    lines (`.claude/worktrees/LANDING-ILLUSTRATION-ALLOWLIST-LINES.md`); lint is red at that check until they are added.
11. **Native elements.** Pressables are HeroUI, a kit part, or a real `a` / `button` / `summary`: never a clickable
    `div`, `span` or `li`, no `cursor-pointer` (`check-cursors`). A native `<dialog>` with `showModal()` and the
    `.ld-scrim` is allowed for overlays (ADR 0050). A select is the searchable picker, not a raw `<select>`.
12. **Locales** (ADR 0051): English unprefixed, then `ar` and `ru` (TypeScript dictionaries, prerendered) and twelve
    on-demand languages from `public/i18n/<code>.json`, all but English and Arabic flagged Beta
    (`lib/i18n/locale.ts` `LOCALE_META`). The list is also in `next.config.mjs`; `locale-table.test.mjs` keeps
    them equal, and `services/platform/website/locales.test.ts` keeps the service's `SITE_LOCALES`,
    `WEBSITE_LOCALES` of `@academorix/api` and this list equal (ids, order, Beta flags). Dictionaries are exact English
    string -> translation; a missing string shows English. The twelve dictionaries are complete (10,496 strings
    each, translated and given a consistency pass, 16 Nov); what is still open is the native readers, the frame
    dictionaries (frames show the board's English text) and the Sanity imports (section "Languages tooling").
    A new hand-written copy table is for `en`, `ar`, `ru` only (`copyLocale`). A changed or new English string
    falls back to English in the twelve until a translation delta is merged: do not edit `public/i18n` by hand.
13. **Ops owns what Ops owns.** Promotions, status chips, providers, the price catalogue, redirects and page
    publishing are edited in Ops > Website. Read them only through `lib/website` (server only, `readPublic`
    reports a fallback). Sport facts, product frames, form behaviour and legal approval stay in code. The two
    counting beacons of the website service need the edge proof (section "Public pages and the edge proof").
14. **No secrets in the repo.** Public values are `NEXT_PUBLIC_*` (README table); secrets are Worker secrets a human
    sets. Never write a key, token or licence value into a file, a log or a document.
15. **Analytics and errors.** Only `@academorix/analytics` (`lib/analytics.tsx`), only after consent, only catalogued
    events, no personal data; errors only through `lib/error-reporting.ts`. No inline third-party script.
16. **Copy.** Plain, sentence case, no em dashes, no exclamation marks, no emoji; status ("Beta", "Coming") is a
    field and a chip, never typed into a title. No headline figures, no customer logos (owner, 15 Nov). Personal data
    is stored in the UAE; AI processing in the EU or US is the one exception: say it in those words.
17. **Accessibility.** One h1 (the hero's), headings in order, a name on every interactive element, colour never the
    only signal, skip link and `<main id="main">`, focus visible, two-decimal money read in order.

## The enter runtime, the header and shared kit parts (16 to 17 Nov)

**The enter runtime** (`components/land/kit/enter-client.ts`, started once by `MotionRuntime`; pure number rules in
`kit/enter-format.ts`; styles in `styles/land/enter.css`). It makes everything on a page move when it comes into
view, without hover, so no section asks for it. Rules: never under `prefers-reduced-motion`; every hidden start state
applies only under `<html data-motion-ready>` and only to an element the script marked, so with no script the
settled page shows; an entrance plays **once per page load** (`data-ld-in` is never removed; a reload replays);
only `opacity`, `translate` / `scale` and an SVG dash offset move, so no box changes size.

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
  (an sr-only copy). `data-ld-nocount` opts a number out. Tests: `scripts/enter-format.test.mjs`.
- **Shadows never cut.** `--ld-shadow-safe` (48 px, last section of `enter.css`) is the safe space around a framed
  element: the clipping boxes of frames and hero scenes clip open by that space at the sides and top. The checker
  is `scripts/shadow-sweep.mjs` (below).

**The headroom header** (`shell/header.tsx` `useHeadroom`). `<html data-head="hide|show">`: the sticky header slides
away on scroll down (after 96 px) and returns on any upward scroll; it stays shown at the top, while a menu or the phone
menu is open and while focus is inside it, and the bounce past either end is ignored. The product bar rides with it
(`.lk-pbar.is-stuck` sits under the header while it shows and moves to the top while it hides, `translate` only, in
`styles/land.css`), and the header's lime action steps down to outline while the bar is pinned. Reduced motion still
hides and returns, without the slide.

**One kanban** (`kit/kanban.tsx`, server; `kit/kanban-client.tsx`, the glide and the phone's column tabs;
`styles/land/kanban.css`). Content type `KanbanBoard` (`lib/marketing/content/schema/land/modules.ts`: `KanbanColumn`,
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
neutral tile, with "Works with" wording, never as a partnership.

**One related row** (`util/related-products.tsx`, `RelatedFor` / `RelatedProducts`; styles `styles/land/related.css`).
It replaced Previous / Next on every product page (owner, 16 Nov: "feels like e-commerce or a blog"): three plain
cards from the product bar's sibling group, the pages after this one wrapping round, from the navigation document, with
the group's "See all" link; no arrows, no direction words. The founding line's tokens are filled from the price book.
The old `PrevNextFor` (`shell/product-bar.tsx`) and `kit/prev-next.tsx` are no longer drawn by any page: delete them
with the next kit clean-up.

## Public pages and the edge proof

These are utility pages for a payer or a stranger, not marketing pages. They share three rules: **plain shell**, the
**token is the credential** (generic title, `robots: noindex, nofollow`, `referrer: no-referrer`, rendered at request
time: `dynamicParams = true` on the pay page, `force-dynamic` on the check pages; the metadata never resolves the token), and **no personal data in a log**.

- **Plain shell** (`shell/plain-shell.tsx`). A page renders `<PlainShell />`, a hidden marker; `styles/land/flows.css`
  ("plain public shell") finds it with `:has()` and hides the announcement bar, the header's menus and actions, the
  phone menu and the help chat. Only the logo, the language menu and the footer stay. Used by the pay page and the
  certificate check.
- **Pay page** `/pay/<token>` (`components/pay/pay-route.tsx`, `pay-form.tsx`, `pay-notice.tsx`; route handler
  `app/api/pay/[token]/intent`, unchanged). One 520 px column, the academy first. Its state is decided by the pure
  `lib/pay/state.ts` from two answers only: whether commerce still resolves the link and Stripe's `redirect_status`.
  States: `ready`, `declined` (live link, a failed payment came back), `paid` (`succeeded`), `processing`, `gone`
  (paid, cancelled, expired or replaced all come back as one answer), `error` (a `redirect_status` it does not know:
  never guessed, never "paid"). Nothing here marks an invoice paid; settlement is the signed webhook. Stripe's own
  words use `stripeLocale()`. Its words are a typed copy table in `pay-route.tsx` (`en`, `ar`, `ru`; rule 12).
  Test: `scripts/pay-route.test.mjs`.
- **Certificate check** (`components/land/routes/certificate-route.tsx`, `components/land/sections/flows/certificate-check.tsx`,
  words in `docs/land/certificate-check.ts`, `noIndex: true`). Addresses: `/check` (the form; `?number=` redirects to the
  next address, so it works without JavaScript), `/check/<number>` (a typed number: award, academy, dates, **never a
  name, group or age band**: the client drops `holder` even if the service sends it) and `/c/<token>` (the QR link: the
  name exactly as printed, only here). States: form, valid, revoked (with the withdrawal date), not found (an unknown or
  malformed number or token, answered as HTTP 200 by the service), "too many checks" (429, with the retry
  countdown from `Retry-After`) and "not available" (the service is down or not deployed). The typed client is
  `lib/recognition/client.ts` (never throws; the number and token are never logged, never in an error, never cached); the
  server door is `lib/recognition/server.ts`. The endpoints are the contract in
  `.claude/worktrees/PUBLIC-CERTIFICATE-CHECK-CONTRACT.md`; the generated `@academorix/api` client has no such functions
  yet (a `TODO(build lane)` in the client says what to replace). Tests: `scripts/recognition-client.test.mjs`.
- **Private paths are masked.** `lib/recognition/private-path.ts` `maskPrivatePath` turns `/c/<token>` into `/c/:token`
  and `/check/<number>` into `/check/:number` (with or without a language prefix); `lib/analytics.tsx` page tracking
  and `lib/error-reporting.ts` (request URL and transaction) both use it. A new credential-in-the-path page must be
  added to that one rule.
- **The explainer** `/trust/how-academies-are-verified` is an ordinary, indexed page document
  (`docs/land/verification.ts`, `pageRoute("how-academies-are-verified")`): the Verified mark, what Academorix checks
  and what the public never sees. It has no endpoint.
- **Edge proof** (`lib/edge-headers.ts`). The Worker's `EDGE_WORKER_SHARED_SECRET` (a Worker secret a human sets; same
  value as the API's `EdgeWorkerSharedSecret`) is sent as `X-Academorix-Edge-Proof`. `edgeForwardHeaders()` adds the
  visitor's `CF-Connecting-IP` as `X-Forwarded-For` so the rate limit counts the visitor, not the Worker (pay link, help
  chat, certificate check); `edgeProofHeader()` sends the proof alone for the render's counting beacon
  `POST /website/public/fallback-report` (`lib/website/client.ts`). Since 17 Nov the website service requires it on both
  beacons (`BEACON_NEEDS_EDGE_PROOF` is on): without the binding the counts stay empty and nothing breaks. The landing does
  not send `redirect-hit` yet (the redirect reader is not in `apps/web`); when it does, it sends the same header.

## Languages tooling

- `scripts/land-i18n-assemble.mjs [--run <dir>] [--lang hi,ur] [--report <file>]` builds `public/i18n/<code>.json`
  (`{ "strings": { English: translation }, "marks": {} }`) from a translation run (`master.json` and
  `out/<lang>/chunk-NN.json`, default run `.claude/workflows-tmp/i18n-site`; run folders `zh-Hans` and `pt-BR` become
  the assets `zh-hans.json` and `pt-br.json`). It skips an entry whose placeholders, tags, links or numbers differ from
  the English or that uses non-Latin digits, and lists it in the report. Output is deterministic. Test:
  `scripts/land-i18n-assemble.test.mjs`. The dictionaries are static assets served lazily from the `ASSETS` binding
  and are never bundled into the Worker.
- **Studio seed per language.** `pnpm --filter @academorix/studio seed` writes one `landing-<code>-full.ndjson` for each of
  the thirteen other languages (ru, hi, ur, bn, ml, fil, fa, zh-hans, fr, es, pt-br, de, tr) by running every English
  document through that language's dictionary (so the seed equals what the site renders), then
  `landing-translation-metadata.ndjson` (one `translation.metadata` per page linking all fifteen; imported LAST with
  `--replace`). The seed prints coverage per language and fails only on a broken placeholder or price token in a
  Beta language. `cd apps/studio && mise exec -- pnpm run test` is the content validator; run it when schema or
  seed-facing content changes. The owner runs the imports (`OWNER-CHECKLIST.md`, "Fifteen languages in Sanity").
- **One list in four places:** `apps/web/lib/i18n/locale.ts` (`LOCALE_META`), `WEBSITE_LOCALES` in
  `packages/academorix/api/src/website.ts`, `SITE_LOCALES` in `services/platform/website/locales.ts`, and
  `apps/studio/env.ts` `LANGUAGES`; plus `next.config.mjs` and the Ops list `apps/operator/src/lib/website/site-languages.ts`.
  Page-level status in Ops covers all fifteen; the **wording** an Ops editor writes (promotion copy, status notes,
  provider wording, header button labels) stays `en`, `ar`, `ru`, and the other twelve read English (`asLocale`).
- **Fonts.** Latin, Arabic and the Roboto Cyrillic fallback are self-hosted; Devanagari, Bengali, Malayalam, Han and the
  Urdu / Persian Arabic faces are not yet (`styles/fonts.css` names the `@fontsource` packages to add: Noto Sans
  Devanagari, Bengali, Malayalam, SC, Arabic, and Vazirmatn), so those pages use the device's own face.

## Price tokens and the shape guard (reference)

- Tokens (`lib/marketing/prices/tokens.ts`): `{{price:KEY}}` the amount with its code ("AED 29.00"), `{{amount:KEY}}` the
  figure alone, `{{currency}}` the code. A key is a dotted path: `plan.<plan>.month|overage`, `addon.<addon>.<plan>[.setup|.unit]`,
  `meter.<meter>`, `pack.<pack>`, `founding.<offer>.month|list|saving`, `example.<line>`. Own domain is priced on every plan, so
  pages write `addon.own_domain.starter`. `resolve.ts` fills a string in the visitor's currency only when every token in it
  has an amount there, else in AED, never converted; a missing key prints nothing and is reported. `book.ts` is the code
  price book overlaid by the public catalogue; `money.ts` is the one money function. Keep every token when you edit or
  translate a string; a dictionary entry holds the same token as its English key.
- The shape guard (`content/shape.ts`, rule 1) is generated: after adding or removing a section component run
  `node scripts/gen-section-types.mjs`; `content-shape-guard.test.mjs` fails when it is stale.

## Shadow sweep

`mise exec -- node apps/web/scripts/shadow-sweep.mjs [--base http://localhost:3178] [--route /product/schedule ...]
[--widths 1440,390] [--min 3] [--json out.json]`, from the repo root against a running server, Chromium from the e2e
package. For each English route in `scripts/route-urls.baseline.txt`, at 1440 and 390 px with reduced motion, it finds
every element that paints an outer `box-shadow` and reports a shadow that a clipping ancestor (overflow, `clip-path`,
`contain: paint`) or the page width cuts while the element itself is whole. Generated `.axl` screens are not swept
inside. Exit 1 on a finding. Fix a cut by giving the clipping box `--ld-shadow-safe`, never by removing the shadow.

## Tests and gates

```bash
pnpm --filter @academorix/web typecheck
pnpm --filter @academorix/web lint        # oxlint + check-cursors + check-rtl + check-illustrations
pnpm --filter @academorix/web test        # node:test files in scripts/*.test.mjs (content boundary, prices in
                                          # content, locale table and parity, dictionaries, live-shot anchors,
                                          # add-on status, pricing catalogue, forms, SEO, share, fonts, OG, enter-format
                                          # count-up rules, pay-route, recognition-client, land-i18n-assemble)
pnpm --filter @academorix/web build:cf && pnpm --filter @academorix/web smoke:cf   # OpenNext build + workerd smoke
pnpm e2e:landing                          # Playwright, tests/e2e/landing (navigation, pricing, rtl, links, seo, a11y, ai …)
node scripts/check-states.mjs components/land/sections/<area>    # every link / button has hover + focus (not in lint)
```

Not in `lint` today: `check-states`, `check-pickers`. The axe scan (`tests/e2e/landing/a11y.spec.ts`) is report only.
Budgets: Lighthouse accessibility 95 and SEO 100 (`figentra.yaml`); there is no per-route CSS or JS budget yet
(`globals.css` imports every area stylesheet for every route; ADR 0050 sets the goal).

## Regenerating things

- **Frames** (needs the design canvas on this machine; CI cannot rebuild them): `mise exec -- node apps/web/scripts/land-shot.mjs grab <Board> <index> <area>/<name>`
  then `… land-live.mjs build` (rewrites `lib/marketing/live-shots/*` and `styles/land/live-shots.css`),
  then `land-shot-themes.mjs`. `LAND_CANVAS` names the lasting canvas folder, never a temporary copy.
- **Add-on page words:** `node scripts/land-addons-docs.mjs [content-dir]` writes `docs/land/addons.ts` and
  `land-addons-price-report.json`; prices become tokens, an amount the price book lacks stops the run.
- **Dictionaries (twelve languages):** `node scripts/land-i18n-assemble.mjs [--run <dir>] [--lang hi,ur]` builds
  `public/i18n/<code>.json` from a translation run; `node --experimental-transform-types scripts/land-i18n.mjs
  <slug>` lists what `ar` / `ru` still lack.
- **Sanity:** `pnpm --filter @academorix/studio seed` writes the NDJSON import files (never touches the dataset; the
  owner runs the imports); `pnpm --filter @academorix/studio typegen` rewrites `lib/sanity/sanity.types.ts`. A new
  section type goes in `schema/land/<area>.ts` and the Studio mirror `apps/studio/schemaTypes/sections/land/`.
- **Share-card assets:** `node scripts/gen-og-assets.mjs` (`og-assets.test.mjs` fails on drift).

## Never

Edit `lib/marketing/live-shots/**`, `styles/land/live-shots.css`, `lib/sanity/sanity.types.ts` or
`public/i18n/*.json` by hand; add a literal price; add a hex colour outside the artwork list; write a user-visible
word in a component; add a second money formatter, link component or frame.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Product analytics events (`@academorix/analytics`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | PostHog (console, mobile when wired), GA4 (landing) — only after consent; debug adapter locally                      | **no personal data**: catalogued props only (enum / number / boolean / public id / scrubbed label / normalised path); person + athlete ids (`ath_` `per_` `usr_` …) redacted; emails, phones, dates scrubbed; athlete personas never identified; replay masked and off on medical / safeguarding routes                                                                                                           |
| Website leads in the CRM (flag `marketing.crm.twenty`, off by default; landing `CRM_HANDOFF`): name, work email, phone, academy / organisation, role, size, country, plan of a **demo or DPA request only** — never the free-text message, never a beta / waitlist sign-up | queue `crm_leads` in `services/comms/marketing` (global, no RLS; deleted once synced, purged after 30 days) → the self-hosted Twenty CRM at `crm.academorix.com` (UAE) as a Person + Opportunity (`crm-twenty.ts`, `TwentyApiKey` / `TwentyBaseUrl`) | Academorix's own sales team; website visitors only, never an academy's members, athletes or families; accepted only with the landing's edge proof (`EdgeWorkerSharedSecret`); an existing Twenty Person is never changed by a lead; kept 24 months in Twenty, erased on request (`docs/runbooks/ops-integrations-uae.md`); logs carry the kind, short reference and HTTP status only |
| Sign-up ad attribution cookies (row 20.16): `amx_ad=1` (the visitor's Advertising yes), `amx_gclid` (Google Ads click id) | browser, first-party on the parent domain (`NEXT_PUBLIC_COOKIE_DOMAIN`), 90 days; written by the landing (`apps/web/lib/analytics.tsx`), read by the console sign-up (`apps/console/src/lib/signup-ads.ts`) | written only after the Advertising yes and cleared on no / withdraw; before it the click id lives in page memory only; the console forwards them (with `_fbp` / `_fbc` / `_ga`) in `createAcademy.attribution` and fires its sign-up pixel only with that yes and the server's `conversionEventId`; never a name, email or our id |
| Ad attribution on the visitor's browser (row 20.16): the Advertising answer (`ax_adc`) and the Google Ads click id (`ax_gclid`, 90 days) as first-party cookies on the site's own domain | the visitor's browser only (`@academorix/analytics/web` `ad-attribution.ts`); read by the console sign-up and sent once in `createAcademy` `attribution` | written by the landing only after the Advertising yes and removed when it is withdrawn; no name, email or id of ours; the console's sign-up pixel carries the hashed event id only |
| Public help chat (phase 4, `ai.publicHelp`, off everywhere): the visitor's question only | sent to the Claude API with the public marketing corpus (no account, no academy, no tools); not stored; per-visitor rate-limit counter keyed by a salted, day-scoped hash of the address (cache, 70 min); counts in `ai_platform_usage` (public bucket) | anyone on the website; health / safeguarding questions answered locally with no model call; the website's `/api/help` route forwards the address only for the limit and keeps nothing |
| Crash / error reports (mobile, console, landing) | the Sentry SDKs, sent to whichever Sentry-compatible server the DSN names: the self-hosted GlitchTip at `errors.academorix.com` (UAE) once the owner swaps the DSNs, else Sentry (`EXPO_PUBLIC_SENTRY_DSN`, `VITE_SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`; source-map upload server `SENTRY_URL`), `docs/adr/0008-sentry-mobile-errors.md`, `docs/runbooks/glitchtip-errors.md` | **no personal data**: no user, IP, screenshots, view hierarchy or replay; navigation breadcrumbs only; tags are the environment, update id and value-free codes |
