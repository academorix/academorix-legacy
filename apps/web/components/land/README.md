# `components/land` — the 2026-11 landing design

> **Capturing screens (15 Nov).** Run `land-shot.mjs` only against the lasting canvas folders
> (`LAND_CANVAS=/Users/akouta/Projects/figentra/academorix-landing-design/canvas-v21-<n>/project`), never against a
> copy in a temporary folder: every `grab` records its board so the screen is rebuilt as live HTML
> (`scripts/land-live.mjs build`, `kit/live-shot.tsx`), and a board that no longer exists cannot be rebuilt.


> **STOP if your area is "ai"** (owner decision, 14 Nov 2026): the `/ai` page is built by a
> dedicated session on its own branch. If you were asked to build, review or fix the area "ai" (the
> `/ai` route, `components/land/sections/ai`, `docs/land/ai.ts`, `schema/land/ai.ts`, the studio
> `land/ai.ts`, `styles/land/ai.css`, `app/[locale]/ai`, `components/marketing/ai`), change nothing
> and finish at once, reporting "handed to the AI journey session" (a reviewer answers PASS with
> that note). Every other area: never edit those paths. `/product/ai` (the short tour) is not
> affected.

> **If your area's files already hold work** (an earlier run was interrupted): read them first and
> continue from there; do not start over or re-capture shots that exist. Then read the rule sections
> at the end of this file (UI standard, interaction states, overlays, frames): they are newer than
> your brief and they win.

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
- Stacked pressable items never touch (owner rule, 2026-11-14): in any vertical list of pressable
  items (menus, options, vertical tabs, accordion rows of links) the list carries a 4px gap
  (`gap-1`) and 6px padding to the panel edge (`p-1.5`), never margins on the items; every item
  keeps its own rounded corners; the selected item carries its mark (a check or the accent tint)
  and never looks the same as the hovered one (hover is only the lighter surface).

## The UI standard is mandatory (owner, 14 Nov 2026)

`docs/standards/ui.md` is not advice: a breach is a review BLOCK. The current version is on a branch
not merged here yet; read it with
`git show docs/ui-stacked-spacing-2026-11-14:docs/standards/ui.md` (at least the top, section 4's
spacing table and "Where a menu opens", and section 5f). For the website that means, beyond the
rules above:

- Menus: a small menu opens 8px below its button, lined up with it (end edge in the end half of a
  bar), never covering it; a select opens 4px below its field; a tooltip 6px above. At phone width
  nothing floats: small menus and selects are bottom sheets.
- Stat tiles are KPI components, never hand-made cards, where a page shows live figures (a static
  marketing fact strip uses `ld-stats`).
- A standalone link is a quiet action link (`More`) or a link card, never underlined body text.
- Keyboard keys are never printed on buttons. No annotations (notes, pins, legends) on a screen.
- Staff appear with their photo from the library; families and athletes in product shots keep
  drawn avatars. Marketing pictures are realistic photos of the fictional cast.
- The accent is the brand lime, never a sport's colour; sport colours appear on tags, stripes and
  dots only.
- AI leads (it shows a summary or a prepared draft, not "ask me anything"), and its visuals are
  the brand AI mark; in navigation AI is a branded item with its mark.
- The header is fixed by the standard: Product · AI · Solutions (by role, organisation, sport) ·
  Pricing · Resources · Company; right side language · Sign in · Book a demo. Do not add a trial
  button to the header; the help chat is the floating launcher at the bottom end corner.

## Every interactive element has every state (owner, 14 Nov evening; mandatory, a breach is a BLOCK)

Read `git show docs/ui-interaction-states-2026-11-14:docs/standards/ui.md`, section "Every
interactive element has every state". For this app:

- A pressable is a HeroUI / HeroUI Pro component, a kit part (`Cta`, `More`) or a real `a` /
  `button` / `summary`; never a clickable `div`, `span` or `li`.
- States: rest; hover (pointer devices; one step lighter or darker surface; a text link goes from
  muted to foreground, underline offset 3px allowed); pressed (one step further; buttons and
  pressable cards scale to 0.98, not under reduced motion); focus visible (2px ring, 2px offset);
  selected / current (accent tint and its mark, strong weight, never the same as hover);
  disabled (50% opacity, no hover); loading (spinner in place, size unchanged); invalid (danger edge
  and a message under the field).
- Groups (tabs, segmented controls, radio tabs) show hover and pressed on each unselected option;
  the selected one keeps its tint while hovered.
- Transitions 120 to 160 ms on colour, background and shadow only.
- `styles/land.css` section 15 gives these states to the marketing classes (`ld-more`, `ld-feat`
  as a link, `ld-fcard`, `ld-mlink`, `ld-chip` as a link or button, `ld-faq-q`, footer links, HeroUI
  `button` classes). Anything else you make pressable spells out `hover:`, `active:` and
  `focus-visible:` classes itself.
- `node scripts/check-states.mjs components/land/sections/<area>` must pass (it fails on a link or
  button with neither a stateful class nor its own hover and focus-visible classes).

## Overlays (owner, 14 Nov; mandatory)

Every dialog, drawer, focus modal, lightbox and search opens over the scrim (page colour at 55% +
6px blur), with the page behind inert; Escape, the close button and a press on the scrim close it;
focus moves in and returns to what opened it. Use a native `<dialog>` with `showModal()` (land.css
styles its `::backdrop` as the scrim; add a scrim-press close) or a HeroUI modal / drawer given the
same scrim; a hand-made overlay uses `.ld-scrim` and must do all of the above itself. Phone bottom
sheets use the native dim. Only a side panel that works with the page (the help chat) sits beside
the content without a scrim.

## Frames: how a screen is presented (owner, 14 Nov; mandatory)

One set of frames on the whole site, in `components/land/kit/frames.tsx`, chosen by what is shown;
`<Shot>` picks the frame from `shot.frame`:

| What is shown | `frame` | Component |
| --- | --- | --- |
| A console, Ops, Oversight or academy-site page | `browser` (with `url`: the real host) | `BrowserFrame` |
| The desktop app | `window` | `WindowFrame` |
| The app on a phone | `phone` (iPhone, the default) | `PhoneFrame` |
| Something only Android has, or iPhone and Android side by side | `android` | `PhoneFrame platform="android"` |
| The front-desk station or a kiosk | `tablet` | `TabletFrame` |
| An email | (compose it) | `EmailFrame` |
| A component or a fragment: a card, a chart, a KPI, a table slice, the player card | `detail` or `stage` | `Stage` |

Never a hand-made device, never a dark box posing as a screen, never two different phone or browser
frames. A fragment goes on the stage in the page's own theme. The chrome follows the screenshot's
theme (`lib/marketing/shot-themes.ts`, regenerated by `node apps/web/scripts/land-shot-themes.mjs`
after you add shots). Captions sit under the frame. A phone frame shows 260 to 360 px wide on
desktop. Real cast names inside a screen, never grey bars (where a board still draws a grey bar,
capture it as it is and report it: the board is being redrawn).

## People in what we draw (owner, 14 Nov; mandatory)

Wherever a section draws a person in code (a list row, a card, a message, a mock screen): never a
grey bar instead of a name and never a generic person glyph. Staff show their official photo from
the library (`<Photo>` with the headshot ids in `lib/marketing/photos.ts`: owner img-034, admin 036,
coach 038 / 040, medical 042, front desk 048, marketing 050, finance 052); families and athletes
show a drawn avatar from the brand package (`@academorix/brand/avatars`), never a photo of a child
inside a product screen. Names are the fictional cast's (first name only for a child).

Three parts were redesigned on canvas v18 and are built from their new boards by one area each:
the interactive holo player card and the rich persona cards (home area; boards LandPlayerCardHolo,
LandPersonasRich) and the Coach Studio showcase (coach-studio area; board
LandCoachStudioShowcase). Other areas use those section types and do not build their own.
## Owner decisions of 15 Nov that change what pages say (mandatory)

1. No headline figures at launch: no counts of academies or athletes, no percentages or hours
   saved, no counters. Product facts that come from code (number of sports, languages, roles) stay.
2. No customer logo strip at launch (the trustLogos section stays in the document, empty and hidden).
3. No VAT is charged on any Academorix price, plans and add-ons included: write "No VAT charged",
   never "before VAT". Family invoices follow each academy's own VAT status.
4. Own domain is a priced add-on (AED 29 a month) on every plan; no plan includes it. Prices are
   still read from the price book: if the code says otherwise, show what the code gives and report
   it under openDecisions (the price book is changed by its own owners, not typed over here).
5. Never claim "zero retention" for the AI provider; say "not used to train models".
6. The Showcase add-on shows "price shown at checkout" until it is priced.
7. Wearables (Footbar) is built: no "Coming" chip on it.
8. Arabic copy is written and kept in the dictionaries as before; whether it goes live waits for
   the owner's native Arabic reader (not something a page agent decides).

## Owner instruction, 15 Nov: everything on the canvas ships on day 1, exactly as drawn

- Every board of canvas v18 that belongs to your area is built now, the deferred-item boards
  included. Nothing is left "for after launch" by an agent's own choice, and nothing you build is
  hidden behind a switch. What truly cannot be built inside this app (it needs a backend that does
  not exist, or it lives on another host) is reported under notBuilt with exactly what it needs.
- Follow the boards 100%: section order, words, pictures, components, states. Do not redesign,
  simplify or "improve". Where a board and docs/standards/ui.md disagree, the standard wins and you
  report it.
- Status chips say what the board says. Do not add a "Coming" chip the board does not have and do
  not remove one it has.
- No layout shift, anywhere: every image, shot, frame, carousel, tab panel and late-loading part has
  its space reserved (width / height or a fixed aspect ratio); nothing is rendered on the server
  and then removed or resized on the client (decide on the server, or keep the box and swap its
  inside); fonts never change a box's size after first paint. Measure it: your pages must show a
  cumulative layout shift of 0 in a Playwright run at 1440 and 390 (PerformanceObserver
  "layout-shift", ignoring entries with hadRecentInput).


## The site map and page types (owner direction, 15 Nov; they win over older boards)

Two documents outside the repo are the source of truth for what pages exist and how each is
designed: `/Users/akouta/Projects/figentra/academorix-landing-design/CONTENT-MAP.md` (every
address, the feature-to-page table, redirects, menus, footer) and `PAGE-TYPES.md` beside it (no
shared hero: every page's hero shows its own subject; a product bar under the header on product,
sport, role and organisation pages; which pages share a template; resources without thin pages;
the Help Centre is the separate docs app at help.academorix.com). The canvas is version 28, at
`/Users/akouta/Projects/figentra/academorix-landing-design/canvas-v21-1/project` (the shot tool's
default). Boards for many pages are still being drawn: build a page's visuals only from a board
that exists; never invent a hero, a product bar or a page from the documents alone.
