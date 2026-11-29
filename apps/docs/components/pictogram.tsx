import {
  PICTOGRAMS,
  UI_PICTOGRAMS,
  type PictogramName,
  type UiPictogramName,
} from "@academorix/brand/pictograms";
import { createElement } from "react";

export type HelpPictogram = PictogramName | UiPictogramName;

/**
 * A brand pictogram (Academorix pictogram system v2, `@academorix/brand/pictograms`, the only icon
 * set the help pages use besides the Gravity UI controls), drawn inline so it takes `currentColor`.
 * Square caps, miter joins, stroke stepped with size. Decorative: the words next to it name it.
 * Its size and stroke live in the help stylesheet (`.help-picto` and the part it sits in).
 */
export function Pictogram({ name, className }: { name: HelpPictogram; className?: string }) {
  const shapes: readonly { tag: string }[] =
    name in PICTOGRAMS ? PICTOGRAMS[name as PictogramName] : UI_PICTOGRAMS[name as UiPictogramName];
  return (
    <svg
      aria-hidden
      className={["help-picto", className].filter(Boolean).join(" ")}
      fill="none"
      stroke="currentColor"
      strokeLinecap="square"
      strokeLinejoin="miter"
      viewBox="0 0 24 24"
    >
      {shapes.map(({ tag, ...attrs }, i) => createElement(tag, { key: i, ...attrs }))}
    </svg>
  );
}
