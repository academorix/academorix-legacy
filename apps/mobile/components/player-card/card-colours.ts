/*
 * The colours and frame a card is dressed in, in one place so the front, the back and the trophy
 * shelf agree: a special card swaps the tier frame for its own design; otherwise the tier's frame
 * in the current theme. Brand palette only (`@academorix/brand/card-frames`), never a sport name.
 */
import { tierFrame, type TierFrameColors } from "@academorix/brand/card-frames";
import type { PlayerCardView } from "@academorix/domain";
import { useUniwind } from "uniwind";

import { SPECIAL_DESIGNS, type SpecialDesign } from "./special-designs";

export interface CardDress {
  colours: TierFrameColors;
  edgeWidth: number;
  edgeStyle: "solid" | "dashed";
  /** The special card's design, when the card is dressed as one. */
  design: SpecialDesign | null;
  /** How many notches the tier frame carries. */
  notches: number;
}

export function useCardDress(card: Pick<PlayerCardView, "tier" | "special">): CardDress {
  const { theme } = useUniwind();
  const frame = tierFrame(card.tier);
  const design = card.special ? SPECIAL_DESIGNS[card.special.kind] : null;
  return {
    colours: design ? design.colors : theme === "dark" ? frame.dark : frame.light,
    edgeWidth: design ? design.edgeWidth : frame.edgeWidth,
    edgeStyle: design?.edgeStyle ?? "solid",
    design,
    notches: frame.notches,
  };
}
