import type { GrowPriceCell, GrowPricesSection } from "@/lib/marketing/content";

/** One plan column of the add-ons matrix: its name and its own price from the plan catalogue. */
export interface MatrixPlan {
  name: string;
  price: GrowPriceCell | undefined;
}

/**
 * The add-ons matrix's head (owner round 3, screenshot 382): the add-on column, one column per plan
 * with the plan's price under its name (the section's `planPrices`, price tokens from the one plan
 * catalogue, never a typed amount), and the status column. Pure, so the head is tested without a
 * renderer.
 */
export function matrixHead(section: GrowPricesSection): {
  addOn: string;
  plans: MatrixPlan[];
  status: string | undefined;
} {
  const [addOn = "", ...rest] = section.columns;
  const names = rest.slice(0, -1);
  return {
    addOn,
    plans: names.map((name, i) => ({ name, price: section.planPrices?.[i] })),
    status: rest.at(-1),
  };
}

/** What a cell holds: included in the plan, a price, or not sold on the plan. */
export const cellKind = (cell: GrowPriceCell): NonNullable<GrowPriceCell["kind"]> =>
  cell.kind ?? "price";
