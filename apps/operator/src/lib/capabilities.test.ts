import assert from "node:assert/strict";
import { test } from "node:test";

import { canDo, capabilityFor, type OpsAction } from "./capabilities.ts";

const BILLING: OpsAction[] = [
  "trial",
  "plan",
  "credit",
  "coupon",
  "foundingOffer",
  "countryReview",
];
const CONFIG: OpsAction[] = ["flags", "platformSettings", "announcement"];
const SUPPORT: OpsAction[] = [
  "accessRequest",
  "ownerEmail",
  "live",
  "suspend",
  "reinstate",
  "erasure",
  "note",
];

test("support alone is no longer offered flags, the banner or billing", () => {
  for (const a of [...BILLING, ...CONFIG]) assert.equal(canDo(["support"], a), false, a);
  for (const a of SUPPORT) assert.equal(canDo(["support"], a), true, a);
});

test("each new capability offers exactly its own actions", () => {
  for (const a of BILLING) assert.equal(capabilityFor(a), "billing");
  for (const a of CONFIG) assert.equal(capabilityFor(a), "platform_config");
  for (const a of [...CONFIG, ...SUPPORT]) assert.equal(canDo(["billing"], a), false, a);
  for (const a of [...BILLING, ...SUPPORT]) assert.equal(canDo(["platform_config"], a), false, a);
  assert.equal(canDo(["billing", "platform_config"], "plan"), true);
  assert.equal(canDo(["billing", "platform_config"], "flags"), true);
});

test("no capabilities, or none read yet, offers nothing", () => {
  assert.equal(canDo([], "note"), false);
  assert.equal(canDo(undefined, "plan"), false);
  // `roster` implies nothing else.
  assert.equal(canDo(["roster"], "flags"), false);
});
