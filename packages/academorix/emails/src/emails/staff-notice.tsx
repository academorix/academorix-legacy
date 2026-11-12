import { Layout, type Academy } from "../components/layout";
import { Cta, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * Academy → a staff member: something waits for their attention. Kind-only, like the staff push:
 * it never carries a child's name or any detail. An incident notice only says that an incident
 * was reported for a session; the report is read in the console, where access is checked and
 * logged (AGENTS.md: safeguarding notices carry no child name or detail).
 *
 * The safeguarding kinds (`SAFEGUARDING_NOTICE_KINDS`) are the mandatory email of a safeguarding
 * notification. They also reach guardians (an emergency alert, a stopped pickup), so their copy
 * names no place to open and no person: the alert's text, the child and the time stay in the app.
 */
export const SAFEGUARDING_NOTICE_KINDS = [
  "emergency_alert",
  "concern_raised",
  "pickup_blocked",
  "late_pickup",
  "welfare_check",
  "concern_update",
] as const;
export type SafeguardingNoticeKind = (typeof SAFEGUARDING_NOTICE_KINDS)[number];

export type StaffNoticeKind =
  | "registration_submitted"
  | "incident_reported_staff"
  | "approval_requested"
  | "expense_submitted"
  | SafeguardingNoticeKind;

const isSafeguardingKind = (k: StaffNoticeKind): k is SafeguardingNoticeKind =>
  (SAFEGUARDING_NOTICE_KINDS as readonly string[]).includes(k);

export interface StaffNoticeEmailProps {
  academy: Academy;
  kind: StaffNoticeKind;
  recipientFirstName: string;
  url: string;
  /** Registration notices only; an incident notice can't be turned off. */
  preferencesUrl?: string | null;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: {
      registration_submitted: "A new registration is waiting for review",
      incident_reported_staff: "An incident was reported for a session",
      approval_requested: "A request is waiting for your decision",
      expense_submitted: "An expense claim is waiting for review",
      emergency_alert: "An emergency alert needs your attention",
      concern_raised: "A safeguarding concern was raised",
      pickup_blocked: "A pickup was stopped",
      late_pickup: "Pickup is running late after a session",
      welfare_check: "A welfare check needs your attention",
      concern_update: "A safeguarding case was updated",
    },
    preview: {
      registration_submitted: "Open the registrations to review it.",
      incident_reported_staff: "The details are only in the console.",
      approval_requested: "Open the approvals to decide it.",
      expense_submitted: "Open the expenses to review it.",
      emergency_alert: "Open the app to read and acknowledge it.",
      concern_raised: "The details are only in the app.",
      pickup_blocked: "The details are only in the app.",
      late_pickup: "Open the app to check the pickup list.",
      welfare_check: "The details are only in the app.",
      concern_update: "The details are only in the app.",
    },
    eyebrow: {
      registration_submitted: "Registrations",
      incident_reported_staff: "Safeguarding",
      approval_requested: "Approvals",
      expense_submitted: "Expenses",
      emergency_alert: "Safeguarding",
      concern_raised: "Safeguarding",
      pickup_blocked: "Safeguarding",
      late_pickup: "Safeguarding",
      welfare_check: "Safeguarding",
      concern_update: "Safeguarding",
    },
    body: (p: StaffNoticeEmailProps) =>
      p.kind === "registration_submitted"
        ? `Hi ${p.recipientFirstName}, a new registration request is waiting for review at ${p.academy.name}.`
        : p.kind === "incident_reported_staff"
          ? `Hi ${p.recipientFirstName}, an incident was reported for a session at ${p.academy.name}. For privacy, the details are only in the console — please open the report there.`
          : p.kind === "approval_requested"
            ? `Hi ${p.recipientFirstName}, a request is waiting for your decision at ${p.academy.name}.`
            : `Hi ${p.recipientFirstName}, an expense claim is waiting for review at ${p.academy.name}.`,
    cta: {
      registration_submitted: "Review registrations",
      incident_reported_staff: "Open the report",
      approval_requested: "Open approvals",
      expense_submitted: "Review expenses",
      emergency_alert: "Open the alert",
      concern_raised: "Open the case",
      pickup_blocked: "Open the app",
      late_pickup: "Open the pickup list",
      welfare_check: "Open the app",
      concern_update: "Open the case",
    },
    mandatory: "Incident notices follow the safeguarding rules and can't be turned off.",
    safeguarding: {
      emergency_alert: (p: StaffNoticeEmailProps) =>
        `Hi ${p.recipientFirstName}, ${p.academy.name} sent an emergency alert. Please open the app now to read it and confirm you have seen it.`,
      concern_raised: (p: StaffNoticeEmailProps) =>
        `Hi ${p.recipientFirstName}, a safeguarding concern was raised at ${p.academy.name}. For privacy, the details are only in the app — please open the case there.`,
      pickup_blocked: (p: StaffNoticeEmailProps) =>
        `Hi ${p.recipientFirstName}, a pickup was stopped at ${p.academy.name} because the person was not on the pickup list. For privacy, the details are only in the app — please open it now.`,
      late_pickup: (p: StaffNoticeEmailProps) =>
        `Hi ${p.recipientFirstName}, pickup is still going on some time after a session ended at ${p.academy.name}. Please open the app to check the pickup list.`,
      welfare_check: (p: StaffNoticeEmailProps) =>
        `Hi ${p.recipientFirstName}, a welfare check at ${p.academy.name} needs your attention. For privacy, the details are only in the app.`,
      concern_update: (p: StaffNoticeEmailProps) =>
        `Hi ${p.recipientFirstName}, a safeguarding case at ${p.academy.name} has an update. For privacy, the details are only in the app — please open the case there.`,
    },
    mandatorySafeguarding: "Safeguarding notices are always sent and can't be turned off.",
  },
  ar: {
    subject: {
      registration_submitted: "طلب تسجيل جديد بانتظار المراجعة",
      incident_reported_staff: "تم الإبلاغ عن حادثة في إحدى الحصص",
      approval_requested: "طلب بانتظار قرارك",
      expense_submitted: "مطالبة مصروفات بانتظار المراجعة",
      emergency_alert: "تنبيه طارئ يحتاج إلى انتباهك",
      concern_raised: "تم رفع بلاغ حماية",
      pickup_blocked: "تم إيقاف عملية استلام",
      late_pickup: "الاستلام متأخر بعد إحدى الحصص",
      welfare_check: "متابعة رعاية تحتاج إلى انتباهك",
      concern_update: "تم تحديث حالة حماية",
    },
    preview: {
      registration_submitted: "افتح طلبات التسجيل لمراجعته.",
      incident_reported_staff: "التفاصيل متاحة في لوحة التحكم فقط.",
      approval_requested: "افتح الموافقات لاتخاذ القرار.",
      expense_submitted: "افتح المصروفات لمراجعتها.",
      emergency_alert: "افتح التطبيق لقراءته وتأكيد الاطلاع.",
      concern_raised: "التفاصيل متاحة في التطبيق فقط.",
      pickup_blocked: "التفاصيل متاحة في التطبيق فقط.",
      late_pickup: "افتح التطبيق لمراجعة قائمة الاستلام.",
      welfare_check: "التفاصيل متاحة في التطبيق فقط.",
      concern_update: "التفاصيل متاحة في التطبيق فقط.",
    },
    eyebrow: {
      registration_submitted: "طلبات التسجيل",
      incident_reported_staff: "الحماية",
      approval_requested: "الموافقات",
      expense_submitted: "المصروفات",
      emergency_alert: "الحماية",
      concern_raised: "الحماية",
      pickup_blocked: "الحماية",
      late_pickup: "الحماية",
      welfare_check: "الحماية",
      concern_update: "الحماية",
    },
    body: (p: StaffNoticeEmailProps) =>
      p.kind === "registration_submitted"
        ? `مرحباً ${p.recipientFirstName}، هناك طلب تسجيل جديد بانتظار المراجعة في ${p.academy.name}.`
        : p.kind === "incident_reported_staff"
          ? `مرحباً ${p.recipientFirstName}، تم الإبلاغ عن حادثة في إحدى الحصص في ${p.academy.name}. حفاظاً على الخصوصية، التفاصيل متاحة في لوحة التحكم فقط — يُرجى فتح التقرير هناك.`
          : p.kind === "approval_requested"
            ? `مرحباً ${p.recipientFirstName}، هناك طلب بانتظار قرارك في ${p.academy.name}.`
            : `مرحباً ${p.recipientFirstName}، هناك مطالبة مصروفات بانتظار المراجعة في ${p.academy.name}.`,
    cta: {
      registration_submitted: "مراجعة طلبات التسجيل",
      incident_reported_staff: "فتح التقرير",
      approval_requested: "فتح الموافقات",
      expense_submitted: "مراجعة المصروفات",
      emergency_alert: "فتح التنبيه",
      concern_raised: "فتح الحالة",
      pickup_blocked: "فتح التطبيق",
      late_pickup: "فتح قائمة الاستلام",
      welfare_check: "فتح التطبيق",
      concern_update: "فتح الحالة",
    },
    mandatory: "إشعارات الحوادث تتبع قواعد الحماية ولا يمكن إيقافها.",
    safeguarding: {
      emergency_alert: (p: StaffNoticeEmailProps) =>
        `مرحباً ${p.recipientFirstName}، أرسلت ${p.academy.name} تنبيهاً طارئاً. يُرجى فتح التطبيق الآن لقراءته وتأكيد اطلاعك عليه.`,
      concern_raised: (p: StaffNoticeEmailProps) =>
        `مرحباً ${p.recipientFirstName}، تم رفع بلاغ حماية في ${p.academy.name}. حفاظاً على الخصوصية، التفاصيل متاحة في التطبيق فقط — يُرجى فتح الحالة هناك.`,
      pickup_blocked: (p: StaffNoticeEmailProps) =>
        `مرحباً ${p.recipientFirstName}، تم إيقاف عملية استلام في ${p.academy.name} لأن الشخص غير مدرج في قائمة الاستلام. حفاظاً على الخصوصية، التفاصيل متاحة في التطبيق فقط — يُرجى فتحه الآن.`,
      late_pickup: (p: StaffNoticeEmailProps) =>
        `مرحباً ${p.recipientFirstName}، ما زال الاستلام مستمراً بعد انتهاء إحدى الحصص في ${p.academy.name}. يُرجى فتح التطبيق لمراجعة قائمة الاستلام.`,
      welfare_check: (p: StaffNoticeEmailProps) =>
        `مرحباً ${p.recipientFirstName}، هناك متابعة رعاية في ${p.academy.name} تحتاج إلى انتباهك. حفاظاً على الخصوصية، التفاصيل متاحة في التطبيق فقط.`,
      concern_update: (p: StaffNoticeEmailProps) =>
        `مرحباً ${p.recipientFirstName}، هناك تحديث على حالة حماية في ${p.academy.name}. حفاظاً على الخصوصية، التفاصيل متاحة في التطبيق فقط — يُرجى فتح الحالة هناك.`,
    },
    mandatorySafeguarding: "إشعارات الحماية تُرسل دائماً ولا يمكن إيقافها.",
  },
  ru: {
    subject: {
      registration_submitted: "Новая заявка на регистрацию ждёт проверки",
      incident_reported_staff: "О происшествии на занятии сообщили",
      approval_requested: "Запрос ждёт вашего решения",
      expense_submitted: "Расход ждёт проверки",
      emergency_alert: "Экстренное оповещение требует вашего внимания",
      concern_raised: "Поступило сообщение о безопасности",
      pickup_blocked: "Передача была остановлена",
      late_pickup: "Передача после занятия задерживается",
      welfare_check: "Проверка благополучия требует вашего внимания",
      concern_update: "Обновление по делу о безопасности",
    },
    preview: {
      registration_submitted: "Откройте заявки, чтобы проверить её.",
      incident_reported_staff: "Подробности доступны только в консоли.",
      approval_requested: "Откройте согласования, чтобы решить.",
      expense_submitted: "Откройте расходы, чтобы проверить.",
      emergency_alert: "Откройте приложение, чтобы прочитать и подтвердить.",
      concern_raised: "Подробности доступны только в приложении.",
      pickup_blocked: "Подробности доступны только в приложении.",
      late_pickup: "Откройте приложение, чтобы проверить список передачи.",
      welfare_check: "Подробности доступны только в приложении.",
      concern_update: "Подробности доступны только в приложении.",
    },
    eyebrow: {
      registration_submitted: "Заявки",
      incident_reported_staff: "Безопасность",
      approval_requested: "Согласования",
      expense_submitted: "Расходы",
      emergency_alert: "Безопасность",
      concern_raised: "Безопасность",
      pickup_blocked: "Безопасность",
      late_pickup: "Безопасность",
      welfare_check: "Безопасность",
      concern_update: "Безопасность",
    },
    body: (p: StaffNoticeEmailProps) =>
      p.kind === "registration_submitted"
        ? `Привет, ${p.recipientFirstName}! В ${p.academy.name} новая заявка на регистрацию ждёт проверки.`
        : p.kind === "incident_reported_staff"
          ? `Привет, ${p.recipientFirstName}! В ${p.academy.name} сообщили о происшествии на занятии. Для сохранения конфиденциальности детали доступны только в консоли — откройте отчёт там.`
          : p.kind === "approval_requested"
            ? `Привет, ${p.recipientFirstName}! в ${p.academy.name} запрос ждёт вашего решения.`
            : `Привет, ${p.recipientFirstName}! в ${p.academy.name} расход ждёт проверки.`,
    cta: {
      registration_submitted: "Проверить заявки",
      incident_reported_staff: "Открыть отчёт",
      approval_requested: "Открыть согласования",
      expense_submitted: "Проверить расходы",
      emergency_alert: "Открыть оповещение",
      concern_raised: "Открыть дело",
      pickup_blocked: "Открыть приложение",
      late_pickup: "Открыть список передачи",
      welfare_check: "Открыть приложение",
      concern_update: "Открыть дело",
    },
    mandatory:
      "Уведомления о происшествиях подчиняются правилам безопасности и не могут быть отключены.",
    safeguarding: {
      emergency_alert: (p: StaffNoticeEmailProps) =>
        `Привет, ${p.recipientFirstName}! ${p.academy.name} отправила экстренное оповещение. Откройте приложение сейчас, чтобы прочитать его и подтвердить, что вы его видели.`,
      concern_raised: (p: StaffNoticeEmailProps) =>
        `Привет, ${p.recipientFirstName}! В ${p.academy.name} поступило сообщение о безопасности. Для сохранения конфиденциальности детали доступны только в приложении — откройте дело там.`,
      pickup_blocked: (p: StaffNoticeEmailProps) =>
        `Привет, ${p.recipientFirstName}! В ${p.academy.name} передача была остановлена: человека нет в списке тех, кому можно забирать. Для сохранения конфиденциальности детали доступны только в приложении — откройте его сейчас.`,
      late_pickup: (p: StaffNoticeEmailProps) =>
        `Привет, ${p.recipientFirstName}! В ${p.academy.name} передача всё ещё продолжается спустя время после окончания занятия. Откройте приложение, чтобы проверить список передачи.`,
      welfare_check: (p: StaffNoticeEmailProps) =>
        `Привет, ${p.recipientFirstName}! В ${p.academy.name} проверка благополучия требует вашего внимания. Для сохранения конфиденциальности детали доступны только в приложении.`,
      concern_update: (p: StaffNoticeEmailProps) =>
        `Привет, ${p.recipientFirstName}! В ${p.academy.name} есть обновление по делу о безопасности. Для сохранения конфиденциальности детали доступны только в приложении — откройте дело там.`,
    },
    mandatorySafeguarding:
      "Уведомления о безопасности отправляются всегда и не могут быть отключены.",
  },
});

export const subject = (p: StaffNoticeEmailProps) => copy(p.locale).subject[p.kind];

export default function StaffNoticeEmail(p: StaffNoticeEmailProps) {
  const t = copy(p.locale);
  const safeguarding = isSafeguardingKind(p.kind);
  // Mandatory: an incident and every safeguarding notice can't be turned off, so no preferences
  // link and the reason instead.
  const locked = safeguarding || p.kind === "incident_reported_staff";
  return (
    <Layout
      academy={p.academy}
      preview={t.preview[p.kind]}
      locale={p.locale}
      preferencesUrl={locked ? null : p.preferencesUrl}
      mandatoryReason={safeguarding ? t.mandatorySafeguarding : locked ? t.mandatory : null}
      eyebrow={{ label: t.eyebrow[p.kind], tone: locked ? "warning" : "neutral" }}
    >
      <Title>{t.subject[p.kind]}</Title>
      <Paragraph>{isSafeguardingKind(p.kind) ? t.safeguarding[p.kind](p) : t.body(p)}</Paragraph>
      <Cta href={p.url}>{t.cta[p.kind]}</Cta>
    </Layout>
  );
}

StaffNoticeEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  kind: "incident_reported_staff",
  recipientFirstName: "Dana",
  url: "https://console.academorix.com/health/incidents",
} satisfies StaffNoticeEmailProps;
