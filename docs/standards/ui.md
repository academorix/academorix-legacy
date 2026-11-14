# UI standard — one look across every surface

**Every agent and every person building UI reads this first.** It is the entry point; the documents it
links hold the detail. If two sources disagree, the order below wins (brand → this file → spec 051 →
component docs). A screen that invents its own style is a review BLOCK, even if it looks good.

**Strict, for every session and every agent (owner, 14 Nov 2026).** This file is mandatory, not advice:
- Every brief for UI work (console, Ops, mobile, website, academy sites, widgets, command centre, desktop,
  emails, PDFs, design boards) names this file and the sections that apply, and the work follows it.
- Every review checks the work against it; a breach is a BLOCK, never a "nice to have".
- A pattern that is not here is added here first (in its own commit), then built. No session invents one.
- When the owner decides something about how things look or behave, it is written here the same day, and
  every running session is told.
- Design boards follow the same rules as code; where a board and this file disagree, this file wins and the
  board is redrawn.

## 1. Sources of truth (in order)

1. **Brand** — `packages/academorix/brand` (`README.md`, `LOGO.md`, `tokens.css`, `native.css`,
   `patterns.css`, `assets/logos`, `illustrations.ts`, `illustrations.css`, `ai-mark.ts`, `ai.css`, `pictograms.ts`,
   `sport-patterns`, `card-frames`). Generated from the brand kit; never hand-edit the token files.
2. **Academy theming** — `packages/figentra/theming` turns an academy's colour into the full token set
   (oklch scales, light + dark, AA contrast gate). Never compute colours in a screen.
   How the theme is built, who owns which variable and how to add one: `docs/standards/theming.md`. The
   theme file generated here is what the apps load, and it overrides the brand file's roles.
3. **This file.**
4. **Console UX decisions** — `docs/specs/051-console-canonical-ux-ia/design.md` (D1–D17) and
   `docs/standards/console-pr-checklist.md` (copy into every console PR). Console patterns: `docs/standards/console-conventions.md`.
5. **Mobile** — `docs/specs/054-mobile-staff-mode/design.md`, AGENTS.md rules 6–7.
6. **Component docs** — the `heroui-pro` and `heroui-native-pro` MCP servers (`get_component_docs`)
   and the skills `heroui-react`, `heroui-react-pro`, `heroui-native`, `heroui-native-pro`,
   `heroui-pro-design-taste`. Look the component up before using it; never guess its API.

## 2. One stack per surface

| Surface | Components | Styling | Never |
| --- | --- | --- | --- |
| Console + desktop (`apps/console`, `apps/operator`) | `@heroui/react` v3 + `@heroui-pro/react`, wrapped by `components/platform/*` | Tailwind v4, tokens from `styles.css` / brand `tokens.css` | another UI kit, raw `<table>`/HeroUI `Table` for lists, inline styles for colour |
| Landing (`apps/web`) | `@heroui/react` + `@heroui-pro/react` | brand `tokens.css`, `patterns.css` | a different type scale or palette from the console |
| Help Centre (`apps/docs`, help.academorix.com) | Fumadocs UI (layout, search, sidebar, callouts, cards) + MDX articles | every `--color-fd-*` mapped to brand `tokens.css` + theming `theme.css` in `styles/globals.css`; brand fonts from `@fontsource`; brand wordmark and illustration set | Fumadocs' own colour presets (`neutral.css` …), hex values, another icon or illustration set, analytics or cookies |
| Mobile (`apps/mobile`) | `heroui-native` + `heroui-native-pro` | Uniwind, tokens from `global.css` / brand `native.css` | web components, hard-coded colours, custom pickers when Pro has one |
| Email + PDF | `@academorix/emails`, `packages/figentra/pdf` | `@academorix/theming/email` hex palette, brand fonts; email in a light and a dark scheme (`docs/EMAILS.md` "Light and dark") | live web fonts in email, a colour without a scheme hook, text on a locked (gradient) ground, a text colour on a brand ground that is not picked by contrast |

## 3. Choosing a component (stop at the first that fits)

1. A platform primitive already in the app (`components/platform`, `components/dashboard/{crud,drawer,layout,flows}`; mobile `components/`).
2. A HeroUI Pro component (date/colour pickers, dropzone, stepper, KPI, charts, empty state, sheet, command).
3. A HeroUI component.
4. A composition of the above.
5. Only then a new primitive — in `components/platform/`, used by ≥ 2 screens, named in the PR body.

Fixed choices: lists → `ResourceTable` (mobile: a list that grows with the academy — roster, register,
schedule, messages, notifications, orders — is a virtualised `ListScreen` from `components/ui/screen`,
not `Screen` + `.map()`); fixed small tables → `SummaryTable`; create/edit → `CreateFlow`
+ drawers (`sm md lg xl full`); the last step of a drawer or wizard → `SuccessState` (§5); toasts → `notify`; tips, inline notices and shell banners → `Notice` (kind `tip · info · success · warning · danger`, icon + soft tint, optional dismiss; never a hand-styled `bg-*-soft` strip); status → `LifecycleChip` / `EligibilityChip` /
`AttentionChip`; dashboards → `DashboardStudio` (widget registry + grid + customiser, per-widget data `settings` such as a period, layouts in the
`dashboard.layouts` setting), never a fixed per-role layout; empty/error → `EmptyState` / `ErrorState`; confirm → by cost, see "Confirming" in §5 (`ConfirmDialog` for irreversible, `ConfirmPressButton` for cheap discards); KPI rows (figures over a list, usage, a log) → `KpiGroup` + `Kpi` or `ResourceKpis` (HeroUI Pro KPI), never hand-made tiles; an academy-default page with a personal twin (notifications, appearance and language) → `AudienceNote` on both; wall-screen / TV view of a page → `FocusModeShell` (roster, registers, fixture day only); shortcuts →
`ShortcutKbd` from one shortcut table (`SHORTCUTS`, global ones bound once by `useShortcuts` in the shell; ⌘↵ on a page / drawer / dialog primary by `useShortcut`, innermost wins); right-click
/ long-press → `ContextMenu` with the same actions as the visible `•••` menu; colour input → HeroUI Pro colour picker
(suggested colours beside it → `SwatchPicker`, HeroUI `ColorSwatchPicker`, `components/platform/swatch-picker`); a time of day → HeroUI v3 `TimeField`, a date range →
HeroUI v3 `DateRangePicker` (from `@heroui/react`: the installed HeroUI Pro has neither; owner
decision 2026-11-11), never a browser `<input type="time">` or two loose date fields; files → HeroUI Pro dropzone via
`useFileUpload`; settings rows → the settings registry row components (title, description, control,
inherited/override badge); visual choices (theme, density, layout, sidebar) → `ChoiceCards` with a
token-drawn preview (`components/platform/choice-cards`), never a bare segmented control.
Inviting people to the apps → `AppLinks` (store buttons with QR codes + the desktop download),
`GetAppsCard` (dashboard, dismissed per person) and `AppBanner` (a phone's browser, 30 days) from
`components/dashboard/apps/get-apps`; links only from `lib/landing` (`phoneAppUrl`,
`desktopDownloadUrl`), never a hand-written store or installer URL. The installer links themselves
have one source, the landing's `APP_LINKS` (`apps/web/lib/marketing/site.ts`).
Several choices from a short fixed set (sports, age groups) → `MultiChoiceCards` (HeroUI Pro
`CheckboxButtonGroup`, `components/platform/multi-choice-cards`; `card` or `chip` size), never
hand-made `aria-pressed` buttons.
A section that opens and closes under a header, with actions beside it → `DisclosureSection`
(HeroUI `Disclosure`, `components/platform/disclosure-section`), never a hand-made `aria-expanded`
button.

Emoji picker (community reactions): built from HeroUI components (search field + grid) over the domain list
(`COMMUNITY_EMOJI_GROUPS`, `searchCommunityEmoji`); no third-party picker. Console: a popover; mobile: a bottom sheet
(`app/community/emoji.tsx`).

## 4. Visual rules

- **Tokens only.** `bg-surface`, `text-muted`, `bg-accent`, `border-default` … No hex, rgb or arbitrary
  Tailwind colours outside token files and charts (`check-platform` enforces it in the console).
- **Readable accent.** Volt (`--accent`) is a fill with `accent-foreground` on it; on a light surface it is 1.2:1, so it
  is never text, an icon, a border or a ring there. Use `text-mark` / `border-mark` / `ring-mark` (the readable accent,
  AA-gated), `text-link` for links and `text-warning-text` for amber text. Fields carry a 1px edge in both modes
  (`apps/console/src/styles.css`, gated by `dark-field-borders.test.mjs`). The `status-contrast` test gates every pair.
- **Navigation.** Pressing a group in the sidebar only opens or closes it (accordion, one open); only a page navigates.
  The collapsed rail opens a flyout of links. Language is shown in its own script, never as a flag (a flag is a country).
- **Brand identity.** Volt accent on Paper (light) / Night (dark), Graphite/Chalk text, Amber for signal.
  Academy accent replaces Volt inside an academy; **the Academorix logo never takes the academy colour**
  (rules in `LOGO.md`).
- **Brand colour and status colours (theming).** An academy's brand colour is never refused for being
  close to a status colour (warning, danger, success, info). It is refused only when it cannot be parsed
  or cannot be made readable, which the generated palette (tints, shades, contrast gate) makes effectively
  never. When the brand hue collides with a status colour (hue within 25 degrees and lightness within 0.10
  of it, in light or dark), the **status colour moves, not the brand**: for that academy the colliding
  status is rotated in OKLCH to the nearest hue at least 27 degrees from the brand, keeping its lightness
  and chroma targets (chroma only eases to stay in sRGB) and its contrast, and staying inside its own
  family where possible (warning gold to orange, danger red to crimson, success green to teal-green,
  info blue to indigo). `adjustStatusColours` in `packages/figentra/theming/src/core/status.ts` is the one
  pure, deterministic function; `computeTheme` applies it, so web, mobile, email and PDF agree. The shift
  is derived on every surface and never stored: only the brand colour is saved. The UI tells the owner as
  information, never as an error ("Your gold is close to our warning colour, so warnings in your academy
  show in orange.") with swatches of the brand and the adjusted status colour (`BrandStatusNote`). A
  palette row says "Readable in light and dark" with a tick; the contrast numbers live in the tooltip.
  Status is never colour alone: every status chip, alert and toast carries an icon and a word.
- **Type.** Barlow Condensed 800/900 for display and page titles, Barlow for UI and body, Changa/Tajawal
  for Arabic, Latin digits by default. Use the type tokens/classes; never set a font family in a screen.
- **Radius** `--radius` (4px, tight) and the token scale; **spacing** from the token scale; **elevation**
  from tokens. Density (`comfortable · compact · dense`) comes from the preference, never per page. It is
  one token set (`DENSITY_TOKENS` in `components/platform/density-tokens.ts`, mirrored as `--density-*` in
  `styles.css`; a unit test keeps them equal): spacing (`stack`), control height, row height, card padding
  and type step. Cards, forms, lists, menus, tables and settings pages read the tokens, so a screen never
  hard-codes padding that density should own (use `px-(--density-card-p)` and friends).
- **Surface levels (dark mode).** Page `bg-background`, cards and grouped rows `bg-surface`, anything nested
  inside a card (chips, toggles, pads, badges) `bg-surface-secondary`, a third level `bg-surface-tertiary`;
  never `bg-surface` inside `bg-surface`. **Motion (mobile):** Reanimated springs (interruptible), not timing
  curves, except linear progress that tracks real time; honour reduced motion.
- **Account drawer.** The account menu is a drawer (a bottom sheet on phones), not a popover: identity
  block, then My profile, Sign-in and security, Preferences, My notifications, Privacy choices and Get
  the apps (all views inside the drawer, each with a back control; the wide views use the `lg` width),
  Switch academy, Help, Keyboard shortcuts, Sign out (danger colour). Light/dark and language live in
  Preferences only. `/me`, `/me/security` and `/apps` stay as pages for deep links and show the same
  panels; `/me/notifications` and the preferences shortcut are deep links that open the drawer on that
  view. The header keeps the bell and shows the assistant as icon plus word; it carries no language
  switch.
- **Sidebar "Automatic".** Full sidebar at 1280px and wider, the icon rail below it; while the rail shows,
  hovering or focusing it expands it until pointer and focus leave. Expanded and Icons only never react
  to hover (`resolveSidebarShown`).
- **Illustrations** (owner decision, 2026-11-11; replaces the thin-outline spot drawings). One set, in
  `@academorix/brand/illustrations` (`ILLUSTRATION_ART`, the only source), drawn inline by
  `SpotIllustration` (console, web) and `Illustration` (mobile). No screen, email or PDF draws its own;
  a missing subject is added to the set first, in this grammar:
  1. **Solid filled shapes, no outlines.** Weight comes from filled forms. The only strokes are thick
     cut-outs inside a shape (a tick, a line of text, a seam): stroke 10–16 on the 240 px-high canvas
     (14–16 for a tick), miter joins, butt caps, ending inside the shape or flush with its edge.
  2. **Everything leans forward.** The whole drawing sits in one group with `skewX(-10)`, the logo's
     slant (`ILLUSTRATION_LEAN`). In right-to-left layouts the illustration is mirrored.
  3. **Two colours: brand lime on near-black, plus darker limes for depth.** Colours come only from the
     illustration tokens in `@academorix/brand/illustrations.css` (`--illustration-primary`,
     `--illustration-shade-1`, `--illustration-shade-2`, `--illustration-backdrop`,
     `--illustration-cutout`, and `--illustration-panel` for a panel behind it): ink shapes on a pale
     lime panel in the light theme, lime on near-black in the dark theme. Never a hex in a screen or a
     drawing; the brand lime stays lime inside an academy (it does not take the academy colour).
  4. **One motif: slanted bars.** Three short horizontal speed bars of unequal length trail the object
     on its left; four tall thin backdrop bars sit behind in the backdrop colour. Same bars, same place,
     in every illustration (`ILLUSTRATION_MOTIF`).
  5. **One clear object, not a scene.** No people as stick figures, no text inside, readable at 120 px,
     same optical size across the set (object inside x 78–206, y 44–206 of the 280 × 240 canvas).
     Decorative by default (`aria-hidden`); pass a label only when the picture alone carries meaning.

  Use: empty states, first-run, onboarding steps and error pages. The tokens file, the static SVGs
  (`assets/illustrations`, for design, docs and email) and the contact sheet
  (`docs/generated/illustrations.html`) are generated from `illustrations.ts`, never hand-edited;
  redraw with `UPDATE_ILLUSTRATION_SET=1` (brand README, "Illustrations"). Diagrams that explain a mechanism (the
  Engine on the AI page) and UI snippets in walkthrough stories are not illustrations.
  A sport's drawing and the drawing of where it is played come from `sport(key).illustration` in
  `@academorix/domain` (`sport-*`, `surface-*`), never from comparing a sport key. Academorix AI has its
  own subjects (`ai-sidekick`, `ai-credits`, `ai-paused`): the mark is a plain ball with three speed
  bars, in the brand lime like every drawing. `ci/scripts/check-illustrations.mjs` (part of each app's
  `lint`; `pnpm illustrations:check` for the shared packages' `src`, run by CI with the `ci/scripts`
  tests) fails when a file writes its own `<svg>` (or `<svg/>`), makes one with `createElement("svg")`,
  imports a `.svg` file or imports `react-native-svg` (any deep path) unless
  `ci/scripts/illustration-allowlist.json` lists it with the reason it is not an illustration (the set's
  renderer, a logo, a pictogram, a chart, a QR code, a signature, a board, a UI preview, a small UI
  glyph). On a short phone (under 700 pt tall) mobile `Illustration` draws heroes at 70 % (never below
  96 pt), so a hero above a form never crowds it once the keyboard is up.
- **Academorix AI** (owner design, 2026-11-12; preview canvas artboard "AI mark"). AI is shown by one
  mark and one edge, from `@academorix/brand/ai-mark` and `@academorix/brand/ai.css` (brand README,
  "Academorix AI"). Never a stock sparkle, star, robot, wand, glow or gradient wash. Each app wraps the
  mark and the edge once (console and mobile); a screen never draws them itself.
  - **Wrappers.** Console: `AiMark` and `AiAction` in `apps/console/src/components/platform`
    (`ai-mark.tsx`, `ai-action.tsx`, exported from `@/components/platform`); the console imports
    `ai.css` once in `styles.css`. Mobile: `AiMark` and `AiAction` in `apps/mobile/components/ui`
    (react-native-svg, Reanimated, `useAiColours()` for the theme's resolved colours). Same props on
    both. `AiMark`: `size` (16 by default), `working` (the streak), `alone` (names it "Academorix
    AI"; otherwise decorative). `AiAction`: `action` (the words; the label adds "with Academorix
    AI"), `onPress` (console: or `to` for a router link), `used` (the caller says the person has used
    it; the edge then stays still), `working`, `isDisabled`. Mobile adds a selection haptic and a
    small press spring; both read reduced motion (console: `ai.css`; mobile: `useReducedMotion` from
    `@/lib/motion`).
  - **State wrappers** (same props on both apps; console `components/platform`, mobile
    `components/ui`): `AiStatus` (`state`, `seconds`, `credits`; point 7), `AiDraftLabel`
    (`credits`; point 6), `AiThinking` (`label`; point 4) and `AiNotForRole` (point 10). The states,
    their tones and icons, and every motion decision (`aiStateMotion`, `aiThinkingMotion`,
    `aiEdgeMotion`) come from `@academorix/brand/ai-states`, so console and mobile never differ.
  - **Gate.** `node scripts/check-ai-mark.mjs` (console and mobile, part of each app's `lint`) fails
    on a stock sparkle in an AI component: a lucide / gravity `Sparkles` import, the SF Symbol
    `sparkles` or the Material `auto_awesome`.
  1. **The mark.** Three slanted speed bars trailing a ball, 24 × 24 (`AI_MARK_BARS`, `AI_MARK_BALL`).
     The bars lean with the brand (`skewX(-12)`); the ball does not. Mirrored in right-to-left layouts
     (`AI_MARK_MIRROR`). At least 16 px on its own; 12 px only inline beside caption text. Beside the
     word "AI" or an action's words it is decorative (`aria-hidden`); alone it is an image named
     "Academorix AI".
  2. **Colour.** Volt on Night; the readable grass-volt on Paper (Volt is never a line on a light
     ground); graphite on a Volt ground (marketing only). Colours come only from the `--ai-*` tokens
     (web) or `aiColours(theme)` (mobile, email). The mark stays Academorix lime inside an academy,
     like the logo: never the academy accent.
  3. **`AiAction`.** A surface-coloured control inside a 1.5 px edge (`.ai-edge`): the mark, the
     action in words and a small "AI" tag in `--ai-ink`. Its accessible name says what it does and
     that AI does it ("Draft session notes with Academorix AI"). Never a filled button: it sits beside
     the one Volt action of the area and never replaces it. One slanted highlight sweeps along the
     edge on first appearance and on hover or focus, then the edge is still (`--ai-edge`); after the
     person has used it, it stays still. Under reduced motion it is always still, in the full ink
     (`--ai-edge-still`). It sits on the page or a card, never on a nested surface (the edge's 3:1 is
     measured there).
  4. **Thinking.** While a request runs, the mark's bars streak towards the ball one after another
     (`.ai-thinking` on web, `AI_MOTION.streak` with Reanimated on mobile) beside words that say what
     is happening ("Working…", "Reading attendance…", then "Worked for 6s"). The ball stays. The
     words carry the state, so under reduced motion the mark is simply still. The streak stops when
     the turn ends. `AiThinking` is the one way to show it ("Thinking…" by default, a polite live
     region).
  5. **Hint link.** "Let AI draft this" (rules in `docs/plans/ai-full-scope-2026-11-11.md`, section 5):
     a link, not a button, in `--ai-ink` with the mark in front, on the card of the task it helps
     with, plus a muted "Don't suggest this". Opens the assistant prefilled; never acts on its own.
     Never on safeguarding, medical or emergency items, never in push text.
  6. **AI draft label.** Under any text AI wrote that a person will send or keep: the mark at 12 px in
     `--ai-ink` and a muted caption ("AI draft · check before sending", `ai.draftLabel.text`), with
     the credits used at the end of the line (`ai.draftLabel.credits`). It stays until a person edits
     or approves the text. `AiDraftLabel` draws it; never a warning colour (a reminder, not an error).
  7. **AI states** (`AiStatus`, a soft status chip; words `ai.status.*`). Each has words and an icon,
     never only a colour; only "working" moves.

     | State | Words | Icon | Tone |
     | --- | --- | --- | --- |
     | `working` | "Working · 6s" (seconds count up, `aiWorkingSeconds`) | the AI mark, bars sprinting | neutral |
     | `done` | "Done" | check | success |
     | `needsApproval` | "Needs your approval" | hand | Amber |
     | `paused` | "Paused · 150 credits used" (credits ran out) | pause | Amber |
     | `notAllowed` | "Not allowed for this child" (consent off, the minors rule) | lock | muted |
  8. **Contrast pairs** (gated in `packages/figentra/theming/test/status-contrast.test.ts`):

     | Pair | Light (Paper) | Dark (Night) | Needs |
     | --- | --- | --- | --- |
     | `--ai-ink` on the page, the card, a nested surface (mark, "AI" tag, hint link) | 5.5 · 5.7 · 5.0 | 16.4 · 15.3 · 14.0 | 4.5:1 |
     | `--ai-edge` on the page and the card (edge at rest) | 3.0 · 3.2 | 7.4 · 6.9 | 3:1 |
     | `--ai-edge-still` and `--ai-glint` on the page and the card | 5.5 · 5.7 and 3.3 · 3.5 | 16.4 · 15.3 and 18.7 · 17.4 | 3:1 |
     | `--ai-on-volt` on Volt | 15.0 | 15.0 | 4.5:1 |
     | Each AI state's words on its soft chip (`aiStatusPair`, the status chip pairs) | gated | gated | 4.5:1 |
     | `--ai-ink` (the mark) on the neutral "working" chip | gated | gated | 3:1 |

     Volt on Paper is 1.2:1: never use it for the mark, the edge or the words.
  9. **Motion limits.** Only two motions: the streak while a request runs and the edge sweep (once per
     appearance, hover or focus). No looping sweep, pulsing, glow or shimmer on AI controls, and no
     motion at all under reduced motion. Timings come from the tokens (`--ai-streak-*`,
     `--ai-sweep-*`, both on `--ease-burst`) or `AI_MOTION` on mobile, never typed into a screen.

  10. **Not for this role.** Where the server's availability answer says AI is not for the person
      (`reason` `role_excluded`: medical or safeguarding staff only; `minor_athlete`: an athlete under
      18), the AI entry point is replaced by one muted line with the mark at 12 px: "Academorix AI is
      not available for this role" (`ai.notForRole`, `AiNotForRole`). Never a client role check, and
      never an empty gap that looks like a bug.

  Use: AI entry points (the assistant button, an AI action on a record), the assistant panel, hints
  and AI drafts. Not on features that do not use AI, and not on surfaces where AI is off
  (safeguarding, medical, emergency, an under-18 athlete's own views).
- **Icons.** `@gravity-ui/icons` on web/console, `lucide-react-native` on mobile, plus brand pictograms;
  flags from `country-flag-icons`. No new icon libraries, no emoji as icons, no stock illustration packs.
  AI is never a sparkle icon: use the Academorix AI mark.
- **Avatars** (owner decisions, 2026-11-11: characters drawn by us, no third-party avatar library, so no
  licence or attribution; two looks, and each person builds their own). A person shows their photo
  only where the screen already shows one (photo consent, 7.8) and a real photo, where one exists and
  is allowed, always wins; otherwise their **character**, never a grey circle, a stock silhouette or a
  one-off tile. Console: `RoleAvatar` (`components/dashboard/role-avatar`), with `AvatarDefs` mounted
  once in the shell; mobile: `Avatar` / `RoleAvatar` (`components/ui`); same props on both (`name`,
  `role`, `seed`, `sportKey`, `avatar`, `initials`, `shape`, `decorative`, `season`, `badge`).
  `defaultAvatar()` in `@academorix/domain` decides who wears what; `@academorix/brand/avatars` is the
  only drawing source (web inline SVG with gradients defined once per page, mobile react-native-svg
  with its own prefixed gradients). `avatars.css`, the static SVGs and the contact sheet
  (`docs/generated/avatars.html`) are generated, never hand-edited (brand README, "Avatars"). No
  screen, email or PDF draws its own; a new part is added to the set first, in this grammar:
  1. **Two looks, one geometry.** `soft3d` (radial-gradient shading, forehead highlight, rosy cheeks,
     soft ground shadow) and `flat` (the same shapes in solid fills, a slight forward lean). A part is
     drawn once, in materials (`skin`, `hair`, `kit` …), so it exists in both looks; a test fails if
     it does not.
  2. **Friendly, never a likeness.** A real neck and collar, eyes with a glint, light brows, a smile,
     grin, calm face or wink. Nothing that reads as a photo or as a particular person, ever: athletes
     are children. A character is never generated from, traced over or matched to a photo, a name, a
     date of birth, a gender field or any other personal data. (Stylised player avatars made from a
     consented photo, 12.25, are a different feature and stay on the player card.)
  3. **Built from parts, all allow-listed.** Head (4), skin (6), hair and headwear (18: short, crop,
     fade, curly, afro, side part, long straight, long wavy, bob, bun, ponytail, braids, bald, cap,
     hijab in two colours, headband, swim cap), hair colour (6), expression (4), background (6).
     Facial hair (3) and glasses (2) are adult parts. **No part implies a gender**; every hair and
     outfit option is offered to everyone. A default never assigns a head covering, a shaved head or
     sports headwear: those are only chosen.
  4. **The role is the outfit, never a choice.** Coach: track top and whistle. Guardian: polo collar.
     Front desk and office staff (`admin`): lanyard. Medical: tunic with a cross badge. Owner: jacket
     with a crest pin. Athlete: the kit of their sport, `sport(key).card.avatarKit` (football,
     swimming, tennis, basketball, a gi with the belt colour, volleyball, handball, padel, athletics,
     gymnastics; the training top without a sport), never `if (sportKey === …)`; an athlete may wear
     the generic training or fitness top instead. The kit colour is the academy's brand colour.
  5. **Small sizes simplify.** Under 40 px the cheeks, highlights, brows and buttons go, the eyes and
     mouth are drawn bolder and the bust is enlarged. Check every new part at 32 px on the contact
     sheet in both looks.
  - **Who changes what.** Everyone gets a character from their stable id (`seed`: athlete id for
    athletes, user id for everyone else; never a name, an email or a phone number). A **member**
    (guardian, coach, staff, owner) may change the look, face, skin, hair (and colour), expression,
    facial hair and glasses: console "My profile", mobile Me › "Your avatar". An **athlete** may change
    all of that except the adult parts, plus the kit colourway or a generic top, the belt colour, the
    background and whether their badge shows; their guardians edit it in the family app (child profile
    › "Avatar"), and an athlete with their own login edits their own. Presets only: no free text, no
    upload. The server checks every value against the allow-list (`parseAvatarConfig`) and refuses
    the rest; reads ignore anything unknown. The builder has steps for look, face, hair, outfit and
    extras, a large live preview and "Surprise me".
  - **Everywhere they appear.** Read models other people see carry the avatar (staff lists, rosters,
    family views, message threads); pass it as `avatar`. Without it the person's default shows.
  - **Seasonal themes** (`activeAvatarSeason`): a background, a small prop in a top corner and a ring,
    inside a date window. The academy turns them on or off and picks which apply (settings
    `avatars.seasonal.*`; default New Year, its country's national day, season kick-off; Ramadan,
    Eid, the anniversary, Halloween and winter holidays are opt-in). A person may switch them off for
    themself. Never a flag, emblem, script or religious text.
  - **Badges**: a ring frame and a corner ribbon, one at a time, never more. Birthday (from a date of
    birth the viewer may already see) and new joiner (first 14 days) are awarded; captain, player of
    the week, perfect attendance and champion are drawn and wait for the awards system.
  - **Initials** only where the row is not one person (a household): pass `initials` (two characters
    at most) for the lettered tile. A person never gets initials instead of a character.
  - **Sizes and masks:** 24, 32, 40 and 64 px (console `size-6 · 8 · 10 · 16`; mobile `sm · md · lg ·
    xl`), larger in the builder. Rounded square by default; `shape="circle"` where the row's photos
    are round. Status that is not a badge goes beside the avatar as a chip.
  - **Never:** a flag, a crest or the academy colour on a member's outfit; a part, tone or theme outside
    the set; a face or colours derived from a name. The accessible name is the person's name; the art
    is decorative.
  - Teams (`TeamAvatar`) and live collaborators (`PresenceAvatars`) keep their own tiles.
- **Layout.** `PageShell` + one `PageHeader` per page; settings pages use the centred settings column;
  wide two-column steps (form + context panel) for onboarding and focus flows.
- **First-run welcome (desktop app only).** `components/onboarding/desktop-welcome` is the one welcome
  pattern, shown once per install before sign-in, in the app's own default window (sized from the screen: 1050 × 656 on a small laptop up to
  1440 × 900; the pages compose at both), never on the web.
  - **Opening:** under five seconds: the sport pictograms cut quickly, then gather into the
    Academorix mark. Any key or click skips it; under reduced motion it is the mark alone, faded. CSS /
    SVG / `motion` only, never a video file.
  - **Every page:** two columns. Start side: a small `Chip`, a two-line `type-display` heading, one or
    two `text-muted` sentences. End side: a bento of cards that show the real thing with small samples
    built from console components and the brand illustrations (a sample is `inert` and `aria-hidden`,
    carries no real name, and prints numbers through `formatMoney`).
  - **Chrome:** Back is a round icon button at the top start from page two; Skip is quiet text at the top
    end; progress is short dashes at the bottom centre, the active one longer; the primary action sits at
    the bottom end with a Return hint (`ShortcutKbd`), a secondary action to its start side.
  - **Timing:** a page that only tells may move on by itself after six seconds while the active dash
    fills; hover or focus pauses it and reduced motion turns it off. A page that asks for a decision
    never moves by itself.
  - **Motion:** restrained and purposeful, transform and opacity only, 200 to 400 ms, staggered,
    interruptible, none under reduced motion. A page slides in the reading direction (mirrored in RTL);
    its start column and its cards enter in sequence; each sample does the one thing it shows (a figure
    counts up, an alert arrives, a badge appears, a preview follows its switch).
  - **Samples look like the platform:** an alert is drawn as that system draws one (macOS: rounded
    translucent card, app icon, app name, time; Windows: a toast), never with a name.
  - **Live state:** a page that shows a system permission reads it on entry and whenever the window
    regains the focus, and shows what the system says now (on / not decided / refused), never what it
    remembers having asked.
  - **Hand-over:** the app boots under the welcome (inert, its dialogs and toasts hidden), so the next
    screen is there when the welcome ends: no loader in between.
  - **Sound:** with the opening, on the first run only, at a modest level: a quiet tick on each
    pictogram cut and one strike the instant the mark lands, scheduled on the same timeline as the
    picture (Web Audio), so they cannot drift. It follows the computer's volume, never plays under reduced motion, and
    "Play sounds" in Preferences (on by default) turns it off. No other screen makes a sound.
  - **Asking:** a permission is asked only by a button on a page that explains why, with "Not now"
    beside it; when the OS will not show its prompt the page says so (and offers the OS's settings only
    where the app is listed there). A consent choice is two selectable cards of equal weight, none
    preselected, and Continue is disabled until one is chosen. Camera, microphone and location are never
    asked up front: a feature asks at the moment it first needs one.
- **Motion** from tokens; respect reduced motion. The console sets the reduced-motion, fallback
  focus-ring and tabular-figure baseline once in `apps/console/src/styles.css` (audit:
  `docs/audits/console-ui-polish.md`); screens never re-implement it.
- **Cursors.** The hand means "click does something". Every control shows it: buttons and icon
  buttons, toggles, switches, checkboxes, radios, tabs, segmented controls, menu rows and options,
  filter chips and tags, accordion and disclosure headers, links and cards that are links, and table
  or grid rows that open or select something. Text fields show the text cursor; a disabled control
  never shows the hand (HeroUI's disabled controls take no pointer events, so the surface's arrow
  shows; anything else gets `not-allowed`); drag handles show grab, then grabbing while held; resize
  handles show the resize cursor for their axis; nothing that does nothing shows the hand. HeroUI v3
  and Pro set this on their own components (`--cursor-interactive`, `--cursor-disabled`); the gap
  Tailwind v4's preflight leaves (a plain `<button>`, `<summary>`, a role-only control, a hoverable
  row) is filled once per app at zero specificity — the `Cursors` block in
  `apps/console/src/styles.css`, mirrored in `apps/operator/src/styles.css` and
  `apps/web/styles/globals.css` (`apps/sites/styles/site.css` for the plain academy site). Screens
  never hand-write `cursor-pointer`; a drag handle writes only `cursor-grab` (the global rule closes
  the hand while it is held). `check-cursors` fails on `onClick` or `cursor-pointer` on a plain
  `<div>` / `<span>` / `<li>` without a role.

### Desktop shell feel

Inside the desktop app the console behaves like an app, not a web page. All of it hangs off
`html[data-desktop]` (set by `lib/desktop-feel.ts` in the app only), so the web console is untouched;
a screen never re-implements any of it.

- No rubber-band overscroll of the page, no pinch-zoom (View → Zoom in / out / Actual size stay).
- Chrome (navigation, buttons, tabs, table headers, menus) cannot be selected or dragged; content text
  and fields stay selectable. Images and links are not dragged out of the window.
- A right-click shows the system's Cut / Copy / Paste only on a field or on selected text, the page's
  own `ContextMenu` where there is one, and nothing elsewhere (Inspect in development builds only).
- Cursors are the console's own: the hand on buttons, switches, tabs, menu rows and every other
  clickable control, as on the web. Focus rings for keyboard focus only (the console's baseline).
- The window: minimum size enforced, size and position remembered, and its own background is the
  theme's ground (Night / Paper) before the page paints, so there is no white flash.
- Any link that is not the console's opens in the system browser; the window only ever shows console
  routes (the shell's navigation guard, not each screen).
- macOS title bar: an overlay, so the console's header sits level with the window buttons. They stay
  on the left in every language and are hidden in native full screen, so the inset is physical and
  conditional; a screen never writes it itself. Whatever is in the window's top-left corner takes one
  class from `styles.css`: `titlebar-pad-top` (a block starts below the buttons: the sidebar header),
  `titlebar-pad-lights` (a top row starts beside them: the welcome's header) or `titlebar-nav` (the top
  bar, when it reaches the corner). `data-tauri-drag-region` marks what drags the window (the top bar,
  the sidebar header, a `titlebar-strip` on sign-in and onboarding); controls inside are not part of
  it. One switch turns it off: `OVERLAY_TITLE_BAR` in `apps/console/src-tauri/src/shell.rs`.

## 5. Behaviour every screen has

Loading skeleton, empty state (what · why · action), error state with a next step; one primary action per
area; destructive actions confirmed and set apart; keyboard path with visible focus; accessible names on
every pressable; colour never the only signal; works in light + dark, LTR + RTL (logical `ms-`/`pe-`
classes), phone width (sheet nav, card lists, full-screen drawers); every string through i18n (en, ar,
ru). Toggles, checkboxes and radio cards use the shared control so one click always toggles once.
A write that should answer at once (mark read, a toggle, an appearance change) patches the cache with
`optimisticUpdate` from `@academorix/api/react`, which rolls back on error; never hand-roll `onMutate`.

**Message bubbles** (row 2.70; console `care/message-parts.tsx`, mobile `components/messages/`):
pictures from the files service's WebP variant (`1024` in a bubble, `256` for a thumbnail), never the
original and never cached; a voice message is a Play button + length that signs its URL only on Play
(the console uses the browser's own `<audio controls>`); a link preview is a bordered card (title,
description, site with a globe icon, the server-copied thumbnail) that opens the link in a new tab /
the in-app browser; my messages end with ticks and the word (one tick Sent, two Delivered, two in
`text-link` Read); presence is a small success dot plus the words "Online" / "Online now: …"; a
message waiting in the offline queue shows a clock and "Waiting to send", a refused one a danger icon,
the reason, and Discard / Try again.

### The last step: one success state

The completion step of every drawer and wizard (an import, a bulk change, a stepped create) is
`SuccessState` (`apps/console/src/components/platform/success-state.tsx`), never a hand-made "Done"
line. Top to bottom: an icon with a heading that says what was done ("12 athletes imported"); the
counts as a `KpiGroup` (created · updated · skipped · failed, only the ones the action has); what
happens next in one or two plain sentences; links to the new records where there are a few; then the
step's own actions or follow-ups (for example `HeldInvitesCard`). Failures stay on screen with their
reasons and turn the heading's icon to warning (some failed) or danger (none done); the icon is never
the only signal.

Finish is the footer primary. When nothing failed, the step closes itself after a countdown
(10 s by default): the remaining time is shown as text beside a "Keep open" button, a screen reader
hears it once through a polite live region (never a per-second announcement), the countdown pauses
while the tab is hidden and stops for good as soon as the person presses or types anywhere in the step.
No animation carries meaning, so reduced motion changes nothing. A step with failures never closes
itself.

### Record drawers: previous and next

A record drawer opened from a list (view or edit) steps through that list as it is filtered and sorted
right now: `RecordPager` (`apps/console/src/components/dashboard/drawer/record-pager.tsx`) in the
drawer header shows "5 of 7" with previous / next buttons (up and down chevrons, named, with their
shortcut in the tooltip) and binds the list's own `K` / `J` while the drawer is open. A `ResourceTable`
publishes its order under its `tableId`; a list built another way calls `usePublishListOrder`. Moving
asks first when the drawer has unsaved changes (the drawer's own `InlineConfirm`). An edit drawer with
a next record makes "Save and next" the primary and keeps Save beside it. Nothing shows when the
record is not in the list's current view.

### Sub-pages: the back header

A page with no place in the sidebar, reached from a menu, a panel or a link (Apps, for example), opens
with `SubPageHeader` (`apps/console/src/components/platform/sub-page-header.tsx`) instead of a
`PageHeader`: one slim bar with a back arrow, the page title and, at the end, optional actions. The
arrow is a named icon button ("Back") pointing to the start side, so it flips in right-to-left layouts.
It returns to where the person came from: history back when the previous entry is a console page,
otherwise the dashboard (or the page's own fallback), so a link opened in a new tab never leaves the
console. One per page, at the very top; the content below keeps its own layout. Settings pages keep
their own back link and drawers keep their own back control; neither uses this bar.

### Confirming (one rule)

Ask by what the mistake costs, not by how the button looks.

| The action | Confirm with | Examples |
| --- | --- | --- |
| **Irreversible or affecting other people:** deletes data, revokes a key, link, session or passkey, cancels or refunds, sends, publishes | `ConfirmDialog` (danger tone). The title names the thing; the body says what is lost and who is affected; the button repeats the verb ("Revoke link", not "OK") | remove a passkey, revoke a calendar feed link, delete a comment, archive a form |
| **Discard-style, cheap to redo:** throws away your own unsaved edits on the page you are looking at, or a scan or draft you can redo in seconds | The inline press-again button, `ConfirmPressButton` (first press says "Press again to discard", disarms after 4 s or on blur). No dialog | Discard in the settings save bar, discard an OCR scan |
| **Leaving a dirty page or drawer** (link, Back, Esc, backdrop) | In a drawer or sheet: `InlineConfirm`, asked inside the overlay that owns the form (the drawer dims and goes inert behind it; Escape or Cancel returns to the form), never a centred dialog over the drawer. On a page: the `ContextualSaveBar` prompt ("Discard unsaved changes?") | any form with edits |
| **Reversible with Undo** | Neither: do it and offer Undo in the toast | archive a row, mark read |

If you cannot say what a mistake costs, it is not cheap: use the dialog. Never use press-again for
anything the other tiers list, and never stack a dialog on a press-again.

The rule is applied once, in the shared drawer and dialog primitives (`OverlaySheet`, `ConfirmDialog`,
`ConfirmPressButton`); a screen does not build its own discard prompt.

### Choosing a value: always the searchable picker

Every control that picks a value from a list is a searchable combobox, however short the list (owner
decision, 2026-11-11). Typing filters the list (case and diacritic insensitive, Arabic and Russian
included), section headers stay, the arrow keys move, Esc closes, "No matches" shows when nothing fits, an
optional field has a clear button, and the chosen value shows when the control is closed. The search input
is 16px on narrow screens so the page never zooms, and the popover stays above the on-screen keyboard.

- Console: `EnumCombobox` / `EntityCombobox` / `ScopeCombobox` / `TeamCombobox` from
  `components/dashboard/pickers` (all render `SelectField`); `defineForm` selects render a searchable
  `ComboBox` in `@academorix/forms`.
- Ops console: `Picker` from `apps/operator/src/components/picker.tsx`.
- Not value pickers, so they stay menus: action menus (row `•••`, bulk actions, account menu, share and
  export menus). Two to five mutually exclusive view options stay a segmented control.
- A raw `<select>`, HeroUI `Select` or Pro `NativeSelect` fails lint (`apps/console/scripts/check-pickers.mjs`,
  run by the console and operator `lint` scripts).
- Mobile (`apps/mobile`): `SearchableSelect` from `components/ui/searchable-select.tsx` (HeroUI Native
  Pro `ComboBox`). New screens use it; existing chip rows that pick from an unbounded list (rosters,
  teams, orders) move to it as they are touched (`docs/plans/ui-component-map-2026-11-11.md` §3a). Two
  to five fixed options may stay `ChoiceChip` / `FilterChip`. Several people from a list the server
  searches (message recipients) use `SearchableMultiSelect` from
  `components/ui/searchable-multi-select.tsx` (Native Pro `Autocomplete`, chosen values as a `TagGroup`
  with remove buttons). Both take the options' query state (`optionsQueryState(query)` from
  `components/ui/searchable-state.ts` gives `isLoading` / `isError`): the open list shows a spinner row
  or a "couldn't load" row instead of the items, never "No matches" for a list that hasn't arrived. A
  chosen value missing from the current options is kept, never dropped by the next change.
- Mobile view switches (two to five mutually exclusive views or modes, such as People / Whole team in
  a new message): `ViewSegment` from `components/ui/view-segment.tsx` (Native Pro `Segment`, selection
  haptic), the twin of the console's `ViewSegment`. Existing screens that render `Segment` directly move
  to it as they are touched.

### Choosing how something looks: picture choices

A choice that changes how something looks or is laid out is offered as picture choice cards (owner
decision, 2026-11-13): one card per option with a small drawn preview of the result, a radio, a name and
one line. The model is the Navigation choice in Your settings, Appearance (Grouped / Two-level / Workspace).

- Use it for two to four options whose difference can be seen: layout, theme, list density, calendar view,
  register style, check-in mode (desk, kiosk, coach's phone), receipt, certificate and message templates,
  dashboard defaults, chart type, page section style.
- The preview is drawn from the theme tokens (bars, blocks, the accent for the selected part). Never a
  screenshot and never a decorative illustration. It shows only what differs between the options.
- A setting on a scale (text size, row height, contrast) keeps its segmented control and gains one live
  preview strip that changes with the choice.
- Not for yes / no (a switch), not for names, numbers or dates, and not for a choice with no visible result
  (a segmented control or the searchable picker above). One row of cards per setting; five or more options
  are a list.
- The one line states the consequence when there is one ("Families see this on every invoice").
- The radio and the name carry the selection. The picture and the accent outline are never the only signal;
  the group is a radio group with a label, each card is one radio, arrow keys move between cards.
- Console: a HeroUI `RadioGroup` with card-style radios; the preview is an `aria-hidden` element inside the
  card. Mobile: the same pattern with HeroUI Native `RadioGroup`, cards stacked in one column.
- The picker rule above still applies to picking a value from a list; this rule is only for choices the
  person can see.

### Editors with a live result (brand editor)

A settings page whose controls change something the person needs to see (Settings → Branding) is
two panes: grouped controls on the left, a sticky preview on the right under the header, with its
own scroll when taller than the window. The preview is drawn from the unsaved draft, so a change
shows at once and nothing needs a scroll up. Tabs in the preview switch the surface (console,
parent app, coach app, email). Below 1180 px the preview becomes a collapsible section above the
controls. Use `SettingsPage wide` for such a page; ordinary settings pages keep the normal width.

### Guided journeys: four step states

A guided journey (onboarding) shows each step as one of four states, decided by `stepState` in
`@academorix/domain`, never from "is it before the current step": **done** (a tick), **to finish**
(a hollow ring and the words "to finish", visible and not only for screen readers: the step was put
off, or finished with nothing done), **current** (`aria-current="step"`), and **upcoming**. Colour is
never the only signal. "Skip for now" and "I'll do it later" both record a skip; nothing that was not
done is recorded as complete. The progress bar, the resume card ("3 done, 2 to finish") and the
finish pages read the same function. The named steps are `StepProgress` (HeroUI Pro `Stepper`,
`components/platform/step-progress`), fed each step's state; its "to finish" step shows a ring glyph and
the words under the name. The journey frame wears the theme runtime's colours (Academorix's
until the academy has saved its branding). Quiet-hours style times use the HeroUI `TimeField`
(the installed HeroUI Pro has none), never a browser `<input type="time">`.

### Assistant answers (blocks, questions, approvals)

The assistant panel (console `components/dashboard/assistant`, mobile `components/ai/chat`) shows what
the server sends and never anything the model wrote as markup. One local wrapper per piece; a screen
outside the assistant never renders these.

- **Text** — `AnswerText`: plain paragraphs, bullet and numbered lists and bold only, built as React
  elements (no HTML, no links or images from the model). It moves onto HeroUI Pro `Markdown` once its
  peers (`react-markdown`, `remark-gfm`, `remark-breaks`, `streamdown`) are approved for the bundle.
- **Steps** — `StepProgress`: HeroUI Pro `ChainOfThought`, trigger "Working…" (shimmer) then "Worked for
  Ns"; one step per model step with the tools' localised names (`assistant.tool.<name>`), never arguments.
- **Blocks** — `AnswerBlocks` maps the fixed catalogue: `kpi` → `KpiStrip` + `MetricKpi` (money through
  the i18n money formatter, minor units; a change as a trend chip with an arrow and a sign, neutral
  colour because the model does not know which way is good); `trend` → the analytics `TrendChart`
  (line / area) or `BarsChart`, time left → right in every language; `record_list` → HeroUI Pro
  `ItemCard`s, each a link through `recordHref` (an unknown kind shows without a link); `timeline` →
  `ActivityTimeline`; `action` → a button that opens the app's own screen (pay an invoice opens the
  invoice; a Coach Studio proposal opens the board with the instruction filled into the Studio AI
  box, with a muted line saying the assistant suggested it, and is never sent until the coach
  presses Send; nothing is written from the panel); `source` → HeroUI Pro `ChatSource` chips naming the
  tools used. Numbers only ever come from the block, never from the answer text.
- **Question** — `AskCard`: one question, `RadioGroup` (single), `CheckboxGroup` (multiple), two
  labelled buttons (yes / no), or a `TextField` with the free-text guard line (text). Send and Skip;
  keyboard first; the server's refusal shows under the field and the card stays open.
- **Approval** — `ApprovalCard`: the server-built title, lines and amount (money formatter), the
  expiry, Approve (primary) and Cancel. Only the person's press approves; nothing else in the panel
  can. An `ApiError` from the server shows as a toast and under the card.
- **Controls** — Stop on the prompt input while a turn runs; Copy, Regenerate and thumbs up / down
  (pressed state, `aria-pressed`) under an answer that has a draft; saved conversations behind a
  "Conversations" menu with "+ New chat", and a title menu (Rename inline, Delete with `ConfirmDialog`).
- **Web search** (`WebToggle`, only while `GET /assistant/availability` says `features.webSearch`) —
  console: a HeroUI `ToggleButton` ("Search the web", globe icon that becomes a tick when pressed,
  `aria-pressed`) at the start of the prompt input's toolbar, with a line under the input saying only
  the question goes to the web and nothing is saved; mobile: a `Button` with `accessibilityRole`
  "switch" above the composer, same icon swap and line. A web question's bubble carries an "Asked on
  the web" marker; its `source` items of kind `web` render as links (console `ChatSource`
  `sourceType="url"`, own globe icon, no favicon fetch, new tab with `rel="noopener noreferrer"`;
  mobile a pressable `Chip` opening the browser). A web answer is never sent back as history.
- **Mobile** (`apps/mobile/components/ai/chat`, the same catalogue on heroui-native / Native Pro; one
  file per piece): `AnswerText` (native Text from the shared parser in `@academorix/api`
  assistant-turns); `StepProgress` on `Accordion` (spinner + "Working…", then "Worked for Ns");
  `AnswerBlocks` — `kpi` → `Card` + `DataNum` with a neutral Pro `TrendChip` (arrow + printed sign),
  `trend` → Pro `LineChart` / `AreaChart` / `BarChart` (no axes, a spoken summary, left → right),
  `record_list` → pressable rows opening the app's own screen (`blocks-model.ts` `blockRoute`),
  `timeline` → Pro `Timeline`, `action` → a `Button` that opens the screen, `source` → `Chip`s;
  `AskCard` → `RadioGroup` / `ControlField` + `Checkbox` / two labelled buttons / `TextField` with the
  guard line; `ApprovalCard` with an impact haptic on Approve. The sheet scrolls (snap 92%), Send
  turns into Stop while a turn runs, and saved conversations open from a header button (a list with
  "+ New chat"; the open conversation's title has Rename inline and Delete behind a native
  destructive confirm). Only with `ai.agent` on; off, the sheet is unchanged.

### AI-driven changes and guides (ADR 0037, plan ai-full-scope §§6, 15)

Academorix AI may move around the app for the person only through the catalogued UI actions in
`@academorix/domain` `ui-actions.ts`, and show the way only through guide anchors. Behind
`ai.uiTools` and `ai.guides` (each off everywhere by default).

- **Registry, not URLs** — route ids, drawer kinds (record types + named sheets) and list ids live in
  `ui-routes.ts`; the console maps them in `components/platform/ui-tools/registry.ts` (records through
  `recordHref`), mobile in `lib/ui-tools/registry.ts` (persona tabs, record screens). A new screen that
  wants AI help registers its route id there first; `ui-actions.test.ts` fails when an app misses one.
- **Tiers** — automatic (navigate, open / close a drawer, open a record, set a list filter or search,
  spotlight, open a create form unsubmitted) runs and is listed in the reply ("Opened Invoices");
  undo (light / dark / system, density, sidebar) runs and the reply carries **Undo**, which puts the
  previous value back; ask first (language, academy, scope, signing in on another device) runs only
  after the person's yes to a server-built question in the same turn, and opens the picker so the
  person chooses. The never tier (submit, pay, delete, send, permissions, settings that affect others)
  is not in the catalogue: spotlight shows **Press here** on the control and the person presses it.
- **The runner checks too** — each app looks the tier up again (`checkUiFrame`) and refuses a
  mismatch, an action the screen didn't register (`useRegisterUiActions`; a list's table registers
  filter / search while it owns the address bar) or bad arguments; the answer is a status word
  (done / undone / declined / unavailable), never page content.
- **Guide anchors** — key controls carry `guideId="area.control"` through the shared wrappers: the
  page header's primary action, `ResourceDrawer` header, tabs, `ResourceTable` (`rowGuideId`,
  `filtersGuideId`), form `Field`, `CoachMark`, or `<GuideAnchor>` (console, `data-guide-id`) /
  `<GuideTarget>` (mobile, `nativeID` + `testID`). Sidebar entries for registered routes are
  `nav.<route id>`. Define each anchor in `guide-anchors.ts` (route, label key, drawer / tab,
  permission, write) and run `pnpm guides:gen`; the console lint fails on drift or an undefined anchor.
  Playwright and Maestro use the same names.
- **One guide player** — `walkthroughs/guide-player.tsx` (console) and `components/guides/guide-player.tsx`
  (mobile) for the welcome tour, coach marks (its bubble, inline), the story dialog's dots and arrow
  keys, AI guides and saved guides: spotlight ring (brand accent, solid outline, never colour alone),
  bubble with title, line, dots and "Step n of N", Back / Next / Later, route changes through the
  router, waiting for an anchor (a centred bubble when it never shows), press steps that go on only
  when the person presses the control themself. The bubble is a non-modal dialog; Escape is Later.

#### Accessibility of AI content (plan §10 item 10)

- Every AI-driven change is announced: a polite live region on the web (`UiToolsProvider`), and
  `AccessibilityInfo.announceForAccessibility` on mobile; refusals are announced too.
- Focus moves predictably: to the new page's heading after a page change; an opened drawer takes
  focus itself; spotlight never moves focus and announces the control's name; a guide step is
  announced with its title and place ("Step 2 of 4").
- AI-made content carries the AI mark (`AiMark`, brand lime, slanted bars) and words ("Academorix AI
  opened …"), never colour alone; Undo has an accessible name naming what it undoes.
- Reduced motion: no smooth scrolling, no pulse on the ring, no fade on the mobile bubble.
- RTL: arrow keys follow reading order, the bubble aligns to the control's start edge, rows mirror.
- Guides and UI actions never read the page's markup, text or screenshots: names and route ids only.

### Coach Studio v2 (`studio.layout.v2`)

The board editor's v2 frame (plan §13; the old `CoachStudioShell` stays while the flag is off).
Console `components/studio/v2`, mobile `components/studio`.

- **Header** — `StudioShellV2`: title, the mode tabs Board · Plan · Lineup · Replay (a `nav`, the
  current one `aria-current="page"`, the others links), presence avatars (people, then each
  "Academorix AI for <name>" as a lime-edged avatar with the AI mark and the words working / drafts
  waiting), Undo / Redo (icon buttons with names), Share, Export, More (Shortcuts, Presentation),
  Save. Presentation keeps the old full-screen frame.
- **Tool rail** — `ToolRail` on the start edge, tools grouped by kind (select, people and ball,
  equipment from `sport(key).studio.equipment`, arrows and lines, areas, notes and measure), each an
  icon button with its name and shortcut. Things that sit at a point drag onto the board (HTML drag
  and drop); the keyboard alternative is Enter / Space on the tool, which places it at the board's
  focus (the selection, else the last pointer, else mid-field) and announces it. The AI tool is a
  compact `AiAction` at the bottom (mark only, its words in the name). `tool-rail-model.ts` holds the
  inventory test: every tool of the old layout must stay reachable.
- **Context bar** — the pitch type from the sport's Studio surfaces with its size in metres, up to
  five formation chips and More shapes (the full picker in the Inspector), the AI status chip.
- **Board** — the realistic pitch (`pitch/realistic-surface.tsx`, from the domain's `pitchGeometry`):
  to-scale regulation lines, goals with nets, mowing stripes, grain, floodlight shading. Its colours
  are content (`pitch/realistic-paint.ts`, fixed hexes, the same in light and dark) so PNG / PDF /
  video exports match the screen. A single selection shows a live metres readout; zoom / Fit and a
  legend (each swatch with words) sit on the board.
- **Session strip** — under the board: the AI session draft's blocks as steps (focus or hover
  previews a drill's board draft), then the board's own Timeline (steps, play through).
- **Side panel** — HeroUI `Tabs`: Inspector · Roster · AI · Comments (stacks under the board below
  `lg`). Set (swimming, athletics) and sequence (karate, gymnastics) boards use the same frame
  without the rail and context bar.
- **AI tab** — `StudioAiPanel`: the prompt input, Draft a session (`AiAction`, only with
  `ai.studio.sessionDraft`), `AiThinking` while it works then "Worked for Ns" with a step list (counts,
  never names), one card per draft with Keep / Preview / Discard, Keep all and Stop, and
  `AiDraftLabel` with the credits so far. A draft someone else changed underneath shows "Changed by
  <name>, check again" (icon + words, warning tone) and its Keep is disabled. Keep commits one batch
  with source `ai` (`keepAiDraft`).
- **AI on the board** (`ai.studio.liveParticipant`) — the AI's cursor is a lime pointer with the
  AI mark's slanted bars and the label "Academorix AI for <name>"; elements it drafts on get a dashed
  lime ring. Never generic AI purple or sparkles. The phone draws the same pointer and label over
  its own field and keeps its own toolbar; its AI drafts card has Keep / Preview / Discard / Stop and
  the same conflict mark.

## 5a. Inline help (the info icon)

An info icon that explains a field or a section is rendered only by `InlineHelp` / `LabelWithHelp`
(`apps/console/src/components/platform/inline-help.tsx`). It is a 16px muted icon button placed
immediately after the label text, on the same line (after it in RTL reading order too), named
"About <label>". It opens a Popover card (keyboard and touch friendly, Escape closes, focus returns)
with a lime accent bar and the heading font: a small tinted tile with the `ui-info` brand pictogram
beside the title (decorative), the title (the label), then the optional **what it is**
(one or two sentences), **what it changes**, **example / recommended**, and **Learn more**. Never put
the icon on a line of its own or below the field; for a label another control renders, wrap the field
in `LabelAdornment`. Section titles use the same primitive beside the title. Text comes from the
existing description (what it is) and hint (what it changes); do not invent facts. A bare Tooltip
with an info icon is not allowed. Enforced by `apps/console/scripts/check-info-icons.mjs`.

**Why is this locked?** A lock on a row or value that the person cannot change (an always-on
notification, a setting the academy enforces) is `LockedReason` from the same file, never a bare lock
glyph. It is the same 16px muted icon button and the same Popover card, with a lock icon, named "Why
<label> is locked"; the card's title says the state ("Always on") and its body gives the reason the
server sends (fall back to the catalogue's general reason). Put it right after the label, like
`InlineHelp`. A lock inside a pressable row (a notification in the bell, a clickable table row) stays a
labelled glyph, because a button cannot sit inside another button; the row's own detail explains it.

## 5b. Logo handover

`LogoHandover` (`apps/console/src/components/platform/logo-handover.tsx`, mounted once in the console
shell) plays when a person first enters an academy's workspace: the Academorix mark appears centred,
then settles into the small "by Academorix" lockup while the academy crest takes the lead with the
academy name beneath it, then the overlay fades out (about 1.6 s, transform and opacity only). It plays
once per academy per device (`localStorage`, key includes the tenant id; without storage, once per page
load) and never for an academy on the Academorix baseline with no logo. It is decorative (`aria-hidden`),
takes no focus, is skipped by a click, tap or Escape, removes itself, and the console underneath is
already loading, so it never blocks. Under reduced motion there is no scale or movement: a plain
0.8 s opacity fade of the final lockup. The lockup is drawn in the fixed Academorix colours (as
`PoweredBy`). Web console only; the decision logic is `src/lib/logo-handover.ts`.

## 5c. Celebration (confetti, once)

The end of a guided journey ("Your academy is ready", "You're all set") celebrates once: a single
confetti burst of brand-palette pieces (theme tokens `accent`, `success`, `warning`, `foreground`
only, never hex), thrown from the top centre, falling and fading within about 1.8 s (transform and
opacity only), drawn as a decorative `aria-hidden` layer that takes no pointer events and no focus,
and removes itself. It plays only when the run completed in this session (the person pressed the last
step's Continue or Skip), never when the finish page is opened again, and never twice for one run.
Under reduced motion nothing moves: the pennant sits still and a static tick shows beside the title. The
page leads with the academy's logo and name in the academy's colour and the small "by Academorix"
lockup (as 5b, drawn in the pinned Academorix colours); "What's ready" lists done steps with a tick and
steps "to finish" with a hollow ring, the words and a "Finish now" button that reopens the step inside
the journey; next steps are cards with one primary. Component: `Celebration` with `burst`
(`apps/console/src/components/onboarding/celebration.tsx`); the decision is `shouldBurst`.

## 5d. Full-screen editors with a live preview (the Website editor)

The academy Website editor (`/website`, behind `sites.builder`; `apps/console/src/components/website/`,
plan `docs/plans/sites-builder-2026-11-12.md` §3) is the pattern for any editor whose result is a
whole surface (a site, later an email or a form). It reuses the primitives above; these are the
parts it adds, and the next editor of the kind reuses them rather than drawing its own.

- **Editor frame.** Full screen over the console shell (no sidebar, no shell header), one top bar
  and three columns: a 300 px start panel, the preview in the centre, a 340 px end panel with the
  settings of what is selected. Top bar, in order: Back (to where the person came from), the
  academy name, a status chip (`LifecycleChip`: "Draft · N unpublished changes", "Published",
  "Not published yet") with the autosave state beside it in words ("Saving…", "Saved", "Couldn't
  save"), the preview switcher, the device switcher, the content language, the presence avatars,
  Undo, Redo, Settings, and the one primary action, Publish. Below 1024 px the end panel becomes a
  drawer opened by selecting; at phone width the editor is a read-only preview plus Publish, with a
  `Notice` saying editing needs a larger screen. Undo / Redo are ⌘Z / ⇧⌘Z, never browser history.
- **Autosave, not Save.** Changes save themselves after 800 ms of quiet against an optimistic
  version; the status words say where it is. A version conflict reloads the latest copy and says
  so in a `Notice` ("Someone else changed the website; you're now seeing their version"); nothing
  is merged silently. A limit the server enforces (the 256 KB draft) is shown before the save,
  as a `Notice`, with what to do.
- **Section list with drag handles.** A list (`<ul>`) of rows: a drag handle button (`Bars`
  icon, named "Move <section>"), the section's kind word and its first heading in the editing
  language, a "Live data" `StatusChip` for sections filled from the academy's records, a "Hidden"
  chip (icon and word) for hidden ones, the presence marker slot, and a `•••` menu with Move up,
  Move down, Duplicate, Hide / Show and Remove (danger, last). The same list is the
  `ContextMenu` (right-click / long-press). Reordering uses `@dnd-kit/sortable` with the
  `PointerSensor` and the `KeyboardSensor` (space to lift, arrows to move, space to drop, Escape to
  cancel) and translated live-region announcements; Move up / down are always there for anyone
  who does not drag. Selecting a row selects the section in the preview and opens its settings.
  The header and footer are fixed rows above and below the list (no handle).
- **Section library.** "+ Add section" opens a dialog of cards, one per section kind that exists
  (never "coming soon"): a brand pictogram, the kind's name and one line of what it shows, grouped
  "Text and images" and "From your academy". Choosing one inserts it after the selection (or at
  the end) and selects it.
- **Device-width preview.** The preview is the real page in an `iframe` drawn at the device width
  (Desktop fills the column, Tablet 820 px, Phone 390 px), centred on a `bg-surface-secondary`
  ground with a 1 px `border-separator` frame, scaled down (never cropped) when the column is
  narrower. It has a title naming the page and device for screen readers. The iframe's origin is
  checked on every message, both ways, against the one expected origin; messages carry ids only.
- **Preview switcher.** A `ViewSegment` over the preview: Website, Mobile app, Email, Invoice. The
  last three are samples of the brand, labelled "Sample"; the device switcher shows only for
  Website.
- **Presence markers.** Who else has the editor open shows as `PresenceAvatars` in the top bar. A
  section someone is editing carries a small avatar and "Editing" (never colour alone) on its row;
  no cursors, no other person's selection drawn in the preview. While a Presence Event can't say
  which section (it carries identity and state only), the top bar says who is editing in words
  ("Sara is editing", with a pencil icon) beside the avatars instead.
- **Shared live draft (editing together).** Where an editor binds to a shared document instead of
  autosave (the Website editor with `sites.coedit`, plan sites-builder §18), the frame stays the
  same and these change:
  - The status words say where **this member's** work stands: "Connecting…", "Saving…" (their edits
    are not in the stored draft yet), "Saved", "Reconnecting…", "Not connected". There is no
    conflict reload: edits merge.
  - Each section row's marker slot shows a 20 px initials avatar per other member on that section
    and the word "Editing", with a screen-reader sentence ("Sara is editing this section"). Only a
    section id travels; no carets or cursors anywhere, nothing drawn in the preview.
  - Undo / Redo undo only this member's own steps.
  - While the connection is down, editing pauses behind a warning `Notice` ("Reconnecting…, editing
    is paused") and the editor rejoins with the latest copy. When the server ends the session (the
    permission or the flag is gone), a warning `Notice` says so with a Reload action.
  - A refused save of the shared draft shows its reason in the same `Notice` as a refused autosave,
    without "Try again" (the next edit retries).
- **"Shown on the website".** A screen that owns a record a published surface names (a team, a
  trial session, a branch) shows a `StatusChip` (`Globe`, accent tone, "Shown on the website")
  beside the record's name, so staff know a change there changes the public page. It renders
  nothing at all while the editor's flag is off.
- **Publish.** A `ConfirmDialog` (default tone) that lists what changes in words: pages and
  sections added, changed and removed, then site settings; brand changes listed apart under
  "Applies to the app, emails and invoices" and only for someone who may change the brand. The
  answer reports the site and the brand separately; a half result says which half went through.

## 5e. Console and Ops: the revamp rules (owner decisions, 2026-11-13)

For `apps/console` and `apps/operator`. Canvas: <https://claude.ai/artifact/AnrfxMbgEabEWW8Hu4YKfN>. Build
order: `docs/plans/console-revamp-2026-11-13.md`; the radius and field mechanism:
`docs/plans/radius-and-field-unification.md`. Each rule applies from the PR that builds it. Until then the
text above stands; where a rule below replaces one above, the last table of this section says which.

**Radius roles.** Four values, by role, set once in `packages/figentra/theming` (`css/roles.css`,
generated). No screen and no component sets its own.

| Role | Size | What takes it |
| --- | --- | --- |
| Mark | 2 px | speed bars, programme dots, row stripes, checkboxes, skeleton lines, progress tracks |
| Control | 4 px | buttons, every field, selects, programme tags, menu and list rows, tabs in a segment, tooltips, key caps |
| Surface | 6 px | cards, sheets, tables, menus, popovers, dialogs, drawers, alerts, toasts, illustration panels |
| Pill | full | status chips, filter chips, switches, counts, radios. Nothing else |

- A HeroUI or HeroUI Pro part gets its corner from the theme's component layer, never from a class.
- A screen may write only `rounded-control`, `rounded-surface` or `rounded-full` (and their side forms).
  `rounded-none` and `rounded-inherit` pick no value and stay allowed. Any other corner class is counted by
  the console's ratchet test, and the count may only go down.
- Tags say what kind (programme, sport, role) and are 4 px. Chips say what state and are pills. They never
  swap shapes.
- Avatars keep their own shape. A part nested in a padded parent takes the parent's radius less the padding.
- An academy does not choose corners in the console or Ops.

**One field look.** Every field of every kind has a 1 px edge in `--field-border`, the field fill, 4 px
corners and a 2 px focus ring in the focus colour, in both themes and inside an academy's own look. The
values live in the theme, not in an app stylesheet. A mistake turns the edge to the danger colour with the
message under the field. No raw `<input>`, `<textarea>` or look-alike `<button>` in a screen: use the HeroUI
part or the shared wrapper.

**Spacing scale.** Gaps come from this scale only: 4, 6, 8, 12, 16, 20, 24, 32, 40, 48 px (Tailwind steps
`1`, `1.5`, `2`, `3`, `4`, `5`, `6`, `8`, `10`, `12`). Where density owns a size, the density token wins.

| Between | Gap |
| --- | --- |
| Label and field; field and its hint | 6 |
| Field and the next field | 16 |
| Section and section | 24 |
| Title and its sentence | 8 |
| Sentence and the first field; last field and the main button | 24 |
| Main button and secondary buttons | 12 |
| Buttons in a row | 8 |
| Page edge and content | 24 |
| Page head and content | 16 |
| Card padding | 16 or 20 |
| Card and card | 12 or 16 |
| Two stacked items in a menu, dropdown, select, listbox, command palette or sidebar (and its sub-items) | 4 |
| Edge of such a panel and its first or last item | 6 |

**Stacked items never touch.** In any vertical list of pressable items (dropdown and context menus, the
language and branch switchers, select and combobox options, command palette results, the rail and its
sub-menus, settings navigation, vertical tabs) each item keeps a 4 px gap to the next and the panel keeps
6 px of padding round its items, so two highlighted states (the selected item and the one under the pointer
or keyboard focus) always read as two separate shapes with their own rounded corners. The rule holds at
every density, on phone and desktop, in light and dark and right to left; native menus that the platform
draws (iOS and Android action sheets, context menus) are left as the platform draws them. Selected and
hovered never look the same: the selected item carries its mark (a check or the accent tint) and the
hovered one only the lighter surface. Put the gap on the list (`gap-1`, `p-1.5`), never as a margin on the
items.

- A button label never wraps and never truncates. Give the button its width or stack the buttons.
- At the comfortable density a control is at least 32 px tall (small 28), a table row 44, a list row 40.
  Compact and dense follow `DENSITY_TOKENS`.

**Where a menu opens.** One placement per kind, everywhere (web, console, sites, Ops, desktop).

| Kind | Opens | Lines up with | Width |
| --- | --- | --- | --- |
| Small menu from a button (language, account on web, branch switcher, row actions, "More") | below the button, 8 px gap; above it only when there is no room below | the button's start edge; a button in the end half of the bar lines up with its end edge, so the menu never runs off the screen | fits its items, at least the button's width |
| Select, combobox, date picker | below the field, 4 px gap; flips above near the bottom of the screen | the field's start edge | the field's width or wider, never narrower |
| Mega menu (the website header's Product, Solutions, Sports, Resources, Company) | a full-width panel docked to the bottom edge of the header, no gap, over the page; the trigger shows its open state | its content sits on the page grid (the header's container), not under the trigger | the container width; the page behind dims slightly |
| Sub-menu of a menu item | to the side of the item (end side; start side in Arabic), its first item level with the parent | the parent item's top | fits its items |
| Rail and settings navigation | expands in place, indented, inside the rail; the collapsed rail opens a flyout beside the item | the item's top | fits its items |
| Context menu (right click, long press on desktop) | at the pointer, kept inside the window | the pointer | fits its items |
| Tooltip and info popover | above the element, 6 px gap; below when there is no room | centred on the element | at most 320 px |

- A menu never covers the button that opened it and never opens "on the line" of the header: it floats
  below (small menus) or docks to the header's bottom edge (mega menus).
- Phone width: no floating menus. Small menus, selects and the account menu become bottom sheets; the
  website's mega menus become the full-screen phone menu with sections.
- Open on click or tap (keyboard: Enter, Space, arrow down). A mega menu may also open on hover after a
  short delay on a pointer device, and stays open while the pointer travels to it. Escape and a click
  outside close it, and focus returns to the button.

**Every interactive element has every state (owner, 14 Nov).** Anything a person can press, pick, type
into or drag shows that it can be used, that it is being used and what it is now. No exceptions for custom
parts, footers, marketing pages, widgets or boards.

- **Built from the kit, never from a div.** Web: a HeroUI or HeroUI Pro component (Button, Link, Tabs,
  ToggleButtonGroup, RadioGroup, ListBox, Menu, Switch, Checkbox, Card with `isPressable` ...). When no
  component fits, the shared pressable primitive built on React Aria (`usePress`, `useHover`,
  `useFocusRing`), which sets `data-hovered`, `data-pressed`, `data-focus-visible`, `data-selected`,
  `data-disabled`; styles key off those attributes. Mobile: HeroUI Native or the app's `Pressable` wrapper
  with its pressed style and haptic. A clickable `div`, `span` or `li`, or an `onClick` on a non-control,
  is a BLOCK.
- **The states and what they look like** (tokens only, both themes, inside an academy's look):

| State | When | Looks like |
| --- | --- | --- |
| Rest | always | the component's own look |
| Hover | pointer over it, on devices that hover only (`@media (hover: hover)`) | one step lighter or darker surface (`--surface-secondary` on a plain surface, the button's hover token on a filled one); text links go from muted to the foreground colour and may show an underline offset 3 px; the pointer cursor (`--cursor-interactive`) |
| Pressed | pointer down, finger down, Enter or Space held | one step further than hover; buttons and pressable cards scale to 0.98 (none under reduced motion); phones add the press haptic where ui.md says so |
| Focus visible | keyboard focus | the 2 px focus ring in the focus colour with a 2 px offset, never removed, never the only change on hover |
| Selected / current | the chosen tab, segment, radio card, menu item, page in the navigation | the accent tint and its mark (check, bar, filled dot) and the strong text weight; never the same as hover |
| Disabled | cannot be used now | 50 % opacity, `--cursor-disabled`, no hover or press, and a reason nearby when the reason is not obvious |
| Loading | after press while waiting | the component's spinner in place of its icon or label, the size unchanged, presses ignored |
| Invalid | a field or choice with a mistake | the danger edge and the message under it |
| Dragging | a row, card or board item being moved | lifted (elevation step), the drop place outlined |

- **Groups get the same treatment as single controls:** tabs, segmented controls and "radio tabs" (for
  example Light / Dark / System) show hover on each unselected option and pressed on the one being pressed;
  the selected option keeps its tint while hovered.
- **Transitions** 120 to 160 ms on colour, background and shadow only; no transition on layout; reduced
  motion removes the scale.
- **Text links in footers, menus and lists** are pressable too: hover and focus as above, current page
  marked. A link that leaves the site carries the new-tab mark.
- **Boards show the states:** every canvas stylesheet defines hover, pressed, focus-visible, selected and
  disabled for every interactive class, so a board reacts when the owner points at it, and the Foundations
  page has a states board that shows every component in every state.
- **Checked automatically where it can be:** the lint that already checks cursors and pressables also
  refuses a clickable non-control and a pressable without hover and focus styles.

**Overlays: every drawer, dialog and sheet dims the page (owner, 14 Nov).** One behaviour on every surface
(console, Ops, Oversight / Command Centre, website, academy sites, desktop, mobile):

| Overlay | Behind it | Closes with | Notes |
| --- | --- | --- | --- |
| Route drawer (create, edit, a record: 560 / 760 / 1040 / full) | the scrim: the page dims (the backdrop glass of the "three places", `color-mix` of the page colour at 55 % plus a 6 px blur; solid under reduced transparency) and goes inert | Escape, the close button, a click on the scrim (a dirty form asks first, inside the drawer) | focus moves into the drawer and returns to what opened it; the address changes |
| Stacked drawer | one scrim only; the drawer underneath steps back (slightly narrower and dimmed) | as above, one level at a time | never more than two visible levels |
| Dialog, confirm, focus modal, search | the scrim | Escape, Cancel, the scrim (not for a destructive confirm in progress) | centred; focus trapped |
| Phone sheet (bottom sheet, form sheet) | the platform's dim | swipe down, the close button | native presentation on mobile |
| Side panels that work WITH the page (the Assistant, the live preview beside a drawer, the rail's flyout) | no scrim; they push the content or sit beside it | their own close | not modal; the page stays usable |

A drawer that opens over the page without the scrim is a review BLOCK: the person must always see that
the page behind is not where they are working.

**Frames: how a screen is presented (owner, 14 Nov).** Wherever we SHOW our product (the website, academy
sites, app store pages, decks, the 360, emails, demos and showcase boards), one set of frames, chosen by what
is shown. A design board of a screen has no frame: the board is the screen.

| What is shown | Frame | Rules |
| --- | --- | --- |
| A console, Ops, Oversight or academy-site page (desktop web) | **Browser frame** | rounded 12 px; a 36 px toolbar with three neutral grey dots and an address pill (lock + the real host: `app.academorix.com`, `<slug>.academorix.com`, `<slug>.sites.academorix.com`); chrome follows the screenshot's theme (dark page, dark chrome); elevation step 3; the page inside is a real screen at 1440 wide, scaled, never cropped mid-element |
| The desktop app (Mac, Windows) | **Desktop window frame** | macOS window chrome with the real title; Windows only when the text is about Windows |
| The Academorix app on a phone | **Phone frame: iPhone** (default) | one frame everywhere: current iPhone proportions, Dynamic Island, neutral titanium edge, status bar 9:41 with full signal, Wi-Fi and battery; the screen inside is a real 390 x 844 screen, scaled |
| Something only Android has (a Play Store page, an Android widget or notification), or "iPhone and Android" side by side | **Phone frame: Android** | a generic modern Android phone (punch-hole camera, thin even bezel), never a maker's logo or a named model (no Samsung, Pixel or other marks); same status bar values |
| The front-desk station or a check-in kiosk | **Tablet frame** (iPad, landscape) | same rules as the phone |
| A lock-screen notification, a widget, a Wallet pass | inside the **phone frame** | the real platform look |
| An email | **Email frame** | a quiet card with the sender, subject and preheader above the message; no fake mail-app chrome |
| An academy-site widget | **Browser frame** around a plausible host page | the widget at its real size in the host page |
| A component or a fragment (a card, a chart, a KPI, a menu, a table slice, the player card) | **No device frame: the stage** | a surface panel (radius 16, padding 24, the page's own theme, optional faint dot grid), never a dark box pretending to be a screen; the component at real size or 2x |
| Logic, flows, data, architecture | **No frame** | a diagram in the diagram style |

- One of each: never two different phone or browser frames on one site; build them once as shared
  components (web: `BrowserFrame`, `PhoneFrame` with `platform="ios" | "android"`, `TabletFrame`,
  `WindowFrame`, `EmailFrame`, `Stage`) and reuse them.
- Real content only: the screen inside a frame is the real product screen with the fictional cast, never
  grey bars standing in for names. Captions sit under the frame with the speed-bar mark.
- Right to left: the content mirrors; the device hardware does not.
- Motion inside a frame (auto-scrolling screen, a tap sequence) is allowed, stops on hover or focus, and
  is still under reduced motion.
- Sizes: a phone frame shows at 260 to 360 px wide on desktop pages; a browser frame fills its column; on
  phones the browser frame drops its toolbar to a thin bar and the phone frame keeps its proportions.

**Where a notice may appear.** One notice per level. If two compete, the more severe stays and the other
goes to Activity. All of them are `Notice`.

| Level | Place | For |
| --- | --- | --- |
| App strip | above the top bar, full width | the whole app only: offline, a support session, a non-production environment, sample data, a billing lock. Stays while true |
| Page notice | under the page head, above the content | something true of this page, now, with one action |
| Section notice | first thing in a card or section body | something true of that section |
| Drawer, dialog, sheet | under the header, above the body | never above the header, in the footer or floating |
| Field | the hint or error line under the field | that field |
| Toast | bottom centre | the result of what the person just did; never something to read later |
| Activity | the Activity panel | anything that arrives while the person is elsewhere |

- Tips and news go in the page info card and "What's new", never on the page. Unfinished set-up is one
  "Setup" chip for owners and admins. A page that needs attention shows a count on its section, never a banner.
- One sentence, then one action. Dismissed means dismissed for that person on every device. A blocking
  notice cannot be dismissed.

**Tabs or segments.**

- Tabs (`PageTabs`) move between parts of a page or record, change the address and may carry counts.
- Segments (`ViewSegment`) choose one option for the same content: a layout, a range, a yes or no pair. Two
  to five short options, no counts.
- Never both at the same level of a page. Never tabs inside tabs.
- A visual choice on a settings page stays `ChoiceCards` (section 3). A segment may carry the same choice in a
  menu, such as the theme in the account menu.

**Action links and the new-tab mark.**

- A standalone link is an action link: quiet, with an icon, and an arrow when it navigates. It is never
  underlined text. Underlines are for a link inside a sentence.
- Three or more action cards in a row put the icon above the words.
- Anything that opens a new browser tab, another app, a provider's site, an email client or a download ends
  with the new-tab mark, and its accessible name ends "(opens in a new tab)". Navigation inside the console
  never carries the mark.

**Danger actions.** A destructive or far-reaching action (remove, archive, disconnect, end session, sign out
everywhere) is an outlined danger button at rest, set apart and last in its group. The solid danger button
appears only as the confirm button inside the confirmation. How to confirm follows "Confirming (one rule)" in
section 5. Never two accent buttons side by side: one accent button per view.

**Avatar group.** One or two people: avatar and name. Three or more in one place: HeroUI `AvatarGroup`, the
rest as a count ("+4"), with every name in the accessible label.

**Flags.** A country or region name is preceded by its flag, from `country-flag-icons`, decorative
(`aria-hidden`). A language is never shown with a flag (section 4, "Navigation").

**Glass, in three places only.** The brand kit says no glass. This is the one exception:

1. the sticky top bar;
2. the floating bulk action bar;
3. the backdrop behind search and every overlay (dialogs, drawers, focus modals; see "Overlays").

Nothing else is translucent or blurred: no card, no drawer, no page header, no menu. The effect is set once
in the shared shell parts. Under reduced transparency, more contrast, or no `backdrop-filter` support, all
three are solid. Text over data must stay readable at AA.

**The record timeline.** Every record page, in the console and in Ops, has the same timeline
(`ActivityTimeline`): a comment box for staff at the top with the line "Only staff can see comments", then
events by day, newest first. Each event says who, what and when, and offers a way to open the thing. System
events are quiet. Comments carry the avatar. The special-category rules of the PII table still decide what an
event may say.

**The Assistant's fixed places.** One place per page type, and nowhere else.

| Page type | Place |
| --- | --- |
| Record | a brief card at the top of the overview: two or three lines and up to three suggested actions |
| List | "Ask about these N" in the bulk bar |
| Widget | "Explain this number" in the widget's menu |
| Message box | "Draft" beside the box |
| Any page | the docked panel, opened from the top bar or Search, with a "Looking at" chip naming the page |

Always the Academorix AI mark (the lime ball with three speed bars), never a sparkle and never purple.
Anything it would send or change is a draft the person confirms. The docked panel shares one slot with
Activity and Help, so one is open at a time. The first time a person opens it, they choose what it may do.

**Settings, split in two.** "Your settings" is for everyone: profile, sign-in and security, appearance,
notifications, apps. "Academy settings" appears only for owners and admins. Both are one window over the
page, never a section on the rail, with a switch at the top of the list. Your settings save as you go, with
Undo in the toast. Academy settings wait for Save, because they change things for other people.

**Accent and sport.** The accent colour follows the academy's brand, or Academorix lime when the academy has
set none. It never follows the sport. A sport shows only through the programme colours, and only on tags,
stripes, dots, calendar blocks and chart series: never on a button, a link, a focus ring or the current page.

**Navigation style.** The rail has three styles with the same sections and pages: Grouped (the default: three
labels, Today, People and teams, Business, with pages on a hairline guide), Two-level and Workspace. The choice
is the personal setting "Navigation" in Your settings, Appearance (`ChoiceCards`), stored per person like theme
and row height. A page never depends on the style.

**Keyboard keys.** A key cap (`ShortcutKbd`) is shown in menus, tooltips, the search field and the
shortcuts sheet. It is never printed on a button face. Every accent button has a shortcut, shown in its
tooltip.

What these rules replace, and when:

| Text above | Replaced by | From |
| --- | --- | --- |
| Section 4, "Readable accent": fields carry a 1px edge set in `apps/console/src/styles.css` | the edge is set in the theme | PR R1-01 |
| Section 4, "Radius": `--radius` (4px, tight) and the token scale | the four roles; the theme no longer overrides the brand's 4 px | PR R1-01 |
| Section 4, "Account drawer": the account menu is a drawer | an account menu at the foot of the rail; preferences move into "Your settings" | PR R1-06 |
| Section 4, "Account drawer": the header keeps the bell | the bell becomes Activity (Needs you, Jobs, Updates) | PR R1-08 |
| Section 3: tips and shell banners as `Notice` strips on the page | the notice places above | PR R1-10 |
| Blurred sticky page headers, profile headers and drawer headers (`backdrop-blur` in 9 console files today) | glass only in the three places | PR R1-05 |

## 5f. Owner decisions on every surface (13 and 14 Nov 2026)

These hold everywhere unless a row names one surface. Where an older rule above says otherwise, this
section wins.

**Screens**
- **No annotations on product screens.** No notes, numbered pins, legends or "what changed" text drawn on
  a screen or a design board of a screen; explanations live in docs, comments or the PR.
- **Create and edit open as route drawers** (the address changes, Back closes it): widths 560, 760, 1040 or
  full; a long flow is steps inside the drawer; a stacked drawer creates a parent while creating a child; a
  focus modal hosts builders; anything with a visible result opens a live preview beside the drawer.
- **Stat tiles are the KPI components** (`MetricKpi`, `KpiStrip`, HeroUI Pro KPI); never a hand-made card.
- **One rich text editor** (markdown shortcuts, toolbar, mentions, slash commands, field tokens) wherever
  staff write more than a line; text messages and push stay plain text.
- **Keyboard keys** appear in menus, tooltips, search and the shortcuts sheet, never printed on buttons.
- **A standalone link** is a quiet action link or link card, never underlined body text.
- **Row swipe** exists on phones only; desktop rows use the row's actions menu.
- **Settings show the result, never a provider dropdown** ("Text messages: sent through Unifonic · Change").
- **Your settings and Academy settings are separate** (personal Assistant settings under You, the academy's
  under Academy).
- **Major changes ask for step-up confirmation** in the console and Ops (which changes: configurable in Ops).
- **Set-up mode** shows one strip on every page ("Set-up mode · nothing reaches families yet · Go live"),
  the app-strip level of the notice table; settings are never locked by mode.
- **Set-up guide** is a floating card opened from the rail footer (not a Home card); what a provider or the
  law requires goes to the Requirements page; help goes to the Support centre with cases.

**Console shell (`apps/console`, `apps/operator`)**
- **Rail head like Linear:** a small academy switcher with a compose (pencil) button beside it; search
  stays separate; history is not in the rail.
- **Marketing and Analytics are their own rail sections** (campaigns, audiences, automations, templates,
  consent, ads; overview, website and search incl. AI-search visibility, social, reputation, reports).
- **Apps catalogue = capabilities with providers:** an app is a capability priced once (Ads, Accounting,
  Text messages ...); providers connect inside it. Plans differ by capacity only; white label, own domain,
  own sender and the branded app are add-ons in it.
- **The station lock screen has the sign-in screens' identity:** two panels, the lit art panel (crest, large
  clock, tiles) and one task in the form column (staff list, then the chosen person with the PIN pad).
- **The academy's look loads before the first paint;** switching academies feels instant.

**People and pictures**
- **Staff show their approved official photo** with a small verified mark wherever staff appear; no
  photo yet: their drawn character and "Photo needed". **Families and athletes always keep drawn avatars.**
- **Marketing surfaces, demos and design boards use realistic photographs** of a fictional cast (adults and
  children); never a real child, a real academy as a customer, or a real sportswear brand.
- **The accent follows the academy's brand** (lime when none), never the sport; sport colours appear on
  tags, stripes, dots, calendar blocks and chart series only.

**AI**
- **AI leads, it does not wait:** the Assistant summarises, points at what matters and prepares the
  action (a draft ready, one press to approve); "I'm here if you need me" is not an AI surface.
- **The composer uses @ mentions** for what it is about, not a scope chip.
- **AI visuals are the brand:** the AI mark, glow and thinking state use brand lime and the slanted speed
  bars, never purple, rainbow gradients or sparkle icons. In navigation, AI is a branded item with its mark.

**Coaching and community**
- **The player card is a real flip card** (3D turn; a crossfade under reduced motion), console and phone.
- **Community feels like a real social network** (posts with photos and reactions, spaces, live moments)
  while staff can still run and moderate it.

**Public website header (`apps/web`)**
- Main navigation: Product · AI (branded) · Solutions (By role, By organisation, By sport) · Pricing ·
  Resources · Company. Right side, utilities only: language · Sign in · Book a demo (the primary button).
  The help chat is a floating launcher at the bottom end corner.

## 6. Copy

Plain, short, sentence case. Say what happens and what to do next. Sport words from `sport(key)` /
`terminology()`; level words ("Branch") from the scope tree, never hard-coded.

## 7. How it is enforced

- AGENTS.md rule 11 points every agent here.
- Builder agents (`.claude/agents/{console,mobile}-builder.md`) and workflow prompts list this file first.
- Console lint: `apps/console/scripts/check-platform.mjs` (ratchet, D17), `check-info-icons.mjs`
  (no standalone info icon outside the inline help primitive), `check-pickers.mjs` (no raw select,
  console and operator) and `check-cursors.mjs` (no click handler or hand cursor on a plain element;
  console, operator and web).
- Review: every UI PR goes through `platform-reviewer` against this file and the spec 051 checklist
  before merge; a new visual pattern not covered here is a BLOCK until this file is updated.
- New pattern needed? Change this file in the same PR (or first), so the next screen reuses it.
