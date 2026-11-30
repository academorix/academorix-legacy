/*
 * The pure decisions of `NavRow` (src/components/ui/nav-row.tsx): what the row's accessibility props
 * are, and what closes it. No React, no native imports. The spoken label is shared with `LinkCard`
 * (link-card-model.ts).
 */
import { linkRole } from "./link-card-model";

export type NavRowStateInput = {
  /** The row leaves the app: role "link" and the external mark. */
  external?: boolean;
  /** The row cannot be pressed now. */
  disabled?: boolean;
  /** A screen's own chevron wish: "mirrored" (default), "heroui" (the list's own), or "none". */
  chevron?: "mirrored" | "heroui" | "none";
  /** The screen gives a whole replacement for the end slot (a spinner, a count). */
  hasSuffix?: boolean;
};

export type NavRowState = {
  role: "link" | "button";
  /** Passed to `ListGroup.Item.disabled`; `undefined` leaves the key out, as before. */
  disabled: boolean | undefined;
  /** What the end slot shows. A custom suffix wins; external swaps the chevron for the mark. */
  end: "suffix" | "external" | "mirrored" | "heroui" | "none";
};

export function navRowState({
  external = false,
  disabled,
  chevron = "mirrored",
  hasSuffix = false,
}: NavRowStateInput): NavRowState {
  let end: NavRowState["end"];
  if (hasSuffix) end = "suffix";
  else if (external) end = "external";
  else end = chevron;
  return { role: linkRole(external), disabled, end };
}
