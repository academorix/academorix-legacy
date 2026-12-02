/*
 * The console's look on HeroUI and HeroUI Pro parts, as the rules of the generated component layer
 * (R1-38a; the theming standard rule 6). They used to live in apps/academorix/console/src/styles/styles.css, where Ops never saw
 * them. Plain text, no `!important`, no doubled selector: roles.css is imported after HeroUI and Pro
 * and its rules sit in the same layer, so an equal selector wins by order; a selector that needs
 * more weight takes a real ancestor (`.sidebar .sidebar__menu-label`), never a repeated class.
 *
 * `theme-css.ts` places each block: COMPONENT_RULES inside `@layer components`, BASE_RULES inside
 * `@layer base`, UTILITY_RULES inside `@layer utilities`, KEYFRAMES outside any layer. The text
 * must not contain a backtick or a dollar-brace, and must not spell the layer opener of the
 * components layer (test/roles-probe.test.ts counts it).
 */

/** Selector of a non-default density: the attribute is set by the console (PreferencesSync, index.html). */
const DENSE = ':root:is([data-density="compact"], [data-density="dense"])';

/** Density (spec 051 D14): one token set, read by tables, controls, cards, lists, the nav and drawers. */
const DENSITY_RULES = `/* Density: tokens in the roles block; comfortable (the default) leaves every part as HeroUI draws it. */
${DENSE} :is(.table__cell, .table__column) {
  padding-block: var(--density-row-py);
  padding-inline: var(--density-cell-px);
  font-size: var(--density-text);
}
/* Controls: the type step only. Their height is the one desktop control height (32 px, THEME-H) at
   every density (controls-rows.css); from 768 px up with a fine pointer only, as C9 keeps 44 px on touch. */
@media (min-width: 768px) and (pointer: fine) {
  ${DENSE} :is(.input, .select__trigger, .button:not(.button--icon-only)) {
    font-size: var(--density-text);
  }
}
/* Cards (Card, the settings Panel): padding and type step. */
${DENSE} .card {
  padding: var(--density-card-p);
  font-size: var(--density-text);
}
/* Lists and menus: row height and type step (the library's row classes; 768 px up with a fine pointer, as above). */
@media (min-width: 768px) and (pointer: fine) {
  ${DENSE} :is(.list-box-item, .menu-item) {
    min-height: var(--density-row-h);
    font-size: var(--density-text);
  }
}
${DENSE} [data-slot="sidebar-menu-item-content"] {
  padding-block: var(--density-nav-py);
}
/* Forms and drawer bodies opt in with data-density-stack (a flex or grid column). */
${DENSE} :is([data-slot="sheet-body"], [data-density-stack]) {
  row-gap: var(--density-stack);
}`;

/**
 * Sidebar rhythm, to the approved rail board (Rail.dc.html): 264px wide, a 56px folded rail, 32px rows
 * with 14px labels and 18px icons, 28px pages under a section. The UI standard keeps a 4px gap between rows
 * ("Stacked items never touch") and 44px targets on touch, so rows shrink to 32px only with a fine
 * pointer from 768px up. The gap sits on the menu element itself: Pro sets `--sidebar-menu-row-gap`
 * on `.sidebar__menu`, which shadows a value set on `.sidebar`.
 */
const SIDEBAR_RULES = `/* Sidebar: width, rhythm, and the current page marked by more than a grey fill. */
.sidebar__provider,
.sidebar {
  --sidebar-width: 264px;
  --sidebar-width-collapsed: 56px;
}
.sidebar .sidebar__menu {
  --sidebar-menu-row-gap: calc(var(--spacing) * 1);
  gap: var(--sidebar-menu-row-gap);
}
.sidebar .sidebar__menu-item-content {
  min-height: calc(var(--spacing) * 11);
}
.sidebar .sidebar__menu-label {
  font-size: var(--text-sm);
}
.sidebar .sidebar__menu-item[data-current="true"] .sidebar__menu-label {
  font-weight: 600;
}
.sidebar .sidebar__menu-icon {
  width: calc(var(--spacing) * 4.5);
  height: calc(var(--spacing) * 4.5);
}
.sidebar .sidebar__menu-icon svg {
  width: calc(var(--spacing) * 4.5);
  height: calc(var(--spacing) * 4.5);
}
/* A section's pages are 28px rows. The row is its content: the padding comes off so the line (20px)
   plus padding can never be taller than the minimum, and a page row never grows on hover or when current. */
.sidebar .sidebar__menu-item[aria-level="2"] .sidebar__menu-item-content {
  padding-block: 0;
}
/* 32px rows (28px for a section's pages) with a fine pointer on a wide screen, never on touch. */
@media (min-width: 768px) and (pointer: fine) {
  .sidebar .sidebar__menu-item-content {
    min-height: calc(var(--spacing) * 8);
  }
  .sidebar .sidebar__menu-item[aria-level="2"] .sidebar__menu-item-content {
    min-height: calc(var(--spacing) * 7);
  }
}
:root[data-density="dense"] .sidebar .sidebar__menu-label {
  font-size: var(--text-xs);
}
/* The Grouped rail (the menu carries rail-grouped): 12px inset, 12px row padding, 12px gap, so icons
   start 24px from the edge and labels 54px. A section's pages hang 20px in on a 1px guide, 8px from
   it, and their labels line up with the parent's label. */
.sidebar .rail-grouped .sidebar__menu-item-content {
  padding-inline: calc(var(--spacing) * 3);
}
.sidebar .rail-grouped .sidebar__menu-item[aria-level="2"] {
  --sidebar-menu-item-offset: calc(var(--spacing) * 7.25);
}
.sidebar .rail-grouped .sidebar__menu-item[aria-level="2"] .sidebar__menu-item-content {
  padding-inline-start: calc(var(--spacing) * 3.25);
}
.sidebar .rail-grouped .sidebar__menu-item[aria-level="2"] .sidebar__menu-label {
  font-size: 0.84375rem;
}
.sidebar .rail-grouped .sidebar__menu-item[aria-level="2"]::before {
  left: auto;
  inset-inline-start: calc(var(--spacing) * 5);
  width: 1px;
  background-image: none;
  background-color: var(--separator);
}
/* Group labels: 12px, 600, 0.06em, 12px in; the first has no top padding. */
.sidebar .rail-grouped .sidebar__menu-header {
  padding: calc(var(--spacing) * 3) calc(var(--spacing) * 3) calc(var(--spacing) * 1);
  font-size: var(--text-xs);
  font-weight: 600;
  letter-spacing: 0.06em;
}
.sidebar .rail-grouped .sidebar__menu-section:first-child .sidebar__menu-header {
  padding-top: 0;
}
.sidebar .rail-grouped .sidebar__menu-section:not(:first-child):has(.sidebar__menu-header) {
  margin-top: 0;
}
/* The current page is lit: the accent tint with its 1 px inset ring in the tint (--lit-edge), its own
   foreground, weight 600 (above). No bar beside it (the UI standard "Selected / current"). The ring would hide
   Pro's keyboard ring (a box-shadow too), so a focused current item draws both (K1). */
.sidebar .sidebar__menu-item[data-current="true"] .sidebar__menu-item-content {
  background-color: var(--accent-soft);
  color: var(--accent-soft-foreground);
  box-shadow: inset 0 0 0 1px var(--lit-edge);
}
.sidebar .sidebar__menu-item[data-current="true"][data-focus-visible="true"] .sidebar__menu-item-content,
.sidebar .sidebar__menu-item[data-current="true"]:focus-visible .sidebar__menu-item-content {
  box-shadow: inset 0 0 0 1px var(--lit-edge), 0 0 0 2px var(--focus);
}
.sidebar .sidebar__menu-item[data-current="true"] .sidebar__menu-label {
  color: var(--accent-soft-foreground);
}
@media (hover: hover) {
  .sidebar .sidebar__menu-item:not([data-current="true"]):is(:hover, [data-hovered="true"]) .sidebar__menu-item-content {
    background-color: color-mix(in oklab, var(--accent-soft) 50%, transparent);
    color: var(--foreground);
  }
  .sidebar .sidebar__menu-item[data-current="true"]:is(:hover, [data-hovered="true"]) .sidebar__menu-item-content {
    background-color: color-mix(in oklab, var(--accent-soft) 86%, var(--foreground));
  }
}
/* A page's pin action: a fixed 24px control laid over the end of the row (44px on touch), so the row
   never changes height. Shown on hover and focus only, never at rest, not even on the current row;
   it stays in the tab order (opacity, not display) and shows when it has focus. */
.sidebar .sidebar__menu-item .sidebar__menu-actions {
  position: absolute;
  display: flex;
  inset-inline-end: calc(var(--spacing) * 1.5);
  inset-block: 0;
  margin-block: auto;
  height: calc(var(--spacing) * 6);
}
.sidebar .sidebar__menu-item .sidebar__menu-action {
  width: calc(var(--spacing) * 6);
  height: calc(var(--spacing) * 6);
  padding: 0;
}
@media (pointer: coarse) {
  .sidebar .sidebar__menu-item .sidebar__menu-actions {
    inset-inline-end: 0;
    height: calc(var(--spacing) * 11);
  }
  .sidebar .sidebar__menu-item .sidebar__menu-action {
    width: calc(var(--spacing) * 11);
    height: calc(var(--spacing) * 11);
  }
}
@media (hover: hover) {
  .sidebar .sidebar__menu-item .sidebar__menu-actions {
    opacity: 0;
  }
  .sidebar .sidebar__menu-item:is(:hover, [data-hovered="true"], [data-focus-visible="true"], :has(.sidebar__menu-action:focus-visible, .sidebar__menu-action[data-focus-visible="true"], [aria-expanded="true"])) .sidebar__menu-actions {
    opacity: 1;
  }
  .sidebar .sidebar__menu-item:has(.sidebar__menu-actions):is(:hover, [data-hovered="true"], [data-focus-visible="true"]) .sidebar__menu-chip {
    margin-inline-end: calc(var(--spacing) * 6);
  }
}
/* Counts in the rail: 18px, 11px / 600; for you is the filled accent with no edge, overdue a 1.5px warning ring. */
.sidebar .sidebar__menu-item .sidebar__menu-chip[data-count] {
  min-width: 1.125rem;
  height: 1.125rem;
  padding-inline: 0.3125rem;
  border: 0;
  font-size: 0.6875rem;
}
.sidebar .sidebar__menu-item .sidebar__menu-chip[data-count="overdue"] {
  box-shadow: inset 0 0 0 1.5px var(--warning);
}
/* Folded: the count is an 8px dot on the section icon (the number stays in the row's name). */
.sidebar .rail-pip {
  position: absolute;
  top: -0.1875rem;
  inset-inline-end: -0.1875rem;
  width: 0.5rem;
  height: 0.5rem;
  border-radius: var(--radius-pill);
  background-color: var(--accent);
  box-shadow: 0 0 0 2px var(--background);
  pointer-events: none;
}
.sidebar .rail-pip[data-pip="overdue"] {
  background-color: var(--warning);
}
/* A pinned page: a 10px dot in the page's colour, in a 28px row. */
.sidebar .rail-pin-dot {
  width: 0.625rem;
  height: 0.625rem;
  flex: none;
  border-radius: var(--radius-mark);
  background-color: var(--accent);
}
.sidebar[data-state="expanded"] .rail-pinned .sidebar__menu-item-content {
  gap: calc(var(--spacing) * 4);
  padding-block: 0;
  padding-inline: calc(var(--spacing) * 4) calc(var(--spacing) * 3);
}
.sidebar[data-state="expanded"] .rail-pinned .sidebar__menu-label {
  font-size: 0.84375rem;
}
@media (min-width: 768px) and (pointer: fine) {
  .sidebar[data-state="expanded"] .rail-pinned .sidebar__menu-item-content {
    min-height: calc(var(--spacing) * 7);
  }
}
/* Folded: the current section's icon is lit with a fill and a 1px ring in the tint, no bar. */
.sidebar[data-state="collapsed"] .sidebar__menu-item:is([data-current="true"], [data-holds-current="true"]) .sidebar__menu-item-content {
  background-color: var(--accent-soft);
  box-shadow: inset 0 0 0 1px var(--lit-edge);
}
.sidebar[data-state="collapsed"] .sidebar__menu-item:is([data-current="true"], [data-holds-current="true"])[data-focus-visible="true"] .sidebar__menu-item-content,
.sidebar[data-state="collapsed"] .sidebar__menu-item:is([data-current="true"], [data-holds-current="true"]):focus-visible .sidebar__menu-item-content {
  box-shadow: inset 0 0 0 1px var(--lit-edge), 0 0 0 2px var(--focus);
}
/* No stray scrollbars or clipped rows: the nav scrolls vertically only. */
.sidebar .sidebar__content {
  overflow-x: hidden;
}`;

/** Command center: a roomier dialog (Pro's lg is 36rem by 440px), a larger search field and 16px rows. */
const COMMAND_RULES = `/* Command center: a roomier dialog, a larger search field, 16px rows. */
.command__dialog--lg {
  max-width: min(46rem, calc(100vw - 2rem));
  max-height: min(80vh, 40rem);
}
.command__input-group [data-slot="command-input-group-input"] {
  font-size: var(--text-lg);
  padding-block: calc(var(--spacing) * 4);
}
.command__item {
  font-size: var(--text-base);
  padding-block: calc(var(--spacing) * 2.5);
}
.command__group-heading {
  font-size: var(--text-sm);
  padding-block: calc(var(--spacing) * 2);
}`;

/**
 * Agenda. Pro sets small white text on `--danger` for today's date and the "now" label (under AA,
 * axe): the soft pair reads. Month view: Pro fades days outside the month to opacity 0.4 (1.9:1 in
 * light), so the cell stays opaque and in-month dates take `--foreground`. All-day and spanning
 * pills: Pro sets white on the solid sport colour (3.0 to 4.2:1), so they take a 15 percent tint
 * with a sport-coloured start edge and `--foreground` text; unconfirmed keeps a dashed outline.
 * The today rule comes after the in-month date rule and repeats its in-month selector, so it is at least as specific (0,4,0 against 0,3,0) and wins for today's date.
 * Today's date and the now line take the accent pair (the brand lime, or an academy's own accent), never the danger
 * red, which reads as a fault (Calendar board, ACA-2646); the pill and the time label keep colour from being the
 * only signal. Weekend columns and cells stay on the surface: no grey bands (the UI standard 5e "Surfaces").
 */
const AGENDA_RULES = `/* Agenda: readable today, month and all-day pills (colour is not the only signal: the edge and the dash stay). */
.agenda {
  --agenda-current-time-color: var(--accent);
}
.agenda__day-column[data-weekend],
.agenda__month-cell[data-weekend] {
  background-color: transparent;
}
.agenda__month-cell[data-outside-month="true"] {
  opacity: 1;
}
.agenda__month-cell:not([data-outside-month="true"]) > .agenda__month-cell-date {
  color: var(--foreground);
}
.agenda__day-header-date[data-today="true"],
.agenda__month-cell-date[data-today="true"],
.agenda__month-cell-date[data-today="true"]:hover,
.agenda__month-cell:not([data-outside-month="true"]) > .agenda__month-cell-date[data-today="true"],
.agenda__month-cell:not([data-outside-month="true"]) > .agenda__month-cell-date[data-today="true"]:hover,
.agenda__current-time-label {
  background-color: var(--accent);
  color: var(--accent-foreground);
}
.agenda__all-day-event,
.agenda__month-spanning-event {
  background-color: color-mix(in srgb, var(--agenda-event-accent, var(--accent)) 15%, transparent);
  border-inline-start: 3px solid var(--agenda-event-accent, var(--accent));
  color: var(--foreground);
}
.agenda__all-day-event[data-status="unconfirmed"],
.agenda__month-spanning-event[data-status="unconfirmed"] {
  background-color: transparent;
  border: 1px dashed var(--agenda-event-accent, var(--accent));
  color: var(--foreground);
}`;

/**
 * `isPending` only blocks presses in HeroUI v3; it draws nothing. A pending button shows a spinner, unless it already
 * draws its own (`@stackra/ui`'s Button with `isLoading`, or a `<Spinner>` child): one loader, never two (ACA-2448).
 *
 * ACA-3100 (ui.md states table, "Loading"): the spinner takes the label's place and the button keeps its size, in every
 * variant. The label stays in the layout and in the accessible name (React Aria names a pending button from its own
 * content) but is not painted: its text through `-webkit-text-fill-color` (so `currentColor` still tints the spinner),
 * its elements (icons, label spans, key hints) through `opacity`. Never `display: none` or `visibility: hidden`: both
 * drop the label from the layout or the accessible name. The spinner is centred over the label (HeroUI's `.button` is
 * already `position: relative`), never beside it, so nothing shifts and nothing is drawn over a visible label.
 */
const BUTTON_RULES = `/* Loading (ACA-3100): the spinner takes the label's place and the button keeps its size, in every variant.
   The label stays in the layout and the accessible name but is not painted; the spinner is centred over it.
   A button that already holds a spinner of its own (@stackra/ui's Button with isLoading, a <Spinner> child)
   shows that one, centred the same way: one loader, never two. */
.button[data-pending] {
  cursor: progress;
  -webkit-text-fill-color: transparent;
}
.button[data-pending] > :not(.spinner) {
  opacity: 0;
}
.button[data-pending]:not(:has(> .spinner))::before {
  content: "";
  position: absolute;
  inset: 0;
  margin: auto;
  width: 1em;
  height: 1em;
  border: 2px solid currentColor;
  border-inline-end-color: transparent;
  border-radius: var(--radius-pill);
  animation: button-pending-spin 0.7s linear infinite;
}
.button[data-pending] > .spinner {
  position: absolute;
  inset: 0;
  margin: auto;
}
@media (prefers-reduced-motion: reduce) {
  .button[data-pending]:not(:has(> .spinner))::before {
    animation-duration: 2s;
  }
}`;

/**
 * Tables (secondary variant). The header is a rounded pill, but a hovered or selected body row
 * painted square corners under it: the first and last cell of every body row take the header's
 * corner (the surface role). HeroUI paints hover at 50 percent default and selected at 10 percent
 * surface, so selection was invisible: rows take the row states of assets/css/theme.css instead.
 */
const TABLE_RULES = `/* Tables (secondary): body rows round like the header, and hover and selection are visible. */
.table-root--secondary .table__body .table__row > .table__cell:first-child {
  border-start-start-radius: var(--radius-surface-size);
  border-end-start-radius: var(--radius-surface-size);
}
.table-root--secondary .table__body .table__row > .table__cell:last-child {
  border-start-end-radius: var(--radius-surface-size);
  border-end-end-radius: var(--radius-surface-size);
}
@media (hover: hover) {
  .table-root--secondary .table__row:hover .table__cell,
  .table-root--secondary .table__row[data-hovered="true"] .table__cell {
    background-color: var(--surface-row-hover);
  }
}
.table-root--secondary .table__row[data-selected="true"] .table__cell {
  background-color: var(--surface-selected);
}`;

/**
 * Toasts (spec 056 section 9; the feedback family, the UI standard 5g.8). HeroUI colours only the title and
 * icon per variant on a plain surface, so a warning read as a neutral card: success, warning and
 * danger tint the card with their soft pair and ONE fine edge all the way round, never a bar on one
 * side. Info (HeroUI's accent toast) is neutral: there is no info colour, never lime. The close
 * button is always reachable (touch has no hover). The corner is the surface role, from the map.
 */
const TOAST_RULES = `/* Toasts: success, warning and danger take their soft tint and one fine edge, never a bar; info is neutral. */
.toast {
  border: 1px solid var(--border);
  gap: 0.5rem;
}
.toast--success {
  --toast-soft: var(--success-soft);
  --toast-edge: color-mix(in oklch, var(--success-soft-foreground) 25%, transparent);
  --toast-soft-fg: var(--success-soft-foreground);
}
.toast--warning {
  --toast-soft: var(--warning-soft);
  --toast-edge: color-mix(in oklch, var(--warning-soft-foreground) 30%, transparent);
  --toast-soft-fg: var(--warning-soft-foreground);
}
.toast--danger {
  --toast-soft: var(--danger-soft);
  --toast-edge: color-mix(in oklch, var(--danger-soft-foreground) 30%, transparent);
  --toast-soft-fg: var(--danger-soft-foreground);
}
.toast--success,
.toast--warning,
.toast--danger {
  background-color: var(--toast-soft);
  border-color: var(--toast-edge);
}
.toast--success .toast__description,
.toast--warning .toast__description,
.toast--danger .toast__description {
  color: var(--toast-soft-fg);
}
.toast--accent .toast__title,
.toast--accent .toast__indicator {
  color: var(--overlay-foreground);
}
@media (hover: none) {
  .toast[data-frontmost="true"] .toast__close-button {
    pointer-events: auto;
    opacity: 1;
  }
}
.toast__close-button:focus-visible {
  pointer-events: auto;
  opacity: 1;
}`;

/** No page-level horizontal scroll: children of a card may shrink below their content. */
const CARD_RULES = `/* Cards: children may shrink below their content (a wide table scrolls inside its own wrapper). */
[data-slot="card"] > *,
[data-slot="card-content"] > * {
  min-width: 0;
}`;

/** Rules of the components layer, in this order (later wins at equal weight). */
export const COMPONENT_RULES: readonly string[] = [
  DENSITY_RULES,
  SIDEBAR_RULES,
  COMMAND_RULES,
  AGENDA_RULES,
  BUTTON_RULES,
  TABLE_RULES,
  TOAST_RULES,
  CARD_RULES,
];

/**
 * Rules of the base layer: they give a part its baseline and any component rule or utility wins.
 * Figures line up in cells and description lists; an icon beside a label never shrinks and sits a
 * hair closer to the text; every field in a form or drawer shows the focus ring, including ones
 * HeroUI renders without its own; and the cursor block (the UI standard section 4).
 *
 * Cursors. HeroUI v3 and Pro set their own on every component (`--cursor-interactive` and
 * `--cursor-disabled`, grab on slider thumbs and drag handles, resize on table columns, panels and
 * the sidebar rail); a disabled HeroUI control also takes no pointer events, so it shows the
 * surface's arrow, never a hand. Tailwind v4's preflight leaves a plain button, summary or role-only
 * control on the arrow: this fills that gap at zero specificity, so a component's own rule and any
 * utility class still win. Table and grid rows show the hand only when React Aria marks them
 * hoverable (`data-hovered`: the row opens or selects). Cursor is inherited, so a card or label's
 * children follow it.
 */
export const BASE_RULES = `/* Figures line up: digits in table cells and description lists take equal widths. */
:is(.table__cell, dd) {
  font-variant-numeric: tabular-nums;
}
/* A keyboard shortcut keeps its own order inside Arabic (⌘K, not K⌘). */
kbd,
.kbd,
[data-slot="kbd"] {
  direction: ltr;
  unicode-bidi: isolate;
}
/* Optical alignment: an icon beside a label never shrinks and sits a hair closer to the text. */
:is(.button, .chip, [role="menuitem"], [role="option"], [role="tab"]) > svg {
  flex-shrink: 0;
}
:is(.chip, .button) > svg:first-child:not(:last-child) {
  margin-inline-end: 0.125rem;
}
/* Every field in a form or drawer shows the ring, including ones HeroUI renders without its own. */
:where([data-slot="drawer-body"], form)
  :where(input, select, textarea, [role="combobox"]):focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}
/* Cursors (the UI standard section 4): the hand on real controls, the stop sign when disabled. */
:where(
    button,
    summary,
    select,
    [role="button"],
    [role="link"],
    [role="tab"],
    [role="menuitem"],
    [role="menuitemcheckbox"],
    [role="menuitemradio"],
    [role="option"],
    [role="switch"],
    [role="checkbox"],
    [role="radio"],
    [role="treeitem"],
    [role="row"][data-hovered],
    [role="row"][data-href],
    label:has(input:is([type="checkbox"], [type="radio"])),
    input:is(
      [type="checkbox"],
      [type="radio"],
      [type="file"],
      [type="color"],
      [type="range"],
      [type="button"],
      [type="submit"],
      [type="reset"]
    )
  ) {
  cursor: pointer;
}
:where(
    button,
    summary,
    select,
    input,
    textarea,
    a[href],
    [role="button"],
    [role="link"],
    [role="tab"],
    [role="menuitem"],
    [role="menuitemcheckbox"],
    [role="menuitemradio"],
    [role="option"],
    [role="switch"],
    [role="checkbox"],
    [role="radio"],
    [role="treeitem"],
    [role="row"]
  ):where(:disabled, [aria-disabled="true"], [data-disabled="true"]),
:where(label:has(input:disabled)) {
  cursor: not-allowed;
}`;

/**
 * Rules of the utilities layer. A hand-written drag handle (`cursor-grab`) closes its hand while
 * held: in the utilities layer so it outranks the `cursor-grab` utility itself. The command
 * palette on a phone is full screen (the header's search icon opens it): Pro sizes the dialog with
 * its own utility classes, so the override sits in the same layer, after Tailwind's, instead of
 * a stronger selector or `!important`.
 */
export const UTILITY_RULES = `.cursor-grab:active {
  cursor: grabbing;
}
@media (max-width: 639px) {
  [data-slot="command-container"] {
    padding: 0;
    align-items: stretch;
  }
  [data-slot="command-dialog"] {
    width: 100vw;
    max-width: 100vw;
    height: 100dvh;
    max-height: 100dvh;
    border-radius: 0;
    padding-top: env(safe-area-inset-top);
  }
}`;

/** Keyframes the rules above use; outside any layer (names are global). */
export const KEYFRAMES = `@keyframes button-pending-spin {
  to {
    rotate: 1turn;
  }
}`;
