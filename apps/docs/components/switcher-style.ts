/**
 * The help centre's language and theme switchers share the site's picker look
 * (apps/web `components/land/util/preferences/picker.tsx`): the same height (44 px touch, 36 px from
 * `md`), radius, field border and fill, hover and focus ring, and the selected tint. Written as
 * class strings because Fumadocs draws the buttons; the field tokens are mapped in styles/globals.css.
 */
export const SWITCHER_HEIGHT = "h-11 min-h-11 md:h-9 md:min-h-9";

export const SWITCHER_FIELD = [
  SWITCHER_HEIGHT,
  "items-center rounded-(--radius) border border-field-border bg-field-background text-sm font-semibold text-foreground",
  "hover:border-foreground/25 hover:bg-surface",
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
].join(" ");

/** The language button: padded like the picker's trigger, with room for the visible name. */
export const LANGUAGE_BUTTON = `${SWITCHER_FIELD} gap-2 py-0 ps-3 pe-2.5`;

/** The theme group: one field-styled box; its three buttons are square, the chosen one tinted. */
export const THEME_GROUP = [
  SWITCHER_FIELD,
  "gap-0.5 p-0.5 hover:bg-field-background",
  "*:size-10 *:rounded-[calc(var(--radius)-2px)] *:p-2.5 md:*:size-7 md:*:p-1.5",
  "[&>.bg-fd-accent]:bg-accent-soft [&>.bg-fd-accent]:text-accent-soft-foreground",
].join(" ");
