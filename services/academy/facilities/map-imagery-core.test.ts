import { describe, expect, it } from "vitest";

import { ESRI_IMAGERY_STYLE, imageryAllowedFor, imageryStyleUrl } from "./map-imagery-core";

describe("imageryAllowedFor", () => {
  it("allows https on academorix.com and .online and their subdomains, and http on localhost", () => {
    for (const o of [
      "https://academorix.com",
      "https://app.academorix.com",
      "https://oryx.academorix.com/venue",
      "https://staging.academorix.online",
      "http://localhost:3200",
      "http://localhost",
    ])
      expect(imageryAllowedFor(o), o).toBe(true);
  });

  it("refuses every other host, a look-alike, a wrong scheme and anything that is not an address", () => {
    for (const o of [
      "https://evil.example",
      "https://academorix.com.evil.example",
      "https://notacademorix.com",
      "https://academorix.co",
      "http://app.academorix.com",
      "https://localhost:3200",
      "http://127.0.0.1:3200",
      "ftp://app.academorix.com",
      "not a url",
      "",
      null,
      undefined,
      `https://app.academorix.com/${"a".repeat(2100)}`,
    ])
      expect(imageryAllowedFor(o as never), String(o).slice(0, 40)).toBe(false);
  });
});

describe("imageryStyleUrl", () => {
  it("is the Esri imagery style with the key as the token, encoded", () => {
    const url = imageryStyleUrl("AAPK123+/=");
    expect(url).toBe(
      `https://basemapstyles-api.arcgis.com/arcgis/rest/services/styles/v2/styles/${ESRI_IMAGERY_STYLE}?token=AAPK123%2B%2F%3D`,
    );
  });
});
