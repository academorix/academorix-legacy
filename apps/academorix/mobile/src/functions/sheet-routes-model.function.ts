/*
 * The pure rules of the sheet route table (src/functions/sheet-routes.function.tsx), kept out of the component so they are
 * tested without rendering. No React, no native imports.
 *
 * A form sheet is one row: [route name, title key, detents, header, extras]. The row becomes the
 * navigator options every sheet shares (`formSheet` with a grabber), plus the header rule it picks.
 */

/**
 * The header a sheet shows:
 *   `none`    no native header; the sheet draws its own `SheetHeader` (nearly all of them);
 *   `native`  the stack header as the navigator sets it (nothing added);
 *   `small`   the stack header with the large title off (the desk sheets).
 */
export type SheetHeader = "none" | "native" | "small";

/** The one-off options a sheet may add on top of its header rule. */
export type SheetExtras = { sheetLargestUndimmedDetentIndex?: number };

/** One sheet: name, title key (`null` = no title), detents, header (default `none`), extras. */
export type SheetRow<K extends string = string> = readonly [
  name: string,
  title: K | null,
  detents: number[],
  header?: SheetHeader,
  extras?: SheetExtras,
];

/** The options object of one sheet. */
export type SheetOptions = {
  title?: string;
  presentation: "formSheet";
  sheetAllowedDetents: number[];
  sheetGrabberVisible: true;
  headerShown?: false;
  headerLargeTitle?: false;
  sheetLargestUndimmedDetentIndex?: number;
};

const HEADER_OPTIONS: Record<
  SheetHeader,
  Pick<SheetOptions, "headerShown" | "headerLargeTitle">
> = {
  none: { headerShown: false },
  native: {},
  small: { headerLargeTitle: false },
};

/** The navigator options of a sheet row; `t` turns the title key into the screen title. */
export function sheetOptions<K extends string>(
  [, title, detents, header = "none", extras]: SheetRow<K>,
  t: (key: K) => string,
): SheetOptions {
  return {
    ...(title === null ? {} : { title: t(title) }),
    presentation: "formSheet",
    sheetAllowedDetents: detents,
    sheetGrabberVisible: true,
    ...HEADER_OPTIONS[header],
    ...extras,
  };
}
