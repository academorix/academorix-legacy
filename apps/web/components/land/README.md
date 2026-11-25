# `components/land` — the 2026-11 landing design

> **Capturing screens (15 Nov).** Run `land-shot.mjs` only against the lasting canvas folders
> (`LAND_CANVAS=/Users/akouta/Projects/figentra/academorix-landing-design/canvas-v21-4/project`), never against a
> copy in a temporary folder: every `grab` records its board so the screen is rebuilt as live HTML
> (`scripts/land-live.mjs build`, `kit/live-shot.tsx`), and a board that no longer exists cannot be rebuilt.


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
               · family.tsx (FamilyLockup, FamilyGlyph, Signature) · provider.tsx + provider-marks.ts
               · frames.tsx · oversight.tsx · live-shot.tsx · kanban.tsx + kanban-client.tsx
               · enter-client.ts + enter-format.ts (the enter runtime) · motion.tsx + motion-client.tsx
  shell/       root-shell, announcement-bar (+ -client, -keys), header (menus, headroom), mega-panel,
               mobile-menu, product-bar (+ -client), footer, theme-switch,
               plain-shell (the marker of a transactional page)
  sections/    core.tsx + land-core.tsx (generic sections) · <area>/index.tsx (one folder per area)
               registry.tsx maps a section `_type` to its component
  brand/ util/ small shared parts (wordmark, pictogram, icon, AI mark, links, site copy,
               related-products.tsx: the one related row that ends a product page)
  routes/      route glue (certificate-route.tsx: /check, /check/<number>, /c/<token>)
styles/land.css            the marketing layer (`ld-*` classes), responsive
styles/land/<area>.css     only what utilities and land.css cannot do (keyframes, a bespoke drawing)
lib/marketing/content/     schema/land.ts + schema/land/<area>.ts (types) · docs/land/<area>.ts
                           (documents) · ar/land/<area>.ts and ru/land/<area>.ts (dictionaries)
apps/studio/schemaTypes/sections/land(.ts|/<area>.ts)   the Sanity mirror of every new type
public/shots/<area>/       product shots · public/photos/ + lib/marketing/photos.ts  the photo library
scripts/land-shot.mjs        captures a shot from a canvas board
scripts/land-i18n.mjs      lists strings a locale's dictionary still lacks
scripts/land-i18n-assemble.mjs  builds public/i18n/<code>.json from a translation run
scripts/shadow-sweep.mjs   finds shadows a clipping ancestor cuts (needs a running server)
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
   `table`, `comparison`, `anchorNav`, `moduleGrid`, `productBand`.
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

- `lint` also runs `check-states` (hover and focus on every link and button), `check-words` (no typed word in a
  component) and `check-pickers` (no native `<select>`; a HeroUI `Select` only from the reasoned allow list).
- Kit `Section` carries the section frame (`ld-sec`, head, tone, label, `ownHead`, `bare`, `wrapKind`). The home
  capabilities and data band, the library related and template how and use sections, the apps hub devices and the
  coach-studio Kinds use it, markup unchanged; `scripts/land-section.test.mjs` (19 tests) pins its markup for every prop
  set in use, so a new prop gets a case there. A section that redirects (Careers) or draws a different head stays its own.
- The `/ai` journey's easings and durations are the `--aj-*` tokens at the top of `styles/land/ai.css`
  (JavaScript-side numbers mirrored in `sections/ai/motion.ts`); a new move there takes a token, not a literal.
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
  `academy-plans`, `price-books`, `pricing-catalogue`) formatted with the landing's one money
  function (`lib/marketing/prices/money.ts`: code first, every decimal, Latin digits) from integer
  minor units; sport counts from the sport registry. Never type a price into a component or a
  document. In a document a price is a TOKEN: `{{price:addon.own_domain.starter}}` ("AED 29.00"),
  `{{amount:KEY}}` (the number alone), `{{currency}}` (the code); keys and grammar in
  `lib/marketing/prices/tokens.ts`. The content loader fills them after translation, from the public
  catalogue (the code price book as the fallback), in the currency a server render opens in (USD,
  AED on `/ar`); dictionaries (`content/ar|ru`, `public/i18n/*.json`) carry the same token as their
  English key. Only invented sample figures of a product frame may be typed: they are listed, with
  their reason, in `scripts/prices-in-content.test.mjs`, which fails on any other literal amount.
- People: only the fictional cast of the photo library; no child's full name in a caption or alt
  text; no real academy, club, school, authority or sportswear brand.
- Personal data is hosted on Google Cloud in Doha, Qatar, with a planned move to AWS in the UAE (DPA
  v1.0 §8); AI processing in the EU or US is the one exception. Say it in those words wherever hosting
  or AI appears; `scripts/hosting-claims.test.mjs` fails on a UAE storage claim.
- Stacked pressable items never touch (owner rule, 2026-11-14): in any vertical list of pressable
  items (menus, options, vertical tabs, accordion rows of links) the list carries a 4px gap
  (`gap-1`) and 6px padding to the panel edge (`p-1.5`), never margins on the items; every item
  keeps its own rounded corners; the selected item carries its mark (a check or the accent tint)
  and never looks the same as the hovered one (hover is only the lighter surface).

## The UI standard is mandatory (owner, 14 Nov 2026)

`docs/standards/ui.md` is not advice: a breach is a review BLOCK. The file in this tree is current (rules index,
section 4's spacing table, "Where a menu opens", 5e, 5f and 5g). The owner's decisions of 14 and 15 Nov that it
records are summarised in `.claude/worktrees/UI-STANDARD-NOTICE.md`; the landing's own additions are proposed in
`.claude/worktrees/LANDING-UI-STANDARD-PROPOSALS.md` and in
ADR 0050. For the website that means, beyond the rules above:

- Menus: a small menu opens 8px below its button, lined up with it (end edge in the end half of a
  bar), never covering it; a select opens 4px below its field; a tooltip 6px above. At phone width
  nothing floats: small menus and selects are bottom sheets (the footer and menu language and currency
  pickers, `util/preferences/picker.tsx`, do this below 768 px).
- Pickers: a list of seven options or fewer may be a HeroUI `Select` (only in a file named in
  `scripts/check-pickers-allow.json`); a longer list is a searchable `ComboBox`
  (`sections/integrations/category-picker.tsx`); never a native `<select>`. `check-pickers` is in `lint`.
  A language row shows its own script with no flag or globe; only a currency row may carry a flag.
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
- The header is fixed by the standard: **Product · Solutions · Sports · Pricing · Resources**; on the
  right **the language word · Sign in · one lime action** (Book a demo, or the page's own). AI sits
  inside Product and Company in the footer. Do not add a trial button to the header ("Start free
  trial" is never lime, anywhere); the help chat is the floating launcher at the bottom end corner.

## The shell, 15 Nov evening (PAGE-TYPES sections 11 and 12; mandatory)

**The top of a page.** The order is announcement bar, header, hero; never a bar between the header
and the hero.

- The announcement bar (`shell/announcement-bar.tsx`, `.ld-annc`) is the founding offer while it is
  open (words: `foundingHero.bar` of the founding document; facts: the offer and the price book).
  It sits above the header on an ink ground on every page: a lime tag, one sentence, one link and a
  close button. It is not sticky (it scrolls away) and never overlaps a menu (the header and its
  panels are above it). Closing is remembered in this browser (`localStorage`, key
  `ax.founding.bar`, the offer's key); an inline script sets `data-annc-off` on `<html>` before
  the first paint and the stylesheet hides the bar, so nothing shifts. On a phone the sentence is
  dropped (screen readers still read it) and the link carries the message. A page does not draw
  its own announcement.
- Header and hero are one surface: at the top of the page the header has the hero's ground (a hero
  on another ground sets `--ld-ground` on the page wrapper), no line and no blur
  (`.ld-header-flush`); once the page scrolls the header sticks with its hairline and blur. A page
  with a product bar keeps the hairline between the two bars. The header's action stays outline
  while the page's lime action is on screen and turns lime when it scrolls out.
- `--lk-pbar-h` (56px, 48px on a phone, 0 without a bar) is set on `.ld-page`: a hero adds it to
  its top padding instead of measuring the bar.

**Menus.** One anatomy for every menu (`shell/mega-panel.tsx`, the phone menu uses the same row):

- a row is a tile (36px, 18px icon) or a drawn role avatar, the title (14px / 600), a one-line
  excerpt (13px), at least 52px tall; 24px between columns; one featured panel on the right that
  fills the row. No bare text lists.
- Named products (Pay, Studio, Sites, Shop, the app, Academorix AI) are one step larger (44px tile,
  16px title, `NavItem.product`) with their lockup glyph (`kit/family.tsx` `FamilyGlyph`); in our
  own menus the word stands alone: Pay, Studio, Sites, Shop.
- Solutions: By role shows the six drawn avatars (`NavItem.avatar`, files in
  `public/brand/avatars/`, copied from the brand package); By organisation shows brand pictograms;
  Oversight keeps its dark band. Sports shows the sport pictograms. The excerpts are the table of
  PAGE-TYPES section 12, word for word, kept in `BRIEFS` of `lib/marketing/product-bar.ts` (the
  menus and the previous / next cards read the same lines).
- Photos only in the featured panel (`NavMenu.feature`); the Sports panel fans the sport cards
  (`NavModule.visual = "fan"`).

**Product bar and the related row.** (Previous / Next cards were replaced on 16 Nov by one related row: see "Related
row, provider marks and public pages" below.) A page's name is its product lockup for Pay, Studio, Sites and
Shop (`NavProductBar.lockup`), the pictogram for Oversight. Every page under `/resources/` takes the
Resources bar with the topic that holds it lit (`pageAt` in `lib/marketing/product-bar.ts`). The
cards carry one line per sibling (`NavBarLink.brief`; the founding line is filled from the price
book on the server). Headings read "Keep exploring roles" / "Keep exploring organisations"
(`NavProductBar.exploreLabel`).

## Kit additions of the last round

- `kit/family.tsx`: `FamilyLockup`, `FamilyGlyph`, `Signature` for Pay, Studio, Sites, Oversight,
  Shop and Showcase (the brand family's own files; never retyped).
- `kit/provider.tsx` + `kit/provider-marks.ts`: a provider's one-colour mark or official file in its
  neutral tile ("Works with", never a partnership). `providerMarkFor(name)` returns the approved mark or `null`;
  without one the provider is written as plain text in the body face (no tile, no letter, no drawn stand-in). Approved:
  the open-licensed Simple Icons set and the official files in `public/logos/providers/` (Encore, Unifonic, Footbar),
  plus Google Calendar. Not approved in the code today (plain text): Microsoft 365, Microsoft Entra ID, Google Workspace,
  Okta, OpenStreetMap, UAE PASS, Zendesk, Freshdesk, Tawk.to.
- `Faq` `openFirst`: the first question starts open.
- `Status` kind `bad`: a failed state, always an icon and a word.
- `ProductShot` frame options: `tray` (the pale ring), `flush` (an edge the section cuts is straight;
  a frame with both tray and a bottom cut keeps its tray ring), `crop` (the zoomed phone) and `bar`
  (a browser bar only where the address matters).
- The closing band's tertiary link, beside the primary and secondary actions.
- `NavGroup.below`: a group drawn under the columns, across the panel (Solutions: For authorities).


## Every interactive element has every state (owner, 14 Nov evening; mandatory, a breach is a BLOCK)

Read `docs/standards/ui.md` section 5e "Every interactive element has every state". For this app:

- A pressable is a HeroUI / HeroUI Pro component, a kit part (`Cta`, `More`) or a real `a` /
  `button` / `summary`; never a clickable `div`, `span` or `li`.
- States: rest; hover (pointer devices; one step lighter or darker surface; a text link goes from
  muted to foreground, underline offset 3px allowed); pressed (one step further; buttons and
  pressable cards scale to 0.98, a chip 0.97 through `--press-scale`, not under reduced motion); focus visible
  (2px ring, 2px offset: one global rule, `:where(:focus-visible)` in `styles/globals.css`, in `--focus` at zero
  specificity so every deliberate state wins; a card with a clipping edge sets `data-card-focus` for an inset ring);
  selected / current (accent tint and its mark, strong weight, never the same as hover);
  disabled (50% opacity, no hover); loading (spinner in place, size unchanged); invalid (danger edge
  and a message under the field).
- Groups (tabs, segmented controls, radio tabs) show hover and pressed on each unselected option;
  the selected one keeps its tint while hovered.
- Transitions 120 to 160 ms on colour, background and shadow only.
- `styles/land.css` section 15 gives these states to the marketing classes (`ld-more`, `ld-feat`
  as a link, `ld-fcard`, `ld-mlink`, `ld-chip` as a link or button, `ld-faq-q`, footer links, HeroUI
  `button` classes). Anything else you make pressable spells out `hover:` and `active:` classes itself (the
  focus ring is global; a component that sets its own `focus-visible:` ring overrides it on purpose).
- A menu that lists pages marks the one being read with `aria-current="page"` (the phone menu does it in
  `shell/mobile-menu.tsx`, the desktop panels at render).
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
4. Own domain is a priced add-on on every plan (`{{price:addon.own_domain.starter}}`); no plan includes
   it. Prices are still read from the price book: if the code says otherwise, show what the code gives and report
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
the Help Centre is the separate docs app at help.academorix.com). The canvas is version 43, at
`/Users/akouta/Projects/figentra/academorix-landing-design/canvas-v21-4/project` (the shot tool's
default). Boards for many pages are still being drawn: build a page's visuals only from a board
that exists; never invent a hero, a product bar or a page from the documents alone.


## Motion (PAGE-TYPES 8, 13 and 14)

Ported from the Landing Motion Lab with its timings and curves (`--motion-*`, `--ease-burst / drive /
sweep / press`, the 12 degree lean, mirrored in right to left). Files: `kit/motion.tsx` (server
primitives), `kit/motion-client.tsx` (the one script), `kit/rail.tsx` + `kit/rail-client.tsx`,
`styles/land/motion.css` (imported in `styles/globals.css`, outside any `@layer`).

How it works
- Mount `<MotionRuntime />` once per page (it belongs in `shell/root-shell.tsx`; until the shell mounts it, a page that uses a primitive mounts it itself, as the demo does; a second mount is harmless). It is the ONLY script: one
  IntersectionObserver, one `visibilitychange` listener, one MutationObserver for client navigation,
  no library, no scroll handler. It never runs under `prefers-reduced-motion`.
- It sets `data-motion-ready` on `<html>`. Hidden start states exist only under that attribute, so
  with no JavaScript, before it runs, or with reduced motion every primitive shows its settled end
  state and everything is in the HTML. Elements already inside the first window when it starts are marked entered
  (`data-in`) before that attribute is set and their finite entrance animations are finished at once
  (`finishEntrances` in `kit/enter-client.ts`), so what paints settled is never hidden and replayed.
- Only `transform`, `translate / scale / rotate`, `opacity` and `clip-path` move (exceptions: an SVG
  line's dash offset, the rail's registered mask properties, the picture rail's blur).
- Primitives work as plain attributes on any element, from a server component:
  `<h2 data-motion="mark">` or `<div {...motion("stagger")}>`.

Attributes
- `data-motion="wipe land mark roll rise runner stagger fan live"`: the primitives on an element
  (space separated). Entrances play once; `live` loops.
- `data-in`: set once by the script when the element is 35% in view (or 45% of the window), or already
  scrolled past. Never removed.
- `data-live`: set on the ONE `live` element most in view while the tab is visible; removed when it
  leaves or the tab hides. Loops run only under it (4 to 6 s via `--live-dur`).
- `data-live-fx="arrive pop tick press fill draw flip pulse"` on a part inside a live moment, with
  `--at` (when in the loop). `flip` holds `data-face="a"` and `data-face="b"`; `fill` takes
  `--v0` and `--v1`. For a generated product screen write `[data-live] .axl .<board-class> { ... }`
  in your own CSS, never on the `.axl` root.
- `data-t` on `.ld-hl`: the word, filled by the script for the marker sweep.
- `data-rise` (`""`, `"chase"`, `"row"`) and `--i` on a bar: grows from the baseline, 40 ms apart.
- CSS variables: `--mo-delay` (ms start delay), `--ld` (line delay), `--md` (marker delay, default
  280 ms), `--mo-i` (index in a column or row), `--wipe-bg` (colour behind a wipe), `--n`, `--fan-gap`.

Primitives
- `<Wipe bg delay>` speed-bar wipe: three leaning bars, 60 ms apart (`--motion-sweep`, `--ease-sweep`).
- `<Land delay>` a headline line rising along the slant; `<Mark>` or `data-motion="mark"` on any
  ancestor of `.ld-hl` (the existing title mark from `kit/base` needs no edit): the slab sweeps from
  the start edge, 280 ms after the line.
- `<Roll value from>` scoreboard roll: digits on their own columns, tabular, 60 ms apart, 1 px
  overshoot; the HTML holds the final text. Format money with the price book first.
- `<Rise>` + `<RiseBar value i chase row>` bars from the baseline with a slanted cap.
- `<Runner values lo hi label>` a lime dot draws the line and pulses once.
- `<LiveMoment duration label>` a wrapper for a loop that plays only in view with the tab visible.
- `<Stagger>` card rows rise 60 ms apart; `<Fan>` cards fan out from a stack (`gap` = row gap).
- `PRESS` (`ld-press`): buttons and cards sink 2% in 140 ms, back in 200 ms; CSS only.
- `<Rail labels kind head motion autoplay gap>` a row that scrolls sideways: scroll-snap, a 64 px
  (32 px on phones) fade mask on each side that has more, previous / next arrows that dim and disable
  at the ends, one nudge on arrival, never auto-advancing for cards with sentences. `kind="picture"`
  adds the edge blur and a 4 s autoplay that stops on hover, focus, touch and reduced motion. The row
  is focusable and scrolls with the arrow keys. One card per child; labels come from the content
  document (`region`, `previous`, `next`).

Rules: one moving thing per viewport; no generic fade-up; text a visitor must read never depends on
motion; loops are paused off screen and in a hidden tab.

### Everything moves without a hover (owner, 16 Nov: W1, W2, W3)

The kit does it, so a page that is re-captured or re-written keeps it (`kit/enter-client.ts`, started by
`MotionRuntime`; `styles/land/enter.css`; same rules as above: never under reduced motion, hidden start
states only under `<html data-motion-ready>`, once per page load, no box ever changes size):

- **Frames** (`LiveShot` sets `data-ld-frame`; the generated markup is never edited). Shortly before a frame
  is in view it is read once and marked: a KPI number counts up (`kit/enter-format.ts`: only a plain number
  that is the whole text and big type, format kept, the last step is the original text, never a price on
  the page), bars and progress fills grow from their start edge, a chart's line draws (path length) and
  its area fades in, check marks and signatures draw as strokes (a signature in real time, then the
  "Signed" stamp), rows, cards and chips come in with a 46 ms stagger. The static chrome of a screen
  (rail, top bar, tabs, headers) stays still. The frame itself (`figure.ld-shot`, the window, phone or
  stage around a screen) enters from 26 px under its place.
- **Cards** of any page: a block with its own surface (a shadow, or a hairline and a radius on a fill) enters
  from 18 px under its place when it comes into view, a row cascading 55 ms apart. `data-ld-enter` on any
  element asks for the same (`data-ld-enter="mark"` is the app mark's pop and slanted bar); `data-ld-still`
  opts a part out. Parts with their own entrance (`data-motion`, the pinned journeys) are left alone.
- **Big plain numbers** on a page count up when they come into view; a screen reader keeps the real value.
- **Headroom header** (`shell/header.tsx` `useHeadroom`, styles in `styles/land.css`): `<html data-head="hide|show">` slides the sticky
  header away on scroll down (after 96 px) and back on any upward scroll; it stays shown at the top, while
  a menu is open and while focus is inside it. The product bar pins under the header while it shows and at
  the top while it is hidden (`.lk-pbar.is-stuck`, `translate` only), and the header's lime action steps
  down to outline while the bar is pinned (one lime action per view).
- **Shadows never cut** (`styles/land/enter.css`): a frame's clipping box lets its shadow
  out on every side, the foot included, by `--ld-shadow-safe` (80 px; a larger space where a shadow is bigger).
  `apps/web/scripts/shadow-sweep.mjs` checks every route at 1440 and 390 and lists
  each shadow that a clipping ancestor or the page edge cuts. Fix a cut with the safe space, never by removing the shadow.
  - The generated screen root (`.axl`) clips at its own box. Phone stages and plain splits are open; a bare screen
    (a window or cards on the page ground, nothing of the board past its box) is added to the open list at the end of
    `enter.css` by its `data-shot` name (`LiveShot` sets `data-shot="<area>/<name>"`) when the sweep names it. A screen whose
    board continues past its box keeps the clip (a crop on purpose); the sweep reports a "spill" if a listed screen lets content out.
  - The wrapper of a stage shot (`kit/shot.tsx`) has the class `.ld-stagebox` so a page can open its clip.
  - Allow list: a cut drawn on purpose goes in `ALLOW` in the script with a `match` function and a `reason`; keep it
    short. The sweep survives a crashed browser (one retry, then `unswept`); its last line is
    `swept / unswept / findings / allowed`. Run it in chunks of about 20 routes.
- **Layout shift.** A font face that a frame draws must be preloaded (`shell/font-preload.tsx` carries Barlow on every
  Latin page; `shell/geist-preload.tsx` carries Geist 500, 700 and Geist Mono 400 for the frame captions and labels on
  `/product/marketing`, `/product/messaging` and `/product/payments`). CLS is 0 on those pages at 1440, measured with a
  `PerformanceObserver` while scrolling the whole page.

## Chips, buttons, links and frame chrome (owner, 15 Nov night; PAGE-TYPES sections 21 and 22)

Rules live in `styles/land/kit-rules.css`; the parts are in `components/land/kit`.

- **Chips** in a row share one box: 28 px high, 13 px text, a 14 px icon, 10 px side padding (`Status`,
  `Chip`, `.ld-st`, `.ld-chip`). An area's own smaller or larger chip (a 20 px chip on a map, a filter
  chip's touch size) is a deliberate exception: do not add new ones.
- **Buttons** in a row share one size: small 32, medium 40, large 48 px at every width, same radius and
  text size for a primary and its secondary (`Cta size="sm" | "md" | "lg"`; a form's submit is `lg`).
- **One link.** `kit/link.tsx` `SiteLink` (old name `SmartLink`, same thing) decides with the pure
  `isExternal(href)` (`kit/link-url.ts`, test `kit/link-url.test.mjs`; the server-side copy that knows
  this deployment's host is `kit/link-host.ts`). A link that leaves the site opens in a new tab with
  `rel="noopener noreferrer"`, carries the external mark (`ExternalMark`, 14 px, mirrored in Arabic) and
  an sr-only "(opens in a new tab)" in the page's language (`labels.library.opensInNewTab`). Never write
  `<a href="https://…">` in a component; use `SiteLink`, `More`, `Cta`. `mailto:`, `tel:` and `sms:` stay plain
  anchors. A server component calls `isExternal` from `kit/link-host`, never from `kit/link` (a client file).
- **Arrow links:** `More` / `MoreLabel`: arrow on the words' x-height, 8 px gap; on hover and focus only
  the arrow moves 4 px in the reading direction. A link inside a sentence is `InlineLink`: underlined, no
  arrow.
- **Frames.** The browser frame draws its bar (12 px corners, 36 px toolbar, three neutral dots, centred
  address pill) only where the address matters; everywhere else it is bare. A status chip never goes in
  frame chrome: `Shot` draws it in its own row above the frame's top corner (`.lk-shot-chip`).
- **Kanban.** Every board on the site is `kit/kanban.tsx` (`KanbanBoard` content: columns with a status
  word, a count and a 3 px bar; cards with the name, one meta line, the owner's initials, a date and one
  chip), copied from the console's board (design boards ViewsRule, EnrolmentViews, TasksViews,
  IssuesViews). Never a captured picture of a board and never a second pattern. A card with `moveFrom`
  glides from its old column once when the board is in view (reduced motion and no script: settled); on a
  phone the board is one column at a time with the column tabs on top. A provider named in a row is its
  approved mark (`providerMarkFor`) or plain text, never a typed word on a tile or a letter.
- **Lifted element:** `<Lift edge="end" hang={32}>`: one per frame, never a device (a phone or tablet
  inside it is drawn bare), radius 12, hairline, stacked shadow; hang 24 to 40 px over the frame's edge,
  24 px or more inside the card, never under the header, never over the frame's first line.
- **Card-row anchoring (21.1).** In every card of a row use the same anchor:
  ```tsx
  <PicArea anchor="body">                       {/* 24 px from the picture area's top and sides */}
    <BrowserFrame anchor="body" url={…}>…</BrowserFrame>   {/* or <Shot anchor="body" shot={…} /> */}
  </PicArea>
  <div className="card-body">…</div>
  ```
  `anchor="body"`: the frame runs to the body's top edge and is cut straight (no radius, no shadow, no
  fade). `anchor="end"` / `"start"` bleed off that side instead (for every card of the row). A frame starts
  at its screen's own first line (21.2): crop the picture at the bottom or a side, never the top.

## Related row, provider marks and public pages (owner, 16 Nov; added 17 Nov)

Full rules are in `apps/web/AGENTS.md` ("The enter runtime, the header and shared kit parts", "Public pages and the edge
proof", "Languages tooling"); what a kit author needs to know is here.

- **Related row.** A product page ends with `<RelatedFor path locale />` (`util/related-products.tsx`; a section that
  wraps or replaces the row awaits the plain function `relatedFor` instead), never Previous
  and Next: three plain cards (name and one line) from the product bar's sibling group, the pages after this one
  wrapping round, then the group's "See all" link, then the page's own closing band. It reads the navigation document,
  so every page of a group agrees and every language reads its own words. A page outside a group draws nothing. Styles:
  `styles/land/related.css` and `.lk-next-card` in `land.css` (hover, pressed, focus).
- **Kanban data.** `board: KanbanBoard` on a module hero or module figure (schema `schema/land/modules.ts`, Studio mirror
  `apps/studio/schemaTypes/sections/land/modules.ts`). The `shot` stays as the fallback. A card that moved sets `moveFrom`
  (the zero-based column it came from). Heights are fixed, so the glide never shifts the page.
- **Enter runtime hooks for kit authors.** Mark a block `data-ld-enter` (or `data-ld-enter="mark"` for the app mark) to
  get the card entrance; `data-ld-still` to opt a part out (also used by the runtime's chrome list); `data-ld-nocount` on a
  number that must not count up. A product frame needs nothing: `LiveShot` already sets `data-ld-frame`, and the runtime
  marks bars, charts, rows and numbers inside it. Never edit `data-ld-*` attributes inside a generated screen.
- **Plain public shell.** A transactional page renders `<PlainShell />` (`shell/plain-shell.tsx`); the stylesheet hides
  the announcement bar, header menus and actions, phone menu and help chat with `:has([data-plain-shell])`
  (`styles/land/flows.css`). Pay page and certificate check use it; no marketing page does.
- **Pay page** (`components/pay`): states `ready`, `declined`, `paid`, `processing`, `gone`, `error` come from the pure
  `lib/pay/state.ts`; never mark an invoice paid from the page. The card step (`cardStep()`: `loading`, `ready`,
  `loadFailed`, `notSetUp`) never guesses paid or failed: a failed load shows an error notice with Try again (a reload
  before the form is ready), a `confirmPayment` that throws shows a neutral line and keeps Pay usable
  (`scripts/pay-state.test.mjs`). **Certificate check** (`sections/flows/certificate-check.tsx`
  and `routes/certificate-route.tsx`): a typed number never shows a name; only the QR token may. Both set `noindex`
  and `no-referrer`, and their private paths are masked by `lib/recognition/private-path.ts` in analytics and error reports.
- **Prices** in section words are tokens (`{{price:KEY}}`, `{{amount:KEY}}`, `{{currency}}`; grammar in
  `lib/marketing/prices/tokens.ts`), never typed amounts.
