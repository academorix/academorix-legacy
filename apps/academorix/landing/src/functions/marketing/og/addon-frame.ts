import { ADD_ONS, type AddOnId } from "../plan-facts.function";

import type { OgFrameWords, Tone } from "./words.function";

/**
 * What the `addon` frame of a share picture draws for one add-on (`./frames.function.tsx`), from the price
 * book: its price on the first plan that sells it, or, for an add-on that is not on sale (launch
 * state anything but `live`: the Ads connector since 28 Nov, CTO), the Coming chip and the "Not on
 * sale yet" lines, never a price and never "Added to your plan". Pure, with no app imports, so a
 * test can read it.
 */
export interface OgAddOnFrame {
  /** The chip above the lines (Coming), or null for an add-on on sale. */
  chip: { text: string; tone: Tone } | null;
  /** The add-on's price and how it is billed, integer minor units of AED; null when none is shown. */
  price: { minor: number; per: "month" | "year" | "once" } | null;
  /** The frame's lines under the price. */
  lines: string[];
}

/** True when the add-on is in the price book and not on sale. */
export const isOgAddOnOffSale = (id: AddOnId | undefined): boolean =>
  id !== undefined && id in ADD_ONS && ADD_ONS[id].launchState !== "live";

/** The price of the add-on on the first plan that sells it, and how it is billed. */
function addOnPrice(id: AddOnId | undefined): OgAddOnFrame["price"] {
  const def = id !== undefined && id in ADD_ONS ? ADD_ONS[id] : undefined;
  if (!def) return null;
  for (const plan of Object.values(def.perPlan)) {
    if (plan.kind === "price" && plan.amount.AED > 0)
      return {
        minor: plan.amount.AED,
        per: def.billing === "year" ? "year" : def.billing === "one_off" ? "once" : "month",
      };
  }
  return null;
}

/** The `addon` frame's chip, price and lines for an add-on, in one language's words. */
export function ogAddOnFrame(id: AddOnId | undefined, words: OgFrameWords): OgAddOnFrame {
  if (isOgAddOnOffSale(id))
    return {
      chip: { text: words.addon.coming.chip, tone: "muted" },
      price: null,
      lines: words.addon.coming.lines,
    };
  return { chip: null, price: addOnPrice(id), lines: words.addon.lines };
}
