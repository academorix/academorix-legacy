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
  type StatusNoticeRequest,
} from "./status-notice-rule";

/*
 * Status email to academies (ACA-2938): the pure rules. The texts are pinned word for word against
 * the owner-approved status page templates (docs/runbooks/status-page-templates.md, FIG-88,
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
        ar: "Academorix: نتحقق من مشكلة في تسجيل الدخول",
      },
      text: {
        en: `Academorix: We are investigating a problem with sign-in. Some people may be affected right now. We will post an update by ${next.en}.`,
        ar: `Academorix: نتحقق حاليًا من مشكلة في تسجيل الدخول. قد يواجه بعض المستخدمين صعوبة في الاستخدام في الوقت الحالي. سننشر تحديثًا بحلول ${next.ar}.`,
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
      `Academorix: حدّدنا سبب المشكلة في المدفوعات، ونعمل الآن على إصلاحها. قد يبقى الاستخدام متعذّرًا حتى يكتمل الإصلاح. سننشر تحديثًا بحلول ${next.ar}.`,
    );
  });

  it("3. Monitoring", () => {
    const r = renderNotice(ok(incident({ text: "monitoring", affected: "console" })));
    expect(r.subject.ar).toBe("Academorix: طبّقنا إصلاحًا للمشكلة في لوحة إدارة الأكاديمية");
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
      ar: "Academorix: تم حل المشكلة في جميع خدمات Academorix",
    });
    expect(r.text.en).toBe(
      "Academorix: The problem with all Academorix services is resolved. Everything has worked normally since 23:40 UAE time (UTC+4). If something still does not work for you, please contact support through the help centre. We are sorry for the disruption.",
    );
    expect(r.text.ar).toBe(
      "Academorix: تم حل المشكلة في جميع خدمات Academorix، وكل شيء يعمل بشكل طبيعي منذ 23:40 بتوقيت الإمارات. إذا استمر أي خلل لديك، يُرجى التواصل مع فريق الدعم عبر مركز المساعدة. نعتذر عمّا سبّبه ذلك من إزعاج.",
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
      ar: "Academorix: صيانة مجدولة يوم الاثنين 7 ديسمبر 2026",
    });
    expect(r.text.en).toBe(
      "Academorix: We will carry out planned maintenance on Monday 7 December 2026, from 01:00 to 03:00 UAE time. During this time, sign-in will not be available. Other parts of Academorix will keep working. We will post here when the work is complete.",
    );
    expect(r.text.ar).toBe(
      "Academorix: سنُجري صيانة مخططًا لها يوم الاثنين 7 ديسمبر 2026، من الساعة 01:00 حتى الساعة 03:00 بتوقيت الإمارات. سيتعذّر استخدام تسجيل الدخول خلال هذه الفترة. تبقى الأجزاء الأخرى من Academorix تعمل كالمعتاد. سننشر هنا إشعارًا عند اكتمال العمل.",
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
      subject: { en: "Academorix: Maintenance complete", ar: "Academorix: اكتملت الصيانة" },
      text: {
        en: "Academorix: The planned maintenance is complete, and you can use the Academorix app again. Thank you for your patience.",
        ar: "Academorix: اكتملت الصيانة المجدولة، وأصبح بالإمكان استخدام تطبيق Academorix مجددًا. شكرًا لتفهّمكم.",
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
