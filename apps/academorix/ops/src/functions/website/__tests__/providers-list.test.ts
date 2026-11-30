import assert from "node:assert/strict";
import { test } from "node:test";

import type { WebsiteProvider } from "@academorix/api";

import {
  filterProviders,
  formFromProvider,
  formProblems,
  groupProviders,
  missingWording,
  ownerGaps,
  providerCounts,
  providerInput,
  providersCsv,
  trustList,
  wordingFor,
} from "../providers-list.function.ts";

const provider = (over: Partial<WebsiteProvider>): WebsiteProvider => ({
  key: "stripe",
  name: "Stripe",
  group: "payments",
  productStatus: "live",
  statusSource: "integrations:stripe",
  ownerRule: null,
  disagreesWithOwner: false,
  showOnSite: true,
  wording: { en: "Pay by card, secured by Stripe." },
  subprocessor: false,
  subprocessorLock: null,
  subprocessorEvidence: null,
  processingLocation: null,
  purpose: {},
  changedBy: null,
  changedAt: null,
  ...over,
});

const list = [
  provider({}),
  provider({
    key: "unifonic",
    name: "Unifonic",
    group: "messaging",
    subprocessor: true,
    subprocessorLock: "from_code",
    wording: { en: "Text messages through Unifonic." },
  }),
  provider({
    key: "odoo",
    name: "Odoo",
    group: "accounting",
    productStatus: "coming",
    wording: { en: "Sync your books with Odoo." },
  }),
  provider({
    key: "aws",
    name: "AWS",
    group: "infrastructure",
    subprocessor: true,
    processingLocation: "UAE",
    purpose: { en: "Storage" },
    wording: { en: "Hosted in the UAE on AWS." },
  }),
];

test("counts, groups in the endpoint's order, filters", () => {
  assert.deepEqual(providerCounts(list), { total: 4, subprocessors: 2, coming: 1, groups: 4 });
  assert.deepEqual(
    groupProviders(list, ["messaging", "payments", "accounting"]).map((g) => g.group),
    ["messaging", "payments", "accounting", "infrastructure"],
  );
  assert.equal(filterProviders(list, { query: "", view: "subprocessors", group: null }).length, 2);
  assert.equal(filterProviders(list, { query: "", view: "coming", group: null }).length, 1);
  assert.equal(filterProviders(list, { query: "secured", view: "all", group: null }).length, 1);
  assert.equal(filterProviders(list, { query: "paypal", view: "all", group: null }).length, 0);
  assert.equal(filterProviders(list, { query: "", view: "all", group: "payments" }).length, 1);
});

test("owner gaps are the subprocessors with no location or purpose", () => {
  assert.deepEqual(ownerGaps(list), [
    { key: "unifonic", name: "Unifonic", missing: ["location", "purpose"] },
  ]);
  assert.equal(trustList(list).length, 2);
});

test("Stripe and Cloudflare: subprocessors with no known location stay in the owner gaps until it is filled", () => {
  const stripe = provider({
    key: "stripe",
    subprocessor: true,
    purpose: { en: "Processes card payments and payouts for academies." },
  });
  const cloudflare = provider({
    key: "cloudflare",
    name: "Cloudflare",
    group: "infrastructure",
    subprocessor: true,
    purpose: { en: "Delivers and protects the Academorix website." },
  });
  assert.deepEqual(ownerGaps([stripe, cloudflare]), [
    { key: "stripe", name: "Stripe", missing: ["location"] },
    { key: "cloudflare", name: "Cloudflare", missing: ["location"] },
  ]);
  // A location is never invented: once the owner fills it, the gap closes.
  assert.deepEqual(ownerGaps([{ ...stripe, processingLocation: "Ireland" }, cloudflare]), [
    { key: "cloudflare", name: "Cloudflare", missing: ["location"] },
  ]);
  // A provider that is not marked as a subprocessor is never listed as one of ours.
  assert.equal(trustList([provider({ key: "zendesk", name: "Zendesk" })]).length, 0);
});

test("wording falls back to English, then the name", () => {
  assert.equal(wordingFor(list[0]!, "ar"), "Pay by card, secured by Stripe.");
  assert.equal(wordingFor(provider({ wording: {}, name: "Odoo" }), "en"), "Odoo");
});

test("the edit sends only what changed, and never a locked flag", () => {
  const p = list[1]!;
  const f = formFromProvider(p);
  assert.equal(providerInput(p, f), null);
  const next = {
    ...f,
    subprocessor: false,
    processingLocation: " UAE ",
    wording: { ...f.wording, ar: "نص" },
  };
  assert.deepEqual(providerInput(p, next), {
    wording: { en: "Text messages through Unifonic.", ar: "نص" },
    processingLocation: "UAE",
  });
});

test("a subprocessor needs a location and an English purpose; long text is refused", () => {
  const f = formFromProvider(provider({ subprocessor: true }));
  assert.deepEqual(formProblems(f), ["location", "purpose"]);
  assert.deepEqual(formProblems({ ...f, subprocessor: false }), []);
  assert.deepEqual(
    formProblems({ ...f, subprocessor: false, wording: { ...f.wording, ru: "x".repeat(81) } }),
    ["wordingLong"],
  );
  assert.deepEqual(missingWording(f), ["ar", "ru"]);
});

test("the export has a header and one row per provider", () => {
  assert.equal(providersCsv(list).split("\r\n").length, 5);
});
