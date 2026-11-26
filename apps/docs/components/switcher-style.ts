/**
 * The help centre's language and theme controls (ACA-2350) are built like the site's standard
 * controls: one control height (44 px on touch screens, 40 px from `md`: ACA-2349's
 * `--ld-control-md`), the 4 px control corner, the field fill with its 1 px edge (ui.md "One field
 * look"), and ONE selected and hover look, `.help-row` in styles/globals.css (ACA-2286: a pale accent
 * tint, a 1 px ring and the strong text for the chosen item; a neutral step on hover). They are quiet
 * controls, never the main action, so they never take the ledge (ui.md 5g.4: the primary Cta's alone).
 */
const FIELD =
  "rounded-[4px] bg-(--field-background) shadow-[inset_0_0_0_1px_var(--field-border)] text-fd-foreground";

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus)";

/** The language button: the full width of the sidebar foot, the native name and a chevron. */
export const LANGUAGE_BUTTON = `help-row ${FIELD} ${FOCUS} flex h-11 w-full items-center gap-2 ps-3 pe-2.5 text-sm font-semibold md:h-10`;

/** The theme group: one field, three equal parts (no empty side, nothing squeezed). */
export const THEME_GROUP = `${FIELD} grid w-full grid-cols-3 gap-0.5 p-0.5`;

/**
 * A theme choice inside the group: its icon over its word, 2 px less than the group on each side.
 * Stacked, so the longest word ("Системная") fits a third of the sidebar without being cut.
 */
export const THEME_ITEM = `help-row ${FOCUS} flex h-10 min-w-0 flex-col items-center justify-center gap-1 rounded-[3px] px-1 text-xs leading-none font-medium text-fd-muted-foreground md:h-9`;

/** A row of the open language list: 40 px (44 on touch), the control corner. */
export const LANGUAGE_ROW = `help-row ${FOCUS} flex h-11 w-full items-center gap-2 rounded-[4px] px-2.5 text-start text-sm md:h-10`;
