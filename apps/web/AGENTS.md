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
components/land/
  kit/                    Section, Head, Cta, More, Shot, LiveShot, frames, Rail, motion, SiteLink, Photo, player card …
  shell/                  root-shell, announcement bar, header, menus, product bar, footer, language menu
  sections/<area>/        one folder per area; sections/registry.tsx maps a section `_type` to its component
  states/ brand/ util/    error and consent states; wordmark, pictogram, AI mark; small shared parts
  routes/ doc-page.tsx page-route.tsx      the route glue
lib/marketing/content/    loader (index.ts), schema/ (types), docs/ (English snapshot), ar/ + ru/ (TypeScript
                          dictionaries), dictionaries.ts (the twelve asset languages), translate.ts, local.ts
lib/marketing/prices/     price tokens, the price table, the one money function (ADR 0050)
lib/marketing/live-shots/ GENERATED frames (index.ts + generated/): never edit
lib/website/              the public website endpoints (client.ts: 60 s Next cache, 4 s timeout, fallback report)
lib/i18n/locale.ts        the fifteen locales and their URL helpers (ADR 0051)
lib/sanity/               GROQ queries, normalisers, generated sanity.types.ts
styles/globals.css        imports brand tokens, theme, patterns, fonts, then land.css and styles/land/<area>.css
public/i18n/<code>.json   the twelve asset-language dictionaries (static assets, never bundled)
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
8. **Motion plays once, in view, and respects reduced motion.** Use the kit primitives (`kit/motion.tsx`,
   `MotionRuntime`, `data-motion`, `Rail`); entrances play once, `live` loops run for the one element in view with
   the tab visible; only transform, opacity and clip-path move; nothing a visitor must read depends on motion;
   `prefers-reduced-motion` shows the settled state. No layout shift: reserve every box (CLS 0 at 1440 and 390).
9. **Right to left is real.** Logical properties only (`ms-`, `pe-`, `start-`, `text-start`, `border-s`); a physical
   one needs an `rtl-physical:` reason; arrows mirror (`rtl:-scale-x-100`); Arabic display type is upright, never
   capitals; Latin digits. `check-rtl` is in `lint`.
10. **Illustrations are the brand set.** No `<svg>` written in a component: icons from `@gravity-ui/icons`,
    pictograms `<Pictogram>`, drawings `SpotIllustration`, AI `<AiMark>` (brand lime and speed bars, never a sparkle or
    purple). A diagram that is not an illustration is listed with its reason in `ci/scripts/illustration-allowlist.json`;
    `check-illustrations` skips `generated` folders.
11. **Native elements.** Pressables are HeroUI, a kit part, or a real `a` / `button` / `summary`: never a clickable
    `div`, `span` or `li`, no `cursor-pointer` (`check-cursors`). A native `<dialog>` with `showModal()` and the
    `.ld-scrim` is allowed for overlays (ADR 0050). A select is the searchable picker, not a raw `<select>`.
12. **Locales** (ADR 0051): English unprefixed, then `ar` and `ru` (TypeScript dictionaries, prerendered) and twelve
    on-demand languages from `public/i18n/<code>.json`, all but English and Arabic flagged Beta
    (`lib/i18n/locale.ts` `LOCALE_META`). The list is also in `next.config.mjs`; `locale-table.test.mjs` keeps
    them equal. Dictionaries are exact English string → translation; a missing string shows English. A new
    hand-written copy table is for `en`, `ar`, `ru` only (`copyLocale`). The rest of the language job is deferred
    (owner, 16 Nov): do not start it.
13. **Ops owns what Ops owns.** Promotions, status chips, providers, the price catalogue, redirects and page
    publishing are edited in Ops > Website. Read them only through `lib/website` (server only, `readPublic`
    reports a fallback). Sport facts, product frames, form behaviour and legal approval stay in code.
14. **No secrets in the repo.** Public values are `NEXT_PUBLIC_*` (README table); secrets are Worker secrets a human
    sets. Never write a key, token or licence value into a file, a log or a document.
15. **Analytics and errors.** Only `@academorix/analytics` (`lib/analytics.tsx`), only after consent, only catalogued
    events, no personal data; errors only through `lib/error-reporting.ts`. No inline third-party script.
16. **Copy.** Plain, sentence case, no em dashes, no exclamation marks, no emoji; status ("Beta", "Coming") is a
    field and a chip, never typed into a title. No headline figures, no customer logos (owner, 15 Nov). Personal data
    is stored in the UAE; AI processing in the EU or US is the one exception: say it in those words.
17. **Accessibility.** One h1 (the hero's), headings in order, a name on every interactive element, colour never the
    only signal, skip link and `<main id="main">`, focus visible, two-decimal money read in order.

## Tests and gates

```bash
pnpm --filter @academorix/web typecheck
pnpm --filter @academorix/web lint        # oxlint + check-cursors + check-rtl + check-illustrations
pnpm --filter @academorix/web test        # node:test files in scripts/*.test.mjs (content boundary, prices in
                                          # content, locale table and parity, dictionaries, live-shot anchors,
                                          # add-on status, pricing catalogue, forms, SEO, share, fonts, OG)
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
