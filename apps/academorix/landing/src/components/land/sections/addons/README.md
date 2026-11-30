# `sections/addons` — the add-on page type

> Header comment for the page agents. Read it, then copy `payroll-wps/` (the reference page).
> Design source: `academorix-design-canvases/landing-addons-canvas/` (boards `LandAddOn<Name>P1`,
> `P2`, `PhoneP1` to `PhoneP3`; words `content/<slug>.json`; `HANDOFF.md` for each page's signature
> motion). Rules: `src/components/land/README.md`, `PAGE-TYPES.md` sections 7 to 25 (19: an add-on page is
> not a template; shared on purpose: the price capsule, What you need, Price by plan, Questions,
> Related add-ons, the header and footer).

## What exists

One page type and one content type for all sixteen slugs: `own-domain`, `white-label`,
`email-sender`, `whatsapp-number`, `sms-sender`, `store-app`, `video-analysis`, `payroll-wps`,
`e-signatures`, `developer-api`, `live-streaming`, `ads-connector`, `background-check`,
`showcase-studio`, `shop`, `workforce` (was `operations`; the price book id stays `operations`).

```
src/app/[locale]/pricing/add-ons/[slug]/page.tsx, opengraph-image.tsx   the routes (addOnRoute, addOnOg)
sections/addons/route.tsx          static params from the documents, metadata, breadcrumb + FAQ JSON-LD
sections/addons/index.tsx          SECTIONS: section `_type` -> component (spread by ../areas.ts)
sections/addons/shared/            hero.tsx (AddOnHeroShell, tileIcon)  subnav.tsx  notify.tsx
                                   sections.tsx (needs, price by plan, questions, related, features)
sections/addons/<slug>/index.tsx   what is its own to one page (payroll-wps is the reference)
src/styles/land/addons.css             shared parts, then one block per page prefixed .ao-<slug>-
src/constants/marketing/content/schema/land/addons.constant.ts          the section types (+ the studio mirror in
                                   apps/academorix/cms/src/constants/schema-types/sections/land/addons.constant.ts, field for field)
src/constants/marketing/content/docs/land/addons.constant.ts            GENERATED words (scripts/land-addons-docs.mjs)
src/constants/marketing/content/docs/land/addons-build.constant.ts      builds the 16 documents: shared words, sections
src/constants/marketing/content/docs/land/addons-prices.constant.ts     the capsule, the table and the status, from the price book
scripts/land-addons-docs.mjs       reads the 16 content JSON files; writes addons.ts and
scripts/land-addons-price-report.json   every difference between the content files and the price book
```

A document is a `page` document: slug `add-on-<slug>`, path `/pricing/add-ons/<slug>` (so it is in the
sitemap, the share image and the Sanity `page` type without touching the foundation). Its sections:
`hero` (`addOnHero`, or the page's own `ao<Name>Hero`), the page's own signature sections, `addOnNeeds`,
`addOnPricing`, `addOnQuestions`, `addOnRelated`, then the core `cta` (closing band).

## The rules of the shell (do not redraw them)

- **Hero shell** `AddOnHeroShell` (shared/hero.tsx): back link, tile + name + "Add-on" chip (+ Coming
  chip), the headline (`ld-hero-t`, one `ld-hl` mark), the sentence, the price capsule (the figure rolls),
  the action row, the sticky page navigation. Your hero passes its own picture as `children` and its
  stage as `bg`; the CSS of the picture is yours (`.ao-<slug>-…`).
- **One lime action**: live add-on -> "Book a demo" (`Cta`, primary, `data-volt`; the header's action
  steps down while it is on screen). Coming add-on -> no price action; the button is "Tell me when it is
  ready" (secondary), which opens the dialog (native `<dialog>`, scrim, Escape, focus back) and posts
  the address to `/api/forms/newsletter`. "Start free trial" is never lime.
- **Status** (`shipped` / `coming`): all sixteen add-ons are Live on day one (owner, 16 Nov:
  `OWNER_LIVE_SLUGS` in addons-prices.ts), then the Ops status record can change a page at run time
  (`applyAddOnStatuses`); the price book's `launchState` and the content file's state are only fallbacks.
  Never type "Coming".
- **Prices** are never typed or copied: `capsuleOf(slug)` / `tableOf(slug)` read `ADD_ONS`, `METERS`,
  `PLAN_CATALOGUE`, `VIDEO_PACKS`; money prints "AED 79.00" (code and two decimals). A page with a
  special price shape (a meter, a pack, "price shown at checkout") gets its branch in `addons-prices.ts`.
- **Sticky page navigation** (shared/subnav.tsx): fixed under the header, shown when the hero's action
  row (`[data-ao-action]`) has scrolled away, uses `.lk-pbar` styles; anchors are `#overview`, `#need`,
  `#pricing`, `#faq`. Keep those ids on your sections (`anchor` in the document).
- **Stages**: a dark stage is `ld-band dark` (the grounds rule turns it into a panel); a lime stage is
  `data-ld-stage` with `--accent: var(--ink)` so the marker reads ink-on-lime (see `.ao-pw-volt`).

## Adding a page (the pattern)

1. Words: run `node --experimental-transform-types scripts/land-addons-docs.mjs` after any content
   delivery. For frames the board draws but the JSON does not hold (payslips, a ledger, a chat), add a
   converter to `PAGE` in the script (see `payroll-wps`) that returns typed data; never type words in a
   component.
2. Types: add the section interfaces to `schema/land/addons.ts` (extend `AoHeroBase` for the hero),
   the union `LandAddOnsSection`, the studio mirror, and the section into `docs/land/addons-build.ts`
   (replace `addOnHero` / `addOnFeatures` for your slug).
3. Component: `sections/addons/<slug>/index.tsx` exports the hero and the signature sections; register
   them in `sections/addons/index.tsx`. Server components; a client island only for real interaction.
4. CSS: a block in `src/styles/land/addons.css` (or `styles/land/addons-<group>.css`, imported once in
   `src/styles/globals.css`), every class `.ao-<slug>-…`.
5. Screens inside frames are live HTML (`<Shot>` / `LiveShot`; capture with `land-shot.mjs list / grab`
   against `LAND_CANVAS=…/landing-addons-canvas/project`; never run `land-live.mjs build`). To animate
   inside a frame write `.axl .<board-class> { … }` outside any `@layer`; never transform `.axl`.

## Motion (PAGE-TYPES 8, 13; the Landing Motion Lab's timings)

- The stage carries `data-motion="mark"`: the runtime (`kit/motion-client.tsx`) sets `data-in` once, when
  35% of it is in view (or it is already past). Entrances play once per visit.
- Every hidden start state sits under `:root[data-motion-ready]` and `:not([data-in])`; the plain CSS is
  the settled end state, so reduced motion, no JavaScript and the first paint show the finished page.
- Only `transform`, `opacity`, `clip-path` move. Curves and durations from the brand tokens
  (`--motion-*`, `--ease-burst / drive / sweep / press`); counters are the kit's `<Roll>`, not
  `@property` integers. One moving thing per viewport; a loop is 4 to 6 s, paused off screen and in a
  hidden tab (`<LiveMoment>` / `data-motion="live"`).
- RTL: lean and directions go through `--mo-dir` / `--mo-lean`; positions are logical
  (`inset-inline-start`), a rotation is `calc(var(--a) * 1deg * var(--mo-dir))`.
- Reference: `.ao-pw-*` in `src/styles/land/addons.css` (the fan of payslips and the pay run).

## Open items for the foundation

See the hand-over message of the add-ons agent: newsletter lists `addon-<slug>`, a first-class
`addOn` document type, the Related cards' small product moments.
