/**
 * A plan card's price line as its parts (PAGE-TYPES 22: a plan's price on its card is a big figure):
 * the word before it ("from"), the figure with its currency code ("AED 249.00") and what follows it
 * ("a month · no VAT"). The line comes formatted from the price book, in the page's language; this
 * only cuts it where the amount starts and ends, so no word is ever made up here. A line with no
 * amount in it has no figure (`figure` is undefined) and is shown as it is. Pure, so it is tested
 * without a renderer.
 */
export interface PlanPrice {
  lead?: string;
  figure?: string;
  note?: string;
}

/**
 * An amount: an optional ISO currency code, the digits (Latin, with grouping and decimals), an
 * optional code after them ("249.00 AED" in the languages that put it there).
 */
const AMOUNT = /(?:[A-Z]{3}\s?)?\d[\d,.\u066B\u066C\u00A0\u202F]*(?:\s?[A-Z]{3}(?![A-Za-z]))?/u;

/** Spaces and a middle dot between the figure and the words round it; a "/month" keeps its slash. */
const EDGE = /^[\s\u00B7]+|[\s\u00B7]+$/gu;

export function planPrice(line: string): PlanPrice {
  const m = AMOUNT.exec(line);
  if (!m) return {};
  const figure = m[0].trim();
  const lead = line.slice(0, m.index).replace(EDGE, "");
  const note = line.slice(m.index + m[0].length).replace(EDGE, "");
  return {
    ...(lead ? { lead } : {}),
    figure,
    ...(note ? { note } : {}),
  };
}
