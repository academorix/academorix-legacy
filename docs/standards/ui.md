# UI standard — one look across every surface

**Every agent and every person building UI reads this first.** It is the entry point; the documents it
links hold the detail. If two sources disagree, the order below wins (brand → this file → spec 051 →
component docs). A screen that invents its own style is a review BLOCK, even if it looks good.

## 1. Sources of truth (in order)

1. **Brand** — `packages/academorix/brand` (`README.md`, `LOGO.md`, `tokens.css`, `native.css`,
   `patterns.css`, `assets/logos`, `illustrations.ts`, `illustrations.css`, `pictograms.ts`, `sport-patterns`,
   `card-frames`). Generated from the brand kit; never hand-edit the token files.
2. **Academy theming** — `packages/figentra/theming` turns an academy's colour into the full token set
   (oklch scales, light + dark, AA contrast gate). Never compute colours in a screen.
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
| Mobile (`apps/mobile`) | `heroui-native` + `heroui-native-pro` | Uniwind, tokens from `global.css` / brand `native.css` | web components, hard-coded colours, custom pickers when Pro has one |
| Email + PDF | `@academorix/emails`, `packages/figentra/pdf` | `@academorix/theming/email` hex palette, brand fonts | live web fonts in email |

## 3. Choosing a component (stop at the first that fits)

1. A platform primitive already in the app (`components/platform`, `components/dashboard/{crud,drawer,layout,flows}`; mobile `components/`).
2. A HeroUI Pro component (date/colour pickers, dropzone, stepper, KPI, charts, empty state, sheet, command).
3. A HeroUI component.
4. A composition of the above.
5. Only then a new primitive — in `components/platform/`, used by ≥ 2 screens, named in the PR body.

Fixed choices: lists → `ResourceTable` (mobile: a list that grows with the academy — roster, register,
schedule, messages, notifications, orders — is a virtualised `ListScreen` from `components/ui/screen`,
not `Screen` + `.map()`); fixed small tables → `SummaryTable`; create/edit → `CreateFlow`
+ drawers (`sm md lg xl full`); toasts → `notify`; status → `LifecycleChip` / `EligibilityChip` /
`AttentionChip`; dashboards → `DashboardStudio` (widget registry + grid + customiser, per-widget data `settings` such as a period, layouts in the
`dashboard.layouts` setting), never a fixed per-role layout; empty/error → `EmptyState` / `ErrorState`; confirm → `ConfirmDialog`; wall-screen / TV view of a page → `FocusModeShell` (roster, registers, fixture day only); shortcuts →
`ShortcutKbd` from one shortcut table (`SHORTCUTS`, global ones bound once by `useShortcuts` in the shell; ⌘↵ on a page / drawer / dialog primary by `useShortcut`, innermost wins); right-click
/ long-press → `ContextMenu` with the same actions as the visible `•••` menu; colour input → HeroUI Pro colour picker; files → HeroUI Pro dropzone via
`useFileUpload`; settings rows → the settings registry row components (title, description, control,
inherited/override badge); visual choices (theme, density, layout, sidebar) → `ChoiceCards` with a
token-drawn preview (`components/platform/choice-cards`), never a bare segmented control.

## 4. Visual rules

- **Tokens only.** `bg-surface`, `text-muted`, `bg-accent`, `border-default` … No hex, rgb or arbitrary
  Tailwind colours outside token files and charts (`check-platform` enforces it in the console).
- **Brand identity.** Volt accent on Paper (light) / Night (dark), Graphite/Chalk text, Amber for signal.
  Academy accent replaces Volt inside an academy; **the Academorix logo never takes the academy colour**
  (rules in `LOGO.md`).
- **Type.** Barlow Condensed 800/900 for display and page titles, Barlow for UI and body, Changa/Tajawal
  for Arabic, Latin digits by default. Use the type tokens/classes; never set a font family in a screen.
- **Radius** `--radius` (4px, tight) and the token scale; **spacing** from the token scale; **elevation**
  from tokens. Density (`comfortable · compact · dense`) comes from the preference, never per page.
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
- **Icons.** `@gravity-ui/icons` on web/console, `lucide-react-native` on mobile, plus brand pictograms;
  flags from `country-flag-icons`. No new icon libraries, no emoji as icons, no stock illustration packs.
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
- **Motion** from tokens; respect reduced motion. The console sets the reduced-motion, fallback
  focus-ring and tabular-figure baseline once in `apps/console/src/styles.css` (audit:
  `docs/audits/console-ui-polish.md`); screens never re-implement it.

## 5. Behaviour every screen has

Loading skeleton, empty state (what · why · action), error state with a next step; one primary action per
area; destructive actions confirmed and set apart; keyboard path with visible focus; accessible names on
every pressable; colour never the only signal; works in light + dark, LTR + RTL (logical `ms-`/`pe-`
classes), phone width (sheet nav, card lists, full-screen drawers); every string through i18n (en, ar,
ru). Toggles, checkboxes and radio cards use the shared control so one click always toggles once.
A write that should answer at once (mark read, a toggle, an appearance change) patches the cache with
`optimisticUpdate` from `@academorix/api/react`, which rolls back on error; never hand-roll `onMutate`.

## 6. Copy

Plain, short, sentence case. Say what happens and what to do next. Sport words from `sport(key)` /
`terminology()`; level words ("Branch") from the scope tree, never hard-coded.

## 7. How it is enforced

- AGENTS.md rule 11 points every agent here.
- Builder agents (`.claude/agents/{console,mobile}-builder.md`) and workflow prompts list this file first.
- Console lint: `apps/console/scripts/check-platform.mjs` (ratchet, D17).
- Review: every UI PR goes through `platform-reviewer` against this file and the spec 051 checklist
  before merge; a new visual pattern not covered here is a BLOCK until this file is updated.
- New pattern needed? Change this file in the same PR (or first), so the next screen reuses it.
