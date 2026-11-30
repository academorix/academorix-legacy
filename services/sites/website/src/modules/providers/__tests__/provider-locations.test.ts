import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { PROVIDERS } from "../functions/provider-catalogue.function";
import { LOCATION_FROM_SOURCE, locationSourceOf } from "../functions/provider-locations.function";
import { LOCATION_MAX } from "../functions/provider-rule.function";

/*
 * ACA-1088: every location read from a provider page names its source and the day it was read, fits the
 * provider row, and is the exact text migration 10 writes (so Ops can show the source next to it).
 */

const migration10 = readFileSync(
  join(__dirname, "../../../database/migrations", "10_provider_locations.up.sql"),
  "utf8",
);
const sqlText = (s: string) => `'${s.replaceAll("'", "''")}'`;

describe("provider processing locations (ACA-1088)", () => {
  it("covers the four providers of the decision: Resend, WhatsApp, Google Calendar and Intercom", () => {
    expect(Object.keys(LOCATION_FROM_SOURCE).sort()).toEqual([
      "google_calendar",
      "intercom",
      "resend",
      "whatsapp",
    ]);
  });

  it("each entry names https sources, a read date, and a location that fits the row", () => {
    for (const [key, f] of Object.entries(LOCATION_FROM_SOURCE)) {
      expect(f.sources.length, key).toBeGreaterThan(0);
      for (const s of f.sources) expect(s, key).toMatch(/^https:\/\/[a-z0-9.-]+\//);
      expect(f.readOn, key).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(Date.parse(f.readOn)), key).toBe(false);
      expect(f.location.trim(), key).toBe(f.location);
      expect([...f.location].length, key).toBeGreaterThan(0);
      expect([...f.location].length, key).toBeLessThanOrEqual(LOCATION_MAX);
    }
  });

  it("listed entries are providers in the catalogue; Intercom is not listed and has no provider", () => {
    const keys = new Set(PROVIDERS.map((p) => p.key));
    for (const [key, f] of Object.entries(LOCATION_FROM_SOURCE))
      expect(keys.has(key), key).toBe(f.listed);
    expect(LOCATION_FROM_SOURCE.intercom!.listed).toBe(false);
  });

  it("where a region can be chosen, the one closest to the UAE is recorded", () => {
    expect(LOCATION_FROM_SOURCE.resend!.location).toContain("eu-west-1");
    expect(LOCATION_FROM_SOURCE.whatsapp!.location).toContain("(AE)");
    expect(LOCATION_FROM_SOURCE.intercom!.location).toContain("eu-west-1");
    // Google Calendar offers no region choice.
    expect(LOCATION_FROM_SOURCE.google_calendar!.regionChoice).toBeNull();
  });

  it("migration 10 writes exactly the listed locations, only into rows nobody has written", () => {
    const entries = Object.entries(LOCATION_FROM_SOURCE);
    for (const [key, f] of entries.filter(([, e]) => e.listed)) {
      expect(migration10, key).toContain(`SET processing_location = ${sqlText(f.location)}`);
      expect(migration10, key).toContain(
        `WHERE key = '${key}' AND changed_by IS NULL AND processing_location IS NULL;`,
      );
    }
    for (const [key] of entries.filter(([, e]) => !e.listed))
      expect(migration10, key).not.toContain(`key = '${key}'`);
  });

  it("the source is shown only while the row still says the read value", () => {
    const resend = LOCATION_FROM_SOURCE.resend!;
    expect(locationSourceOf("resend", resend.location)).toEqual({
      sources: [...resend.sources],
      readOn: resend.readOn,
      regionChoice: resend.regionChoice,
      followUp: resend.followUp,
    });
    expect(locationSourceOf("resend", ` ${resend.location} `)?.readOn).toBe(resend.readOn);
    expect(locationSourceOf("resend", "United States")).toBeNull();
    expect(locationSourceOf("resend", null)).toBeNull();
    expect(locationSourceOf("stripe", "Ireland")).toBeNull();
    // Intercom has no row in Ops, so nothing is ever shown for it.
    expect(locationSourceOf("intercom", LOCATION_FROM_SOURCE.intercom!.location)).toBeNull();
  });
});
