# UI standard — one look across every surface

**Every agent and every person building UI reads this first.** It is the entry point; the documents it
links hold the detail. If two sources disagree, the order below wins (brand → this file → spec 051 →
component docs). A screen that invents its own style is a review BLOCK, even if it looks good.

## 1. Sources of truth (in order)

1. **Brand** — `packages/academorix/brand` (`README.md`, `LOGO.md`, `tokens.css`, `native.css`,
   `patterns.css`, `assets/logos`, `assets/illustrations`, `pictograms.ts`, `sport-patterns`,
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
+ drawers (`sm md lg xl full`); toasts → `notify`; tips, inline notices and shell banners → `Notice` (kind `tip · info · success · warning · danger`, icon + soft tint, optional dismiss; never a hand-styled `bg-*-soft` strip); status → `LifecycleChip` / `EligibilityChip` /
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
- **Readable accent.** Volt (`--accent`) is a fill with `accent-foreground` on it; on a light surface it is 1.2:1, so it
  is never text, an icon, a border or a ring there. Use `text-mark` / `border-mark` / `ring-mark` (the readable accent,
  AA-gated), `text-link` for links and `text-warning-text` for amber text. Fields carry a 1px edge in both modes
  (`apps/console/src/styles.css`, gated by `dark-field-borders.test.mjs`). The `status-contrast` test gates every pair.
- **Navigation.** Pressing a group in the sidebar only opens or closes it (accordion, one open); only a page navigates.
  The collapsed rail opens a flyout of links. Language is shown in its own script, never as a flag (a flag is a country).
- **Brand identity.** Volt accent on Paper (light) / Night (dark), Graphite/Chalk text, Amber for signal.
  Academy accent replaces Volt inside an academy; **the Academorix logo never takes the academy colour**
  (rules in `LOGO.md`).
- **Type.** Barlow Condensed 800/900 for display and page titles, Barlow for UI and body, Changa/Tajawal
  for Arabic, Latin digits by default. Use the type tokens/classes; never set a font family in a screen.
- **Radius** `--radius` (4px, tight) and the token scale; **spacing** from the token scale; **elevation**
  from tokens. Density (`comfortable · compact · dense`) comes from the preference, never per page. It is
  one token set (`DENSITY_TOKENS` in `components/platform/density-tokens.ts`, mirrored as `--density-*` in
  `styles.css`; a unit test keeps them equal): spacing (`stack`), control height, row height, card padding
  and type step. Cards, forms, lists, menus, tables and settings pages read the tokens, so a screen never
  hard-codes padding that density should own (use `px-(--density-card-p)` and friends).
- **Account drawer.** The account menu is a drawer (a bottom sheet on phones), not a popover: identity
  block, then My profile and Sign-in and security (pages), Preferences, My notifications and Privacy
  choices (views inside the drawer, each with a back control), Switch academy, Help, Keyboard shortcuts,
  Sign out (danger colour). Light/dark and language live in Preferences only. `/me/notifications` and the
  preferences shortcut are deep links that open the drawer on that view. The header keeps the bell and
  shows the assistant as icon plus word; it carries no language switch.
- **Sidebar "Automatic".** Full sidebar at 1280px and wider, the icon rail below it; while the rail shows,
  hovering or focusing it expands it until pointer and focus leave. Expanded and Icons only never react
  to hover (`resolveSidebarShown`).
- **Illustrations and icons.** Spot illustrations from `@academorix/brand/assets/illustrations` (light +
  dark pair) on empty states, first-run and onboarding; tinted with the accent through CSS, never
  recoloured by hand. Icons: `@gravity-ui/icons` on web/console, `lucide-react-native` on mobile, plus brand pictograms; flags from `country-flag-icons`. No new icon
  libraries, no emoji as icons, no stock illustration packs.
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

### Confirmations (one rule)

- **Irreversible or outward-facing** (delete, revoke, refund, send, sign out everywhere): a centred
  `ConfirmDialog`, danger-toned, naming the thing; the confirm button carries the primary shortcut.
- **Discard-style** (unsaved changes when leaving a form): asked **inside the overlay that owns the form**
  with `InlineConfirm` (the drawer dims and goes inert behind it), never as a centred dialog over the
  drawer. Escape on a dirty drawer raises it; Escape or Cancel inside it returns to the form.
- **Cheap to redo** (clear a filter, reset a view): no confirmation, or the inline "press again to
  confirm" button, and only where a mistake costs seconds.
- The rule is applied once, in the shared drawer and dialog primitives (`OverlaySheet`, `ConfirmDialog`);
  a screen does not build its own discard prompt.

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
