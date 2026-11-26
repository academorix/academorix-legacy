import { validateSite } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { eliteSiteDocument, sameDoc } from "./demo-site";
import { buildDemoWorld } from "./demo-world";
import { demoSiteSeedAllowed, type SeedEnvironment } from "./policy";

/*
 * The Elite demo website (staging launch item) and the guard that keeps it out of production.
 * Pure: the document is built from the demo world alone; the seed block that publishes it is
 * tested against a running backend in tenancy/demo-world-site.test.ts.
 */

const env = (name: string, type: string, cloud: string): SeedEnvironment => ({ name, type, cloud });
const TERMS = "Elite Sports Academy terms of enrolment. Families pay each period in advance.";

describe("the Elite demo website document", () => {
  const world = buildDemoWorld(new Date("2026-11-25T10:00:00Z"));
  const doc = eliteSiteDocument(world, TERMS);

  it("passes the same validation a save does", () => {
    expect(validateSite(doc)).toEqual([]);
  });

  it("is the academy's own name, branches and terms — nothing the demo world does not hold", () => {
    const text = JSON.stringify(doc);
    expect(doc.pages.map((p) => p.path)).toEqual(["/", "/terms"]);
    expect(text).toContain(world.tenant.name);
    for (const b of world.branches) {
      expect(text).toContain(b.name);
      expect(text).toContain(b.address);
    }
    expect(text).toContain(TERMS);
    // No contact detail, price or link out is invented.
    expect(text).not.toMatch(/https?:|@|\+\d|AED|\d{4}-\d{2}-\d{2}/);
  });

  it("is the same document on every run (an idempotent seed compares it)", () => {
    expect(
      sameDoc(doc, eliteSiteDocument(buildDemoWorld(new Date("2027-01-01T00:00:00Z")), TERMS)),
    ).toBe(true);
  });
});

describe("sameDoc", () => {
  it("ignores key order (a jsonb read-back reorders keys) but not content", () => {
    expect(
      sameDoc(
        { a: 1, b: { c: [1, { y: 1, x: 2 }], d: 2 } },
        { b: { d: 2, c: [1, { x: 2, y: 1 }] }, a: 1 },
      ),
    ).toBe(true);
    expect(sameDoc({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameDoc({ l: [1, 2] }, { l: [2, 1] })).toBe(false);
  });
});

describe("demoSiteSeedAllowed (a demo site is published in staging, never in production)", () => {
  it("staging, local runs, dev and previews may", () => {
    // Staging by its exact seedable names only (ACA-2016): staging-gcp and staging-aws.
    expect(demoSiteSeedAllowed(env("staging-gcp", "development", "gcp"), "staging")).toBe(true);
    expect(demoSiteSeedAllowed(env("staging-aws", "production", "aws"), "staging")).toBe(true);
    expect(demoSiteSeedAllowed(env("local", "test", "local"), "test")).toBe(true);
    expect(demoSiteSeedAllowed(env("local", "development", "local"), "local")).toBe(true);
    expect(demoSiteSeedAllowed(env("dev", "development", "encore"), "staging")).toBe(true);
    expect(demoSiteSeedAllowed(env("pr-12", "ephemeral", "encore"), "staging")).toBe(true);
  });

  it("production never may, by environment name, type or envConfig name", () => {
    for (const e of [
      env("production", "production", "aws"),
      env("prod", "production", "encore"),
      env("prod", "development", "encore"),
      env("prod-aws", "production", "aws"),
    ])
      expect(demoSiteSeedAllowed(e, "production")).toBe(false);
    // Either check alone is enough: a staging-looking environment whose config says production,
    // and a production-looking one whose config says staging, are both refused.
    expect(demoSiteSeedAllowed(env("staging-gcp", "development", "gcp"), "production")).toBe(false);
    expect(demoSiteSeedAllowed(env("production", "production", "aws"), "staging")).toBe(false);
    expect(demoSiteSeedAllowed(env("staging-gcp", "development", "gcp"), " Production ")).toBe(
      false,
    );
  });

  it("an unknown environment never may", () => {
    expect(demoSiteSeedAllowed(env("ci", "test", "aws"), "staging")).toBe(false);
  });

  it("plain staging and staging look-alikes never may: they are not seedable (ACA-2016)", () => {
    expect(demoSiteSeedAllowed(env("staging", "development", "encore"), "staging")).toBe(false);
    expect(demoSiteSeedAllowed(env("staging", "production", "aws"), "staging")).toBe(false);
    expect(demoSiteSeedAllowed(env("staging-eu", "production", "gcp"), "staging")).toBe(false);
  });
});
