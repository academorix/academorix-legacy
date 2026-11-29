/*
 * ACA-2135 (train 20m e2e): the trial banner and Settings → Plan's status choose founding or trial
 * copy from the server's `trialKind`, in en / ar / ru, with the real catalogs. A founding academy
 * never reads "15-day trial", and the standard trial keeps "Your 15-day free trial ends in N days".
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { createTranslator } from "@academorix/i18n";
import ar from "@academorix/i18n/locales/ar.json";
import en from "@academorix/i18n/locales/en.json";
import ru from "@academorix/i18n/locales/ru.json";

import {
  longDate,
  trialBannerText,
  trialCopy,
  trialStatusText,
} from "../../src/components/dashboard/plan/trial-copy.ts";

const CATALOGS = { en, ar, ru };
const tr = (locale) => createTranslator({ locale, messages: CATALOGS[locale], fallback: en });

// A founding academy that signed up on 20 Nov 2026: its free months end on 20 Nov 2027.
const FOUNDING_END = "2027-11-20T09:00:00.000Z";
const founding = {
  status: "trialing",
  trialKind: "founding",
  trialEndsAt: FOUNDING_END,
  daysLeft: 365,
};
const standard = {
  status: "trialing",
  trialKind: "trial",
  trialEndsAt: "2026-12-05T09:00:00.000Z",
  daysLeft: 15,
};

/** Any wording of the 15-day trial, in the three languages. */
const FIFTEEN_DAY = /15-day|15 يومًا|15 дней/;

test("the copy choice is the server's trialKind, never the offer or the dates", () => {
  assert.deepEqual(trialCopy(founding), { kind: "founding", until: FOUNDING_END });
  assert.deepEqual(trialCopy(standard), { kind: "trial", daysLeft: 15 });
  // Absent on an older answer: the standard trial, as before.
  assert.deepEqual(trialCopy({ ...standard, trialKind: undefined }), {
    kind: "trial",
    daysLeft: 15,
  });
  assert.equal(trialCopy({ ...founding, status: "active" }), null);
  assert.equal(trialCopy({ ...founding, status: "read_only" }), null);
  assert.equal(trialCopy({ ...standard, daysLeft: null }).daysLeft, 0);
});

for (const locale of ["en", "ar", "ru"]) {
  const t = tr(locale);
  const date = longDate(FOUNDING_END, locale);

  test(`${locale}: a founding academy's banner names its free months and their end, never the 15-day trial`, () => {
    const text = trialBannerText(founding, t, locale);
    assert.equal(text, t("console.plan.founding.banner", { date }));
    assert.ok(text.includes(date), text);
    assert.ok(text.includes("2027") || text.includes("٢٠٢٧"), text);
    assert.doesNotMatch(text, FIFTEEN_DAY);
    assert.doesNotMatch(text, /365/);
    const status = trialStatusText(founding, t, locale);
    assert.ok(status.includes(date), status);
    assert.doesNotMatch(status, FIFTEEN_DAY);
  });

  test(`${locale}: the standard trial keeps the 15-day copy with the days left`, () => {
    const text = trialBannerText(standard, t, locale);
    assert.equal(
      text,
      t("console.plan.trial.banner", { days: t("console.plan.days", { count: 15 }) }),
    );
    assert.match(text, FIFTEEN_DAY);
    assert.doesNotMatch(text, /2027|٢٠٢٧/);
    assert.match(trialStatusText(standard, t, locale), FIFTEEN_DAY);
  });

  test(`${locale}: no trial, no copy; a founding trial without an end date still says founding`, () => {
    assert.equal(trialBannerText({ ...founding, status: "active" }, t, locale), null);
    assert.equal(trialStatusText({ ...standard, status: "read_only" }, t, locale), null);
    assert.equal(
      trialBannerText({ ...founding, trialEndsAt: null }, t, locale),
      t("console.plan.founding.bannerNoDate"),
    );
  });
}

test("the English wording is the owner's", () => {
  const t = tr("en");
  assert.equal(
    trialBannerText(founding, t, "en"),
    `Founding academy: free until ${longDate(FOUNDING_END, "en")}.`,
  );
  assert.equal(
    trialBannerText(standard, t, "en"),
    "Your 15-day free trial ends in 15 days. Choose a plan to keep working.",
  );
});
