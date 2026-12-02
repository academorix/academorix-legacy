import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { SITE_ACADEMIES } from "../../../../../../platform/service-kit/seed/site-world";
import {
  commerceSeedSkip,
  isSeedMarker,
  SEED_DISCOUNT,
  SEED_KIT,
  SEED_PRODUCTS,
} from "../actions/dev-seed-plan";

/*
 * Commerce's demo seed (./dev-seed.ts) and the demo world's money area: `seed:dev` stopped at
 * area.money (286 of 328 tables seeded) because the tenancy step's website had already made the
 * academy's camp product, so "the academy has products" skipped the whole commerce seed and the
 * money area found no WELCOME10 discount and no session pack. The full every-table check is the
 * opt-in demo world coverage test (services/platform/service-kit/seed/__tests__/coverage.test.ts, SEED_COVERAGE=1); this is
 * the fast guard on the gate and on what the money area reads from the seed.
 */

/** The products the website step makes before commerce's seed runs (camps, by academy). */
const websiteProducts = SITE_ACADEMIES.flatMap((s) =>
  (s.offers?.camps ?? []).map((c) => ({ slug: s.slug, kind: "camp", name: c.name })),
);

describe("commerce demo seed gate", () => {
  it("seeds an academy whose only products are the website step's camps", () => {
    expect(websiteProducts.length).toBeGreaterThan(0);
    for (const slug of new Set(websiteProducts.map((p) => p.slug))) {
      const mine = websiteProducts.filter((p) => p.slug === slug);
      expect(
        commerceSeedSkip({
          root: slug,
          membershipInvoices: 4,
          markerProducts: mine.filter(isSeedMarker).length,
        }),
        `${slug}: ${mine.map((p) => p.name).join(", ")}`,
      ).toBeNull();
    }
  });

  it("leaves an academy alone once the seed's own kit is there (a rerun makes nothing twice)", () => {
    expect(isSeedMarker(SEED_KIT)).toBe(true);
    expect(commerceSeedSkip({ root: "elite", membershipInvoices: 4, markerProducts: 1 })).toBe(
      "already_seeded",
    );
  });

  it("waits for the academy's root and its first membership invoices", () => {
    expect(commerceSeedSkip({ root: null, membershipInvoices: 4, markerProducts: 0 })).toBe(
      "no_root",
    );
    expect(commerceSeedSkip({ root: "elite", membershipInvoices: 0, markerProducts: 0 })).toBe(
      "no_membership_invoices",
    );
  });

  it("only the kit is the marker: the pack, the event and any camp are not", () => {
    expect(SEED_PRODUCTS.filter(isSeedMarker)).toEqual([SEED_KIT]);
    expect(isSeedMarker({ kind: "camp", name: SEED_KIT.name })).toBe(false);
    expect(isSeedMarker({ kind: "kit", name: "Away kit" })).toBe(false);
  });
});

describe("what the money area reads from the commerce seed", () => {
  const money = readFileSync(
    path.resolve(
      import.meta.dirname,
      "../../../../../../platform/tenancy/src/database/seeders/demo-world-money.seeder.ts",
    ),
    "utf8",
  );

  it("the WELCOME10 kit order: the code exists and applies to the kit", () => {
    expect(money).toContain(`d.code === "${SEED_DISCOUNT.code}"`);
    expect(money).toContain(`p.kind === "${SEED_KIT.kind}" && p.active`);
    expect(SEED_DISCOUNT.appliesTo).toContain(SEED_KIT.kind);
    expect(SEED_DISCOUNT.maxRedemptions).toBeGreaterThan(0);
  });

  it("Sara's 5-pack: an active session pack of five sessions the code also applies to", () => {
    expect(money).toContain(`p.kind === "session_pack" && p.active`);
    const pack = SEED_PRODUCTS.find((p) => p.kind === "session_pack");
    expect(pack?.sessions).toBe(5);
    expect(SEED_DISCOUNT.appliesTo).toContain("session_pack");
  });

  it("every product has a distinct idempotency key part and a whole minor-unit price", () => {
    expect(new Set(SEED_PRODUCTS.map((p) => p.what)).size).toBe(SEED_PRODUCTS.length);
    for (const p of SEED_PRODUCTS) expect(Number.isInteger(p.priceMinor)).toBe(true);
  });
});
