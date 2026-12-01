import { describe, expect, it } from "vitest";

/*
 * LANG-L04 (ACA-1353): the session-units notices are written in all fifteen languages, each
 * sentence with exactly the slots English takes, and a recipient's language tag picks its own copy.
 */

import {
  ENTITLEMENT_NOTICE_COPY,
  entitlementNoticeCopy,
  noticeLocale,
  type NoticeLocale,
} from "../entitlement-notices";

const FIFTEEN: NoticeLocale[] = [
  "en",
  "ar",
  "hi",
  "ur",
  "bn",
  "ml",
  "fil",
  "fa",
  "ru",
  "zh-Hans",
  "fr",
  "es",
  "pt-BR",
  "de",
  "tr",
];

const slots = (t: string) => [...t.matchAll(/\{\{\s*([A-Za-z]+)\s*\}\}/g)].map((m) => m[1]).sort();

describe("entitlement notices in the fifteen", () => {
  it("writes every notice in every language with the English slots", () => {
    for (const [key, table] of Object.entries(ENTITLEMENT_NOTICE_COPY)) {
      for (const l of FIFTEEN) {
        const c = table[l];
        expect(c?.title.trim(), `${key} ${l}`).toBeTruthy();
        expect(c?.body.trim(), `${key} ${l}`).toBeTruthy();
        expect(slots(c.title), `${key} ${l} title`).toEqual(slots(table.en.title));
        expect(slots(c.body), `${key} ${l} body`).toEqual(slots(table.en.body));
      }
    }
  });

  it("maps a language tag to one of the fifteen", () => {
    expect(noticeLocale("de-AT")).toBe("de");
    expect(noticeLocale("zh-CN")).toBe("zh-Hans");
    expect(noticeLocale("pt-PT")).toBe("pt-BR");
    expect(noticeLocale("tl")).toBe("fil");
    expect(noticeLocale("ar-SA")).toBe("ar");
    expect(noticeLocale("ja")).toBe("en");
    expect(noticeLocale(null)).toBe("en");
  });

  it("renders the recipient's language with the slots filled", () => {
    const d = { units: 2, source: "credits", cancelDeadline: "2026-12-01T09:00:00Z" };
    const fr = entitlementNoticeCopy("schedule.booking_confirmed", "fr-FR", d)!;
    expect(fr.title).toBe("Réservation confirmée");
    expect(fr.body).toBe(
      "Payée avec 2 crédit(s) de séance. Annulez avant le 2026-12-01 09:00 pour les récupérer.",
    );
    const en = entitlementNoticeCopy("schedule.booking_confirmed", "en", d)!;
    expect(en.title).toBe("Booking confirmed");
  });
});
