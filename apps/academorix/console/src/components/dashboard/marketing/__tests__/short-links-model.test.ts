import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  campaignSlug,
  scanSeries,
  shortLinkFormErrors,
  toShortLinkInput,
  utmFor,
  type ShortLinkFormValues,
} from "../short-links-model";

const base: ShortLinkFormValues = {
  label: "Summer camp poster",
  targetUrl: "https://elite.academorix.com/camp",
  placement: "poster",
  campaign: "",
  expiresOn: "",
  idempotencyKey: "k1",
};

describe("short link form", () => {
  it("slugs a campaign to the UTM convention", () => {
    assert.equal(campaignSlug("  Summer Camp 2026! "), "summer-camp-2026");
    assert.equal(campaignSlug("Été"), "ete");
    assert.equal(campaignSlug("صيف"), "");
    assert.equal(campaignSlug("a".repeat(50)).length, 40);
  });

  it("derives the medium from the placement", () => {
    assert.deepEqual(utmFor("whatsapp", "Open Day"), {
      source: "whatsapp",
      medium: "message",
      campaign: "open-day",
    });
    assert.equal(utmFor("poster", ""), undefined);
    assert.equal(utmFor("billboard", "x"), undefined);
  });

  it("builds the create input with UTM and end-of-day expiry", () => {
    assert.deepEqual(toShortLinkInput({ ...base, campaign: "Camp", expiresOn: "2026-12-31" }), {
      idempotencyKey: "k1",
      label: "Summer camp poster",
      targetUrl: "https://elite.academorix.com/camp",
      utm: { source: "poster", medium: "print", campaign: "camp" },
      expiresAt: "2026-12-31T23:59:59.000Z",
    });
    assert.deepEqual(Object.keys(toShortLinkInput(base)).sort(), [
      "idempotencyKey",
      "label",
      "targetUrl",
    ]);
  });

  it("rejects bad targets, short labels, non-Latin campaigns and past expiry", () => {
    assert.deepEqual(shortLinkFormErrors(base, "2026-10-18"), {});
    assert.deepEqual(
      shortLinkFormErrors(
        {
          ...base,
          label: "x",
          targetUrl: "javascript:alert(1)",
          campaign: "صيف",
          expiresOn: "2026-10-17",
        },
        "2026-10-18",
      ),
      { label: true, targetUrl: true, campaign: true, expiresOn: true },
    );
  });
});

describe("scan series", () => {
  it("fills missing days with zero, oldest first, across a month boundary", () => {
    assert.deepEqual(
      scanSeries(
        [
          { day: "2026-09-30", scans: 4 },
          { day: "2026-10-02", scans: 1 },
        ],
        4,
        "2026-10-02",
      ),
      [
        { day: "2026-09-29", scans: 0 },
        { day: "2026-09-30", scans: 4 },
        { day: "2026-10-01", scans: 0 },
        { day: "2026-10-02", scans: 1 },
      ],
    );
  });

  it("drops counters outside the window", () => {
    assert.deepEqual(scanSeries([{ day: "2026-01-01", scans: 9 }], 1, "2026-10-02"), [
      { day: "2026-10-02", scans: 0 },
    ]);
  });
});
