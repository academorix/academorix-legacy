import { formatMoney } from "@academorix/domain";
import type { EmailCopy, EmailLocale, FullCopy } from "@academorix/emails";

import { FAMILY_COPY_MORE, FAMILY_WORDS_MORE, MORE_LOCALES } from "./family-copy-languages";

/*
 * Backlog U3: built-in wording for the family notifications (invoices, payments, refunds, wallet,
 * session credits, sessions, RSVP, attendance, fixtures), rendered per recipient. en / ar / ru are
 * written here; the other twelve of the fifteen live in `family-copy-languages.ts` (LANG-L04,
 * ACA-1353) and are merged into the catalogue, so every entry carries all fifteen.
 *
 * Producers keep putting raw values in `data` (ISO instants, `YYYY-MM-DD` days, integer minor
 * units, document labels); everything is formatted here, at render time: dates and times in the
 * academy's time zone with `Intl.DateTimeFormat`, money from integer minor units. Pure (no
 * Encore, no I/O) so it runs under plain vitest.
 *
 * Render order, decided by the callers (`core.ts` `channelText`, `deliverIntent`):
 *   1. the academy's own published copy for the recipient's language (`copy.ts`), else
 *   2. `familyCopy()` here, else
 *   3. the producer's own text.
 * `familyCopy` answers null (so 3 applies) for a coach copy, an unknown kind, or `data` without
 * what the sentence needs. Free text a person wrote (a session title, a cancel reason, a wallet
 * reason, a team name) is placed as is and never re-digited.
 */

/**
 * One language's entry in a copy table, or English when the table has none for it. The family
 * catalogue here carries all fifteen (LANG-L04); a caller's own partial table (`EmailCopy`) still
 * reads English for a language it lacks. Never another language's copy, never empty.
 */
export const inLocale = <T>(table: EmailCopy<T>, locale: EmailLocale): T =>
  table[locale] ?? table.en;

export interface FamilyContext {
  locale: EmailLocale;
  /** The academy's IANA time zone (a bad one falls back to `DEFAULT_TIME_ZONE`). */
  timeZone: string;
  /** The recipient's `appearance.digits`: Latin (default) or Arabic-Indic. */
  digits: "latn" | "arab";
}

/** The country default for the pilot region (tenancy `countryTimezone("AE")`), used when no zone is readable. */
export const DEFAULT_TIME_ZONE = "Asia/Dubai";

/** The `Intl` tag dates and money are formatted with, per language (Latin digits; `digits` re-shapes them). */
const TAG: FullCopy<string> = {
  en: "en-GB",
  ar: "ar-u-ca-gregory-nu-latn",
  hi: "hi-IN",
  ur: "ur-u-nu-latn",
  bn: "bn-u-nu-latn",
  ml: "ml-IN",
  fil: "fil-PH",
  fa: "fa-u-ca-gregory-nu-latn",
  ru: "ru",
  "zh-Hans": "zh-Hans",
  fr: "fr-FR",
  es: "es",
  "pt-BR": "pt-BR",
  de: "de-DE",
  tr: "tr-TR",
};

/** The `Intl` tag for a language's dates and money (see `TAG`). */
export const localeTag = (locale: EmailLocale): string => TAG[locale] ?? TAG.en;

const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩";
const digitsOf = (text: string, d: "latn" | "arab") =>
  d === "arab" ? text.replace(/[0-9]/g, (c) => ARABIC_INDIC[Number(c)]!) : text;

const validZone = (tz: string): string => {
  try {
    return new Intl.DateTimeFormat("en", { timeZone: tz }).resolvedOptions().timeZone;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
};

const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** `2026-11-20T13:00:00Z` → "Thu 20 Nov, 17:00" (Dubai), in the recipient's language. Anything else unchanged. */
export function formatInstant(v: unknown, c: FamilyContext): string {
  if (typeof v !== "string") return "";
  if (!INSTANT.test(v)) return v;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return digitsOf(
    new Intl.DateTimeFormat(localeTag(c.locale), {
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: validZone(c.timeZone),
    }).format(d),
    c.digits,
  );
}

/** A calendar day (`2026-11-20`, or the day part of an instant used as a deadline) as "20 Nov 2026". */
export function formatDayOnly(v: unknown, c: FamilyContext): string {
  if (typeof v !== "string") return "";
  if (!DAY_ONLY.test(v) && !INSTANT.test(v)) return v;
  // A bare day has no zone: read it at noon UTC so no zone moves it. An instant is its day in the academy's zone.
  const instant = INSTANT.test(v);
  const d = new Date(instant ? v : `${v}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return v;
  return digitsOf(
    new Intl.DateTimeFormat(localeTag(c.locale), {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: instant ? validZone(c.timeZone) : "UTC",
    }).format(d),
    c.digits,
  );
}

const money = (data: Record<string, unknown>, c: FamilyContext, key = "amountMinor"): string => {
  const minor = data[key];
  const currency = data.currency;
  if (typeof minor !== "number" || !Number.isFinite(minor) || typeof currency !== "string")
    return "";
  return digitsOf(formatMoney({ amountMinor: minor, currency }, localeTag(c.locale)), c.digits);
};

type Plural = Intl.LDMLPluralRule;
/** A sentence, or one per plural category of the count (`other` is required). */
export type FamilyTpl = string | (Partial<Record<Plural, string>> & { other: string });
/** One language's title and body for one catalogue entry. */
export interface FamilyWords {
  title: FamilyTpl;
  body: FamilyTpl;
}
type Tpl = FamilyTpl;
type Words = FamilyWords;

const SLOT = /\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g;

function pick(t: Tpl, locale: EmailLocale, count: number): string {
  if (typeof t === "string") return t;
  const cat = new Intl.PluralRules(locale).select(count);
  return t[cat] ?? t.other;
}

const render = (t: string, slots: Record<string, string>) =>
  t
    .replace(SLOT, (_, name: string) => slots[name] ?? "")
    .replace(/\s+/g, " ")
    .trim();

/** The catalogue in en / ar / ru: variant id → words. A kind may have several variants (see `choose`). */
const BASE_COPY = {
  // Academorix AI (ACA-2723): an outside assistant's change waits for the person's approval.
  // Fixed words: never the change, the amount or a child's name.
  "account.ai_approval_waiting": {
    en: {
      title: "An assistant is waiting for your approval",
      body: "Open Academorix to approve or decline the change. Nothing changes until you do.",
    },
    ar: {
      title: "مساعد ينتظر موافقتك",
      body: "افتح Academorix للموافقة على التغيير أو رفضه. لن يتغيّر شيء حتى تفعل.",
    },
    ru: {
      title: "Ассистент ждёт вашего одобрения",
      body: "Откройте Academorix, чтобы одобрить или отклонить изменение. Пока вы не решите, ничего не изменится.",
    },
  },
  // Sites revamp: fixed words, the ask's id only (never the quote, a name or a child).
  "documents.quote_permission_asked": {
    en: {
      title: "May we quote you?",
      body: "The academy asks to share your feedback on its website. Open the app to choose how you are named, or say no.",
    },
    ar: {
      title: "هل يمكننا اقتباس كلماتك؟",
      body: "تطلب الأكاديمية مشاركة ملاحظاتك على موقعها الإلكتروني. افتح التطبيق لتختار كيف يظهر اسمك، أو لترفض.",
    },
    ru: {
      title: "Можно вас процитировать?",
      body: "Академия просит разрешения разместить ваш отзыв на своём сайте. Откройте приложение, чтобы выбрать, как вас подписать, или отказаться.",
    },
  },
  "payments.invoice_issued": {
    en: { title: "Invoice {{number}}", body: "{{amount}} — due {{dueOn}}." },
    ar: { title: "الفاتورة {{number}}", body: "{{amount}} — تاريخ الاستحقاق {{dueOn}}." },
    ru: { title: "Счёт {{number}}", body: "{{amount}} — оплатить до {{dueOn}}." },
  },
  "payments.payment_received": {
    en: { title: "Payment received", body: "Thanks — {{number}} is paid." },
    ar: { title: "تم استلام الدفعة", body: "شكرًا لك — تم سداد الفاتورة {{number}}." },
    ru: { title: "Платёж получен", body: "Спасибо — счёт {{number}} оплачен." },
  },
  "payments.payment_failed": {
    en: {
      title: "Payment failed",
      body: "We couldn't take {{amount}} for {{number}}. Update your card to keep the membership active.",
    },
    ar: {
      title: "تعذّر الدفع",
      body: "لم نتمكن من خصم {{amount}} للفاتورة {{number}}. حدّث بطاقتك لتبقى عضويتك فعّالة.",
    },
    ru: {
      title: "Платёж не прошёл",
      body: "Не удалось списать {{amount}} по счёту {{number}}. Обновите карту, чтобы абонемент остался активным.",
    },
  },
  "payments.payment_due#autopay": {
    en: {
      title: "{{number}}: card payment on {{autopayOn}}",
      body: "We'll charge {{amount}} to your saved card on {{autopayOn}}. Pay before then or change your card in the app.",
    },
    ar: {
      title: "{{number}}: الدفع بالبطاقة في {{autopayOn}}",
      body: "سنخصم {{amount}} من بطاقتك المحفوظة في {{autopayOn}}. يمكنك السداد قبل ذلك أو تغيير البطاقة من التطبيق.",
    },
    ru: {
      title: "{{number}}: списание с карты {{autopayOn}}",
      body: "Мы спишем {{amount}} с вашей сохранённой карты {{autopayOn}}. Оплатите раньше или смените карту в приложении.",
    },
  },
  "payments.payment_due#overdue": {
    en: { title: "{{number}} is overdue", body: "{{amount}} due on {{dueOn}}." },
    ar: {
      title: "الفاتورة {{number}} متأخرة السداد",
      body: "المبلغ المستحق {{amount}} بتاريخ {{dueOn}}.",
    },
    ru: { title: "Счёт {{number}} просрочен", body: "К оплате {{amount}} до {{dueOn}}." },
  },
  "payments.payment_due#today": {
    en: { title: "{{number}} is due today", body: "{{amount}} due on {{dueOn}}." },
    ar: {
      title: "الفاتورة {{number}} مستحقة اليوم",
      body: "المبلغ المستحق {{amount}} بتاريخ {{dueOn}}.",
    },
    ru: {
      title: "Счёт {{number}} нужно оплатить сегодня",
      body: "К оплате {{amount}} до {{dueOn}}.",
    },
  },
  "payments.payment_due#soon": {
    en: { title: "{{number}} is due soon", body: "{{amount}} due on {{dueOn}}." },
    ar: {
      title: "الفاتورة {{number}} تستحق قريبًا",
      body: "المبلغ المستحق {{amount}} بتاريخ {{dueOn}}.",
    },
    ru: { title: "Скоро срок оплаты счёта {{number}}", body: "К оплате {{amount}} до {{dueOn}}." },
  },
  "payments.refund_failed": {
    en: {
      title: "Refund didn't go through",
      body: "We couldn't return {{amount}} to your card. The academy will be in touch to settle it another way.",
    },
    ar: {
      title: "تعذّر إتمام الاسترداد",
      body: "لم نتمكن من إعادة {{amount}} إلى بطاقتك. ستتواصل معك الأكاديمية لتسوية الأمر بطريقة أخرى.",
    },
    ru: {
      title: "Возврат не выполнен",
      body: "Не удалось вернуть {{amount}} на вашу карту. Академия свяжется с вами, чтобы решить вопрос другим способом.",
    },
  },
  "payments.refund_requested": {
    en: {
      title: "Refund request received",
      body: "We've received your refund request for {{amount}}. We'll let you know once it's reviewed.",
    },
    ar: {
      title: "استلمنا طلب الاسترداد",
      body: "استلمنا طلب استرداد {{amount}}. سنبلغك فور مراجعته.",
    },
    ru: {
      title: "Запрос на возврат получен",
      body: "Мы получили ваш запрос на возврат {{amount}}. Сообщим, когда он будет рассмотрен.",
    },
  },
  "payments.refund_decided#card": {
    en: { title: "Refund issued", body: "{{amount}} is on its way to your card ({{eta}})." },
    ar: { title: "تم إصدار الاسترداد", body: "المبلغ {{amount}} في طريقه إلى بطاقتك ({{eta}})." },
    ru: { title: "Возврат оформлен", body: "{{amount}} уже в пути на вашу карту ({{eta}})." },
  },
  "payments.refund_decided#wallet": {
    en: { title: "Refund issued", body: "{{amount}} is on its way to your wallet." },
    ar: { title: "تم إصدار الاسترداد", body: "المبلغ {{amount}} في طريقه إلى محفظتك." },
    ru: { title: "Возврат оформлен", body: "{{amount}} уже в пути на ваш кошелёк." },
  },
  "payments.refund_decided#declined": {
    en: {
      title: "Refund request declined",
      body: "Your refund request was declined. Open the order for details.",
    },
    ar: {
      title: "رُفض طلب الاسترداد",
      body: "رُفض طلب الاسترداد. افتح الطلب لمعرفة التفاصيل.",
    },
    ru: {
      title: "Запрос на возврат отклонён",
      body: "Ваш запрос на возврат отклонён. Подробности — в заказе.",
    },
  },
  "payments.wallet_credit_added#expiry": {
    en: { title: "{{amount}} added to your wallet", body: "{{reason}}. Use it by {{expiresOn}}." },
    ar: {
      title: "أُضيف {{amount}} إلى محفظتك",
      body: "{{reason}}. يمكنك استخدامه حتى {{expiresOn}}.",
    },
    ru: {
      title: "{{amount}} зачислено на ваш кошелёк",
      body: "{{reason}}. Используйте до {{expiresOn}}.",
    },
  },
  "payments.wallet_credit_added": {
    en: { title: "{{amount}} added to your wallet", body: "{{reason}}." },
    ar: { title: "أُضيف {{amount}} إلى محفظتك", body: "{{reason}}." },
    ru: { title: "{{amount}} зачислено на ваш кошелёк", body: "{{reason}}." },
  },
  "payments.session_units_expiring": {
    en: {
      title: {
        one: "{{count}} unused session credit expires {{when}}",
        other: "{{count}} unused session credits expire {{when}}",
      },
      body: {
        one: "Book a session by {{expiresOn}} to use it.",
        other: "Book a session by {{expiresOn}} to use them.",
      },
    },
    ar: {
      title: {
        one: "ينتهي رصيد حصة واحدة غير مستخدمة {{when}}",
        two: "ينتهي رصيد حصتين غير مستخدمتين {{when}}",
        few: "ينتهي رصيد {{count}} حصص غير مستخدمة {{when}}",
        other: "ينتهي رصيد {{count}} حصة غير مستخدمة {{when}}",
      },
      body: "احجز حصة قبل {{expiresOn}} للاستفادة من الرصيد.",
    },
    ru: {
      title: {
        one: "Истекает {{count}} неиспользованный кредит на занятие {{when}}",
        few: "Истекают {{count}} неиспользованных кредита на занятия {{when}}",
        other: "Истекают {{count}} неиспользованных кредитов на занятия {{when}}",
      },
      body: {
        one: "Запишитесь на занятие до {{expiresOn}}, чтобы использовать его.",
        other: "Запишитесь на занятие до {{expiresOn}}, чтобы использовать их.",
      },
    },
  },
  "schedule.session_created": {
    en: { title: "New session: {{title}}", body: "{{startsAt}}" },
    ar: { title: "حصة جديدة: {{title}}", body: "{{startsAt}}" },
    ru: { title: "Новое занятие: {{title}}", body: "{{startsAt}}" },
  },
  "schedule.session_changed": {
    en: { title: "Moved: {{title}}", body: "Now {{startsAt}} (was {{previous}})." },
    ar: {
      title: "تغيّر موعد الحصة: {{title}}",
      body: "الموعد الجديد {{startsAt}} (كان {{previous}}).",
    },
    ru: {
      title: "Занятие перенесено: {{title}}",
      body: "Теперь {{startsAt}} (было {{previous}}).",
    },
  },
  "schedule.session_changed#new": {
    en: { title: "Moved: {{title}}", body: "Now {{startsAt}}." },
    ar: { title: "تغيّر موعد الحصة: {{title}}", body: "الموعد الجديد {{startsAt}}." },
    ru: { title: "Занятие перенесено: {{title}}", body: "Теперь {{startsAt}}." },
  },
  "schedule.session_cancelled": {
    en: { title: "Cancelled: {{title}}", body: "{{reason}}" },
    ar: { title: "أُلغيت الحصة: {{title}}", body: "{{reason}}" },
    ru: { title: "Занятие отменено: {{title}}", body: "{{reason}}" },
  },
  "schedule.session_cancelled#plain": {
    en: { title: "Cancelled: {{title}}", body: "This session won't go ahead." },
    ar: { title: "أُلغيت الحصة: {{title}}", body: "لن تُقام هذه الحصة." },
    ru: { title: "Занятие отменено: {{title}}", body: "Это занятие не состоится." },
  },
  "schedule.fixture_moved": {
    en: { title: "Fixture moved to {{startsAt}}", body: "{{teamName}}{{vs}}{{venue}}" },
    ar: { title: "تغيّر موعد المباراة إلى {{startsAt}}", body: "{{teamName}}{{vs}}{{venue}}" },
    ru: { title: "Матч перенесён на {{startsAt}}", body: "{{teamName}}{{vs}}{{venue}}" },
  },
  "rsvp.rsvp_reminder": {
    en: { title: "Going to {{title}}?", body: "Let the coach know if your child is coming." },
    ar: { title: "هل ستحضرون {{title}}؟", body: "أخبر المدرّب إن كان طفلك سيحضر." },
    ru: { title: "Придёте на «{{title}}»?", body: "Сообщите тренеру, придёт ли ваш ребёнок." },
  },
  "attendance.marked_absent": {
    en: {
      title: "Marked absent",
      body: "Your child was marked absent today. Let the coach know if that's wrong.",
    },
    ar: {
      title: "تم تسجيل غياب",
      body: "سُجّل طفلك غائبًا اليوم. أخبر المدرّب إن كان ذلك غير صحيح.",
    },
    ru: {
      title: "Отмечено отсутствие",
      body: "Вашего ребёнка сегодня отметили как отсутствующего. Если это ошибка, сообщите тренеру.",
    },
  },
  "attendance.marked_late": {
    en: { title: "Marked late", body: "Your child was marked late today." },
    ar: { title: "تم تسجيل تأخر", body: "سُجّل طفلك متأخرًا اليوم." },
    ru: { title: "Отмечено опоздание", body: "Вашего ребёнка сегодня отметили как опоздавшего." },
  },
  "attendance.absence_streak": {
    en: {
      title: "Missed {{count}} sessions in a row",
      body: "Your child has missed {{count}} {{teamName}} sessions in a row. Let the coach know if anything's wrong.",
    },
    ar: {
      title: {
        two: "الغياب عن حصتين متتاليتين",
        few: "الغياب عن {{count}} حصص متتالية",
        other: "الغياب عن {{count}} حصة متتالية",
      },
      body: {
        two: "فاتت طفلك حصتان متتاليتان من حصص {{teamName}}. أخبر المدرّب إن كان هناك ما يستدعي القلق.",
        few: "فاتت طفلك {{count}} حصص متتالية من حصص {{teamName}}. أخبر المدرّب إن كان هناك ما يستدعي القلق.",
        other:
          "فاتت طفلك {{count}} حصة متتالية من حصص {{teamName}}. أخبر المدرّب إن كان هناك ما يستدعي القلق.",
      },
    },
    ru: {
      title: {
        one: "Пропущено {{count}} занятие подряд",
        few: "Пропущено {{count}} занятия подряд",
        other: "Пропущено {{count}} занятий подряд",
      },
      body: {
        one: "Ваш ребёнок пропустил {{count}} занятие подряд ({{teamName}}). Сообщите тренеру, если что-то не так.",
        few: "Ваш ребёнок пропустил {{count}} занятия подряд ({{teamName}}). Сообщите тренеру, если что-то не так.",
        other:
          "Ваш ребёнок пропустил {{count}} занятий подряд ({{teamName}}). Сообщите тренеру, если что-то не так.",
      },
    },
  },
} satisfies Record<string, Pick<FullCopy<Words>, "en" | "ar" | "ru">>;

/** A catalogue id (a notification key, plus `#variant` where a kind has several wordings). */
export type FamilyCopyId = keyof typeof BASE_COPY;

/** The catalogue in all fifteen: the base three plus the twelve of `family-copy-languages.ts`. */
const COPY: Readonly<Record<string, FullCopy<Words>>> = Object.fromEntries(
  (Object.keys(BASE_COPY) as FamilyCopyId[]).map((id) => [
    id,
    {
      ...BASE_COPY[id],
      ...Object.fromEntries(MORE_LOCALES.map((l) => [l, FAMILY_COPY_MORE[id][l]])),
    } as FullCopy<Words>,
  ]),
);

/** Exported for tests: the catalogue in all fifteen languages. */
export const FAMILY_COPY: Readonly<Record<string, FullCopy<FamilyWords>>> = COPY;

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const positive = (v: unknown): number => (typeof v === "number" && v > 0 ? v : 0);

/** "in 3 days" / "tomorrow" for the units-expiring notice. */
function whenWords(days: number, c: FamilyContext): string {
  const n = digitsOf(String(days), c.digits);
  if (c.locale === "ru") return days === 1 ? "завтра" : `через ${n} дн.`;
  if (c.locale === "en") return days === 1 ? "tomorrow" : `in ${n} days`;
  if (c.locale !== "ar") {
    const w = FAMILY_WORDS_MORE[c.locale];
    return days === 1 ? w.tomorrow : w.inDays(n);
  }
  if (days === 1) return "غدًا";
  if (days === 2) return "بعد يومين";
  return days >= 3 && days <= 10 ? `بعد ${n} أيام` : `بعد ${n} يومًا`;
}

interface Chosen {
  id: string;
  slots: Record<string, string>;
  /** Slots that must be non-empty, else the producer's own text is kept. */
  needs: string[];
  count?: number;
}

/** Pick the variant and compute its slots from `data` (null = no family copy for this notice). */
function choose(key: string, d: Record<string, unknown>, c: FamilyContext): Chosen | null {
  const amount = money(d, c);
  switch (key) {
    case "payments.invoice_issued":
      return {
        id: key,
        slots: {
          number: text(d.number),
          amount: money(d, c, typeof d.totalMinor === "number" ? "totalMinor" : "amountMinor"),
          dueOn: formatDayOnly(d.dueOn, c),
        },
        needs: ["number", "amount", "dueOn"],
      };
    case "payments.payment_received":
      return { id: key, slots: { number: text(d.number) }, needs: ["number"] };
    case "payments.payment_failed":
      return { id: key, slots: { number: text(d.number), amount }, needs: ["number", "amount"] };
    case "payments.payment_due": {
      const phase = d.autopayOn ? "autopay" : d.phase;
      if (phase !== "autopay" && phase !== "overdue" && phase !== "today" && phase !== "soon")
        return null;
      return {
        id: `${key}#${phase}`,
        slots: {
          number: text(d.number),
          amount,
          dueOn: formatDayOnly(d.dueOn, c),
          autopayOn: formatDayOnly(d.autopayOn, c),
        },
        needs:
          phase === "autopay" ? ["number", "amount", "autopayOn"] : ["number", "amount", "dueOn"],
      };
    }
    case "payments.refund_failed":
    case "payments.refund_requested":
      return { id: key, slots: { amount }, needs: ["amount"] };
    case "payments.refund_decided": {
      const variant =
        d.approved === false ? "declined" : d.destination === "wallet" ? "wallet" : "card";
      // An approved refund whose destination isn't known keeps the producer's text.
      if (d.approved !== false && d.destination !== "card" && d.destination !== "wallet")
        return null;
      const eta = `${digitsOf("5", c.digits)}–${digitsOf("10", c.digits)} ${
        c.locale === "en"
          ? "days"
          : c.locale === "ru"
            ? "дней"
            : c.locale === "ar"
              ? "أيام"
              : FAMILY_WORDS_MORE[c.locale].days
      }`;
      return {
        id: `${key}#${variant}`,
        slots: { amount, eta },
        needs: variant === "declined" ? [] : ["amount"],
      };
    }
    case "payments.wallet_credit_added":
      return {
        id: d.expiresOn ? `${key}#expiry` : key,
        slots: { amount, reason: text(d.reason), expiresOn: formatDayOnly(d.expiresOn, c) },
        needs: d.expiresOn ? ["amount", "reason", "expiresOn"] : ["amount", "reason"],
      };
    case "payments.session_units_expiring": {
      const units = positive(d.units);
      const days = positive(d.daysLeft);
      return {
        id: key,
        slots: {
          count: digitsOf(String(units), c.digits),
          when: whenWords(days, c),
          expiresOn: formatDayOnly(d.expiresOn, c),
        },
        needs: ["count", "when", "expiresOn"],
        count: units,
      };
    }
    case "schedule.session_created":
      return {
        id: key,
        slots: { title: text(d.title), startsAt: formatInstant(d.startsAt, c) },
        needs: ["title", "startsAt"],
      };
    case "schedule.session_changed": {
      if (d.audience === "coach") return null;
      const previous = formatInstant(d.previousStartsAt, c);
      return {
        id: previous ? key : `${key}#new`,
        slots: { title: text(d.title), startsAt: formatInstant(d.startsAt, c), previous },
        needs: ["title", "startsAt"],
      };
    }
    case "schedule.session_cancelled": {
      if (d.audience === "coach") return null;
      const reason = text(d.reason);
      return {
        id: reason ? key : `${key}#plain`,
        slots: { title: text(d.title), reason },
        needs: ["title"],
      };
    }
    case "schedule.fixture_moved": {
      const opponent = text(d.opponent);
      const venue = text(d.venue);
      const vsWord =
        c.locale === "en"
          ? "vs"
          : c.locale === "ru"
            ? "против"
            : c.locale === "ar"
              ? "ضد"
              : FAMILY_WORDS_MORE[c.locale].vs;
      const vs = opponent ? ` ${vsWord} ${opponent}` : "";
      return {
        id: key,
        slots: {
          teamName: text(d.teamName),
          startsAt: formatInstant(d.startsAt, c),
          vs,
          venue: venue ? ` · ${venue}` : "",
        },
        needs: ["teamName", "startsAt"],
      };
    }
    case "rsvp.rsvp_reminder":
      return { id: key, slots: { title: text(d.title) }, needs: ["title"] };
    case "attendance.marked_absent":
    case "attendance.marked_late":
      return { id: key, slots: {}, needs: [] };
    case "documents.quote_permission_asked":
      // Fixed words: the ask's id only, never the quote, a name or a child.
      return { id: key, slots: {}, needs: [] };
    case "account.ai_approval_waiting":
      // Fixed words: the approval's id only, never the change, the amount or a child.
      return { id: key, slots: {}, needs: [] };
    case "attendance.absence_streak": {
      // The coaches' copy (no audience mark) keeps the producer's text.
      if (d.audience !== "guardian") return null;
      const count = positive(d.count);
      return {
        id: key,
        slots: { count: digitsOf(String(count), c.digits), teamName: text(d.teamName) },
        needs: ["count", "teamName"],
        count,
      };
    }
    default:
      return null;
  }
}

/** Does this kind have built-in family copy at all (cheap; lets callers skip the lookups)? */
export const hasFamilyCopy = (category: string, kind: string): boolean =>
  Object.keys(COPY).some((k) => k.split("#")[0] === `${category}.${kind}`);

/**
 * The built-in title and body for one family notification in the recipient's language, or null
 * when this notice has none (a coach's copy, another kind, or `data` lacking what the sentence
 * needs) and the producer's text should stand.
 */
export function familyCopy(
  category: string,
  kind: string,
  data: unknown,
  context: FamilyContext,
): { title: string; body: string } | null {
  // Every catalogue entry carries all fifteen (LANG-L04); a locale outside them reads English.
  const ctx: FamilyContext = { ...context, locale: TAG[context.locale] ? context.locale : "en" };
  const key = `${category}.${kind}`;
  if (!hasFamilyCopy(category, kind) || !data || typeof data !== "object") return null;
  const chosen = choose(key, data as Record<string, unknown>, ctx);
  if (!chosen) return null;
  if (chosen.needs.some((n) => !chosen.slots[n])) return null;
  const entry = COPY[chosen.id];
  if (!entry) return null;
  const words = inLocale(entry, ctx.locale);
  const count = chosen.count ?? 1;
  return {
    title: render(pick(words.title, ctx.locale, count), chosen.slots),
    body: render(pick(words.body, ctx.locale, count), chosen.slots),
  };
}
