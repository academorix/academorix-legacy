import assert from "node:assert/strict";
import { test } from "node:test";

import { INTERIM_REGION_REGISTRY } from "@academorix/domain";

import { interimBanner } from "../interim-banner.function.ts";

const KEY = "residency.interimEu";
const row = (d: boolean, o: boolean | null) => ({ key: KEY, default: d, override: o });
const paris = INTERIM_REGION_REGISTRY.find((r) => r.key === "eu-interim")!;

test("no banner before the flag list is read, or while the flag is off", () => {
  assert.equal(interimBanner(undefined), null);
  assert.equal(interimBanner([]), null);
  assert.equal(interimBanner([row(false, null)]), null);
  assert.equal(interimBanner([row(false, false)]), null);
  assert.equal(interimBanner([{ key: "other", default: true, override: true }]), null);
});

test("the banner shows when the host rule holds the flag on, or an operator stored it ON", () => {
  assert.equal(interimBanner([row(true, null)]), paris);
  // a stored OFF does not turn it off where the host rule holds it (config forces it on)
  assert.equal(interimBanner([row(true, false)]), paris);
  assert.equal(interimBanner([row(false, true)]), paris);
});

test("the banner's words are the registry's notice, verbatim", () => {
  assert.equal(
    interimBanner([row(true, null)])?.notice,
    "INTERIM EU HOSTING (eu-west-3): no real academy or child data until the owner signs the interim wording (FIG-88)",
  );
});
