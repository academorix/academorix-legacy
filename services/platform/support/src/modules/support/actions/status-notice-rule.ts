import { createHash } from "node:crypto";

/*
 * Status email to academies (ACA-2938), the pure part. No Encore. For a SEV1 or SEV2 incident and for
 * planned maintenance, an Ops operator emails the owners and admins of the affected academies (or of
 * all of them) the OWNER-APPROVED status page texts (apps/academorix/docs/src/internal/runbooks/status-page-templates.md, approved
 * FIG-88, 30 Nov 2026), word for word, English first, then Arabic. Nothing here is typed by the
 * operator except the choices: which text, which service (`{affected}`, the annex's approved names),
 * the times, and the audience. So no free text, no name and no personal data ever reaches an email.
 *
 *   - incident: Investigating, Identified, Monitoring, Resolved; only for an Ops platform incident of
 *     severity `critical` (SEV1) or `major` (SEV2) (incident-standard.md section 2);
 *   - maintenance: Scheduled maintenance (with its window), Maintenance completed; for a maintenance
 *     reference (the status page's maintenance id, or one the operator names).
 *
 * `{product}` is "Academorix" in English and «أكاديموريكس» in Arabic (owner, 1 Dec 2026, FIG-88;
 * status-page-templates.md; ACA-2947). Times are UAE time (UTC+4, no
 * daylight saving), written as the templates' examples write them. One email per text per incident
 * or maintenance (`noticeKey`); the preview's token is the hash of exactly what the send will send.
 */

export const PRODUCT = "Academorix";
/** `{product}` inside Arabic text: the brand in Arabic script (status-page-templates.md, owner 1 Dec 2026). */
export const PRODUCT_AR = "أكاديموريكس";

/** Written out (not `(typeof X)[number]`): the type reaches endpoint signatures, and Encore's parser
 * cannot read an indexed access on a `const` array. The arrays below are checked against it. */
export type StatusNoticeKind = "incident" | "maintenance";
export const STATUS_NOTICE_KINDS = [
  "incident",
  "maintenance",
] as const satisfies readonly StatusNoticeKind[];

export type StatusNoticeText =
  | "investigating"
  | "identified"
  | "monitoring"
  | "resolved"
  | "scheduled"
  | "completed";
export const INCIDENT_TEXTS = [
  "investigating",
  "identified",
  "monitoring",
  "resolved",
] as const satisfies readonly StatusNoticeText[];
export const MAINTENANCE_TEXTS = [
  "scheduled",
  "completed",
] as const satisfies readonly StatusNoticeText[];

/** The incident severities that send (SEV1 = critical, SEV2 = major). */
export const EMAIL_SEVERITIES = ["critical", "major"] as const;

/**
 * `{affected}`: the status page names approved with the templates, word for word
 * (incident-annex-academorix.md section 2). A service without an approved name is not offered.
 */
export const AFFECTED = {
  all: { en: "all Academorix services", ar: "جميع خدمات أكاديموريكس" },
  signIn: { en: "sign-in", ar: "تسجيل الدخول" },
  console: { en: "the academy console", ar: "لوحة إدارة الأكاديمية" },
  academyWebsites: { en: "academy websites", ar: "مواقع الأكاديميات" },
  payments: { en: "payments", ar: "المدفوعات" },
  notifications: { en: "notifications", ar: "الإشعارات" },
  app: { en: "the Academorix app", ar: "تطبيق أكاديموريكس" },
} as const;
export type AffectedKey = keyof typeof AFFECTED;
export const AFFECTED_KEYS = Object.keys(AFFECTED) as AffectedKey[];

/** How far ahead a maintenance window or a next update may be named. */
export const MAX_AHEAD_MS = 60 * 24 * 3600 * 1000;
/** How many academies one send may name; more is "all". */
export const MAX_ACADEMIES = 100;

export interface StatusNoticeRequest {
  kind: StatusNoticeKind;
  /** incident: the Ops platform incident id; maintenance: its reference (3 to 64 of [A-Za-z0-9._:/-]). */
  ref: string;
  text: StatusNoticeText;
  affected: AffectedKey;
  /** Investigating, Identified, Monitoring: when the next update will be posted (ISO). */
  nextUpdateAt?: string | null;
  /** Resolved: since when everything has worked normally (ISO). */
  normalSince?: string | null;
  /** Scheduled maintenance: the window (ISO). */
  startsAt?: string | null;
  endsAt?: string | null;
  /** Scheduled maintenance: keep "Other parts of Academorix will keep working." (only when true). */
  othersKeepWorking?: boolean;
  /** Every academy (demo academies never), or only `academies`. */
  allAcademies: boolean;
  /** The academies named when not all (1 to MAX_ACADEMIES ids). */
  academies?: string[];
}

export type StatusNoticeRefusal =
  | "support_status_notice_invalid"
  | "support_status_notice_severity"
  | "support_status_notice_already_sent"
  | "support_status_notice_preview_changed";

export type Checked<T> =
  | { ok: true; value: T }
  | { ok: false; code: StatusNoticeRefusal; message: string };

const refuse = <T>(code: StatusNoticeRefusal, message: string): Checked<T> => ({
  ok: false,
  code,
  message,
});

const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T =>
  typeof v === "string" && (list as readonly string[]).includes(v);

const REF = /^[A-Za-z0-9._:/-]{3,64}$/;

/** A request with its times parsed, ready to render. */
export interface CheckedNotice {
  kind: StatusNoticeKind;
  ref: string;
  text: StatusNoticeText;
  affected: AffectedKey;
  nextUpdateAt: number | null;
  normalSince: number | null;
  startsAt: number | null;
  endsAt: number | null;
  othersKeepWorking: boolean;
  audience: "all" | string[];
}

function instant(v: unknown): number | null {
  if (typeof v !== "string" || !v) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
}

/** The request's shape and times, against `now`. The incident's severity is checked by the caller. */
export function checkNotice(req: StatusNoticeRequest, now: number): Checked<CheckedNotice> {
  const bad = (m: string) => refuse<CheckedNotice>("support_status_notice_invalid", m);
  if (!isOneOf(STATUS_NOTICE_KINDS, req.kind)) return bad("Choose an incident or maintenance");
  const texts: readonly string[] = req.kind === "incident" ? INCIDENT_TEXTS : MAINTENANCE_TEXTS;
  if (!isOneOf(texts as readonly StatusNoticeText[], req.text))
    return bad(`Choose one of the ${req.kind} texts`);
  if (!isOneOf(AFFECTED_KEYS, req.affected))
    return bad("Choose the service, from the approved names");
  const ref = typeof req.ref === "string" ? req.ref.trim() : "";
  if (!REF.test(ref)) return bad("The reference is 3 to 64 letters, digits or . _ : / -");
  let audience: "all" | string[];
  if (req.allAcademies === true) audience = "all";
  else if (Array.isArray(req.academies)) {
    const ids = [
      ...new Set(
        req.academies.filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim()),
      ),
    ];
    if (ids.length === 0 || ids.length > MAX_ACADEMIES)
      return bad(`Name 1 to ${MAX_ACADEMIES} academies, or choose all`);
    audience = ids.sort();
  } else return bad("Choose the academies, or all");

  const nextUpdateAt = instant(req.nextUpdateAt);
  const normalSince = instant(req.normalSince);
  const startsAt = instant(req.startsAt);
  const endsAt = instant(req.endsAt);
  const ahead = (t: number) => t > now && t - now <= MAX_AHEAD_MS;
  switch (req.text) {
    case "investigating":
    case "identified":
    case "monitoring":
      if (nextUpdateAt === null || !ahead(nextUpdateAt))
        return bad("The next update is a time in the future");
      break;
    case "resolved":
      if (normalSince === null || normalSince > now || now - normalSince > MAX_AHEAD_MS)
        return bad("Since when everything works is a time in the past");
      break;
    case "scheduled":
      if (startsAt === null || endsAt === null || !ahead(startsAt) || endsAt <= startsAt)
        return bad("The window starts in the future and ends after it starts");
      if (endsAt - startsAt > 24 * 3600 * 1000) return bad("A window is at most 24 hours");
      break;
    case "completed":
      break;
  }
  return {
    ok: true,
    value: {
      kind: req.kind,
      ref,
      text: req.text,
      affected: req.affected,
      nextUpdateAt: req.text === "resolved" || req.kind === "maintenance" ? null : nextUpdateAt,
      normalSince: req.text === "resolved" ? normalSince : null,
      startsAt: req.text === "scheduled" ? startsAt : null,
      endsAt: req.text === "scheduled" ? endsAt : null,
      othersKeepWorking: req.text === "scheduled" && req.othersKeepWorking === true,
      audience,
    },
  };
}

/** Whether an incident of this severity may be emailed (SEV1 / SEV2 only). */
export const severitySends = (severity: string): boolean => isOneOf(EMAIL_SEVERITIES, severity);

// ---- UAE time, as the templates write it ---------------------------------------------------------

const UAE_OFFSET_MS = 4 * 3600 * 1000;
const EN_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const AR_DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const EN_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const AR_MONTHS = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];

const uae = (t: number) => new Date(t + UAE_OFFSET_MS);
const pad = (n: number) => String(n).padStart(2, "0");

/** `14:30` in UAE time. */
export const uaeClock = (t: number): string => {
  const d = uae(t);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
};

/** `{time}` / `{next_update}`: "14:30 UAE time (UTC+4)" / "14:30 بتوقيت الإمارات". */
export const uaeTime = (t: number) => ({
  en: `${uaeClock(t)} UAE time (UTC+4)`,
  ar: `${uaeClock(t)} بتوقيت الإمارات`,
});

/**
 * `{date}`: the REAL day and date it names, in UAE time, in each language's words; the templates'
 * example is "Monday 7 December 2026" / "الاثنين 7 ديسمبر 2026". It is always computed from the date
 * (the maintenance window's start), never copied from the example (CTO ruling, ACA-2938 r2;
 * status-notice-rule.test.ts checks every day of a year).
 */
export const uaeDate = (t: number) => {
  const d = uae(t);
  const day = d.getUTCDate();
  const year = d.getUTCFullYear();
  return {
    en: `${EN_DAYS[d.getUTCDay()]} ${day} ${EN_MONTHS[d.getUTCMonth()]} ${year}`,
    ar: `${AR_DAYS[d.getUTCDay()]} ${day} ${AR_MONTHS[d.getUTCMonth()]} ${year}`,
  };
};

// ---- the approved texts --------------------------------------------------------------------------

export interface RenderedNotice {
  subject: { en: string; ar: string };
  text: { en: string; ar: string };
}

/**
 * The approved title and body of a text, filled. Word for word from status-page-templates.md
 * sections 1 to 6; status-notice-rule.test.ts pins every one against the approved wording.
 */
export function renderNotice(n: CheckedNotice): RenderedNotice {
  const p = PRODUCT;
  const pAr = PRODUCT_AR;
  const a = AFFECTED[n.affected];
  const next = n.nextUpdateAt !== null ? uaeTime(n.nextUpdateAt) : { en: "", ar: "" };
  switch (n.text) {
    case "investigating":
      return {
        subject: {
          en: `${p}: We are investigating a problem with ${a.en}`,
          ar: `${pAr}: نتحقق من مشكلة في ${a.ar}`,
        },
        text: {
          en: `${p}: We are investigating a problem with ${a.en}. Some people may be affected right now. We will post an update by ${next.en}.`,
          ar: `${pAr}: نتحقق حاليًا من مشكلة في ${a.ar}. قد يواجه بعض المستخدمين صعوبة في الاستخدام في الوقت الحالي. سننشر تحديثًا بحلول ${next.ar}.`,
        },
      };
    case "identified":
      return {
        subject: {
          en: `${p}: We have found the cause of the problem with ${a.en}`,
          ar: `${pAr}: حدّدنا سبب المشكلة في ${a.ar}`,
        },
        text: {
          en: `${p}: We have found the cause of the problem with ${a.en}, and we are working on a fix. Until the fix is in place, ${a.en} may stay unavailable. We will post an update by ${next.en}.`,
          ar: `${pAr}: حدّدنا سبب المشكلة في ${a.ar}، ونعمل الآن على إصلاحها. قد يبقى الاستخدام متعذّرًا حتى يكتمل الإصلاح. سننشر تحديثًا بحلول ${next.ar}.`,
        },
      };
    case "monitoring":
      return {
        subject: {
          en: `${p}: A fix is in place for ${a.en}`,
          ar: `${pAr}: طبّقنا إصلاحًا للمشكلة في ${a.ar}`,
        },
        text: {
          en: `${p}: We have put a fix in place for ${a.en}, and the service is working again. We are watching closely to make sure it stays stable. We will post an update by ${next.en}.`,
          ar: `${pAr}: طبّقنا إصلاحًا للمشكلة في ${a.ar}، وعادت الخدمة إلى العمل. نتابع الوضع عن كثب للتأكد من استقرارها. سننشر تحديثًا بحلول ${next.ar}.`,
        },
      };
    case "resolved": {
      const since = uaeTime(n.normalSince ?? 0);
      return {
        subject: {
          en: `${p}: Resolved: the problem with ${a.en}`,
          ar: `${pAr}: تم حل المشكلة في ${a.ar}`,
        },
        text: {
          en: `${p}: The problem with ${a.en} is resolved. Everything has worked normally since ${since.en}. If something still does not work for you, please contact support through the help centre. We are sorry for the disruption.`,
          ar: `${pAr}: تم حل المشكلة في ${a.ar}، وكل شيء يعمل بشكل طبيعي منذ ${since.ar}. إذا استمر أي خلل لديك، يُرجى التواصل مع فريق الدعم عبر مركز المساعدة. نعتذر عمّا سبّبه ذلك من إزعاج.`,
        },
      };
    }
    case "scheduled": {
      const date = uaeDate(n.startsAt ?? 0);
      const start = uaeClock(n.startsAt ?? 0);
      const end = uaeTime(n.endsAt ?? 0);
      // `{start}` and `{end}` carry the zone once, as the template's example does.
      const endEn = `${uaeClock(n.endsAt ?? 0)} UAE time`;
      return {
        subject: {
          en: `${p}: Scheduled maintenance on ${date.en}`,
          ar: `${pAr}: صيانة مجدولة يوم ${date.ar}`,
        },
        text: {
          en: `${p}: We will carry out planned maintenance on ${date.en}, from ${start} to ${endEn}. During this time, ${a.en} will not be available.${n.othersKeepWorking ? ` Other parts of ${p} will keep working.` : ""} We will post here when the work is complete.`,
          ar: `${pAr}: سنُجري صيانة مخططًا لها يوم ${date.ar}، من الساعة ${start} حتى الساعة ${end.ar}. سيتعذّر استخدام ${a.ar} خلال هذه الفترة.${n.othersKeepWorking ? ` تبقى الأجزاء الأخرى من ${pAr} تعمل كالمعتاد.` : ""} سننشر هنا إشعارًا عند اكتمال العمل.`,
        },
      };
    }
    case "completed":
      return {
        subject: { en: `${p}: Maintenance complete`, ar: `${pAr}: اكتملت الصيانة` },
        text: {
          en: `${p}: The planned maintenance is complete, and you can use ${a.en} again. Thank you for your patience.`,
          ar: `${pAr}: اكتملت الصيانة المجدولة، وأصبح بالإمكان استخدام ${a.ar} مجددًا. شكرًا لتفهّمكم.`,
        },
      };
  }
}

/** One email per text per incident or maintenance: the idempotency key of the whole send. */
export const noticeKey = (n: Pick<CheckedNotice, "kind" | "ref" | "text">): string =>
  `${n.kind}:${n.ref}:${n.text}`;

/** The operator trail's subject key for a send (also how a second send is refused). */
export const trailKey = (n: Pick<CheckedNotice, "kind" | "ref" | "text">): string =>
  `status-notice:${noticeKey(n)}`;

/**
 * The preview's token: the hash of what will be sent and to whom. The send renders again and must
 * reach the same token, so what the operator saw is what goes out.
 */
export function previewToken(n: CheckedNotice, rendered: RenderedNotice): string {
  const canonical = JSON.stringify({
    key: noticeKey(n),
    affected: n.affected,
    audience: n.audience,
    subject: rendered.subject,
    text: rendered.text,
  });
  return createHash("sha256").update(canonical).digest("hex").slice(0, 32);
}

/** The counts the trail keeps: never an address, a name or an academy. */
export interface SendCounts {
  academies: number;
  recipients: number;
  sent: number;
  failed: number;
  skipped: number;
}

/** The trail line of a send: what, for which incident or maintenance, how many; never who. */
export function trailBody(
  n: CheckedNotice,
  c: SendCounts,
  ownerApproval: string,
  reason: string,
): string {
  const scope = n.audience === "all" ? "all academies" : `${c.academies} academies`;
  return `Status email "${n.text}" for ${n.kind} ${n.ref} (${n.affected}) to the owners and admins of ${scope}: ${c.recipients} people, ${c.sent} sent, ${c.failed} not sent, ${c.skipped} skipped. Owner approval: ${ownerApproval}. Reason: ${reason}`;
}

/** The owner's approval reference (until an email template is approved, each send names one). */
export function validApproval(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s.length >= 3 && s.length <= 200 ? s : null;
}
