import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * ACA-1543 (move 1): billing reads the stored catalogue. The domain readers default to the CODE's
 * price books, founding offers and trial, so a call that forgets to pass the billing catalogue would
 * silently charge from the code again. This guard reads this service's source and fails on such a call.
 * (The parity of the stored catalogue with the code is `billing-catalogue.test.ts` in the domain package.)
 */

/** Reader → the number of arguments a call must pass (the last one is the catalogue's list). */
const READERS: Readonly<Record<string, number>> = {
  priceQuote: 4,
  quotedMonthlyMinor: 3,
  quotedPeriodMinor: 4,
  quoteOnBook: 3,
  quoteForPlanChange: 5,
  priceBookVersionAt: 2,
  quotableVersionAt: 4,
  foundingOffer: 2,
  offerGrantRefusal: 4,
  chargeQuote: 5,
  planPrices: 4,
  offerWire: 5,
  newTrial: 2,
};

/** Top-level argument count of the call whose "(" is at `open` (a trailing comma is not an argument). */
function argCount(src: string, open: number): number {
  let depth = 0;
  let count = 0;
  let last = "";
  for (let i = open; i < src.length; i++) {
    const c = src[i]!;
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) {
      depth--;
      if (depth === 0) return last === "" ? 0 : last === "," ? count : count + 1;
    } else if (depth === 1 && c === ",") count++;
    if (depth >= 1 && c !== "(" && !/\s/.test(c)) last = c;
    else if (depth >= 1 && c === "(" && i > open) last = c;
  }
  return -1;
}

const strip = (src: string): string =>
  src.replace(/\/\*[\s\S]*?\*\//g, (m) => " ".repeat(m.length)).replace(/\/\/[^\n]*/g, "");

describe("tenancy charges from the billing catalogue", () => {
  const files = readdirSync(__dirname).filter((f) => f.endsWith(".ts") && !f.includes(".test."));

  it("every reader call passes the billing catalogue's list (or offers, or trial length)", () => {
    const bad: string[] = [];
    for (const f of files) {
      const src = strip(readFileSync(join(__dirname, f), "utf8"));
      for (const [name, args] of Object.entries(READERS)) {
        const re = new RegExp(`(?<![\\w.])${name}\\(`, "g");
        for (let m = re.exec(src); m; m = re.exec(src)) {
          // The function's own declaration is not a call.
          if (/export (async )?function\s*$/.test(src.slice(Math.max(0, m.index - 20), m.index)))
            continue;
          const n = argCount(src, m.index + name.length);
          if (n !== args) bad.push(`${f}: ${name}(…) has ${n} arguments, expected ${args}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("no founding-offer, price-book or trial constant is read straight from the code", () => {
    const bad: string[] = [];
    for (const f of files) {
      if (f === "plans.ts" || f === "trial-reminder-rule.ts") continue; // the code's trial length is the default of `dueReminder`
      const src = strip(readFileSync(join(__dirname, f), "utf8"));
      for (const name of [
        "FOUNDING_OFFERS",
        "PRICE_BOOK_VERSIONS",
        "TRIAL_DAYS",
        "isFoundingOfferKey",
      ])
        if (new RegExp(`\\b${name}\\b`).test(src)) bad.push(`${f}: ${name}`);
    }
    // founding-grants.ts keeps FOUNDING_OFFERS only as the default of `offerRefusalMessage`.
    expect(bad).toEqual(["founding-grants.ts: FOUNDING_OFFERS"]);
  });
});
