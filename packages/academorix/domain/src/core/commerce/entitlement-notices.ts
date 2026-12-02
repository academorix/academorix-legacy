import { formatMoney, money } from "../billing/billing";
import {
  ENTITLEMENT_NOTICE_COPY_MORE,
  MORE_NOTICE_LOCALES,
  type EntitlementCopyKey,
  type MoreNoticeLocale,
} from "./entitlement-notices-languages";
import type { Iso } from "../ids";
import { notificationIntent, type NotificationIntent } from "../comms/notifications";

/*
 * Spec 058 E.29 — the session-units notices: booking confirmed / cancelled / changed, low units,
 * allowance renewed, extra-session approval and extra-session charge receipt.
 *
 * Commerce publishes one flat `EntitlementNotice` per fact (through its outbox); the notification
 * service turns it into a typed intent with `entitlementNoticeIntent` and renders the built-in copy
 * in the recipient's language (`ENTITLEMENT_NOTICE_COPY`, all fifteen: en / ar / ru here, the twelve
 * others in `entitlement-notices-languages.ts`, LANG-L04) unless the academy wrote
 * its own. Ids, counts and amounts only: never a child's name in a lock-screen preview (the app
 * shows whose child from `athleteId`).
 *
 * Booking confirmed / cancelled share their notification kinds with scheduling's seat notice
 * (`bookingIntents`): ONE notice per booking. A funded booking (`booking.funding` = entitlements)
 * is told by commerce through this module, an unfunded one by scheduling's seat notice — the
 * `session-booking-changed` event says which (`fundedNotice`). The intent carries the seat fields
 * (session id, start, title — no child name) plus the funding fields.
 */

export type EntitlementNoticeKind =
  | "booking_confirmed"
  | "booking_cancelled"
  | "booking_changed"
  | "units_low"
  | "allowance_renewed"
  | "extra_approval"
  | "extra_receipt";

export const ENTITLEMENT_NOTICE_KINDS: readonly EntitlementNoticeKind[] = [
  "booking_confirmed",
  "booking_cancelled",
  "booking_changed",
  "units_low",
  "allowance_renewed",
  "extra_approval",
  "extra_receipt",
];

/** One notice, flat (the pub/sub wire shape): only the fields of its kind are set. */
export interface EntitlementNotice {
  kind: EntitlementNoticeKind;
  /** `<kind>:<the fact's own key>` — one notice per fact, whatever the redeliveries. */
  dedupeKey: string;
  recipientUserId: string;
  athleteId: string;
  bookingId: string | null;
  sessionId: string | null;
  grantId: string | null;
  extraId: string | null;
  invoiceId: string | null;
  /** booking_confirmed: allowance | credits | payg. */
  source: "allowance" | "credits" | "payg" | null;
  /** booking_cancelled: released | forfeited. */
  outcome: "released" | "forfeited" | null;
  units: number | null;
  /** units_low: usable units left. */
  available: number | null;
  amountMinor: number | null;
  currency: string | null;
  cancelDeadline: Iso | null;
  cycleEnd: string | null;
  /** booking_changed: the academy cancel also granted a make-up lot. */
  makeUp: boolean | null;
  /** booking_confirmed / booking_cancelled: when the session starts (the funding's own record). */
  sessionStartsAt?: Iso | null;
  occurredAt: Iso;
}

/** The booked session as the seat notice shows it (notifications reads it from scheduling). */
export interface NoticeSession {
  title: string;
  startsAt: Iso;
}

/** The notification key (`category.kind`) each notice is delivered as. */
export const ENTITLEMENT_NOTICE_KEY: Record<EntitlementNoticeKind, string> = {
  booking_confirmed: "schedule.booking_confirmed",
  booking_cancelled: "schedule.booking_cancelled",
  booking_changed: "schedule.booking_changed",
  units_low: "payments.session_units_low",
  allowance_renewed: "payments.session_allowance_renewed",
  extra_approval: "payments.extra_session_approval",
  extra_receipt: "payments.extra_session_charged",
};

/** The fifteen languages the notice copy is written in. */
export type NoticeLocale = "en" | "ar" | "ru" | MoreNoticeLocale;

const NOTICE_LOCALES: readonly NoticeLocale[] = ["en", "ar", "ru", ...MORE_NOTICE_LOCALES];

/**
 * Any language tag → one of the fifteen (`ar-SA` → `ar`, `zh-CN` → `zh-Hans`, `pt-PT` → `pt-BR`,
 * `tl` → `fil`, unknown → `en`); the same mapping as `emailLocale` in `@academorix/emails`.
 */
export function noticeLocale(tag: string | null | undefined): NoticeLocale {
  const lower = tag?.toLowerCase().replace("_", "-");
  if (!lower) return "en";
  if (lower.startsWith("zh")) return "zh-Hans";
  if (lower.startsWith("pt")) return "pt-BR";
  if (lower.startsWith("tl") || lower.startsWith("fil")) return "fil";
  return (
    NOTICE_LOCALES.find((l) => l !== "zh-Hans" && l !== "pt-BR" && lower.startsWith(l)) ?? "en"
  );
}
interface Copy {
  title: string;
  body: string;
}

/**
 * Built-in copy per notification key and language. `{{slots}}` take the intent's data (plus
 * `amount` and `deadline`, formatted). Variant keys (`…#released`) pick the wording of one
 * outcome; the plain key is the default.
 */
const BASE_COPY: Record<EntitlementCopyKey, Record<"en" | "ar" | "ru", Copy>> = {
  "schedule.booking_confirmed#allowance": {
    en: {
      title: "Booking confirmed",
      body: "Paid from the plan's sessions ({{units}}). Cancel before {{deadline}} to get it back.",
    },
    ar: {
      title: "تم تأكيد الحجز",
      body: "مدفوع من حصص الاشتراك ({{units}}). ألغِ قبل {{deadline}} لاستعادتها.",
    },
    ru: {
      title: "Бронирование подтверждено",
      body: "Оплачено из занятий абонемента ({{units}}). Отмените до {{deadline}}, чтобы вернуть.",
    },
  },
  "schedule.booking_confirmed#credits": {
    en: {
      title: "Booking confirmed",
      body: "Paid with {{units}} pack session(s). Cancel before {{deadline}} to get them back.",
    },
    ar: {
      title: "تم تأكيد الحجز",
      body: "مدفوع من حصص الباقة ({{units}}). ألغِ قبل {{deadline}} لاستعادتها.",
    },
    ru: {
      title: "Бронирование подтверждено",
      body: "Оплачено занятиями из пакета ({{units}}). Отмените до {{deadline}}, чтобы вернуть.",
    },
  },
  "schedule.booking_confirmed#payg": {
    en: {
      title: "Booking confirmed",
      body: "Pay as you go: {{amount}}. Cancel before {{deadline}} for no charge.",
    },
    ar: {
      title: "تم تأكيد الحجز",
      body: "الدفع حسب الحصة: {{amount}}. ألغِ قبل {{deadline}} دون رسوم.",
    },
    ru: {
      title: "Бронирование подтверждено",
      body: "Оплата за занятие: {{amount}}. Отмените до {{deadline}} без оплаты.",
    },
  },
  "schedule.booking_cancelled#released": {
    en: {
      title: "Booking cancelled",
      body: "The session units ({{units}}) are back in the wallet.",
    },
    ar: { title: "تم إلغاء الحجز", body: "عادت الحصص ({{units}}) إلى المحفظة." },
    ru: { title: "Бронирование отменено", body: "Занятия ({{units}}) вернулись в кошелёк." },
  },
  "schedule.booking_cancelled#forfeited": {
    en: {
      title: "Booking cancelled late",
      body: "It was after the cancellation deadline, so the session units ({{units}}) are used.",
    },
    ar: {
      title: "تم إلغاء الحجز متأخرًا",
      body: "تم الإلغاء بعد الموعد النهائي، لذلك احتُسبت الحصص ({{units}}).",
    },
    ru: {
      title: "Поздняя отмена",
      body: "Отмена после крайнего срока, поэтому занятия ({{units}}) списаны.",
    },
  },
  "schedule.booking_changed": {
    en: {
      title: "Session cancelled by the academy",
      body: "The booked session won't run. Its session units ({{units}}) are back in the wallet.",
    },
    ar: {
      title: "ألغت الأكاديمية الحصة",
      body: "لن تُقام الحصة المحجوزة. عادت حصصها ({{units}}) إلى المحفظة.",
    },
    ru: {
      title: "Академия отменила занятие",
      body: "Забронированное занятие не состоится. Занятия ({{units}}) вернулись в кошелёк.",
    },
  },
  "schedule.booking_changed#make_up": {
    en: {
      title: "Session cancelled by the academy",
      body: "The booked session won't run. Its units ({{units}}) are back, plus a make-up session.",
    },
    ar: {
      title: "ألغت الأكاديمية الحصة",
      body: "لن تُقام الحصة المحجوزة. عادت حصصها ({{units}}) مع حصة تعويضية.",
    },
    ru: {
      title: "Академия отменила занятие",
      body: "Забронированное занятие не состоится. Занятия ({{units}}) вернулись, плюс занятие-компенсация.",
    },
  },
  "payments.session_units_low": {
    en: {
      title: "Running low on sessions",
      body: "Sessions left: {{available}}. Top up with a pack before the next booking.",
    },
    ar: {
      title: "الحصص على وشك النفاد",
      body: "الحصص المتبقية: {{available}}. اشترِ باقة قبل الحجز التالي.",
    },
    ru: {
      title: "Занятия заканчиваются",
      body: "Осталось занятий: {{available}}. Купите пакет до следующего бронирования.",
    },
  },
  "payments.session_allowance_renewed": {
    en: {
      title: "New sessions this cycle",
      body: "The membership renewed: {{units}} session(s) until {{cycleEnd}}.",
    },
    ar: {
      title: "حصص جديدة لهذه الدورة",
      body: "تم تجديد الاشتراك: {{units}} حصة حتى {{cycleEnd}}.",
    },
    ru: {
      title: "Новые занятия на период",
      body: "Абонемент продлён: занятий — {{units}}, до {{cycleEnd}}.",
    },
  },
  "payments.extra_session_approval": {
    en: {
      title: "Approve an extra session?",
      body: "A session was attended with nothing left to pay for it ({{amount}}). Nothing is charged until you agree.",
    },
    ar: {
      title: "الموافقة على حصة إضافية؟",
      body: "حُضرت حصة دون حصص متبقية تغطيها ({{amount}}). لن يُخصم أي مبلغ قبل موافقتك.",
    },
    ru: {
      title: "Подтвердить дополнительное занятие?",
      body: "Занятие посещено без оплаченного остатка ({{amount}}). Без вашего согласия ничего не списывается.",
    },
  },
  "payments.extra_session_charged": {
    en: {
      title: "Extra session invoiced",
      body: "An extra session was invoiced: {{amount}}.",
    },
    ar: { title: "فاتورة حصة إضافية", body: "صدرت فاتورة لحصة إضافية: {{amount}}." },
    ru: {
      title: "Счёт за дополнительное занятие",
      body: "Выставлен счёт за дополнительное занятие: {{amount}}.",
    },
  },
};

/** The copy in all fifteen: en / ar / ru above plus the twelve of `entitlement-notices-languages.ts`. */
export const ENTITLEMENT_NOTICE_COPY: Record<
  string,
  Record<NoticeLocale, Copy>
> = Object.fromEntries(
  (Object.keys(BASE_COPY) as EntitlementCopyKey[]).map((key) => [
    key,
    {
      ...BASE_COPY[key],
      ...Object.fromEntries(
        MORE_NOTICE_LOCALES.map((l) => [l, ENTITLEMENT_NOTICE_COPY_MORE[l][key]]),
      ),
    } as Record<NoticeLocale, Copy>,
  ]),
);

/** The copy key for one notice: its notification key plus the outcome variant, if any. */
export function entitlementCopyKey(key: string, data: Record<string, unknown>): string {
  const variant =
    key === "schedule.booking_confirmed"
      ? `#${String(data.source ?? "")}`
      : key === "schedule.booking_cancelled"
        ? `#${String(data.outcome ?? "")}`
        : key === "schedule.booking_changed" && data.makeUp === true
          ? "#make_up"
          : "";
  return ENTITLEMENT_NOTICE_COPY[`${key}${variant}`] ? `${key}${variant}` : key;
}

/** The built-in copy of a notification in `locale` (null when the key has none). */
export function entitlementNoticeCopy(
  key: string,
  locale: string,
  data: Record<string, unknown>,
): Copy | null {
  const table = ENTITLEMENT_NOTICE_COPY[entitlementCopyKey(key, data)];
  if (!table) return null;
  const lang = noticeLocale(locale);
  const vars: Record<string, unknown> = { ...data };
  if (typeof data.amountMinor === "number" && typeof data.currency === "string")
    vars.amount = formatMoney(money(data.amountMinor, data.currency), lang);
  if (typeof data.cancelDeadline === "string")
    vars.deadline = data.cancelDeadline.slice(0, 16).replace("T", " ");
  const fill = (t: string) =>
    t.replace(/\{\{\s*([A-Za-z]+)\s*\}\}/g, (_, k: string) => {
      const v = vars[k];
      return typeof v === "string" || typeof v === "number" ? String(v) : "";
    });
  return { title: fill(table[lang].title), body: fill(table[lang].body) };
}

const opt = <K extends string, V>(k: K, v: V | null | undefined) =>
  (v === null || v === undefined ? {} : { [k]: v }) as Partial<Record<K, V>>;

/**
 * The typed intent for one notice (English copy; the delivery swaps in the recipient's language).
 * Returns null when a required field of the kind is missing — the notice is dropped, never sent
 * half-empty. `session` (booking kinds): the session's title and start, read from scheduling; the
 * start falls back to the funding's own `sessionStartsAt` and the title to "Session".
 */
export function entitlementNoticeIntent(
  n: EntitlementNotice,
  session?: NoticeSession | null,
): NotificationIntent | null {
  const base = {
    dedupeKey: n.dedupeKey,
    recipientUserId: n.recipientUserId,
    athleteId: n.athleteId,
    createdAt: n.occurredAt,
  };
  const en = (key: string, data: Record<string, unknown>) =>
    entitlementNoticeCopy(key, "en", data) ?? { title: "", body: "" };
  const startsAt = session?.startsAt ?? n.sessionStartsAt ?? null;
  const title = session?.title || "Session";
  switch (n.kind) {
    case "booking_confirmed": {
      if (!n.bookingId || !n.sessionId || !n.source || !n.cancelDeadline || !startsAt) return null;
      const data = {
        bookingId: n.bookingId,
        eventId: n.sessionId,
        startsAt,
        title,
        source: n.source,
        units: n.units ?? 0,
        ...opt("amountMinor", n.amountMinor),
        ...opt("currency", n.currency),
        cancelDeadline: n.cancelDeadline,
      };
      return notificationIntent("schedule", "booking_confirmed", {
        ...base,
        ...en("schedule.booking_confirmed", data),
        data,
      });
    }
    case "booking_cancelled": {
      if (!n.bookingId || !n.sessionId || !n.outcome || !startsAt) return null;
      const data = {
        bookingId: n.bookingId,
        eventId: n.sessionId,
        startsAt,
        title,
        outcome: n.outcome,
        units: n.units ?? 0,
      };
      return notificationIntent("schedule", "booking_cancelled", {
        ...base,
        ...en("schedule.booking_cancelled", data),
        data,
      });
    }
    case "booking_changed": {
      if (!n.bookingId || !n.sessionId) return null;
      const data = {
        bookingId: n.bookingId,
        sessionId: n.sessionId,
        change: "academy_cancelled" as const,
        makeUp: n.makeUp === true,
        units: n.units ?? 0,
      };
      return notificationIntent("schedule", "booking_changed", {
        ...base,
        ...en("schedule.booking_changed", data),
        data,
      });
    }
    case "units_low": {
      if (n.available === null) return null;
      const data = { available: n.available };
      return notificationIntent("payments", "session_units_low", {
        ...base,
        ...en("payments.session_units_low", data),
        data,
      });
    }
    case "allowance_renewed": {
      if (!n.grantId || n.units === null) return null;
      const data = { grantId: n.grantId, units: n.units, ...opt("cycleEnd", n.cycleEnd) };
      return notificationIntent("payments", "session_allowance_renewed", {
        ...base,
        ...en("payments.session_allowance_renewed", data),
        data,
      });
    }
    case "extra_approval": {
      if (!n.extraId || !n.sessionId) return null;
      const data = {
        extraId: n.extraId,
        sessionId: n.sessionId,
        ...opt("amountMinor", n.amountMinor),
        ...opt("currency", n.currency),
      };
      return notificationIntent("payments", "extra_session_approval", {
        ...base,
        ...en("payments.extra_session_approval", data),
        data,
      });
    }
    case "extra_receipt": {
      if (!n.extraId || !n.sessionId || n.amountMinor === null || !n.currency) return null;
      const data = {
        extraId: n.extraId,
        sessionId: n.sessionId,
        ...opt("invoiceId", n.invoiceId),
        amountMinor: n.amountMinor,
        currency: n.currency,
      };
      return notificationIntent("payments", "extra_session_charged", {
        ...base,
        ...en("payments.extra_session_charged", data),
        data,
      });
    }
  }
}

/** A notice with every field null but the ones given — what commerce stages. */
export function entitlementNotice(
  n: Pick<
    EntitlementNotice,
    "kind" | "dedupeKey" | "recipientUserId" | "athleteId" | "occurredAt"
  > &
    Partial<EntitlementNotice>,
): EntitlementNotice {
  return {
    bookingId: null,
    sessionId: null,
    grantId: null,
    extraId: null,
    invoiceId: null,
    source: null,
    outcome: null,
    units: null,
    available: null,
    amountMinor: null,
    currency: null,
    cancelDeadline: null,
    cycleEnd: null,
    makeUp: null,
    ...n,
  };
}

/** Low-units mark: notify when a booking or a session used left this many usable units or fewer. */
export const DEFAULT_LOW_UNITS_AT = 2;

/** Crossed the low mark with this change: was above it, is now at or below it (once per crossing). */
export const crossedLowUnits = (before: number, after: number, at: number): boolean =>
  at > 0 && before > at && after <= at;
