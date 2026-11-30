import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { CustomDomainView } from "@academorix/api";
import { contrastRatio, parseColor } from "@academorix/theming";

import { addressOf, groundOf, guardColour, nearestPassing, recordsToAdd } from "../guard-model";

describe("guardColour", () => {
  it("returns four checks for a colour and none for nonsense", () => {
    assert.equal(guardColour("#0e7c66").length, 4);
    assert.equal(guardColour("not a colour").length, 0);
    assert.equal(guardColour(null).length, 0);
  });

  it("flags a pale colour on the light ground with the reason and a passing shade", () => {
    const checks = guardColour("#f5f5a0");
    const mark = checks.find((c) => c.use === "mark" && c.mode === "light");
    assert.ok(mark && !mark.ok);
    assert.equal(mark.min, 3);
    assert.ok(mark.suggestion);
    const fixed = parseColor(mark.suggestion);
    assert.ok(fixed);
    const bg = groundOf("light", "mark");
    assert.ok(contrastRatio({ ...fixed, alpha: 1 }, bg, bg) >= 3 - 0.02);
  });

  it("passes a dark teal as a mark and as text on the light ground", () => {
    const light = guardColour("#0b5d4b").filter((c) => c.mode === "light");
    assert.ok(light.every((c) => c.ok));
    assert.ok(light.every((c) => c.suggestion === null));
  });

  it("never changes the colour it is given (only offers a shade)", () => {
    const before = "#f5f5a0";
    guardColour(before);
    assert.equal(before, "#f5f5a0");
  });

  it("a text check needs 4.5, a mark 3", () => {
    const checks = guardColour("#808080");
    assert.deepEqual(
      checks.map((c) => [c.use, c.min]),
      [
        ["mark", 3],
        ["mark", 3],
        ["text", 4.5],
        ["text", 4.5],
      ],
    );
  });
});

describe("nearestPassing", () => {
  it("is null for an unreadable colour", () => {
    assert.equal(nearestPassing("nonsense"), null);
    assert.equal(nearestPassing(null), null);
  });
  it("offers a shade for a failing colour", () => {
    assert.ok(nearestPassing("#f5f5a0"));
  });
});

const domain = (over: Partial<CustomDomainView>): CustomDomainView => ({
  id: "cdo_1" as CustomDomainView["id"],
  hostname: "app.club.example",
  purpose: "console",
  status: "pending",
  txtName: "",
  txtValue: "",
  lastProblem: null,
  lastCheckedAt: null,
  verifiedAt: null,
  createdAt: "2026-11-01T00:00:00Z",
  stage: "added",
  records: [
    { purpose: "ownership", type: "TXT", name: "_x", value: "v", status: "pending" },
    { purpose: "routing", type: "CNAME", name: "app", value: "t", status: "verified" },
  ],
  certificateIssuedAt: null,
  liveAt: null,
  certificateProblem: null,
  createdByName: null,
  addedByFormerMember: false,
  foundCname: null,
  certificateValidUntil: null,
  isMain: false,
  checkEveryMinutes: 5,
  checkingUntil: null,
  checkingPaused: false,
  health: null,
  ...over,
});

describe("addressOf", () => {
  it("is not set up with no domains", () => {
    assert.deepEqual(addressOf([]), { state: "none", domain: null });
  });
  it("reads each stage", () => {
    assert.equal(addressOf([domain({})]).state, "pending");
    assert.equal(addressOf([domain({ stage: "dns_verified" })]).state, "verified");
    assert.equal(addressOf([domain({ stage: "certificate_issued" })]).state, "verified");
    assert.equal(addressOf([domain({ stage: "live" })]).state, "live");
  });
  it("leads with the console address", () => {
    const site = domain({ purpose: "website", stage: "live", hostname: "club.example" });
    const con = domain({});
    assert.equal(addressOf([site, con]).domain?.hostname, "app.club.example");
  });
  it("lists only the records still to add", () => {
    assert.deepEqual(
      recordsToAdd(domain({})).map((r) => r.type),
      ["TXT"],
    );
  });
});
