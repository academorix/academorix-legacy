# 0067 — The landing: architecture and delivery

- Status: Proposed. Renumbered on 2026-11-18 from 0050 (a duplicate of the path A ADR 0050, API catalogue from code) by owner decision; the landing set is now 0067 to 0070.
- Date: 2026-11-16
- Deciders: the owner (direction 15 Nov 2026 "grounds B", lime primary action, external-link mark, numbers, frames, Arabic pages; 16 Nov 2026 website control from Ops); Claude (record)
- Builds on: ADR 0008 (Sentry), ADR 0014 (hosts), ADR 0046 (residency), `apps/academorix/docs/src/internal/standards/ui.md`
- Related: ADR 0068 (languages), ADR 0069 (live-shot frames), ADR 0070 (Ops website control), `apps/web/AGENTS.md`

## Context

The landing (`apps/web`, academorix.com) was rebuilt on 15 and 16 Nov 2026 from the design canvas. Review of 16 Nov
(`.claude/worktrees/REVIEW-LANDING-FRONTEND-2026-11-16.md`, B4, B5, B23, D9) found that the branch introduced
patterns that no ADR or standard records:

- `apps/academorix/docs/src/internal/standards/ui.md` section 2 says the landing uses `@heroui/react` + `@heroui-pro/react` with the brand `tokens.css`
  and `patterns.css`. The rebuilt site is drawn in its own marketing stylesheet: `styles/land.css` (104 KB, the `ld-*`
  classes) and 40 area files in `styles/land/` (about 1.5 MB of source, of which `live-shots.css` is 362 KB), imported
  by `styles/globals.css` for every route. Before the rebuild the whole landing had one 9.9 KB `globals.css`. Only 22
  of the 377 TypeScript files under `components/land` import `@heroui/react` or `@heroui-pro/react`.
- Words and sections are in Sanity (project `8h1qe8ww`, dataset `production`); prices, status chips, promotions and
  the price catalogue come from public endpoints of `services/platform/website`.
- The site runs as a Cloudflare Worker through OpenNext. The Worker has no filesystem and a bundle size limit, and
  rendering every request once exceeded the Workers CPU limit (error 1102: see `open-next.config.ts`), which is why
  pages are prerendered and served from a cache.

## Decision

**1. A marketing styling layer, as a limited exception to "HeroUI components + brand tokens".** The landing keeps
HeroUI / HeroUI Pro for controls it can use, and draws composition, layout, motion and artwork in the marketing layer
(`styles/land.css` and `styles/land/<area>.css`, classes `ld-*` and area prefixes). The layer is allowed only under
these limits:

- **Tokens only.** Every colour, radius, shadow and font is a brand or theming token (`@academorix/brand/tokens.css`,
  `@academorix/theming/theme.css`) or a `--ld-*` alias of one. No hex, `rgb()` or `oklch()` literal in layout, text or
  control styles. Literals are allowed in token files and in four kinds of artwork, each commented where it is used:
  the player card (`player-card.css`), an invented academy's skin on the white-label page
  (`addons-white-label.css`), device hardware (`land.css`), and generated product frames (ADR 0069); provider marks
  (`kit/provider-marks.ts`) and flag drawings (`util/preferences/flag.tsx`) are the same case.
- **The dark lifted set is a bridge.** `land.css` section 0c copies the brand's approved `dark-lifted` values for
  `.dark` because `@academorix/brand` does not carry them yet; the block is deleted when the package does.
- **States and accessibility are the layer's job.** Marketing classes carry rest, hover, pressed, focus-visible,
  selected and disabled states (`land.css` section 15, `kit-rules.css`); `scripts/check-states.mjs` checks a link or
  button has them. Pressables are HeroUI, kit parts (`Cta`, `More`, `SiteLink`) or real `a` / `button` / `summary`.
- **Native `<dialog>` is allowed** for overlays (`showModal()`, `::backdrop` styled as the scrim, Escape and scrim
  press close, focus returns): used by the demo and founding pickers, the add-on notify form, the product bar, the
  phone menu and the consent banner. A raw `<select>` is not (the searchable picker is the rule).
- **Budget goal.** The layer should be imported per route area, not globally, and stay inside a gzip budget per route
  recorded in `figentra.yaml`. Today `globals.css` imports every area file on every route and only the Lighthouse
  budgets exist (accessibility 95, SEO 100 blocking). Meeting the goal is follow-up work, not a precondition.

**2. Content in Sanity, prices from the price book.** Components render no user-visible words: the loader
(`lib/marketing/content/index.ts`) is the only reader. Sanity is the only runtime source; the repo snapshot
(`content/docs`, `local.ts`, the `ar` / `ru` dictionaries) is the seed for the Studio NDJSON import and the data of
tests (`SANITY_DISABLED=1`), plus the "redesign defaults" that cover documents the dataset does not have yet
(`content-boundary.test.mjs` forbids components importing it). A price is a token resolved from the price book in code
overlaid by the public catalogue; one money function prints it (`lib/marketing/prices`). Public website reads are cached
60 seconds and fall back to the code price book when the backend does not answer; the fallback is reported (ADR 0070).

**3. Delivery.** Next.js 16 on Cloudflare Workers through OpenNext: prerendered pages in KV, tag cache in D1, a
Sanity webhook to `/api/revalidate`. `build:cf` then `smoke:cf` (local workerd, includes on-demand languages and a
dictionary asset) run before every deploy; deploys go through CI (staging on main, production behind the GitHub
Environment approval). Public values are baked at build time; secrets are Worker secrets set by a human.

**4. Checks.** `lint` (oxlint, `check-cursors`, `check-rtl`, `check-illustrations`), the node tests in
`scripts/*.test.mjs` (content boundary, prices in content, locale table and parity, live-shot anchors, add-on status,
fonts, SEO, share), the Playwright landing project (axe is report only), `check-states` (manual).

## Consequences

- The landing can match the canvas without bending HeroUI, at the price of a second styling system to maintain and
  about 1.6 MB of CSS source. Without the budget work every route ships all of it.
- Reviewers have written limits to hold the layer to; ui.md gets the matching wording
  (`.claude/worktrees/LANDING-UI-STANDARD-PROPOSALS.md`, written for the build lane).
- Hard-coded colours remain in a short, named list of artwork files; anything else is a review BLOCK.
- Editing content never needs a deploy; a Sanity or backend outage degrades to the last cached page or the code price
  book, never to a broken page.

## Alternatives considered

- **HeroUI only, utilities only.** The canvas's layout, stages, rails, marker sweep and motion primitives were drawn as
  CSS; rebuilding each in utilities would repeat the same declarations in hundreds of files and lose the shared
  states. Rejected for composition, kept for controls.
- **Per-component CSS modules.** Would give per-route splitting for free but not the shared `ld-*` vocabulary the
  boards and the design lane use. Revisit if the budget work finds the split too costly.
- **Snapshot as a general fallback when Sanity is down.** Would hide an outage and serve stale prices; rejected, Next
  keeps the last good page instead.

## Update 17 Nov 2026

What changed on the second branch (`claude/landing-public-pages`, stacked on the first). Facts only; the decision above stands and the status line is unchanged. Details are in `apps/web/AGENTS.md`.

- **Enter runtime without hover** (`components/land/kit/enter-client.ts`, `enter-format.ts`, `styles/land/enter.css`). One kit-level runtime, started by `MotionRuntime`, makes frames, cards, rows and big numbers move once as they come into view (owner, 16 Nov: everything moves without a hover). It never runs under `prefers-reduced-motion`, every hidden start state applies only under `<html data-motion-ready>` to an element the script marked, and only `opacity`, `translate` / `scale` and an SVG dash offset move. Count-up is limited to plain numbers in big type; dates, times, ranges, ids, phone numbers and prices on a page never count. `LiveShot` sets `data-ld-frame`; the generated markup is read, never edited. Test: `scripts/enter-format.test.mjs`.
- **Shadows never cut.** `--ld-shadow-safe` (80 px, `enter.css`; it was 48 px, less than the 76 px a drawer shadow reaches) is the safe space around a framed element; the clipping boxes of frames, hero scenes and bare generated screens clip open by that space, the foot included. The checker is `scripts/shadow-sweep.mjs` (reports an outer `box-shadow` that a clipping ancestor or the page width cuts; it survives a crashed browser and has an allow list with reasons); the sweep was run in Chromium over all 121 English routes at 1440 and 390 px and reports 0 findings (a few cases are on the allow list, each with its reason).
- **Font preload against layout shift** (`shell/font-preload.tsx`). The Geist 500, 700 and Geist Mono 400 faces that the hero frames draw are preloaded, so product-page CLS at 1440 is 0 (it was 0.0258 on marketing and 0.0141 on messaging).
- **Headroom header** (`shell/header.tsx` `useHeadroom`, `shell/product-bar-client.tsx`, `styles/land.css`). `<html data-head="hide|show">`: the header hides on scroll down after 96 px and returns on any upward scroll; it stays shown at the top, while a menu is open and while focus is inside it. The product bar rides with it.
- **One kanban** (`kit/kanban.tsx`, `kit/kanban-client.tsx`, `styles/land/kanban.css`; content type `KanbanBoard` with a Studio mirror). The console's board (column heads with counts, cards, calm card-move motion) set as `board` on a module hero or figure; used on both enrolment boards. It replaces any picture of a board.
- **Provider marks** (`kit/provider.tsx`, `kit/provider-marks.ts`). A provider renders its approved mark (Simple Icons CC0 or the official files in `public/logos/providers/`) or plain text in the body face; `ProviderTile` renders nothing without a mark. Google Calendar has its mark; Microsoft 365, Entra ID, Google Workspace, Okta, OpenStreetMap, UAE PASS, Zendesk, Freshdesk and Tawk.to are plain text until the owner approves official files. Provider marks stay on the artwork list above, as approved marks only.
- **Related row** (`util/related-products.tsx`, `styles/land/related.css`). One row of three plain cards from the product bar's sibling group replaces Previous / Next on every product page (owner, 16 Nov).
- **Plain shell** (`shell/plain-shell.tsx`, `styles/land/flows.css`). A transactional page (the invoice pay page, the certificate check) renders a hidden marker; CSS hides the announcement bar, menus, actions and help chat, leaving the logo, language menu and footer.
- **Ten-product family.** `kit/family.tsx` and `kit/family-files.ts` carry lockups and glyphs for Community, Desk, Video and Planner (`public/brand/family`); their pages are not drawn yet, so they are non-link cards.
- **One door to the plan, allowance and residency facts** (`lib/marketing/plan-facts.ts`, `lib/marketing/residency.ts`, and `lib/marketing/desktop-release.ts` for the release manifest). Plan ids, allowances, trial days, the billing currency, the add-on id type and the data region table are read through these contract modules, which only re-export the product's own tables; the landing keeps no copy and types no amount. Done for plan cards, comparison, home pricing, founding offer, role facts, the price table, the example month, social cards, the AI page, the trust, security, orgs and about pages, the content documents and the integrations catalogue (commits `e2f579301` to `8498f4d6b`, `cd2fbe19c`, `e3746108b`, `2673f918a`). The sweep is complete for the guarded content and components (commit `da24c3f0e`); `cbc6fc6270:docs/plans/landing-boundaries-2026-11-17.md` says done or owed for each crossing. Guard test: `scripts/plan-facts.test.mjs` (only re-exports, facts equal the product's, every plan id covered, content statements match, no typed amount, callers' imports exist, and no direct import of a plan, allowance, trial or residency name from the domain package under `content/docs`, `content/ar`, `content/ru` and `components/land`, with an empty allow list).
- **`check-states` is part of `lint`** (`apps/web/package.json`, `scripts/check-states.mjs`, commits `8855edb8c` to `312487de6`). It reads the marketing stylesheets, balances the opening tag, ignores comments and resolves class helpers, and reports 0 findings over `components/land` in 0.2 s. `check-pickers` is not in `lint`: it has 7 findings that wait for a design decision (`cbc6fc6270:docs/plans/landing-states-pickers-2026-11-17.md`).
- **Geist preload scoped to three routes** (`shell/geist-preload.tsx`, `ab78f36e5`; it replaces the site-wide Geist preload named above). Only `/product/marketing`, `/product/messaging` and `/product/payments` preload the Geist faces, the three that measured a layout shift above 0.005 without it; the list lives in `GEIST_ROUTES`. Test: `scripts/font-preload.test.mjs`.
- **Illustration guard allowlist** (`ci/scripts/illustration-allowlist.json`, `72bac03b5`). Three entries, each with its reason: the self-drawing chart in `kit/motion.tsx`, the signature stroke in `addons/e-signatures/sign-mark.tsx` and the tactics board and waveform in `addons/video-analysis/index.tsx`. They are product diagrams, not illustrations.
