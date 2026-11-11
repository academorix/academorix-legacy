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
- **Avatars** (owner decision, 2026-11-11: characters in the illustration set's language, drawn by us,
  no third-party avatar library, so no licence or attribution). A person shows their photo only where
  the screen already shows one (photo consent, 7.8) and a real photo, where one exists and is allowed,
  always wins; otherwise their **character**, never a grey circle, a stock silhouette or a one-off
  tile. Console: `RoleAvatar` (`components/dashboard/role-avatar`); mobile: `Avatar` / `RoleAvatar`
  (`components/ui`); same props on both (`name`, `role`, `seed`, `sportKey`, `choice`, `initials`,
  `shape`, `decorative`). `defaultAvatar()` in `@academorix/domain` decides who wears what;
  `@academorix/brand/avatars` is the only drawing source (web inline SVG, mobile react-native-svg).
  The tokens file (`avatars.css`), the static SVGs (`assets/avatars`) and the contact sheet
  (`docs/generated/avatars.html`) are generated, never hand-edited; redraw with `UPDATE_AVATAR_SET=1`
  (brand README, "Avatars"). No screen, email or PDF draws its own; a new part is added to the set
  first, in this grammar:
  1. **The illustration language, as a bust.** Solid filled shapes, no outlines, heavy and simple: a
     head and shoulders on the 132 canvas, readable at 32 px inside a circle. The only stroke is one
     thick cord (whistle, lanyard). A character does not lean and is not mirrored.
  2. **Built from parts.** A head shape (round, oval, square, taper), hair or headwear (short, crop,
     side, long, bob, bun, ponytail, curly, bald, cap, hijab), a flat skin tone (five) and the role's
     outfit. A **face** is one fixed combination of head, hair and skin (`AVATAR_FACES`, 16 of them);
     every role wears every face, so each role has 16 characters. A new face is added at the end of
     the list, never by reordering.
  3. **The role is the outfit, never the face.** Coach: a whistle on a cord. Athlete: the kit of their
     sport, read from `sport(key).card.layout` (`AVATAR_KIT_BY_LAYOUT`: team shirt, vest, collared
     shirt, crossed lapels; plain without a sport), never `if (sportKey === …)`. Guardian: a plain
     collar. Front desk and office staff (`admin`): a lanyard. Medical staff: a cross. Owner: a crest
     pin. `role` is `avatarRoleFor(role | persona)`.
  4. **Inclusive and neutral by design.** Faces are abstract: two dots for eyes and nothing else, no
     mouth, nose, lashes, facial hair or make-up. No role implies a gender, an age or a look; cap and
     hijab are offered to every role; no skin tone is tied to one kind of hair. Skin and hair are a
     small set of flat tones that are part of the face, picked the same way as the face.
  5. **Never a likeness.** Athletes are children: nothing that reads as a photo or as a particular
     person, ever. A character is never generated from, traced over or matched to a photo, a name, a
     date of birth, a gender field or any other personal data. (Stylised player avatars made from a
     consented photo, 12.25, are a different feature and stay on the player card.)
  6. **Colours from the avatar tokens only** (`--avatar-*` in `@academorix/brand/avatars.css`): six
     pale grounds, five skins, three hair tones, the dark garment, trim, the lime accent and a light.
     They are brand marks: the same in light and dark (the apps add the hairline `border` token) and
     never an academy colour. Every tone keeps a tested contrast floor against each ground and its
     neighbours, so nothing depends on hue alone.
  - **Which face:** `seed` is the person's stable public id (athlete id for athletes, user id for
    guardians and staff). The face and the ground tint are hashes of it, so one person looks the same
    on every screen and device. Never pass a name, an email or a phone number (the picker refuses them
    and falls back to the role's face and tint). No seed at hand: leave it out.
  - **Choosing one:** a member may pick any face (`avatarChoices(role)`) for themself: console "My
    profile", mobile Me › "Change avatar". The choice is a face id stored as `avatarChoice` on their
    own profile (`PATCH /identity/me/avatar`, checked against the server's allow-list), returned on
    `me` and passed as `choice`. It is the same face in every role and academy they hold; it never
    moves the tint. Only the member changes it. A child athlete's character is the default one until
    the family app has a screen for a guardian to choose it.
  - **Initials** only where the row is not one person (a household): pass `initials` (two characters
    at most) for the lettered tile (tinted ground, sport surface lines, the leaning slash). A person
    never gets initials instead of a character.
  - **Sizes and masks:** 24, 32, 40 and 64 px (console `size-6 · 8 · 10 · 16`; mobile `sm · md · lg ·
    xl`), larger on a profile. Rounded square by default; `shape="circle"` where the row's photos are
    round. Do not crop, recolour, rotate or add a badge inside the tile; status goes beside it as a
    chip.
  - **Never:** a flag, a crest or an academy colour in an avatar; detailed features or anything that
    makes a face look like someone; a part, tone or tint outside the set; a face, initials or colours
    derived from a name. The accessible name is the person's name; the art is decorative.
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
