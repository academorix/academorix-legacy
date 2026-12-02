import { serviceSources } from "#lib/source-tree";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * ACA-1543 (move 1): billing reads the stored catalogue. The domain readers default to the CODE's
 * price books, founding offers and trial, so a call that forgets to pass the billing catalogue would
 * silently charge from the code again. This guard reads this service's source and fails on such a call.
 * (The parity of the stored catalogue with the code is `billing-catalogue.test.ts` in the domain package.)
 *
 * ACA-2135 (owner swap, 23 Nov): the founding offer's terms are the Ops-global settings, read through
 * `foundingTerms()`, no longer the catalogue's offers. Its readers take those terms last instead, and
 * the code's own terms (`FOUNDING_OFFER_DEFAULTS`) are read only as `foundingTerms`' fallback.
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
  // (key, held, terms): the settings' terms; omitted, the code's defaults would apply.
  offerGrantRefusal: 3,
  chargeQuote: 5,
  planPrices: 4,
  // (key, market, grantedAt, now, terms, extra): the settings' terms and the notice / trial end.
  offerWire: 6,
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
  const files = serviceSources(__dirname);

  it("every reader call passes the billing catalogue's list (or offers, or trial length)", () => {
    const bad: string[] = [];
    for (const f of files) {
      const src = strip(readFileSync(f, "utf8"));
      for (const [name, args] of Object.entries(READERS)) {
        const re = new RegExp(`(?<![\\w.])${name}\\(`, "g");
        for (let m = re.exec(src); m; m = re.exec(src)) {
          // The function's own declaration is not a call.
          if (/export (async )?function\s*$/.test(src.slice(Math.max(0, m.index - 20), m.index)))
            continue;
          const n = argCount(src, m.index + name.length);
          if (n !== args)
            bad.push(
              `${f.slice(f.lastIndexOf("/") + 1)}: ${name}(…) has ${n} arguments, expected ${args}`,
            );
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("no founding-offer, price-book or trial constant is read straight from the code", () => {
    const bad: string[] = [];
    for (const f of files) {
      if (f.endsWith("/plans.action.ts")) continue; // the code's trial length is the fallback for a trial made without one
      const src = strip(readFileSync(f, "utf8"));
      for (const name of [
        "FOUNDING_OFFERS",
        "PRICE_BOOK_VERSIONS",
        "TRIAL_DAYS",
        // ACA-2135: the code's founding terms; `isFoundingOfferKey` now only matches the one stored key.
        "FOUNDING_OFFER_DEFAULTS",
      ])
        if (new RegExp(`\\b${name}\\b`).test(src))
          bad.push(`${f.slice(f.lastIndexOf("/") + 1)}: ${name}`);
    }
    // founding-terms.service.ts falls back to the code's terms only when the settings can't be read.
    expect(bad).toEqual(["founding-terms.service.ts: FOUNDING_OFFER_DEFAULTS"]);
  });
});
