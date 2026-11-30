import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { adPixelConfig } from "../../src/functions/ad-pixels.function.ts";

const IDS = {
  NEXT_PUBLIC_META_PIXEL_ID: "1234567890",
  NEXT_PUBLIC_GOOGLE_ADS_ID: "AW-1",
  NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL: "label",
  NEXT_PUBLIC_SNAP_PIXEL_ID: "snap-1",
  NEXT_PUBLIC_TIKTOK_PIXEL_ID: "tt-1",
  NEXT_PUBLIC_LINKEDIN_PARTNER_ID: "li-1",
  NEXT_PUBLIC_LINKEDIN_SIGNUP_CONVERSION_ID: "42",
};
const NAMES = Object.keys(IDS).map((k) => k.replace("NEXT_PUBLIC_", ""));

describe("advertising pixels (G13, ACA-2109: none in production for the pilot)", () => {
  it("production reads no pixel id and offers no Advertising choice, even with every id set", () => {
    const c = adPixelConfig({ NODE_ENV: "production", ...IDS });
    assert.deepEqual(c, { offerAdvertising: false });
  });

  it("with no adapter built there is no script to load whether or not consent is given", () => {
    // analytics.tsx builds each ad adapter only from these values; consent (granted or not) can
    // only switch on an adapter that exists.
    const c = adPixelConfig({ NODE_ENV: "production", ...IDS });
    for (const k of [
      "metaPixelId",
      "googleAdsId",
      "googleAdsSignupLabel",
      "snapPixelId",
      "tiktokPixelId",
      "linkedInPartnerId",
      "linkedInSignupConversionId",
    ])
      assert.equal(c[k], undefined, k);
  });

  it("other environments keep them (each with its own Advertising yes)", () => {
    const c = adPixelConfig({ NODE_ENV: "development", ...IDS });
    assert.equal(c.metaPixelId, "1234567890");
    assert.equal(c.snapPixelId, "snap-1");
    assert.equal(c.tiktokPixelId, "tt-1");
    assert.equal(c.linkedInPartnerId, "li-1");
    assert.equal(c.linkedInSignupConversionId, 42);
    assert.equal(c.offerAdvertising, true);
    assert.equal(adPixelConfig({ NODE_ENV: "development" }).offerAdvertising, false);
    assert.equal(
      adPixelConfig({ NODE_ENV: "development", NEXT_PUBLIC_TIKTOK_PIXEL_ID: "tt" })
        .offerAdvertising,
      true,
    );
  });

  it("nothing else reads the pixel env names, so the rule cannot be bypassed", () => {
    const src = readFileSync(
      new URL("../../src/components/analytics/analytics.tsx", import.meta.url),
      "utf8",
    );
    const direct = src.match(
      new RegExp(`process\\.env\\.NEXT_PUBLIC_(${NAMES.join("|")})\\b`, "g"),
    );
    assert.equal(direct?.length, NAMES.length, "only the values handed to adPixelConfig");
    assert.match(src, /adPixelConfig\(/);
    assert.doesNotMatch(
      src,
      /(metaPixel|googleAds|snapPixel|tiktokPixel|linkedInInsight)Adapter\([^)]*process\.env/,
    );
  });
});
