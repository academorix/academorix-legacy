import { describe, expect, it } from "vitest";

import {
  familyCopy,
  formatDayOnly,
  formatInstant,
  type FamilyContext,
} from "../functions/family-copy.function";

const ctx = (
  locale: FamilyContext["locale"],
  over: Partial<FamilyContext> = {},
): FamilyContext => ({
  locale,
  timeZone: "Asia/Dubai",
  digits: "latn",
  ...over,
});

// 13:00 UTC is 17:00 in Dubai (UTC+4, no DST).
const AT = "2026-11-20T13:00:00.000Z";

describe("family copy: time zone and language", () => {
  it("shows an instant in the academy's zone, never the UTC slice", () => {
    expect(formatInstant(AT, ctx("en"))).toContain("17:00");
    expect(formatInstant(AT, ctx("en"))).not.toContain("2026");
    expect(formatInstant(AT, ctx("ar"))).toContain("17:00");
    expect(formatInstant(AT, ctx("ru"))).toContain("17:00");
    // A zone behind UTC moves the clock the other way.
    expect(formatInstant(AT, ctx("en", { timeZone: "America/New_York" }))).toContain("08:00");
  });

  it("moves the weekday and day with the zone", () => {
    const late = "2026-11-20T22:30:00Z"; // 02:30 next day in Dubai
    expect(formatInstant(late, ctx("en"))).toMatch(/Sat.*21 Nov.*02:30/);
    expect(formatInstant(late, ctx("en", { timeZone: "UTC" }))).toMatch(/Fri.*20 Nov.*22:30/);
  });

  it("uses Arabic-Indic digits only when asked", () => {
    expect(formatInstant(AT, ctx("ar", { digits: "arab" }))).toContain("١٧:٠٠");
    expect(formatDayOnly("2026-11-20", ctx("en"))).toBe("20 Nov 2026");
  });

  it("leaves a bad zone or value alone", () => {
    expect(formatInstant(AT, ctx("en", { timeZone: "Nope/Nowhere" }))).toContain("17:00");
    expect(formatInstant("soon", ctx("en"))).toBe("soon");
  });
});

describe("family copy: built-in wording", () => {
  const moved = {
    eventId: "e",
    title: "U12 Training",
    startsAt: AT,
    previousStartsAt: "2026-11-20T12:00:00Z",
  };

  it("renders a moved session in each language with local times", () => {
    const en = familyCopy("schedule", "session_changed", moved, ctx("en"))!;
    expect(en.title).toBe("Moved: U12 Training");
    expect(en.body).toMatch(/^Now .*17:00 \(was .*16:00\)\.$/);
    const ar = familyCopy("schedule", "session_changed", moved, ctx("ar"))!;
    expect(ar.title).toBe("تغيّر موعد الحصة: U12 Training");
    expect(ar.body).toMatch(/^الموعد الجديد .*17:00 \(كان .*16:00\)\.$/);
    const ru = familyCopy("schedule", "session_changed", moved, ctx("ru"))!;
    expect(ru.body).toMatch(/^Теперь .*17:00 \(было .*16:00\)\.$/);
  });

  it("does not touch a coach's copy or a notice missing what it needs", () => {
    expect(
      familyCopy("schedule", "session_changed", { ...moved, audience: "coach" }, ctx("ar")),
    ).toBeNull();
    expect(familyCopy("schedule", "session_created", { title: "x" }, ctx("ar"))).toBeNull();
    expect(
      familyCopy("attendance", "absence_streak", { count: 3, teamName: "U10" }, ctx("ar")),
    ).toBeNull();
    expect(
      familyCopy("payments", "payment_failed", { amountMinor: 100, currency: "AED" }, ctx("en")),
    ).toBeNull();
    expect(familyCopy("messages", "message_received", {}, ctx("en"))).toBeNull();
  });

  it("keeps a free-text cancel reason as written, else says it won't go ahead", () => {
    const base = { eventId: "e", title: "U10", startsAt: AT };
    expect(
      familyCopy("schedule", "session_cancelled", { ...base, reason: "Pitch closed" }, ctx("ru"))!
        .body,
    ).toBe("Pitch closed");
    expect(familyCopy("schedule", "session_cancelled", base, ctx("ru"))!.body).toBe(
      "Это занятие не состоится.",
    );
    expect(familyCopy("schedule", "session_cancelled", base, ctx("en"))!.body).toBe(
      "This session won't go ahead.",
    );
  });

  it("formats money from integer minor units and a due day", () => {
    const d = {
      invoiceId: "i",
      amountMinor: 120_000,
      totalMinor: 120_000,
      currency: "AED",
      dueOn: "2026-12-01",
      number: "INV-0042",
    };
    const en = familyCopy("payments", "invoice_issued", d, ctx("en"))!;
    expect(en.title).toBe("Invoice INV-0042");
    expect(en.body).toContain("1,200");
    expect(en.body).toContain("1 Dec 2026");
    const ar = familyCopy("payments", "invoice_issued", d, ctx("ar", { digits: "arab" }))!;
    expect(ar.title).toBe("الفاتورة INV-0042");
    expect(ar.body).toContain("١ ديسمبر ٢٠٢٦");
  });

  it("picks the payment-due variant", () => {
    const d = {
      invoiceId: "i",
      amountMinor: 5000,
      currency: "AED",
      dueOn: "2026-12-01",
      number: "INV-1",
    };
    expect(
      familyCopy("payments", "payment_due", { ...d, phase: "overdue" }, ctx("en"))!.title,
    ).toBe("INV-1 is overdue");
    expect(
      familyCopy("payments", "payment_due", { ...d, phase: "today" }, ctx("ru"))!.title,
    ).toContain("сегодня");
    expect(
      familyCopy("payments", "payment_due", { ...d, autopayOn: "2026-11-30" }, ctx("en"))!.title,
    ).toBe("INV-1: card payment on 30 Nov 2026");
    expect(familyCopy("payments", "payment_due", d, ctx("en"))).toBeNull(); // an older event: no phase
  });

  it("refund destinations", () => {
    const d = { refundId: "r", amountMinor: 3000, currency: "AED" };
    expect(
      familyCopy(
        "payments",
        "refund_decided",
        { ...d, approved: true, destination: "wallet" },
        ctx("en"),
      )!.body,
    ).toContain("wallet");
    expect(
      familyCopy(
        "payments",
        "refund_decided",
        { ...d, approved: true, destination: "card" },
        ctx("en"),
      )!.body,
    ).toContain("5–10 days");
    expect(
      familyCopy("payments", "refund_decided", { ...d, approved: false }, ctx("ar"))!.title,
    ).toBe("رُفض طلب الاسترداد");
    expect(
      familyCopy("payments", "refund_decided", { ...d, approved: true }, ctx("en")),
    ).toBeNull();
  });

  it("agrees the credit count in each language", () => {
    const d = (units: number, daysLeft: number) => ({
      grantId: "g",
      units,
      daysLeft,
      expiresOn: "2026-12-01",
    });
    expect(familyCopy("payments", "session_units_expiring", d(1, 1), ctx("en"))!.title).toBe(
      "1 unused session expires tomorrow",
    );
    expect(familyCopy("payments", "session_units_expiring", d(3, 5), ctx("en"))!.title).toBe(
      "3 unused sessions expire in 5 days",
    );
    expect(familyCopy("payments", "session_units_expiring", d(2, 3), ctx("ar"))!.title).toBe(
      "تنتهي صلاحية حصتين غير مستخدمتين بعد 3 أيام",
    );
    expect(familyCopy("payments", "session_units_expiring", d(4, 5), ctx("ru"))!.title).toBe(
      "Истекают 4 неиспользованных занятия через 5 дн.",
    );
    expect(familyCopy("payments", "session_units_expiring", d(5, 2), ctx("ru"))!.title).toContain(
      "5 неиспользованных занятий",
    );
  });

  it("absence streak is the guardian's copy only", () => {
    const d = { athleteId: "a", teamId: "t", teamName: "U10", count: 3 };
    expect(
      familyCopy("attendance", "absence_streak", { ...d, audience: "guardian" }, ctx("ru"))!.title,
    ).toBe("Пропущено 3 занятия подряд");
    expect(
      familyCopy("attendance", "absence_streak", { ...d, audience: "guardian" }, ctx("ar"))!.title,
    ).toBe("الغياب عن 3 حصص متتالية");
    expect(familyCopy("attendance", "absence_streak", d, ctx("en"))).toBeNull();
  });

  it("fixture move names the local kick-off", () => {
    const r = familyCopy(
      "schedule",
      "fixture_moved",
      { fixtureId: "f", teamName: "U12", opponent: "Lions", venue: "Pitch 2", startsAt: AT },
      ctx("en"),
    )!;
    expect(r.title).toMatch(/^Fixture moved to .*17:00$/);
    expect(r.body).toBe("U12 vs Lions · Pitch 2");
  });
});

describe("family copy: an outside assistant waiting for approval (ACA-2723)", () => {
  const d = { approvalId: "aap_00000000000000000000000000", expiresAt: AT };

  it("says only that something waits, in the recipient's language", () => {
    const en = familyCopy("account", "ai_approval_waiting", d, ctx("en"));
    expect(en?.title).toBe("An assistant is waiting for your approval");
    expect(familyCopy("account", "ai_approval_waiting", d, ctx("ar"))?.title).toBe(
      "مساعد ينتظر موافقتك",
    );
    expect(familyCopy("account", "ai_approval_waiting", d, ctx("ru"))?.title).toBe(
      "Ассистент ждёт вашего одобрения",
    );
    // Every entry is written in all fifteen (ACA-1353): French reads French, not English.
    expect(familyCopy("account", "ai_approval_waiting", d, ctx("fr"))?.title).toBe(
      "Un assistant attend votre approbation",
    );
    expect(`${en?.title} ${en?.body}`).not.toMatch(/aap_|Adam|AED|Book/);
  });
});
