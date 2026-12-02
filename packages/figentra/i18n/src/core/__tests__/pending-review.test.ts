/**
 * @file pending-review.test.ts
 * @description ACA-2987 c2 (CTO, 1 Dec 2026): a consent or legal key whose translation nobody has
 * signed off shows the approved English, with the "translation pending review" line in the
 * reader's language; English, Arabic and ordinary translated keys show no line.
 */
import { describe, expect, it } from "vitest";

import { ACADEMORIX_CATALOGS, ACADEMORIX_LOCALES, type AcademorixLocale } from "../definitions";
import { looksLegal } from "../check/legal-detector";
import { machineTranslatedLocales } from "../define-locales";
import { createI18n } from "../i18n";
import {
  pendingReviewLine,
  TRANSLATION_PENDING_REVIEW_EN,
  TRANSLATION_PENDING_REVIEW_KEY,
} from "../pending-review";
import { stripBidiControls } from "../rtl";
import { createTranslator } from "../translator";

const catalogs: Record<string, Record<string, string>> = ACADEMORIX_CATALOGS;
const en = catalogs.en ?? {};
const i18n = (locale: AcademorixLocale) =>
  createI18n({ locales: ACADEMORIX_LOCALES, catalogs: ACADEMORIX_CATALOGS, locale });

/** One key of each group the ACA-2987 triage found shown in machine words. */
const FLAGGED = [
  "console.setup.requirements.centre.accept.tick",
  "console.setup.requirements.centre.accept.audit",
  "console.setup.requirements.centre.key.dpa",
  "console.setup.requirements.centre.acceptedBy",
  "mobile.seasonReel.consent.agree",
  "mobile.seasonReel.withdraw.title",
  "console.staffPhoto.notice.acknowledge",
  "console.staffPhoto.notice.acknowledgeA11y",
] as const;
const VALUES = {
  agreement: "Terms of service",
  version: "2.0",
  academy: "Falcons",
  name: "Sara",
  date: "1 Dec",
};

describe("a flagged consent or legal key shows the approved English with the pending line", () => {
  it("Bengali: the clickwrap sentence is the approved English, and the line is Bengali", () => {
    const { t } = i18n("bn");
    const key = "console.setup.requirements.centre.accept.tick";
    expect(t(key, VALUES)).toBe(
      "I have read “Terms of service” (version 2.0) and accept it on behalf of Falcons.",
    );
    expect(t.langOf(key)).toBe("en");
    const line = pendingReviewLine(t, [key]);
    expect(line).toBe(catalogs.bn?.[TRANSLATION_PENDING_REVIEW_KEY]);
    expect(line).not.toBe(TRANSLATION_PENDING_REVIEW_EN);
  });

  it("Russian: the season reel consent and the staff photo notice read in English, with the line", () => {
    const { t } = i18n("ru");
    expect(t("mobile.seasonReel.consent.agree", VALUES)).toBe(
      "I agree that this reel may be made from Sara's records. Only I can share it.",
    );
    expect(t("console.staffPhoto.notice.acknowledge")).toBe("I understand");
    expect(pendingReviewLine(t, ["console.staffPhoto.notice.acknowledge"])).toBe(
      "Перевод ожидает проверки. До утверждения текст показан на английском.",
    );
  });

  for (const code of machineTranslatedLocales(ACADEMORIX_LOCALES))
    it(`${code}: every flagged key shows the English, and the line comes from its own catalogue`, () => {
      const { t } = i18n(code);
      const own = catalogs[code] ?? {};
      for (const key of FLAGGED) {
        expect(own[key], `${code} still carries ${key}`).toBeUndefined();
        expect(t.langOf(key), `${code} ${key}`).toBe("en");
        expect(stripBidiControls(t(key, VALUES)), `${code} ${key}`).toBe(
          stripBidiControls(createTranslator({ locale: "en", messages: en })(key, VALUES)),
        );
      }
      const line = own[TRANSLATION_PENDING_REVIEW_KEY];
      expect(line, `${code} lacks the line`).toBeTruthy();
      expect(pendingReviewLine(t, FLAGGED)).toBe(line);
    });
});

describe("approved keys render normally, with no line", () => {
  it("English and Arabic show their own words for the flagged keys", () => {
    for (const code of ["en", "ar"] as const) {
      const { t } = i18n(code);
      for (const key of FLAGGED) expect(t.langOf(key), `${code} ${key}`).toBeNull();
      expect(pendingReviewLine(t, FLAGGED), code).toBeNull();
    }
    expect(i18n("ar").t("console.staffPhoto.notice.acknowledge")).toBe(
      catalogs.ar?.["console.staffPhoto.notice.acknowledge"],
    );
  });

  it("an ordinary translated key shows the reader's language and no line", () => {
    const { t } = i18n("bn");
    expect(t("common.cancel")).toBe(catalogs.bn?.["common.cancel"]);
    expect(pendingReviewLine(t, ["common.cancel"])).toBeNull();
    expect(pendingReviewLine(t, [])).toBeNull();
  });
});

describe("the pending line itself", () => {
  it("every catalogue carries it, English reads the approved sentence, and it is not legal text", () => {
    expect(en[TRANSLATION_PENDING_REVIEW_KEY]).toBe(TRANSLATION_PENDING_REVIEW_EN);
    expect(looksLegal(TRANSLATION_PENDING_REVIEW_KEY, TRANSLATION_PENDING_REVIEW_EN)).toBe(false);
    for (const { code } of ACADEMORIX_LOCALES.list())
      expect(catalogs[code]?.[TRANSLATION_PENDING_REVIEW_KEY], code).toBeTruthy();
  });

  it("falls back to the English sentence when a catalogue lacks the line too", () => {
    const t = createTranslator({
      locale: "de",
      messages: { save: "Speichern" },
      fallback: { "x.consent": "I agree" },
      fallbackLocale: "en",
    });
    expect(pendingReviewLine(t, ["save"])).toBeNull();
    expect(pendingReviewLine(t, ["save", "x.consent"])).toBe(TRANSLATION_PENDING_REVIEW_EN);
  });
});
