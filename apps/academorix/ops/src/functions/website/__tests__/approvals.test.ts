import assert from "node:assert/strict";
import { test } from "node:test";

import type { CatalogueVersion, WebsitePromotion } from "@academorix/api";

import {
  buildQueue,
  checksSummary,
  hasTypedPrice,
  priceKeyLabel,
  priceValueText,
  promotionChecks,
  promotionDiff,
  relativeAge,
} from "../approvals.function.ts";
import { humanId } from "../names.function.ts";

const promo = (over: Partial<WebsitePromotion> = {}): WebsitePromotion => ({
  id: "p1",
  key: "yearly",
  revision: 1,
  revisionOf: null,
  name: "Yearly billing",
  kind: "pricing_callout",
  copy: {
    en: { tag: "Yearly", text: "Pay yearly." },
    ar: { tag: "سنوي", text: "ادفع سنويًا." },
    ru: { tag: "Год", text: "Платите." },
  },
  linkHref: "/pricing",
  targets: { mode: "paths", groups: [], paths: ["/pricing"], excludePaths: [] },
  startsAt: "2026-11-24T00:00:00.000Z",
  endsAt: "2026-12-07T19:59:00.000Z",
  priority: 2,
  liveSource: "none",
  offerKey: "",
  state: "submitted",
  shownState: "submitted",
  missingLocales: [],
  rejectionReason: null,
  supersededAt: null,
  createdBy: "usr_a",
  createdAt: "2026-11-15T04:00:00.000Z",
  updatedAt: "2026-11-15T04:10:00.000Z",
  submittedBy: "usr_a",
  submittedAt: "2026-11-15T04:10:00.000Z",
  approvedBy: null,
  approvedAt: null,
  pausedAt: null,
  endedAt: null,
  endedBy: null,
  clash: null,
  canApprove: true,
  ...over,
});

const version = (over: Partial<CatalogueVersion> = {}): CatalogueVersion => ({
  version: 2,
  state: "submitted",
  shownState: "submitted",
  basedOn: 1,
  note: null,
  effectiveAt: null,
  rejectionReason: null,
  createdBy: "usr_b",
  createdAt: "2026-11-14T13:00:00.000Z",
  updatedAt: "2026-11-14T13:30:00.000Z",
  submittedBy: "usr_b",
  submittedAt: "2026-11-14T13:30:00.000Z",
  approvedBy: null,
  approvedAt: null,
  scheduledBy: null,
  scheduledAt: null,
  canApprove: true,
  ...over,
});

test("the queue splits waiting for me, I asked and decided", () => {
  const q = buildQueue({
    promotions: [
      promo({ id: "p1" }),
      promo({ id: "p2", canApprove: false, submittedAt: "2026-11-15T06:48:00.000Z" }),
      promo({
        id: "p3",
        state: "approved",
        shownState: "live",
        approvedAt: "2026-11-14T10:00:00.000Z",
      }),
      promo({ id: "p4", state: "draft", shownState: "draft" }),
    ],
    versions: [version({ canApprove: true })],
    canEditPromotions: true,
    canEditCatalogue: true,
  });
  assert.deepEqual(
    q.waiting.map((i) => i.id),
    ["price:2", "promotion:p1"],
  );
  assert.deepEqual(
    q.asked.map((i) => i.id),
    ["promotion:p2"],
  );
  assert.equal(q.asked[0]?.mine, true);
  assert.deepEqual(
    q.decided.map((i) => i.id),
    ["promotion:p3"],
  );
});

test("a request the viewer cannot approve and may not write is not theirs", () => {
  const q = buildQueue({
    promotions: [promo({ canApprove: false })],
    versions: [],
    canEditPromotions: false,
    canEditCatalogue: false,
  });
  assert.equal(q.asked[0]?.mine, false);
});

test("a revision is compared with the live one it replaces", () => {
  const live = promo({ id: "live", state: "approved", shownState: "live", canApprove: false });
  const next = promo({
    id: "next",
    revisionOf: "live",
    revision: 2,
    endsAt: "2026-12-14T19:59:00.000Z",
    copy: { ...live.copy, en: { tag: "Yearly", text: "Pay yearly and save." } },
  });
  const q = buildQueue({
    promotions: [live, next],
    versions: [],
    canEditPromotions: true,
    canEditCatalogue: true,
  });
  const item = q.waiting[0];
  assert.equal(item?.kind, "promotion");
  const diff = promotionDiff(item?.kind === "promotion" ? item.previous : null, next);
  assert.deepEqual(
    diff.changes.map((c) => c.id),
    ["en.text", "endsAt"],
  );
  assert.ok(diff.unchanged.includes("priority"));
  assert.ok(diff.unchanged.includes("tag"));
  assert.ok(!diff.unchanged.includes("text"));
});

test("a new promotion lists everything it sets as added", () => {
  const diff = promotionDiff(null, promo());
  assert.ok(diff.changes.every((c) => c.before === null));
  assert.ok(diff.changes.some((c) => c.id === "ar.text"));
  assert.equal(diff.unchanged.length, 0);
});

test("checks: words in every language, no clash, no typed price", () => {
  assert.deepEqual(
    promotionChecks(promo()).map((c) => c.ok),
    [true, true, true],
  );
  const bad = promo({
    missingLocales: ["ar"],
    clash: { winning: false, clashesWith: ["other"] },
    copy: { en: { text: "Only AED 449 a month" } },
  });
  assert.deepEqual(
    promotionChecks(bad).map((c) => c.ok),
    [false, false, false],
  );
  assert.equal(hasTypedPrice("Pay {price} a month"), false);
  assert.equal(hasTypedPrice("449 AED a month"), true);
  assert.deepEqual(checksSummary([{ ok: true }, { ok: false }]), {
    passing: 1,
    total: 2,
    failing: [{ ok: false }],
  });
});

test("a catalogue key reads as words and money stays in minor units", () => {
  assert.deepEqual(priceKeyLabel("addOns.ownDomain.monthly.AED"), {
    label: "add ons · own domain · monthly",
    currency: "AED",
  });
  const money = (m: number, c: string) => `${c} ${(m / 100).toFixed(2)}`;
  assert.equal(priceValueText({ currency: "AED" }, 2900, money), "AED 29.00");
  assert.equal(priceValueText({ currency: null }, "2027-01-31", money), "2027-01-31");
  assert.equal(priceValueText({ currency: "AED" }, null, money), null);
});

test("age in short words", () => {
  const now = Date.parse("2026-11-15T12:00:00.000Z");
  // The board's queue rows: a number and a short unit, no "ago".
  assert.equal(relativeAge("2026-11-15T11:55:00.000Z", now, "en"), "5 min");
  assert.equal(relativeAge("2026-11-14T19:00:00.000Z", now, "en"), "17 hr");
  assert.equal(relativeAge("2026-11-12T12:00:00.000Z", now, "en"), "3 days");
  assert.equal(relativeAge("2026-11-15T11:59:50.000Z", now, "en"), "now");
});

test("a catalogue key with words shows names, never raw ids (en and ar stubs)", () => {
  const words = {
    word: (s: string) =>
      ({ monthly: "Monthly", amount: "Price", trialDays: "Trial days", maxGrants: "Places" })[s],
    plan: (id: string) => (id === "pro" ? "Pro" : humanId(id)),
    addOn: (id: string) => humanId(id),
  };
  assert.deepEqual(priceKeyLabel("plans.pro.monthly.AED", words), {
    label: "Pro · Monthly",
    currency: "AED",
  });
  assert.equal(
    priceKeyLabel("addOns.white_label.perPlan.pro.amount.SAR", words).label,
    "White label · Pro · Price",
  );
  assert.equal(priceKeyLabel("trial.days", words).label, "Trial days");
  assert.equal(
    priceKeyLabel("foundingOffers.founding.maxGrants", words).label,
    "Founding offers · Founding · Places",
  );
  // A segment with no word reads as words, not as a dotted id.
  assert.equal(
    priceKeyLabel("meters.ai_credits.overage.AED", words).label,
    "Meters · Ai credits · Overage",
  );
});
