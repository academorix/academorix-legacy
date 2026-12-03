import { describe, expect, it } from "vitest";

import {
  AFFECTED,
  checkNotice,
  noticeKey,
  previewToken,
  renderNotice,
  severitySends,
  trailBody,
  trailKey,
  uaeDate,
  uaeTime,
  validApproval,
  type CheckedNotice,
  type RenderedNotice,
  type StatusNoticeRequest,
} from "../modules/support/actions/status-notice-rule";

/*
 * Status email to academies (ACA-2938): the pure rules. The texts are pinned word for word against
 * the owner-approved status page templates (apps/academorix/docs/src/internal/runbooks/status-page-templates.md, FIG-88,
 * 30 Nov 2026) with `{product}` = Academorix and the annex's approved `{affected}` names.
 */

const now = Date.parse("2026-11-30T20:00:00.000Z"); // 00:00 1 Dec in the UAE
const at = (h: number) => new Date(now + h * 3600 * 1000).toISOString();

const incident = (over: Partial<StatusNoticeRequest> = {}): StatusNoticeRequest => ({
  kind: "incident",
  ref: "inc_01JDEXAMPLE",
  text: "investigating",
  affected: "signIn",
  nextUpdateAt: at(0.5),
  allAcademies: true,
  ...over,
});

const ok = (r: StatusNoticeRequest): CheckedNotice => {
  const c = checkNotice(r, now);
  if (!c.ok) throw new Error(`${c.code}: ${c.message}`);
  return c.value;
};

describe("checkNotice", () => {
  it("takes the incident texts for an incident and the maintenance texts for maintenance", () => {
    for (const text of ["investigating", "identified", "monitoring"] as const)
      expect(checkNotice(incident({ text }), now).ok).toBe(true);
    expect(checkNotice(incident({ text: "resolved", normalSince: at(-1) }), now).ok).toBe(true);
    expect(checkNotice(incident({ text: "scheduled" }), now).ok).toBe(false);
    expect(
      checkNotice(
        {
          kind: "maintenance",
          ref: "maintenance/1140656",
          text: "completed",
          affected: "all",
          allAcademies: true,
        },
        now,
      ).ok,
    ).toBe(true);
    expect(
      checkNotice(
        {
          kind: "maintenance",
          ref: "m-1",
          text: "investigating",
          affected: "all",
          allAcademies: true,
        },
        now,
      ).ok,
    ).toBe(false);
  });

  it("offers only the approved service names", () => {
    expect(checkNotice(incident({ affected: "website" as never }), now)).toMatchObject({
      ok: false,
      code: "support_status_notice_invalid",
    });
  });

  it("asks for the times each text names", () => {
    expect(checkNotice(incident({ nextUpdateAt: null }), now).ok).toBe(false);
    expect(checkNotice(incident({ nextUpdateAt: at(-1) }), now).ok).toBe(false);
    expect(checkNotice(incident({ text: "resolved", normalSince: at(1) }), now).ok).toBe(false);
    const window = (startsAt: string, endsAt: string) =>
      checkNotice(
        {
          kind: "maintenance",
          ref: "m-1",
          text: "scheduled",
          affected: "console",
          startsAt,
          endsAt,
          allAcademies: true,
        },
        now,
      ).ok;
    expect(window(at(48), at(50))).toBe(true);
    expect(window(at(-1), at(2))).toBe(false);
    expect(window(at(50), at(48))).toBe(false);
    expect(window(at(48), at(80))).toBe(false);
  });

  it("names all academies or 1 to 100, deduplicated and sorted, and a clean reference", () => {
    expect(ok(incident({ allAcademies: false, academies: ["b", "a", "b", " "] })).audience).toEqual(
      ["a", "b"],
    );
    expect(checkNotice(incident({ allAcademies: false, academies: [] }), now).ok).toBe(false);
    expect(
      checkNotice(
        incident({
          allAcademies: false,
          academies: Array.from({ length: 101 }, (_, i) => `t${i}`),
        }),
        now,
      ).ok,
    ).toBe(false);
    expect(checkNotice(incident({ ref: "x" }), now).ok).toBe(false);
    expect(checkNotice(incident({ ref: "<script>" }), now).ok).toBe(false);
  });
});

describe("severitySends", () => {
  it("is SEV1 (critical) and SEV2 (major) only", () => {
    expect(severitySends("critical")).toBe(true);
    expect(severitySends("major")).toBe(true);
    expect(severitySends("minor")).toBe(false);
  });
});

describe("UAE time, as the templates write it", () => {
  it("is UTC+4 with the template's words", () => {
    expect(uaeTime(Date.parse("2026-12-07T10:30:00Z"))).toEqual({
      en: "14:30 UAE time (UTC+4)",
      ar: "14:30 بتوقيت الإمارات",
    });
    expect(uaeDate(Date.parse("2026-12-06T21:00:00Z"))).toEqual({
      en: "Monday 7 December 2026",
      ar: "الاثنين 7 ديسمبر 2026",
    });
    expect(uaeDate(Date.parse("2026-12-06T12:00:00Z"))).toEqual({
      en: "Sunday 6 December 2026",
      ar: "الأحد 6 ديسمبر 2026",
    });
  });
});

describe("renderNotice: the approved texts, word for word", () => {
  const next = uaeTime(Date.parse(at(0.5)));

  it("1. Investigating", () => {
    expect(renderNotice(ok(incident()))).toEqual({
      subject: {
        en: "Academorix: We are investigating a problem with sign-in",
        ar: "أكاديموريكس: نتحقق من مشكلة في تسجيل الدخول",
      },
      text: {
        en: `Academorix: We are investigating a problem with sign-in. Some people may be affected right now. We will post an update by ${next.en}.`,
        ar: `أكاديموريكس: نتحقق حاليًا من مشكلة في تسجيل الدخول. قد يواجه بعض المستخدمين صعوبة في الاستخدام في الوقت الحالي. سننشر تحديثًا بحلول ${next.ar}.`,
      },
    });
    expect(next.en).toBe("00:30 UAE time (UTC+4)");
  });

  it("2. Identified", () => {
    const r = renderNotice(ok(incident({ text: "identified", affected: "payments" })));
    expect(r.subject.en).toBe("Academorix: We have found the cause of the problem with payments");
    expect(r.text.en).toBe(
      `Academorix: We have found the cause of the problem with payments, and we are working on a fix. Until the fix is in place, payments may stay unavailable. We will post an update by ${next.en}.`,
    );
    expect(r.text.ar).toBe(
      `أكاديموريكس: حدّدنا سبب المشكلة في المدفوعات، ونعمل الآن على إصلاحها. قد يبقى الاستخدام متعذّرًا حتى يكتمل الإصلاح. سننشر تحديثًا بحلول ${next.ar}.`,
    );
  });

  it("3. Monitoring", () => {
    const r = renderNotice(ok(incident({ text: "monitoring", affected: "console" })));
    expect(r.subject.ar).toBe("أكاديموريكس: طبّقنا إصلاحًا للمشكلة في لوحة إدارة الأكاديمية");
    expect(r.text.en).toBe(
      `Academorix: We have put a fix in place for the academy console, and the service is working again. We are watching closely to make sure it stays stable. We will post an update by ${next.en}.`,
    );
  });

  it("4. Resolved", () => {
    const r = renderNotice(
      ok(incident({ text: "resolved", normalSince: "2026-11-30T19:40:00Z", affected: "all" })),
    );
    expect(r.subject).toEqual({
      en: "Academorix: Resolved: the problem with all Academorix services",
      ar: "أكاديموريكس: تم حل المشكلة في جميع خدمات أكاديموريكس",
    });
    expect(r.text.en).toBe(
      "Academorix: The problem with all Academorix services is resolved. Everything has worked normally since 23:40 UAE time (UTC+4). If something still does not work for you, please contact support through the help centre. We are sorry for the disruption.",
    );
    expect(r.text.ar).toBe(
      "أكاديموريكس: تم حل المشكلة في جميع خدمات أكاديموريكس، وكل شيء يعمل بشكل طبيعي منذ 23:40 بتوقيت الإمارات. إذا استمر أي خلل لديك، يُرجى التواصل مع فريق الدعم عبر مركز المساعدة. نعتذر عمّا سبّبه ذلك من إزعاج.",
    );
  });

  it("5. Scheduled maintenance, with and without the bracketed sentence", () => {
    const req = (othersKeepWorking: boolean): StatusNoticeRequest => ({
      kind: "maintenance",
      ref: "maintenance/2",
      text: "scheduled",
      affected: "signIn",
      startsAt: "2026-12-06T21:00:00Z",
      endsAt: "2026-12-06T23:00:00Z",
      othersKeepWorking,
      allAcademies: true,
    });
    const r = renderNotice(ok(req(true)));
    expect(r.subject).toEqual({
      en: "Academorix: Scheduled maintenance on Monday 7 December 2026",
      ar: "أكاديموريكس: صيانة مجدولة يوم الاثنين 7 ديسمبر 2026",
    });
    expect(r.text.en).toBe(
      "Academorix: We will carry out planned maintenance on Monday 7 December 2026, from 01:00 to 03:00 UAE time. During this time, sign-in will not be available. Other parts of Academorix will keep working. We will post here when the work is complete.",
    );
    expect(r.text.ar).toBe(
      "أكاديموريكس: سنُجري صيانة مخططًا لها يوم الاثنين 7 ديسمبر 2026، من الساعة 01:00 حتى الساعة 03:00 بتوقيت الإمارات. سيتعذّر استخدام تسجيل الدخول خلال هذه الفترة. تبقى الأجزاء الأخرى من أكاديموريكس تعمل كالمعتاد. سننشر هنا إشعارًا عند اكتمال العمل.",
    );
    const without = renderNotice(ok(req(false)));
    expect(without.text.en).not.toContain("Other parts");
    expect(without.text.ar).not.toContain("تبقى الأجزاء");
    expect(without.text.en).toContain("will not be available. We will post here");
  });

  it("6. Maintenance completed", () => {
    const r = renderNotice(
      ok({
        kind: "maintenance",
        ref: "maintenance/2",
        text: "completed",
        affected: "app",
        allAcademies: true,
      }),
    );
    expect(r).toEqual({
      subject: { en: "Academorix: Maintenance complete", ar: "أكاديموريكس: اكتملت الصيانة" },
      text: {
        en: "Academorix: The planned maintenance is complete, and you can use the Academorix app again. Thank you for your patience.",
        ar: "أكاديموريكس: اكتملت الصيانة المجدولة، وأصبح بالإمكان استخدام تطبيق أكاديموريكس مجددًا. شكرًا لتفهّمكم.",
      },
    });
  });

  it("never carries a name, an address or a number beyond the times", () => {
    for (const key of Object.keys(AFFECTED) as (keyof typeof AFFECTED)[]) {
      const r = renderNotice(ok(incident({ affected: key })));
      expect(`${r.text.en} ${r.text.ar}`).not.toMatch(/@|https?:|\+\d{6,}/);
    }
  });
});

describe("one send per text per incident, and the preview is what is sent", () => {
  it("keys the send by kind, reference and text", () => {
    const n = ok(incident());
    expect(noticeKey(n)).toBe("incident:inc_01JDEXAMPLE:investigating");
    expect(trailKey(n)).toBe("status-notice:incident:inc_01JDEXAMPLE:investigating");
  });

  it("changes the token when the words or the audience change", () => {
    const a = ok(incident());
    const t = previewToken(a, renderNotice(a));
    expect(previewToken(a, renderNotice(a))).toBe(t);
    const later = ok(incident({ nextUpdateAt: at(1) }));
    expect(previewToken(later, renderNotice(later))).not.toBe(t);
    const named = ok(incident({ allAcademies: false, academies: ["ten_1"] }));
    expect(previewToken(named, renderNotice(named))).not.toBe(t);
    const other = ok(incident({ affected: "payments" }));
    expect(previewToken(other, renderNotice(other))).not.toBe(t);
  });

  it("keeps counts only in the trail", () => {
    const body = trailBody(
      ok(incident()),
      { academies: 3, recipients: 7, sent: 6, failed: 1, skipped: 0 },
      "FIG-88 30 Nov",
      "Sign-in outage for every academy",
    );
    expect(body).toContain("7 people, 6 sent, 1 not sent, 0 skipped");
    expect(body).toContain("all academies");
    expect(body).not.toMatch(/@/);
  });

  it("asks where the owner approved it", () => {
    expect(validApproval("FIG-88 30 Nov")).toBe("FIG-88 30 Nov");
    expect(validApproval("  ")).toBeNull();
    expect(validApproval("x".repeat(201))).toBeNull();
    expect(validApproval(undefined)).toBeNull();
  });
});

describe("{date} is always the real date, never the templates' example (r2)", () => {
  // The placeholder table's example (status-page-templates.md); "Sunday" was its old, wrong weekday.
  const EXAMPLE = { en: "Monday 7 December 2026", ar: "الاثنين 7 ديسمبر 2026" };
  const OLD_EXAMPLE = { en: "Sunday 7 December 2026", ar: "الأحد 7 ديسمبر 2026" };
  const HOUR = 3600 * 1000;
  const DAY = 24 * HOUR;
  const words = (r: RenderedNotice) =>
    [r.subject.en, r.subject.ar, r.text.en, r.text.ar].join("\n");
  const scheduled = (startsAt: number) =>
    renderNotice(
      ok2(
        {
          kind: "maintenance",
          ref: "maintenance/2",
          text: "scheduled",
          affected: "signIn",
          startsAt: new Date(startsAt).toISOString(),
          endsAt: new Date(startsAt + 2 * HOUR).toISOString(),
          allAcademies: true,
        },
        startsAt - DAY,
      ),
    );
  function ok2(r: StatusNoticeRequest, from: number): CheckedNotice {
    const c = checkNotice(r, from);
    if (!c.ok) throw new Error(`${c.code}: ${c.message}`);
    return c.value;
  }

  it("names the window's own day and date, for every day of a year, at both ends of the UAE day", () => {
    const first = Date.parse("2026-11-01T00:00:00Z");
    let examples = 0;
    for (let d = 0; d < 366; d++)
      // 04:00, 23:59 and 00:01 (the next day) in the UAE.
      for (const utc of [0, 19 * HOUR + 59 * 60_000, 20 * HOUR + 60_000]) {
        const start = first + d * DAY + utc;
        const all = words(scheduled(start));
        const real = uaeDate(start);
        expect(all).toContain(real.en);
        expect(all).toContain(real.ar);
        const isExample = real.en === EXAMPLE.en;
        if (isExample) examples++;
        expect(all.includes(EXAMPLE.en), new Date(start).toISOString()).toBe(isExample);
        expect(all.includes(EXAMPLE.ar), new Date(start).toISOString()).toBe(isExample);
        expect(all).not.toContain(OLD_EXAMPLE.en);
        expect(all).not.toContain(OLD_EXAMPLE.ar);
      }
    // 7 December 2026 in the UAE runs from 6 Dec 20:00 to 7 Dec 20:00 UTC: 6 Dec 20:01, 7 Dec 00:00
    // and 7 Dec 19:59 UTC are the three tries that fall on it.
    expect(examples).toBe(3);
  });

  it("is the example only on 7 December 2026 in the UAE, which is a Monday", () => {
    expect(uaeDate(Date.parse("2026-12-06T20:00:00Z"))).toEqual(EXAMPLE);
    expect(uaeDate(Date.parse("2026-12-07T19:59:00Z"))).toEqual(EXAMPLE);
    expect(uaeDate(Date.parse("2026-12-06T19:59:00Z")).en).toBe("Sunday 6 December 2026");
    expect(uaeDate(Date.parse("2026-12-07T20:00:00Z")).en).toBe("Tuesday 8 December 2026");
    expect(words(scheduled(Date.parse("2026-12-06T21:00:00Z")))).toContain(EXAMPLE.en);
    expect(words(scheduled(Date.parse("2027-12-06T21:00:00Z")))).not.toContain("7 December 2026");
  });

  it("the texts without {date} carry no date, so never the example, even on that day", () => {
    const onTheDay = Date.parse("2026-12-07T08:00:00Z");
    const texts: StatusNoticeRequest[] = [
      ...(["investigating", "identified", "monitoring"] as const).map((text) =>
        incident({ text, nextUpdateAt: new Date(onTheDay + HOUR).toISOString() }),
      ),
      incident({ text: "resolved", normalSince: new Date(onTheDay - HOUR).toISOString() }),
      {
        kind: "maintenance",
        ref: "maintenance/2",
        text: "completed",
        affected: "all",
        allAcademies: true,
      },
    ];
    for (const r of texts) {
      const all = words(renderNotice(ok2(r, onTheDay)));
      expect(all, r.text).not.toContain("December");
      expect(all, r.text).not.toContain("ديسمبر");
    }
  });
});
