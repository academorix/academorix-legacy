# `components/land` — the 2026-11 landing design

The public site's presentation, rebuilt from the design canvas ("land.css" boards). The plumbing did
not change: routes, locales, the content loader and the Sanity model, metadata, forms and route
handlers are where they were.

```
components/land/
  kit/         base.tsx (Section, Head, Title, Eyebrow, Bars, Slab, Rule, Checks, Picto, Status, More,
               MoreLabel, Cap) · cta.tsx (Cta, Actions) · shot.tsx (Shot) · photo.tsx (Photo) · faq.tsx
  shell/       root-shell, header (menus), mega-panel, mobile-menu, footer, theme-switch, language-menu
  sections/    core.tsx + land-core.tsx (generic sections) · <area>/index.tsx (one folder per area)
               registry.tsx maps a section `_type` to its component
  brand/ util/ small shared parts (wordmark, pictogram, icon, AI mark, links, site copy)
styles/land.css            the marketing layer (`ld-*` classes), responsive
styles/land/<area>.css     only what utilities and land.css cannot do (keyframes, a bespoke drawing)
lib/marketing/content/     schema/land.ts + schema/land/<area>.ts (types) · docs/land/<area>.ts
                           (documents) · ar/land/<area>.ts and ru/land/<area>.ts (dictionaries)
apps/studio/schemaTypes/sections/land(.ts|/<area>.ts)   the Sanity mirror of every new type
public/shots/<area>/       product shots · public/photos/ + lib/marketing/photos.ts  the photo library
scripts/land-shot.mjs        captures a shot from a canvas board
scripts/land-i18n.mjs      lists strings a locale's dictionary still lacks
```

## How a page is built

A page is a Sanity document with `sections[]`; each section has a `_type`, and
`sections/registry.tsx` picks its component. Content is English in `docs/…` with Arabic and Russian
produced by string dictionaries (`translate.ts`: English text → translation, exact match). So:

1. **Content first.** Write or change the document in `lib/marketing/content/docs/land/<area>.ts`
   (export `DOCS`). A document there with the same `_type` and `slug` as an earlier one (in
   `docs/*.ts`) **replaces** it: copy the earlier document over and change it, keeping every section
   that is still true (never drop a section silently). Never edit `docs/*.ts`, `local.ts` or the
   registries.
2. **Types.** An existing section type keeps its type. A new one goes in
   `schema/land/<area>.ts` (extends `SectionBase`, add it to that file's union) and in
   `apps/studio/schemaTypes/sections/land/<area>.ts` (same fields, built with `../../helpers`; push
   it into `SECTIONS`). Prefer the generic types before inventing one: `hero` (now with `shot`,
   `photo`, `note`), `featureRow`, `featureGrid`, `linkGrid`, `facts`, `faq`, `cta`, `prose`,
   `table`, `comparison`, `anchorNav`, `moduleGrid`, `moduleTour`, `productBand`.
3. **Component.** `components/land/sections/<area>/…tsx`, registered in that folder's `index.tsx`
   `SECTIONS` map (`_type` → component). Server components by default; a client island only for
   real interaction. A type registered there replaces the earlier component in
   `components/marketing` (which is deleted at the end: import nothing new from it; logic you need
   from there, such as pricing maths, forms' submit code or currency preference, is moved into
   your area folder or `components/land/util` and imported from the new place).
4. **Translations** are written after the English is settled: `ar/land/<area>.ts`,
   `ru/land/<area>.ts` (`STRINGS`, plus `MARKS`: English title → the translated word to paint).
   `node --experimental-transform-types scripts/land-i18n.mjs <slug-prefix>` lists what is missing.

## From a board to code

Boards are `.dc.html` files (see the task brief for the folder). Their page-level markup uses the
same `ld-*` classes as `styles/land.css`, so it reads straight across:

| On the board | In code |
| --- | --- |
| `ld-sec`, `ld-wrap`, `ld-head`, `ld-eyebrow`, `ld-h2` + `ld-hl` | `<Section section={…}>` (or `<Section head={false}>` + `<Head>` / `<Title mark>`) |
| `ld-hero`, `ld-slab`, `ld-bars`, `ld-rule` | `Hero` in `sections/core.tsx`, or the classes with `<Slab>`, `<Bars>`, `<Rule>` |
| `.btn` (lime), `.btn-ghost` / `.btn-secondary`, `.btn-quiet` | `<Cta>` `primary`, `outline` / `secondary`, `ghost` (`size="lg"` in heroes and closing bands) |
| `ld-more` | `<More href>` (a link) or `<MoreLabel>` (inside a card that is the link) |
| `.st`, `.st.ld-coming`, `.st-new`, `.st-ok` | `<Status kind="coming" | "beta" | "invitation" | "new" | "ok" | "module" | "sample">` with words from `site.settings.land.status` or the section |
| `.chip` | `ld-chip` |
| `ld-picto` with an icon | `<Picto pictogram="…">` (brand pictograms) or `<Picto icon="…">` (`IconKey`) |
| `ld-checks` | `<Checks items>` |
| `ld-shot` with `ld-browser` / `.device` / `ld-detail` | `<Shot shot={…}>` with a picture captured by `scripts/land-shot.mjs` |
| `ld-frow` (+ `flip`), `ld-ftext` | the `featureRow` section, or the classes directly |
| `ld-fgrid` + `ld-feat` | the classes directly (`c2`, `c4` for 2 and 4 columns) |
| `ld-stats`, `ld-plans`, `ld-compare`, `ld-faq`, `ld-form`, `ld-next` | the same classes |
| `.label`, `.muted`, `.small` | `ld-label`, `text-muted`, `ld-small` |
| `.row`, `.col`, `.g8`, `.grow`, `.sp` | Tailwind: `flex`, `flex-col`, `gap-2`, `flex-1`, `justify-between` |
| a photo slot (`sf-img`, `ld-face`, a caption naming a photo) | `<Photo id="img-0NN" locale ratio>` from the library; a slot whose photo does not exist yet keeps the brand illustration (`SpotIllustration`) or the pictogram |
| `dark` on a band | `tone="night"` on `<Section>`, or the classes `dark ld-band` |

Inside a board's shot the console is redrawn with hundreds of canvas-only classes: **never port
that markup**. Capture it: `mise exec -- node apps/web/scripts/land-shot.mjs list <Board>` then
`grab <Board> <index> <area>/<name>`; put the printed `{ frame, src, width, height, alt, url,
caption }` in the content document (`ProductShot`). `view <Board>` saves the board as pictures so you
can look at it.

## Rules that are checked

- Tokens only (`bg-surface`, `text-muted`, `bg-accent`, `text-mark`, `border-separator`, …); no hex,
  no raw colour. Lime (`accent`) is a fill with ink on it, never text on a light ground: use
  `text-mark` / `text-link`. One lime action per view; the header's "Book a demo" steps down when a
  page's lime action is on screen (`data-volt`, set by `<Cta variant="primary">`).
- Light and dark both work: nested surfaces step `bg-background` → `bg-surface` →
  `bg-surface-secondary`. A band that is always dark takes the class `dark`.
- Right to left is real: logical classes only (`ms-`, `pe-`, `start-`, `end-`, `text-start`,
  `border-s`); the lint (`pnpm --filter @academorix/web lint`) fails on `ml-`, `left-`, `text-left`,
  a physical `translate-x` without an `rtl:` twin, or an arrow icon that does not mirror
  (`rtl:-scale-x-100`). Arabic display type is Changa, upright, never upper-cased (land.css does it).
- No `<svg>` written in a component (the illustration lint): icons come from `@gravity-ui/icons`,
  pictograms from `<Pictogram>`, drawings from `SpotIllustration`, the AI mark from `<AiMark>`
  (never a sparkle, never purple). A diagram that explains a mechanism may be allow-listed in
  `ci/scripts/illustration-allowlist.json` with its reason.
- No `cursor-pointer`, no `onClick` on a `div`/`span` (the cursor lint): use a real `button` or link.
- Every interactive element has an accessible name; colour is never the only signal (a status is an
  icon and a word); headings go h1 → h2 → h3 in order, one h1 per page (the hero's).
- Words: plain, sentence case, no em dashes, no exclamation marks, no emoji. Status ("Beta",
  "Coming") is a field and a chip, never typed into a title.
- Numbers come from code: prices and allowances from the price book (`@academorix/domain`:
  `academy-plans`, `price-books`, `pricing-catalogue`) formatted with the shared money formatter
  from integer minor units; sport counts from the sport registry. Never type a price into a
  component or a document.
- People: only the fictional cast of the photo library; no child's full name in a caption or alt
  text; no real academy, club, school, authority or sportswear brand.
- Personal data is stored in the UAE; AI processing in the EU or US is the one exception. Say it in
  those words wherever hosting or AI appears.
