import { EMAIL_LOCALES } from "@academorix/emails";
import { STAFF_PUSH_COPY } from "@academorix/domain";
import { describe, expect, it } from "vitest";

/*
 * LANG-L04 (ACA-1353): the family and staff notification copy (which the emails carry) is written in
 * all fifteen languages, each sentence with exactly the slots English takes, and a recipient in one
 * of the twelve reads their own language rather than English.
 */

import {
  FAMILY_COPY,
  familyCopy,
  type FamilyContext,
  type FamilyTpl,
} from "../functions/family-copy.function";
import { STAFF_TEMPLATE_COPY, staffCopy } from "../functions/templates.function";

const SLOT = /\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g;

/** Every slot a sentence (or any of its plural forms) takes. */
const slotsOf = (t: FamilyTpl): string[] => {
  const texts = typeof t === "string" ? [t] : Object.values(t);
  return [...new Set(texts.flatMap((x) => [...(x ?? "").matchAll(SLOT)].map((m) => m[1]!)))].sort();
};

const ctx = (locale: FamilyContext["locale"]): FamilyContext => ({
  locale,
  timeZone: "Asia/Dubai",
  digits: "latn",
});

describe("family copy in the fifteen", () => {
  it("writes every entry in every language, never empty", () => {
    for (const [id, entry] of Object.entries(FAMILY_COPY)) {
      for (const l of EMAIL_LOCALES) {
        const w = entry[l];
        expect(w, `${id} ${l}`).toBeDefined();
        const title = typeof w.title === "string" ? w.title : w.title.other;
        const body = typeof w.body === "string" ? w.body : w.body.other;
        expect(title.trim(), `${id} ${l} title`).not.toBe("");
        expect(body.trim(), `${id} ${l} body`).not.toBe("");
      }
    }
  });

  it("takes the same slots as English in every language", () => {
    for (const [id, entry] of Object.entries(FAMILY_COPY)) {
      for (const l of EMAIL_LOCALES) {
        expect(slotsOf(entry[l].title), `${id} ${l} title`).toEqual(slotsOf(entry.en.title));
        expect(slotsOf(entry[l].body), `${id} ${l} body`).toEqual(slotsOf(entry.en.body));
      }
    }
  });

  it("renders a recipient's own language, not English", () => {
    const d = { number: "INV-7", amountMinor: 45000, currency: "AED", dueOn: "2026-12-01" };
    const en = familyCopy("payments", "invoice_issued", d, ctx("en"))!;
    for (const l of EMAIL_LOCALES.filter((x) => x !== "en")) {
      const out = familyCopy("payments", "invoice_issued", d, ctx(l))!;
      expect(out, l).not.toBeNull();
      expect(out.title, l).toContain("INV-7");
      expect(out.body, l).not.toBe(en.body);
      expect(out.body, l).not.toMatch(/\{\{/);
    }
    expect(familyCopy("payments", "invoice_issued", d, ctx("de"))!.title).toBe("Rechnung INV-7");
  });

  it("fills the small words in the twelve (tomorrow, in n days, vs, days)", () => {
    const units = { units: 2, daysLeft: 3, expiresOn: "2026-12-04" };
    expect(familyCopy("payments", "session_units_expiring", units, ctx("fr"))!.title).toBe(
      "2 crédits de séance inutilisés expirent dans 3 jours",
    );
    expect(
      familyCopy(
        "payments",
        "session_units_expiring",
        { ...units, units: 1, daysLeft: 1 },
        ctx("es"),
      )!.title,
    ).toBe("1 crédito de sesión sin usar vence mañana");
    const moved = { teamName: "U12", opponent: "Falcons", startsAt: "2026-11-20T13:00:00Z" };
    expect(familyCopy("schedule", "fixture_moved", moved, ctx("de"))!.body).toBe(
      "U12 gegen Falcons",
    );
    const refund = { amountMinor: 1000, currency: "AED", approved: true, destination: "card" };
    expect(familyCopy("payments", "refund_decided", refund, ctx("tr"))!.body).toContain("5–10 gün");
  });

  it("keeps en / ar / ru exactly as before", () => {
    const base = { title: "U12 Training" };
    expect(familyCopy("schedule", "session_cancelled", base, ctx("ru"))!.body).toBe(
      "Это занятие не состоится.",
    );
    expect(familyCopy("schedule", "session_cancelled", base, ctx("en"))!.body).toBe(
      "This session won't go ahead.",
    );
  });
});

describe("staff copy in the fifteen", () => {
  const kinds = Object.keys(STAFF_PUSH_COPY) as (keyof typeof STAFF_PUSH_COPY)[];

  it("writes every staff kind in every language", () => {
    for (const l of EMAIL_LOCALES) {
      for (const k of kinds) {
        const w = STAFF_TEMPLATE_COPY[l][k];
        expect(w?.title.trim(), `${l} ${k}`).toBeTruthy();
        expect(w?.body.trim(), `${l} ${k}`).toBeTruthy();
      }
    }
  });

  it("answers the recipient's language", () => {
    expect(staffCopy("staff", "approval_requested", "pt-BR")).toEqual({
      title: "Aprovação necessária",
      body: "Uma solicitação aguarda sua decisão.",
    });
    expect(staffCopy("staff", "expense_paid", "zh-Hans")?.title).toBe("费用已支付");
  });
});
