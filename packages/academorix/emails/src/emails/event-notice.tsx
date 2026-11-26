import { Layout, type Academy } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * One plain notice for the events that used to tell nobody (notification gaps audit,
 * 2026-11-11): kicker, heading, body, an optional one-line summary block and one button. Every
 * value it shows is a system value (a plan name, a date, an amount, a role key): never text a
 * person typed, never a child's name. Academy-framed when `academy` is set, Academorix-framed
 * (account mail) when it is null.
 */
export const EVENT_NOTICE_KINDS = [
  "trial_ended",
  "subscription_payment_failed",
  "trial_extended",
  "plan_changed",
  "credit_applied",
  "founding_first_charge",
  "went_live",
  "closure_started",
  "closure_cancelled",
  "account_deletion_requested",
  "account_erased",
  "role_granted",
  "role_changed",
  "role_revoked",
  "invite_expiring",
  "dispute_opened",
  "invoice_voided",
  "plan_cancelled",
  "membership_paused",
  "organization_added",
  "organization_removed",
  "lead_received",
  "requirement_approved",
  "requirement_changes",
] as const;
export type EventNoticeKind = (typeof EVENT_NOTICE_KINDS)[number];

export interface EventNoticeEmailProps {
  academy: Academy | null;
  kind: EventNoticeKind;
  recipientFirstName?: string | null;
  /** The one button. Omitted when there is nowhere useful to send the reader. */
  url?: string | null;
  /** A system value shown in the summary block (a plan, a date, an amount, a role). */
  detail?: string | null;
  preferencesUrl?: string | null;
  locale?: EmailLocale;
}

interface Row {
  subject: string;
  /** Kicker above the heading. */
  eyebrow: string;
  body: string;
  /** Label of the summary row, when a detail is given. */
  detailLabel?: string;
  cta?: string;
}
type Table = Record<EventNoticeKind, Row>;

const en: Table = {
  trial_ended: {
    subject: "Your free trial has ended",
    eyebrow: "Billing",
    body: "Your trial is over, so the academy is read-only until you choose a plan. Nothing is deleted and families are not affected.",
    cta: "Choose a plan",
  },
  subscription_payment_failed: {
    subject: "Your Academorix payment failed",
    eyebrow: "Billing",
    body: "We couldn't take your latest subscription payment. We'll try again; update your payment method to keep the academy fully open.",
    cta: "Update payment method",
  },
  trial_extended: {
    subject: "Your free trial was extended",
    eyebrow: "Billing",
    body: "Academorix support extended your free trial.",
    detailLabel: "Trial now ends",
    cta: "Open billing",
  },
  plan_changed: {
    subject: "Your plan was changed",
    eyebrow: "Billing",
    body: "Academorix support changed your academy's plan.",
    detailLabel: "New plan",
    cta: "Open billing",
  },
  credit_applied: {
    subject: "A credit was added to your account",
    eyebrow: "Billing",
    body: "Academorix support added a credit to your account. It comes off your next invoice.",
    detailLabel: "Credit",
    cta: "Open billing",
  },
  founding_first_charge: {
    subject: "Add a card before your founding free months end",
    eyebrow: "Billing",
    body: "Your free months as a founding academy end on the date below. To keep your plan, add a card in billing before then: the first charge, at the plan's list price, is taken on that date and never sooner. Nothing is charged before it. If you add no card, nothing is charged and the academy becomes read-only on that date until you choose a plan.",
    detailLabel: "Free months end on",
    cta: "Open billing",
  },
  went_live: {
    subject: "Your academy is live",
    eyebrow: "Setup",
    body: "Your academy is now live: families receive your notifications by push and email.",
    cta: "Open the console",
  },
  closure_started: {
    subject: "Your academy is closing",
    eyebrow: "Account",
    body: "Closing your academy started. It is read-only now and its data is erased after the grace period. You can cancel until then.",
    detailLabel: "Erased after",
    cta: "Review or cancel",
  },
  closure_cancelled: {
    subject: "Your academy closure was cancelled",
    eyebrow: "Account",
    body: "The closure was cancelled. Your academy is back to normal and nothing was erased.",
    cta: "Open the console",
  },
  account_deletion_requested: {
    subject: "We received your request to delete your account",
    eyebrow: "Privacy",
    body: "Your account will be erased after the 30-day grace period. You were signed out everywhere. If this wasn't you, contact your academy straight away.",
  },
  account_erased: {
    subject: "Your account was erased",
    eyebrow: "Privacy",
    body: "Your Academorix account and personal details were erased, as you asked. Records an academy must keep (attendance, invoices) stay without your name.",
  },
  role_granted: {
    subject: "You were given access",
    eyebrow: "Access",
    body: "You were given a role. Sign in to see what you can do.",
    detailLabel: "Role",
    cta: "Open the console",
  },
  role_changed: {
    subject: "Your access was changed",
    eyebrow: "Access",
    body: "Your role's expiry or conditions were updated.",
    detailLabel: "Role",
    cta: "Open the console",
  },
  role_revoked: {
    subject: "Your access was removed",
    eyebrow: "Access",
    body: "A role you held was taken away. If you think this is a mistake, ask the academy's owner.",
    detailLabel: "Role",
  },
  invite_expiring: {
    subject: "Your invitation expires soon",
    eyebrow: "Invitation",
    body: "You were invited to join the academy's staff and haven't accepted yet. Use the link in the original invitation email, or ask for a new one.",
    detailLabel: "Expires",
  },
  dispute_opened: {
    subject: "A payment was disputed: reply by the deadline",
    eyebrow: "Payments",
    body: "A card payment was disputed (a chargeback). Send your evidence before the deadline or the amount is lost.",
    detailLabel: "Reply by",
    cta: "Open the dispute",
  },
  invoice_voided: {
    subject: "An invoice was cancelled",
    eyebrow: "Payments",
    body: "The academy cancelled an invoice. Nothing is owed on it any more.",
    cta: "See your invoices",
  },
  plan_cancelled: {
    subject: "Your payment plan was cancelled",
    eyebrow: "Payments",
    body: "The academy cancelled your payment plan. The remaining instalments won't be collected. Contact the academy with questions.",
    cta: "See your invoices",
  },
  membership_paused: {
    subject: "A membership was paused",
    eyebrow: "Payments",
    body: "The academy paused a membership. Your billing dates move out by the same number of days.",
    detailLabel: "Paused",
    cta: "See the membership",
  },
  organization_added: {
    subject: "You were added to an organization",
    eyebrow: "Access",
    body: "You can now see the organization's academies in the console.",
    detailLabel: "Role",
    cta: "Open the console",
  },
  organization_removed: {
    subject: "You were removed from an organization",
    eyebrow: "Access",
    body: "You no longer see that organization's academies.",
  },
  lead_received: {
    subject: "We received your message",
    eyebrow: "Contact",
    body: "Thanks for getting in touch. We'll reply by email soon.",
  },
  requirement_approved: {
    subject: "A requirement was approved",
    eyebrow: "Setup",
    body: "Academorix reviewed what you sent and approved it. Open Requirements to see what is left before you go live.",
    detailLabel: "Approved",
    cta: "Open Requirements",
  },
  requirement_changes: {
    subject: "A requirement needs your attention",
    eyebrow: "Setup",
    body: "Academorix reviewed what you sent and needs changes before it can be approved. The reviewer's note is on the Requirements page.",
    detailLabel: "Needs changes",
    cta: "Open Requirements",
  },
};

const ar: Table = {
  trial_ended: {
    subject: "انتهت تجربتك المجانية",
    eyebrow: "الفوترة",
    body: "انتهت التجربة، لذا الأكاديمية للقراءة فقط إلى أن تختار خطة. لم يُحذف شيء ولا تتأثر العائلات.",
    cta: "اختيار خطة",
  },
  subscription_payment_failed: {
    subject: "تعذّرت دفعة اشتراكك في Academorix",
    eyebrow: "الفوترة",
    body: "لم نتمكن من سحب أحدث دفعة اشتراك. سنحاول مجدداً؛ حدّث وسيلة الدفع لإبقاء الأكاديمية مفتوحة بالكامل.",
    cta: "تحديث وسيلة الدفع",
  },
  trial_extended: {
    subject: "تم تمديد تجربتك المجانية",
    eyebrow: "الفوترة",
    body: "مدّد دعم Academorix تجربتك المجانية.",
    detailLabel: "تنتهي التجربة في",
    cta: "فتح الفوترة",
  },
  plan_changed: {
    subject: "تم تغيير خطتك",
    eyebrow: "الفوترة",
    body: "غيّر دعم Academorix خطة أكاديميتك.",
    detailLabel: "الخطة الجديدة",
    cta: "فتح الفوترة",
  },
  credit_applied: {
    subject: "أُضيف رصيد إلى حسابك",
    eyebrow: "الفوترة",
    body: "أضاف دعم Academorix رصيداً إلى حسابك، وسيُخصم من فاتورتك القادمة.",
    detailLabel: "الرصيد",
    cta: "فتح الفوترة",
  },
  founding_first_charge: {
    subject: "أضِف بطاقة قبل انتهاء أشهرك المجانية كأكاديمية مؤسِّسة",
    eyebrow: "الفوترة",
    body: "تنتهي أشهرك المجانية كأكاديمية مؤسِّسة في التاريخ أدناه. للإبقاء على خطتك، أضِف بطاقة من صفحة الفوترة قبل ذلك: تُحصَّل أول دفعة بسعر القائمة للخطة في ذلك التاريخ، لا قبله. لا يُحصَّل أي مبلغ قبله. إن لم تُضِف بطاقة فلن يُحصَّل أي مبلغ، وتصبح الأكاديمية للقراءة فقط في ذلك التاريخ إلى أن تختار خطة.",
    detailLabel: "تنتهي الأشهر المجانية في",
    cta: "فتح الفوترة",
  },
  went_live: {
    subject: "أكاديميتك أصبحت مفعّلة",
    eyebrow: "الإعداد",
    body: "أكاديميتك مفعّلة الآن: تصل إشعاراتك إلى العائلات عبر التنبيهات والبريد.",
    cta: "فتح لوحة التحكم",
  },
  closure_started: {
    subject: "أكاديميتك في طور الإغلاق",
    eyebrow: "الحساب",
    body: "بدأ إغلاق أكاديميتك. هي للقراءة فقط الآن وتُمحى بياناتها بعد فترة السماح. يمكنك الإلغاء حتى ذلك الحين.",
    detailLabel: "تُمحى بعد",
    cta: "مراجعة أو إلغاء",
  },
  closure_cancelled: {
    subject: "أُلغي إغلاق أكاديميتك",
    eyebrow: "الحساب",
    body: "أُلغي الإغلاق. عادت أكاديميتك إلى وضعها الطبيعي ولم يُمحَ شيء.",
    cta: "فتح لوحة التحكم",
  },
  account_deletion_requested: {
    subject: "استلمنا طلب حذف حسابك",
    eyebrow: "الخصوصية",
    body: "سيُمحى حسابك بعد فترة سماح مدتها 30 يوماً، وسُجّل خروجك من كل مكان. إن لم تكن أنت، تواصل مع أكاديميتك فوراً.",
  },
  account_erased: {
    subject: "تم محو حسابك",
    eyebrow: "الخصوصية",
    body: "مُحي حسابك في Academorix وبياناتك الشخصية كما طلبت. تبقى السجلات التي يجب أن تحتفظ بها الأكاديمية (الحضور والفواتير) دون اسمك.",
  },
  role_granted: {
    subject: "مُنحت صلاحية وصول",
    eyebrow: "الوصول",
    body: "مُنحت دوراً. سجّل الدخول لترى ما يمكنك فعله.",
    detailLabel: "الدور",
    cta: "فتح لوحة التحكم",
  },
  role_changed: {
    subject: "تغيّرت صلاحيات وصولك",
    eyebrow: "الوصول",
    body: "جرى تحديث انتهاء دورك أو شروطه.",
    detailLabel: "الدور",
    cta: "فتح لوحة التحكم",
  },
  role_revoked: {
    subject: "أُزيلت صلاحية وصولك",
    eyebrow: "الوصول",
    body: "سُحب منك دور كنت تشغله. إن ظننت أن ذلك خطأ، اسأل مالك الأكاديمية.",
    detailLabel: "الدور",
  },
  invite_expiring: {
    subject: "دعوتك على وشك الانتهاء",
    eyebrow: "الدعوة",
    body: "دُعيت للانضمام إلى فريق الأكاديمية ولم تقبل بعد. استخدم الرابط في رسالة الدعوة الأصلية أو اطلب دعوة جديدة.",
    detailLabel: "تنتهي في",
  },
  dispute_opened: {
    subject: "جرى الاعتراض على دفعة: ردّ قبل الموعد",
    eyebrow: "المدفوعات",
    body: "جرى الاعتراض على دفعة بالبطاقة (استرداد). أرسل أدلتك قبل الموعد وإلا ضاع المبلغ.",
    detailLabel: "آخر موعد للرد",
    cta: "فتح الاعتراض",
  },
  invoice_voided: {
    subject: "أُلغيت فاتورة",
    eyebrow: "المدفوعات",
    body: "ألغت الأكاديمية فاتورة. لم يعد عليك شيء منها.",
    cta: "عرض فواتيرك",
  },
  plan_cancelled: {
    subject: "أُلغيت خطة الدفع",
    eyebrow: "المدفوعات",
    body: "ألغت الأكاديمية خطة الدفع. لن تُحصَّل الأقساط المتبقية. تواصل مع الأكاديمية لأي استفسار.",
    cta: "عرض فواتيرك",
  },
  membership_paused: {
    subject: "أُوقفت عضوية مؤقتاً",
    eyebrow: "المدفوعات",
    body: "أوقفت الأكاديمية عضوية مؤقتاً. تتأخر مواعيد الفوترة بعدد الأيام نفسه.",
    detailLabel: "الإيقاف",
    cta: "عرض العضوية",
  },
  organization_added: {
    subject: "أُضفت إلى مؤسسة",
    eyebrow: "الوصول",
    body: "يمكنك الآن رؤية أكاديميات المؤسسة في لوحة التحكم.",
    detailLabel: "الدور",
    cta: "فتح لوحة التحكم",
  },
  organization_removed: {
    subject: "أُزلت من مؤسسة",
    eyebrow: "الوصول",
    body: "لم تعد ترى أكاديميات تلك المؤسسة.",
  },
  lead_received: {
    subject: "استلمنا رسالتك",
    eyebrow: "التواصل",
    body: "شكراً لتواصلك معنا. سنرد عليك بالبريد قريباً.",
  },
  requirement_approved: {
    subject: "تمت الموافقة على أحد المتطلبات",
    eyebrow: "الإعداد",
    body: "راجعت Academorix ما أرسلته ووافقت عليه. افتح صفحة المتطلبات لترى ما تبقى قبل الإطلاق.",
    detailLabel: "تمت الموافقة",
    cta: "فتح المتطلبات",
  },
  requirement_changes: {
    subject: "أحد المتطلبات يحتاج إلى انتباهك",
    eyebrow: "الإعداد",
    body: "راجعت Academorix ما أرسلته وتحتاج إلى تعديلات قبل الموافقة عليه. ملاحظة المراجع في صفحة المتطلبات.",
    detailLabel: "يحتاج إلى تعديل",
    cta: "فتح المتطلبات",
  },
};

const ru: Table = {
  trial_ended: {
    subject: "Пробный период закончился",
    eyebrow: "Оплата",
    body: "Пробный период завершён, поэтому академия доступна только для чтения, пока вы не выберете тариф. Ничего не удалено, семьи не затронуты.",
    cta: "Выбрать тариф",
  },
  subscription_payment_failed: {
    subject: "Платёж за Academorix не прошёл",
    eyebrow: "Оплата",
    body: "Не удалось списать последний платёж за подписку. Мы повторим попытку; обновите способ оплаты, чтобы академия работала в полном режиме.",
    cta: "Обновить способ оплаты",
  },
  trial_extended: {
    subject: "Пробный период продлён",
    eyebrow: "Оплата",
    body: "Поддержка Academorix продлила ваш пробный период.",
    detailLabel: "Теперь заканчивается",
    cta: "Открыть оплату",
  },
  plan_changed: {
    subject: "Ваш тариф изменён",
    eyebrow: "Оплата",
    body: "Поддержка Academorix изменила тариф вашей академии.",
    detailLabel: "Новый тариф",
    cta: "Открыть оплату",
  },
  credit_applied: {
    subject: "На ваш счёт добавлен кредит",
    eyebrow: "Оплата",
    body: "Поддержка Academorix добавила кредит на ваш счёт. Он будет вычтен из следующего счёта.",
    detailLabel: "Кредит",
    cta: "Открыть оплату",
  },
  founding_first_charge: {
    subject: "Добавьте карту до конца бесплатных месяцев академии-основателя",
    eyebrow: "Оплата",
    body: "Бесплатные месяцы вашей академии-основателя заканчиваются в указанную ниже дату. Чтобы сохранить тариф, добавьте карту в разделе оплаты до этой даты: первое списание по прайсовой цене тарифа будет в этот день, не раньше. До этой даты ничего не списывается. Если карту не добавить, ничего не спишется, а академия с этой даты перейдёт в режим только для чтения, пока вы не выберете тариф.",
    detailLabel: "Бесплатные месяцы заканчиваются",
    cta: "Открыть оплату",
  },
  went_live: {
    subject: "Ваша академия запущена",
    eyebrow: "Настройка",
    body: "Ваша академия запущена: семьи получают уведомления в приложении и по почте.",
    cta: "Открыть консоль",
  },
  closure_started: {
    subject: "Ваша академия закрывается",
    eyebrow: "Аккаунт",
    body: "Началось закрытие академии. Сейчас она только для чтения, а данные будут удалены после льготного периода. Отменить можно до этого момента.",
    detailLabel: "Данные удалят после",
    cta: "Проверить или отменить",
  },
  closure_cancelled: {
    subject: "Закрытие академии отменено",
    eyebrow: "Аккаунт",
    body: "Закрытие отменено. Академия работает как раньше, ничего не удалено.",
    cta: "Открыть консоль",
  },
  account_deletion_requested: {
    subject: "Мы получили запрос на удаление аккаунта",
    eyebrow: "Конфиденциальность",
    body: "Аккаунт будет удалён после 30-дневного льготного периода; вы вышли отовсюду. Если это были не вы, немедленно свяжитесь с академией.",
  },
  account_erased: {
    subject: "Ваш аккаунт удалён",
    eyebrow: "Конфиденциальность",
    body: "Ваш аккаунт Academorix и личные данные удалены, как вы просили. Записи, которые академия обязана хранить (посещаемость, счета), остаются без вашего имени.",
  },
  role_granted: {
    subject: "Вам предоставили доступ",
    eyebrow: "Доступ",
    body: "Вам назначили роль. Войдите, чтобы увидеть доступные действия.",
    detailLabel: "Роль",
    cta: "Открыть консоль",
  },
  role_changed: {
    subject: "Ваш доступ изменён",
    eyebrow: "Доступ",
    body: "Срок или условия вашей роли обновлены.",
    detailLabel: "Роль",
    cta: "Открыть консоль",
  },
  role_revoked: {
    subject: "Ваш доступ отозван",
    eyebrow: "Доступ",
    body: "Роль, которая у вас была, отозвана. Если это ошибка, обратитесь к владельцу академии.",
    detailLabel: "Роль",
  },
  invite_expiring: {
    subject: "Срок вашего приглашения скоро истекает",
    eyebrow: "Приглашение",
    body: "Вас пригласили в команду академии, но вы ещё не приняли приглашение. Воспользуйтесь ссылкой из первого письма или попросите новое.",
    detailLabel: "Истекает",
  },
  dispute_opened: {
    subject: "Платёж оспорен: ответьте до срока",
    eyebrow: "Платежи",
    body: "Платёж картой оспорен (возврат). Отправьте доказательства до срока, иначе сумма будет потеряна.",
    detailLabel: "Ответить до",
    cta: "Открыть спор",
  },
  invoice_voided: {
    subject: "Счёт аннулирован",
    eyebrow: "Платежи",
    body: "Академия аннулировала счёт. По нему больше ничего не нужно платить.",
    cta: "Мои счета",
  },
  plan_cancelled: {
    subject: "План платежей отменён",
    eyebrow: "Платежи",
    body: "Академия отменила ваш план платежей. Оставшиеся взносы списываться не будут. С вопросами обратитесь в академию.",
    cta: "Мои счета",
  },
  membership_paused: {
    subject: "Абонемент приостановлен",
    eyebrow: "Платежи",
    body: "Академия приостановила абонемент. Даты списаний сдвигаются на то же число дней.",
    detailLabel: "Пауза",
    cta: "Открыть абонемент",
  },
  organization_added: {
    subject: "Вас добавили в организацию",
    eyebrow: "Доступ",
    body: "Теперь в консоли вы видите академии организации.",
    detailLabel: "Роль",
    cta: "Открыть консоль",
  },
  organization_removed: {
    subject: "Вас удалили из организации",
    eyebrow: "Доступ",
    body: "Вы больше не видите академии этой организации.",
  },
  lead_received: {
    subject: "Мы получили ваше сообщение",
    eyebrow: "Контакты",
    body: "Спасибо, что написали. Скоро ответим по почте.",
  },
  requirement_approved: {
    subject: "Требование одобрено",
    eyebrow: "Настройка",
    body: "Academorix проверила отправленное вами и одобрила его. Откройте «Требования», чтобы увидеть, что осталось до запуска.",
    detailLabel: "Одобрено",
    cta: "Открыть «Требования»",
  },
  requirement_changes: {
    subject: "Требование нужно доработать",
    eyebrow: "Настройка",
    body: "Academorix проверила отправленное вами, и перед одобрением нужны изменения. Комментарий проверяющего — на странице «Требования».",
    detailLabel: "Нужны изменения",
    cta: "Открыть «Требования»",
  },
};

const copy = bilingual({ en, ar, ru });
const greeting = bilingual({
  en: (n?: string | null) => (n ? `Hi ${n},` : "Hi,"),
  ar: (n?: string | null) => (n ? `مرحباً ${n}،` : "مرحباً،"),
  ru: (n?: string | null) => (n ? `Привет, ${n}!` : "Привет!"),
});

export const subject = (p: EventNoticeEmailProps) => copy(p.locale)[p.kind].subject;

export default function EventNoticeEmail(p: EventNoticeEmailProps) {
  const t = copy(p.locale)[p.kind];
  const urgent =
    p.kind === "dispute_opened" ||
    p.kind === "subscription_payment_failed" ||
    p.kind === "trial_ended";
  return (
    <Layout
      academy={p.academy}
      preview={t.subject}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      eyebrow={{ label: t.eyebrow, tone: urgent ? "warning" : "neutral" }}
    >
      <Title>{t.subject}</Title>
      <Paragraph>{greeting(p.locale)(p.recipientFirstName)}</Paragraph>
      <Paragraph>{t.body}</Paragraph>
      {p.detail && t.detailLabel ? (
        <Facts locale={p.locale} rows={[[t.detailLabel, p.detail]]} />
      ) : null}
      {p.url && t.cta ? <Cta href={p.url}>{t.cta}</Cta> : null}
    </Layout>
  );
}

EventNoticeEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  kind: "dispute_opened",
  recipientFirstName: "Dana",
  url: "https://console.academorix.com/commerce/disputes",
  detail: "2026-11-20",
} satisfies EventNoticeEmailProps;
