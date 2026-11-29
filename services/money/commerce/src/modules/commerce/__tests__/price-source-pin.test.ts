import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { regionalPlanPrice } from "../functions/region-price";

/*
 * What a family is charged follows the branch's region and currency (owner decision 2026-10-18),
 * never the buyer's location: no commerce source reads a geo / IP header or a client-sent country
 * to pick a price, and the price function takes no country at all.
 */

const here = dirname(fileURLToPath(import.meta.url));

describe("commerce prices ignore the buyer's location", () => {
  it("reads no request geo or IP anywhere", () => {
    const geo = /cf-ipcountry|x-forwarded-for|x-real-ip|geoip|x-vercel-ip|cf-connecting-ip/i;
    const offenders = readdirSync(here)
      .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
      .filter((f) => geo.test(readFileSync(join(here, f), "utf8")));
    expect(offenders).toEqual([]);
  });

  it("selects a price from plan, region and invoice currency only", () => {
    expect(regionalPlanPrice.length).toBe(3);
    const plan = { priceMinor: 100, currency: "AED", regionPrices: [] };
    expect(regionalPlanPrice(plan, null, "AED")).toEqual({ priceMinor: 100, currency: "AED" });
  });
});
