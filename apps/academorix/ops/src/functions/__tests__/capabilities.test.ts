import assert from "node:assert/strict";
import { test } from "node:test";

import { canDo, capabilityFor, type OpsAction } from "../capabilities.function.ts";

const BILLING: OpsAction[] = [
  "trial",
  "plan",
  "credit",
  "coupon",
  "foundingOffer",
  "stackingException",
  "countryReview",
  "addOns",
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
  "safeguardingLead",
  "dslRota",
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

test("the website content capability offers the website pages and nothing else", () => {
  assert.equal(capabilityFor("website"), "website_content");
  assert.equal(canDo(["website_content"], "website"), true);
  for (const a of [...BILLING, ...CONFIG, ...SUPPORT])
    assert.equal(canDo(["website_content"], a), false, a);
  assert.equal(canDo(["support", "platform_config", "billing", "roster"], "website"), false);
});

test("no capabilities, or none read yet, offers nothing", () => {
  assert.equal(canDo([], "note"), false);
  assert.equal(canDo(undefined, "plan"), false);
  // `roster` implies nothing else.
  assert.equal(canDo(["roster"], "flags"), false);
});
