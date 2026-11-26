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

const hi: Table = {
  trial_ended: {
    subject: "आपका मुफ़्त ट्रायल समाप्त हो गया है",
    eyebrow: "बिलिंग",
    body: "आपका ट्रायल ख़त्म हो गया है, इसलिए प्लान चुनने तक अकादमी केवल पढ़ने के लिए है। कुछ भी हटाया नहीं गया है और परिवारों पर कोई असर नहीं पड़ा है।",
    cta: "प्लान चुनें",
  },
  subscription_payment_failed: {
    subject: "आपका Academorix भुगतान विफल हो गया",
    eyebrow: "बिलिंग",
    body: "हम आपकी पिछली सदस्यता का भुगतान नहीं ले सके। हम फिर से कोशिश करेंगे; अकादमी को पूरी तरह चालू रखने के लिए अपना भुगतान तरीका अपडेट करें।",
    cta: "भुगतान तरीका अपडेट करें",
  },
  trial_extended: {
    subject: "आपका मुफ़्त ट्रायल बढ़ा दिया गया है",
    eyebrow: "बिलिंग",
    body: "Academorix सहायता टीम ने आपका मुफ़्त ट्रायल बढ़ा दिया है।",
    detailLabel: "ट्रायल अब समाप्त होगा",
    cta: "बिलिंग खोलें",
  },
  plan_changed: {
    subject: "आपका प्लान बदल दिया गया है",
    eyebrow: "बिलिंग",
    body: "Academorix सहायता टीम ने आपकी अकादमी का प्लान बदल दिया है।",
    detailLabel: "नया प्लान",
    cta: "बिलिंग खोलें",
  },
  credit_applied: {
    subject: "आपके खाते में क्रेडिट जोड़ा गया है",
    eyebrow: "बिलिंग",
    body: "Academorix सहायता टीम ने आपके खाते में क्रेडिट जोड़ा है। यह आपके अगले इनवॉइस से घट जाएगा।",
    detailLabel: "क्रेडिट",
    cta: "बिलिंग खोलें",
  },
  went_live: {
    subject: "आपकी अकादमी लाइव है",
    eyebrow: "सेटअप",
    body: "आपकी अकादमी अब लाइव है: परिवारों को आपकी सूचनाएँ पुश और ईमेल से मिलती हैं।",
    cta: "कंसोल खोलें",
  },
  closure_started: {
    subject: "आपकी अकादमी बंद हो रही है",
    eyebrow: "खाता",
    body: "आपकी अकादमी को बंद करने की प्रक्रिया शुरू हो गई है। अब यह केवल पढ़ने के लिए है और छूट अवधि के बाद इसका डेटा मिटा दिया जाएगा। तब तक आप इसे रद्द कर सकते हैं।",
    detailLabel: "इसके बाद मिटाया जाएगा",
    cta: "देखें या रद्द करें",
  },
  closure_cancelled: {
    subject: "आपकी अकादमी का बंद होना रद्द कर दिया गया",
    eyebrow: "खाता",
    body: "बंद करना रद्द कर दिया गया। आपकी अकादमी फिर से सामान्य है और कुछ भी मिटाया नहीं गया।",
    cta: "कंसोल खोलें",
  },
  account_deletion_requested: {
    subject: "हमें आपका खाता हटाने का अनुरोध मिल गया है",
    eyebrow: "गोपनीयता",
    body: "30 दिनों की छूट अवधि के बाद आपका खाता मिटा दिया जाएगा। आपको हर जगह से साइन आउट कर दिया गया है। अगर यह आपने नहीं किया, तो तुरंत अपनी अकादमी से संपर्क करें।",
  },
  account_erased: {
    subject: "आपका खाता मिटा दिया गया है",
    eyebrow: "गोपनीयता",
    body: "आपके कहे अनुसार आपका Academorix खाता और निजी विवरण मिटा दिए गए हैं। जो रिकॉर्ड अकादमी को रखने ज़रूरी हैं (उपस्थिति, इनवॉइस), वे आपके नाम के बिना बने रहते हैं।",
  },
  role_granted: {
    subject: "आपको एक्सेस दिया गया है",
    eyebrow: "एक्सेस",
    body: "आपको एक भूमिका दी गई है। आप क्या कर सकते हैं, यह देखने के लिए साइन इन करें।",
    detailLabel: "भूमिका",
    cta: "कंसोल खोलें",
  },
  role_changed: {
    subject: "आपका एक्सेस बदल दिया गया है",
    eyebrow: "एक्सेस",
    body: "आपकी भूमिका की समाप्ति तिथि या शर्तें अपडेट की गई हैं।",
    detailLabel: "भूमिका",
    cta: "कंसोल खोलें",
  },
  role_revoked: {
    subject: "आपका एक्सेस हटा दिया गया है",
    eyebrow: "एक्सेस",
    body: "आपकी एक भूमिका हटा दी गई है। अगर आपको लगता है कि यह गलती है, तो अकादमी के मालिक से पूछें।",
    detailLabel: "भूमिका",
  },
  invite_expiring: {
    subject: "आपका निमंत्रण जल्द समाप्त हो रहा है",
    eyebrow: "निमंत्रण",
    body: "आपको अकादमी के स्टाफ़ में शामिल होने का निमंत्रण मिला था, जिसे आपने अभी तक स्वीकार नहीं किया है। मूल निमंत्रण ईमेल का लिंक इस्तेमाल करें, या नया निमंत्रण माँगें।",
    detailLabel: "समाप्ति",
  },
  dispute_opened: {
    subject: "एक भुगतान पर विवाद हुआ है: समय सीमा तक जवाब दें",
    eyebrow: "भुगतान",
    body: "एक कार्ड भुगतान पर विवाद (चार्जबैक) दर्ज हुआ है। समय सीमा से पहले अपने सबूत भेजें, वरना राशि वापस नहीं मिलेगी।",
    detailLabel: "जवाब देने की अंतिम तिथि",
    cta: "विवाद खोलें",
  },
  invoice_voided: {
    subject: "एक इनवॉइस रद्द कर दिया गया",
    eyebrow: "भुगतान",
    body: "अकादमी ने एक इनवॉइस रद्द कर दिया है। अब उस पर कुछ भी बकाया नहीं है।",
    cta: "अपने इनवॉइस देखें",
  },
  plan_cancelled: {
    subject: "आपकी भुगतान योजना रद्द कर दी गई",
    eyebrow: "भुगतान",
    body: "अकादमी ने आपकी भुगतान योजना रद्द कर दी है। बाकी किस्तें नहीं ली जाएँगी। सवालों के लिए अकादमी से संपर्क करें।",
    cta: "अपने इनवॉइस देखें",
  },
  membership_paused: {
    subject: "एक सदस्यता रोकी गई है",
    eyebrow: "भुगतान",
    body: "अकादमी ने एक सदस्यता रोक दी है। आपकी बिलिंग तिथियाँ उतने ही दिन आगे खिसक जाती हैं।",
    detailLabel: "रोकी गई",
    cta: "सदस्यता देखें",
  },
  organization_added: {
    subject: "आपको एक संगठन में जोड़ा गया है",
    eyebrow: "एक्सेस",
    body: "अब आप कंसोल में संगठन की अकादमियाँ देख सकते हैं।",
    detailLabel: "भूमिका",
    cta: "कंसोल खोलें",
  },
  organization_removed: {
    subject: "आपको एक संगठन से हटा दिया गया है",
    eyebrow: "एक्सेस",
    body: "अब आप उस संगठन की अकादमियाँ नहीं देख सकते।",
  },
  lead_received: {
    subject: "हमें आपका संदेश मिल गया है",
    eyebrow: "संपर्क",
    body: "संपर्क करने के लिए धन्यवाद। हम जल्द ही ईमेल से जवाब देंगे।",
  },
};

const ur: Table = {
  trial_ended: {
    subject: "آپ کا مفت ٹرائل ختم ہو گیا ہے",
    eyebrow: "بلنگ",
    body: "آپ کا ٹرائل ختم ہو گیا ہے، اس لیے پلان منتخب کرنے تک اکیڈمی صرف دیکھنے کے لیے ہے۔ کچھ بھی حذف نہیں ہوا اور خاندانوں پر کوئی اثر نہیں پڑا۔",
    cta: "پلان منتخب کریں",
  },
  subscription_payment_failed: {
    subject: "آپ کی Academorix ادائیگی ناکام ہو گئی",
    eyebrow: "بلنگ",
    body: "ہم آپ کی سبسکرپشن کی تازہ ادائیگی وصول نہیں کر سکے۔ ہم دوبارہ کوشش کریں گے؛ اکیڈمی کو پوری طرح کھلا رکھنے کے لیے اپنا ادائیگی کا طریقہ اپ ڈیٹ کریں۔",
    cta: "ادائیگی کا طریقہ اپ ڈیٹ کریں",
  },
  trial_extended: {
    subject: "آپ کے مفت ٹرائل میں توسیع کر دی گئی",
    eyebrow: "بلنگ",
    body: "Academorix سپورٹ نے آپ کے مفت ٹرائل میں توسیع کر دی ہے۔",
    detailLabel: "ٹرائل اب ختم ہوگا",
    cta: "بلنگ کھولیں",
  },
  plan_changed: {
    subject: "آپ کا پلان تبدیل کر دیا گیا",
    eyebrow: "بلنگ",
    body: "Academorix سپورٹ نے آپ کی اکیڈمی کا پلان تبدیل کر دیا ہے۔",
    detailLabel: "نیا پلان",
    cta: "بلنگ کھولیں",
  },
  credit_applied: {
    subject: "آپ کے اکاؤنٹ میں کریڈٹ شامل کیا گیا",
    eyebrow: "بلنگ",
    body: "Academorix سپورٹ نے آپ کے اکاؤنٹ میں کریڈٹ شامل کیا ہے۔ یہ آپ کے اگلے انوائس سے کم ہو جائے گا۔",
    detailLabel: "کریڈٹ",
    cta: "بلنگ کھولیں",
  },
  went_live: {
    subject: "آپ کی اکیڈمی لائیو ہے",
    eyebrow: "سیٹ اپ",
    body: "آپ کی اکیڈمی اب لائیو ہے: خاندانوں کو آپ کی اطلاعات پش اور ای میل کے ذریعے ملتی ہیں۔",
    cta: "کنسول کھولیں",
  },
  closure_started: {
    subject: "آپ کی اکیڈمی بند ہو رہی ہے",
    eyebrow: "اکاؤنٹ",
    body: "آپ کی اکیڈمی بند کرنے کا عمل شروع ہو گیا ہے۔ اب یہ صرف دیکھنے کے لیے ہے اور مہلت کی مدت کے بعد اس کا ڈیٹا مٹا دیا جائے گا۔ تب تک آپ اسے منسوخ کر سکتے ہیں۔",
    detailLabel: "اس کے بعد مٹایا جائے گا",
    cta: "دیکھیں یا منسوخ کریں",
  },
  closure_cancelled: {
    subject: "آپ کی اکیڈمی کی بندش منسوخ کر دی گئی",
    eyebrow: "اکاؤنٹ",
    body: "بندش منسوخ کر دی گئی۔ آپ کی اکیڈمی معمول پر واپس آ گئی ہے اور کچھ بھی نہیں مٹایا گیا۔",
    cta: "کنسول کھولیں",
  },
  account_deletion_requested: {
    subject: "ہمیں آپ کا اکاؤنٹ حذف کرنے کی درخواست موصول ہو گئی",
    eyebrow: "رازداری",
    body: "30 دن کی مہلت کے بعد آپ کا اکاؤنٹ مٹا دیا جائے گا۔ آپ کو ہر جگہ سے سائن آؤٹ کر دیا گیا ہے۔ اگر یہ آپ نے نہیں کیا تو فوراً اپنی اکیڈمی سے رابطہ کریں۔",
  },
  account_erased: {
    subject: "آپ کا اکاؤنٹ مٹا دیا گیا",
    eyebrow: "رازداری",
    body: "آپ کی درخواست کے مطابق آپ کا Academorix اکاؤنٹ اور ذاتی تفصیلات مٹا دی گئیں۔ جو ریکارڈ اکیڈمی کو رکھنے ضروری ہیں (حاضری، انوائس) وہ آپ کے نام کے بغیر رہتے ہیں۔",
  },
  role_granted: {
    subject: "آپ کو رسائی دی گئی ہے",
    eyebrow: "رسائی",
    body: "آپ کو ایک کردار دیا گیا ہے۔ آپ کیا کر سکتے ہیں، یہ دیکھنے کے لیے سائن ان کریں۔",
    detailLabel: "کردار",
    cta: "کنسول کھولیں",
  },
  role_changed: {
    subject: "آپ کی رسائی تبدیل کر دی گئی",
    eyebrow: "رسائی",
    body: "آپ کے کردار کی میعاد یا شرائط اپ ڈیٹ کر دی گئیں۔",
    detailLabel: "کردار",
    cta: "کنسول کھولیں",
  },
  role_revoked: {
    subject: "آپ کی رسائی ختم کر دی گئی",
    eyebrow: "رسائی",
    body: "آپ کا ایک کردار واپس لے لیا گیا ہے۔ اگر آپ کے خیال میں یہ غلطی ہے تو اکیڈمی کے مالک سے پوچھیں۔",
    detailLabel: "کردار",
  },
  invite_expiring: {
    subject: "آپ کا دعوت نامہ جلد ختم ہو رہا ہے",
    eyebrow: "دعوت نامہ",
    body: "آپ کو اکیڈمی کے عملے میں شامل ہونے کی دعوت دی گئی تھی اور آپ نے ابھی تک قبول نہیں کی۔ اصل دعوتی ای میل کا لنک استعمال کریں، یا نیا دعوت نامہ مانگیں۔",
    detailLabel: "میعاد ختم",
  },
  dispute_opened: {
    subject: "ایک ادائیگی پر تنازع ہوا ہے: آخری تاریخ تک جواب دیں",
    eyebrow: "ادائیگیاں",
    body: "ایک کارڈ ادائیگی پر تنازع (چارج بیک) کیا گیا ہے۔ آخری تاریخ سے پہلے اپنے ثبوت بھیجیں ورنہ رقم ضائع ہو جائے گی۔",
    detailLabel: "جواب کی آخری تاریخ",
    cta: "تنازع کھولیں",
  },
  invoice_voided: {
    subject: "ایک انوائس منسوخ کر دی گئی",
    eyebrow: "ادائیگیاں",
    body: "اکیڈمی نے ایک انوائس منسوخ کر دی ہے۔ اب اس پر کچھ واجب الادا نہیں۔",
    cta: "اپنی انوائسز دیکھیں",
  },
  plan_cancelled: {
    subject: "آپ کا ادائیگی کا منصوبہ منسوخ کر دیا گیا",
    eyebrow: "ادائیگیاں",
    body: "اکیڈمی نے آپ کا ادائیگی کا منصوبہ منسوخ کر دیا ہے۔ باقی اقساط وصول نہیں کی جائیں گی۔ سوالات کے لیے اکیڈمی سے رابطہ کریں۔",
    cta: "اپنی انوائسز دیکھیں",
  },
  membership_paused: {
    subject: "ایک رکنیت روک دی گئی",
    eyebrow: "ادائیگیاں",
    body: "اکیڈمی نے ایک رکنیت روک دی ہے۔ آپ کی بلنگ کی تاریخیں اتنے ہی دن آگے بڑھ جاتی ہیں۔",
    detailLabel: "روکی گئی",
    cta: "رکنیت دیکھیں",
  },
  organization_added: {
    subject: "آپ کو ایک تنظیم میں شامل کیا گیا",
    eyebrow: "رسائی",
    body: "اب آپ کنسول میں تنظیم کی اکیڈمیاں دیکھ سکتے ہیں۔",
    detailLabel: "کردار",
    cta: "کنسول کھولیں",
  },
  organization_removed: {
    subject: "آپ کو ایک تنظیم سے ہٹا دیا گیا",
    eyebrow: "رسائی",
    body: "اب آپ اس تنظیم کی اکیڈمیاں نہیں دیکھ سکتے۔",
  },
  lead_received: {
    subject: "ہمیں آپ کا پیغام موصول ہو گیا",
    eyebrow: "رابطہ",
    body: "رابطہ کرنے کا شکریہ۔ ہم جلد ای میل کے ذریعے جواب دیں گے۔",
  },
};

const bn: Table = {
  trial_ended: {
    subject: "আপনার ফ্রি ট্রায়াল শেষ হয়েছে",
    eyebrow: "বিলিং",
    body: "আপনার ট্রায়াল শেষ, তাই প্ল্যান বেছে না নেওয়া পর্যন্ত একাডেমি শুধু দেখা যাবে। কিছুই মুছে ফেলা হয়নি এবং পরিবারগুলোর ওপর কোনো প্রভাব পড়েনি।",
    cta: "প্ল্যান বেছে নিন",
  },
  subscription_payment_failed: {
    subject: "আপনার Academorix পেমেন্ট ব্যর্থ হয়েছে",
    eyebrow: "বিলিং",
    body: "আমরা আপনার সাবস্ক্রিপশনের সর্বশেষ পেমেন্ট নিতে পারিনি। আমরা আবার চেষ্টা করব; একাডেমি পুরোপুরি চালু রাখতে আপনার পেমেন্ট পদ্ধতি আপডেট করুন।",
    cta: "পেমেন্ট পদ্ধতি আপডেট করুন",
  },
  trial_extended: {
    subject: "আপনার ফ্রি ট্রায়াল বাড়ানো হয়েছে",
    eyebrow: "বিলিং",
    body: "Academorix সাপোর্ট আপনার ফ্রি ট্রায়াল বাড়িয়েছে।",
    detailLabel: "ট্রায়াল এখন শেষ হবে",
    cta: "বিলিং খুলুন",
  },
  plan_changed: {
    subject: "আপনার প্ল্যান পরিবর্তন করা হয়েছে",
    eyebrow: "বিলিং",
    body: "Academorix সাপোর্ট আপনার একাডেমির প্ল্যান পরিবর্তন করেছে।",
    detailLabel: "নতুন প্ল্যান",
    cta: "বিলিং খুলুন",
  },
  credit_applied: {
    subject: "আপনার অ্যাকাউন্টে ক্রেডিট যোগ করা হয়েছে",
    eyebrow: "বিলিং",
    body: "Academorix সাপোর্ট আপনার অ্যাকাউন্টে ক্রেডিট যোগ করেছে। এটি আপনার পরের ইনভয়েস থেকে বাদ যাবে।",
    detailLabel: "ক্রেডিট",
    cta: "বিলিং খুলুন",
  },
  went_live: {
    subject: "আপনার একাডেমি এখন লাইভ",
    eyebrow: "সেটআপ",
    body: "আপনার একাডেমি এখন লাইভ: পরিবারগুলো পুশ ও ইমেলে আপনার নোটিফিকেশন পায়।",
    cta: "কনসোল খুলুন",
  },
  closure_started: {
    subject: "আপনার একাডেমি বন্ধ হচ্ছে",
    eyebrow: "অ্যাকাউন্ট",
    body: "আপনার একাডেমি বন্ধ করার প্রক্রিয়া শুরু হয়েছে। এটি এখন শুধু দেখা যায় এবং গ্রেস পিরিয়ডের পর এর ডেটা মুছে ফেলা হবে। ততক্ষণ পর্যন্ত আপনি বাতিল করতে পারেন।",
    detailLabel: "যার পরে মুছে ফেলা হবে",
    cta: "দেখুন বা বাতিল করুন",
  },
  closure_cancelled: {
    subject: "আপনার একাডেমি বন্ধ করা বাতিল হয়েছে",
    eyebrow: "অ্যাকাউন্ট",
    body: "বন্ধ করা বাতিল হয়েছে। আপনার একাডেমি আবার স্বাভাবিক এবং কিছুই মুছে ফেলা হয়নি।",
    cta: "কনসোল খুলুন",
  },
  account_deletion_requested: {
    subject: "আপনার অ্যাকাউন্ট মুছে ফেলার অনুরোধ আমরা পেয়েছি",
    eyebrow: "গোপনীয়তা",
    body: "৩০ দিনের গ্রেস পিরিয়ডের পর আপনার অ্যাকাউন্ট মুছে ফেলা হবে। আপনাকে সব জায়গা থেকে সাইন আউট করা হয়েছে। এটি আপনি না করে থাকলে এখনই আপনার একাডেমির সঙ্গে যোগাযোগ করুন।",
  },
  account_erased: {
    subject: "আপনার অ্যাকাউন্ট মুছে ফেলা হয়েছে",
    eyebrow: "গোপনীয়তা",
    body: "আপনার অনুরোধ অনুযায়ী আপনার Academorix অ্যাকাউন্ট ও ব্যক্তিগত তথ্য মুছে ফেলা হয়েছে। যে রেকর্ড একাডেমিকে রাখতেই হয় (উপস্থিতি, ইনভয়েস) সেগুলো আপনার নাম ছাড়া থেকে যায়।",
  },
  role_granted: {
    subject: "আপনাকে অ্যাক্সেস দেওয়া হয়েছে",
    eyebrow: "অ্যাক্সেস",
    body: "আপনাকে একটি ভূমিকা দেওয়া হয়েছে। আপনি কী করতে পারেন দেখতে সাইন ইন করুন।",
    detailLabel: "ভূমিকা",
    cta: "কনসোল খুলুন",
  },
  role_changed: {
    subject: "আপনার অ্যাক্সেস পরিবর্তন করা হয়েছে",
    eyebrow: "অ্যাক্সেস",
    body: "আপনার ভূমিকার মেয়াদ বা শর্ত আপডেট করা হয়েছে।",
    detailLabel: "ভূমিকা",
    cta: "কনসোল খুলুন",
  },
  role_revoked: {
    subject: "আপনার অ্যাক্সেস সরিয়ে নেওয়া হয়েছে",
    eyebrow: "অ্যাক্সেস",
    body: "আপনার একটি ভূমিকা সরিয়ে নেওয়া হয়েছে। এটি ভুল মনে হলে একাডেমির মালিককে জিজ্ঞেস করুন।",
    detailLabel: "ভূমিকা",
  },
  invite_expiring: {
    subject: "আপনার আমন্ত্রণের মেয়াদ শিগগির শেষ হবে",
    eyebrow: "আমন্ত্রণ",
    body: "আপনাকে একাডেমির স্টাফে যোগ দেওয়ার আমন্ত্রণ জানানো হয়েছিল, কিন্তু আপনি এখনো গ্রহণ করেননি। মূল আমন্ত্রণ ইমেলের লিংক ব্যবহার করুন, অথবা নতুন আমন্ত্রণ চেয়ে নিন।",
    detailLabel: "মেয়াদ শেষ",
  },
  dispute_opened: {
    subject: "একটি পেমেন্ট নিয়ে আপত্তি উঠেছে: সময়সীমার মধ্যে উত্তর দিন",
    eyebrow: "পেমেন্ট",
    body: "একটি কার্ড পেমেন্ট নিয়ে আপত্তি (চার্জব্যাক) তোলা হয়েছে। সময়সীমার আগে আপনার প্রমাণ পাঠান, নইলে টাকাটা হারাবেন।",
    detailLabel: "উত্তর দেওয়ার শেষ তারিখ",
    cta: "আপত্তিটি খুলুন",
  },
  invoice_voided: {
    subject: "একটি ইনভয়েস বাতিল করা হয়েছে",
    eyebrow: "পেমেন্ট",
    body: "একাডেমি একটি ইনভয়েস বাতিল করেছে। এর ওপর আর কিছু বকেয়া নেই।",
    cta: "আপনার ইনভয়েস দেখুন",
  },
  plan_cancelled: {
    subject: "আপনার পেমেন্ট প্ল্যান বাতিল করা হয়েছে",
    eyebrow: "পেমেন্ট",
    body: "একাডেমি আপনার পেমেন্ট প্ল্যান বাতিল করেছে। বাকি কিস্তিগুলো নেওয়া হবে না। প্রশ্ন থাকলে একাডেমির সঙ্গে যোগাযোগ করুন।",
    cta: "আপনার ইনভয়েস দেখুন",
  },
  membership_paused: {
    subject: "একটি মেম্বারশিপ স্থগিত করা হয়েছে",
    eyebrow: "পেমেন্ট",
    body: "একাডেমি একটি মেম্বারশিপ স্থগিত করেছে। আপনার বিলিংয়ের তারিখগুলো ঠিক ততদিন পিছিয়ে যাবে।",
    detailLabel: "স্থগিত",
    cta: "মেম্বারশিপ দেখুন",
  },
  organization_added: {
    subject: "আপনাকে একটি প্রতিষ্ঠানে যোগ করা হয়েছে",
    eyebrow: "অ্যাক্সেস",
    body: "এখন আপনি কনসোলে প্রতিষ্ঠানটির একাডেমিগুলো দেখতে পারবেন।",
    detailLabel: "ভূমিকা",
    cta: "কনসোল খুলুন",
  },
  organization_removed: {
    subject: "আপনাকে একটি প্রতিষ্ঠান থেকে সরানো হয়েছে",
    eyebrow: "অ্যাক্সেস",
    body: "আপনি আর ওই প্রতিষ্ঠানের একাডেমিগুলো দেখতে পাবেন না।",
  },
  lead_received: {
    subject: "আমরা আপনার বার্তা পেয়েছি",
    eyebrow: "যোগাযোগ",
    body: "যোগাযোগ করার জন্য ধন্যবাদ। আমরা শিগগির ইমেলে উত্তর দেব।",
  },
};

const ml: Table = {
  trial_ended: {
    subject: "നിങ്ങളുടെ സൗജന്യ ട്രയൽ അവസാനിച്ചു",
    eyebrow: "ബില്ലിംഗ്",
    body: "നിങ്ങളുടെ ട്രയൽ കഴിഞ്ഞു, അതിനാൽ ഒരു പ്ലാൻ തിരഞ്ഞെടുക്കുന്നതുവരെ അക്കാദമി കാണാൻ മാത്രമേ കഴിയൂ. ഒന്നും ഇല്ലാതാക്കിയിട്ടില്ല, കുടുംബങ്ങളെ ഇത് ബാധിക്കുന്നില്ല.",
    cta: "പ്ലാൻ തിരഞ്ഞെടുക്കുക",
  },
  subscription_payment_failed: {
    subject: "നിങ്ങളുടെ Academorix പേയ്‌മെന്റ് പരാജയപ്പെട്ടു",
    eyebrow: "ബില്ലിംഗ്",
    body: "നിങ്ങളുടെ ഏറ്റവും പുതിയ സബ്‌സ്‌ക്രിപ്ഷൻ പേയ്‌മെന്റ് ഞങ്ങൾക്ക് സ്വീകരിക്കാൻ കഴിഞ്ഞില്ല. ഞങ്ങൾ വീണ്ടും ശ്രമിക്കും; അക്കാദമി പൂർണമായി പ്രവർത്തിക്കാൻ നിങ്ങളുടെ പേയ്‌മെന്റ് രീതി അപ്ഡേറ്റ് ചെയ്യുക.",
    cta: "പേയ്‌മെന്റ് രീതി അപ്ഡേറ്റ് ചെയ്യുക",
  },
  trial_extended: {
    subject: "നിങ്ങളുടെ സൗജന്യ ട്രയൽ നീട്ടി",
    eyebrow: "ബില്ലിംഗ്",
    body: "Academorix സപ്പോർട്ട് നിങ്ങളുടെ സൗജന്യ ട്രയൽ നീട്ടി.",
    detailLabel: "ട്രയൽ ഇനി അവസാനിക്കുന്നത്",
    cta: "ബില്ലിംഗ് തുറക്കുക",
  },
  plan_changed: {
    subject: "നിങ്ങളുടെ പ്ലാൻ മാറ്റി",
    eyebrow: "ബില്ലിംഗ്",
    body: "Academorix സപ്പോർട്ട് നിങ്ങളുടെ അക്കാദമിയുടെ പ്ലാൻ മാറ്റി.",
    detailLabel: "പുതിയ പ്ലാൻ",
    cta: "ബില്ലിംഗ് തുറക്കുക",
  },
  credit_applied: {
    subject: "നിങ്ങളുടെ അക്കൗണ്ടിൽ ക്രെഡിറ്റ് ചേർത്തു",
    eyebrow: "ബില്ലിംഗ്",
    body: "Academorix സപ്പോർട്ട് നിങ്ങളുടെ അക്കൗണ്ടിൽ ക്രെഡിറ്റ് ചേർത്തു. ഇത് നിങ്ങളുടെ അടുത്ത ഇൻവോയ്സിൽ നിന്ന് കുറയ്ക്കും.",
    detailLabel: "ക്രെഡിറ്റ്",
    cta: "ബില്ലിംഗ് തുറക്കുക",
  },
  went_live: {
    subject: "നിങ്ങളുടെ അക്കാദമി ലൈവ് ആണ്",
    eyebrow: "സജ്ജീകരണം",
    body: "നിങ്ങളുടെ അക്കാദമി ഇപ്പോൾ ലൈവ് ആണ്: കുടുംബങ്ങൾക്ക് നിങ്ങളുടെ അറിയിപ്പുകൾ പുഷ് ആയും ഇമെയിലായും ലഭിക്കും.",
    cta: "കൺസോൾ തുറക്കുക",
  },
  closure_started: {
    subject: "നിങ്ങളുടെ അക്കാദമി അടയ്ക്കുകയാണ്",
    eyebrow: "അക്കൗണ്ട്",
    body: "നിങ്ങളുടെ അക്കാദമി അടയ്ക്കുന്ന നടപടി ആരംഭിച്ചു. ഇപ്പോൾ ഇത് കാണാൻ മാത്രമേ കഴിയൂ; ഗ്രേസ് കാലയളവിനു ശേഷം ഇതിന്റെ ഡാറ്റ മായ്ക്കും. അതുവരെ നിങ്ങൾക്ക് റദ്ദാക്കാം.",
    detailLabel: "മായ്ക്കുന്നത് ഇതിനു ശേഷം",
    cta: "പരിശോധിക്കുക അല്ലെങ്കിൽ റദ്ദാക്കുക",
  },
  closure_cancelled: {
    subject: "നിങ്ങളുടെ അക്കാദമി അടയ്ക്കൽ റദ്ദാക്കി",
    eyebrow: "അക്കൗണ്ട്",
    body: "അടയ്ക്കൽ റദ്ദാക്കി. നിങ്ങളുടെ അക്കാദമി പഴയപടിയായി, ഒന്നും മായ്ച്ചിട്ടില്ല.",
    cta: "കൺസോൾ തുറക്കുക",
  },
  account_deletion_requested: {
    subject: "നിങ്ങളുടെ അക്കൗണ്ട് ഇല്ലാതാക്കാനുള്ള അഭ്യർത്ഥന ഞങ്ങൾക്ക് ലഭിച്ചു",
    eyebrow: "സ്വകാര്യത",
    body: "30 ദിവസത്തെ ഗ്രേസ് കാലയളവിനു ശേഷം നിങ്ങളുടെ അക്കൗണ്ട് മായ്ക്കും. എല്ലായിടത്തുനിന്നും നിങ്ങളെ സൈൻ ഔട്ട് ചെയ്തു. ഇത് നിങ്ങളല്ലെങ്കിൽ ഉടൻ നിങ്ങളുടെ അക്കാദമിയുമായി ബന്ധപ്പെടുക.",
  },
  account_erased: {
    subject: "നിങ്ങളുടെ അക്കൗണ്ട് മായ്ച്ചു",
    eyebrow: "സ്വകാര്യത",
    body: "നിങ്ങൾ ആവശ്യപ്പെട്ടതുപോലെ നിങ്ങളുടെ Academorix അക്കൗണ്ടും വ്യക്തിഗത വിവരങ്ങളും മായ്ച്ചു. അക്കാദമി സൂക്ഷിക്കേണ്ട രേഖകൾ (ഹാജർ, ഇൻവോയ്സുകൾ) നിങ്ങളുടെ പേരില്ലാതെ നിലനിൽക്കും.",
  },
  role_granted: {
    subject: "നിങ്ങൾക്ക് ആക്‌സസ് നൽകി",
    eyebrow: "ആക്‌സസ്",
    body: "നിങ്ങൾക്ക് ഒരു റോൾ നൽകി. നിങ്ങൾക്ക് എന്തൊക്കെ ചെയ്യാമെന്ന് കാണാൻ സൈൻ ഇൻ ചെയ്യുക.",
    detailLabel: "റോൾ",
    cta: "കൺസോൾ തുറക്കുക",
  },
  role_changed: {
    subject: "നിങ്ങളുടെ ആക്‌സസ് മാറ്റി",
    eyebrow: "ആക്‌സസ്",
    body: "നിങ്ങളുടെ റോളിന്റെ കാലാവധിയോ വ്യവസ്ഥകളോ അപ്ഡേറ്റ് ചെയ്തു.",
    detailLabel: "റോൾ",
    cta: "കൺസോൾ തുറക്കുക",
  },
  role_revoked: {
    subject: "നിങ്ങളുടെ ആക്‌സസ് നീക്കം ചെയ്തു",
    eyebrow: "ആക്‌സസ്",
    body: "നിങ്ങൾക്കുണ്ടായിരുന്ന ഒരു റോൾ നീക്കം ചെയ്തു. ഇത് തെറ്റാണെന്ന് തോന്നുന്നുവെങ്കിൽ അക്കാദമിയുടെ ഉടമയോട് ചോദിക്കുക.",
    detailLabel: "റോൾ",
  },
  invite_expiring: {
    subject: "നിങ്ങളുടെ ക്ഷണം ഉടൻ കാലഹരണപ്പെടും",
    eyebrow: "ക്ഷണം",
    body: "അക്കാദമിയുടെ സ്റ്റാഫിൽ ചേരാൻ നിങ്ങളെ ക്ഷണിച്ചിരുന്നു, പക്ഷേ നിങ്ങൾ ഇതുവരെ സ്വീകരിച്ചിട്ടില്ല. ആദ്യ ക്ഷണ ഇമെയിലിലെ ലിങ്ക് ഉപയോഗിക്കുക, അല്ലെങ്കിൽ പുതിയൊരു ക്ഷണം ആവശ്യപ്പെടുക.",
    detailLabel: "കാലഹരണപ്പെടുന്നത്",
  },
  dispute_opened: {
    subject: "ഒരു പേയ്‌മെന്റ് തർക്കത്തിലായി: സമയപരിധിക്കുള്ളിൽ മറുപടി നൽകുക",
    eyebrow: "പേയ്‌മെന്റുകൾ",
    body: "ഒരു കാർഡ് പേയ്‌മെന്റിനെതിരെ തർക്കം (ചാർജ്ബാക്ക്) ഉന്നയിച്ചു. സമയപരിധിക്ക് മുമ്പ് നിങ്ങളുടെ തെളിവുകൾ അയയ്ക്കുക, അല്ലെങ്കിൽ തുക നഷ്ടപ്പെടും.",
    detailLabel: "മറുപടി നൽകേണ്ട അവസാന തീയതി",
    cta: "തർക്കം തുറക്കുക",
  },
  invoice_voided: {
    subject: "ഒരു ഇൻവോയ്സ് റദ്ദാക്കി",
    eyebrow: "പേയ്‌മെന്റുകൾ",
    body: "അക്കാദമി ഒരു ഇൻവോയ്സ് റദ്ദാക്കി. അതിൽ ഇനി ഒന്നും അടയ്ക്കാനില്ല.",
    cta: "നിങ്ങളുടെ ഇൻവോയ്സുകൾ കാണുക",
  },
  plan_cancelled: {
    subject: "നിങ്ങളുടെ പേയ്‌മെന്റ് പ്ലാൻ റദ്ദാക്കി",
    eyebrow: "പേയ്‌മെന്റുകൾ",
    body: "അക്കാദമി നിങ്ങളുടെ പേയ്‌മെന്റ് പ്ലാൻ റദ്ദാക്കി. ബാക്കിയുള്ള തവണകൾ ഈടാക്കില്ല. സംശയങ്ങൾക്ക് അക്കാദമിയുമായി ബന്ധപ്പെടുക.",
    cta: "നിങ്ങളുടെ ഇൻവോയ്സുകൾ കാണുക",
  },
  membership_paused: {
    subject: "ഒരു അംഗത്വം താൽക്കാലികമായി നിർത്തി",
    eyebrow: "പേയ്‌മെന്റുകൾ",
    body: "അക്കാദമി ഒരു അംഗത്വം താൽക്കാലികമായി നിർത്തി. നിങ്ങളുടെ ബില്ലിംഗ് തീയതികൾ അത്രയും ദിവസം മുന്നോട്ട് നീങ്ങും.",
    detailLabel: "നിർത്തിവെച്ചത്",
    cta: "അംഗത്വം കാണുക",
  },
  organization_added: {
    subject: "നിങ്ങളെ ഒരു സ്ഥാപനത്തിൽ ചേർത്തു",
    eyebrow: "ആക്‌സസ്",
    body: "ഇനി നിങ്ങൾക്ക് കൺസോളിൽ സ്ഥാപനത്തിന്റെ അക്കാദമികൾ കാണാം.",
    detailLabel: "റോൾ",
    cta: "കൺസോൾ തുറക്കുക",
  },
  organization_removed: {
    subject: "നിങ്ങളെ ഒരു സ്ഥാപനത്തിൽ നിന്ന് നീക്കം ചെയ്തു",
    eyebrow: "ആക്‌സസ്",
    body: "ആ സ്ഥാപനത്തിന്റെ അക്കാദമികൾ ഇനി നിങ്ങൾക്ക് കാണാനാകില്ല.",
  },
  lead_received: {
    subject: "നിങ്ങളുടെ സന്ദേശം ഞങ്ങൾക്ക് ലഭിച്ചു",
    eyebrow: "ബന്ധപ്പെടുക",
    body: "ബന്ധപ്പെട്ടതിന് നന്ദി. ഞങ്ങൾ ഉടൻ ഇമെയിലിൽ മറുപടി നൽകും.",
  },
};

const fil: Table = {
  trial_ended: {
    subject: "Tapos na ang iyong libreng trial",
    eyebrow: "Billing",
    body: "Tapos na ang iyong trial, kaya read-only ang akademya hanggang pumili ka ng plan. Walang nabura at hindi apektado ang mga pamilya.",
    cta: "Pumili ng plan",
  },
  subscription_payment_failed: {
    subject: "Hindi pumasok ang iyong bayad sa Academorix",
    eyebrow: "Billing",
    body: "Hindi namin makuha ang pinakahuling bayad sa iyong subscription. Susubukan naming muli; i-update ang iyong paraan ng pagbabayad para manatiling bukas nang buo ang akademya.",
    cta: "I-update ang paraan ng pagbabayad",
  },
  trial_extended: {
    subject: "Pinahaba ang iyong libreng trial",
    eyebrow: "Billing",
    body: "Pinahaba ng Academorix support ang iyong libreng trial.",
    detailLabel: "Matatapos na ang trial sa",
    cta: "Buksan ang billing",
  },
  plan_changed: {
    subject: "Binago ang iyong plan",
    eyebrow: "Billing",
    body: "Binago ng Academorix support ang plan ng iyong akademya.",
    detailLabel: "Bagong plan",
    cta: "Buksan ang billing",
  },
  credit_applied: {
    subject: "May credit na idinagdag sa iyong account",
    eyebrow: "Billing",
    body: "Nagdagdag ang Academorix support ng credit sa iyong account. Ibabawas ito sa susunod mong invoice.",
    detailLabel: "Credit",
    cta: "Buksan ang billing",
  },
  went_live: {
    subject: "Live na ang iyong akademya",
    eyebrow: "Setup",
    body: "Live na ang iyong akademya: natatanggap na ng mga pamilya ang iyong mga notification sa push at email.",
    cta: "Buksan ang console",
  },
  closure_started: {
    subject: "Isinasara na ang iyong akademya",
    eyebrow: "Account",
    body: "Sinimulan na ang pagsasara ng iyong akademya. Read-only na ito at buburahin ang data nito pagkatapos ng grace period. Puwede mo itong kanselahin hanggang doon.",
    detailLabel: "Buburahin pagkatapos ng",
    cta: "Suriin o kanselahin",
  },
  closure_cancelled: {
    subject: "Kinansela ang pagsasara ng iyong akademya",
    eyebrow: "Account",
    body: "Kinansela ang pagsasara. Normal na ulit ang iyong akademya at walang nabura.",
    cta: "Buksan ang console",
  },
  account_deletion_requested: {
    subject: "Natanggap namin ang hiling mong burahin ang iyong account",
    eyebrow: "Privacy",
    body: "Buburahin ang iyong account pagkatapos ng 30-araw na grace period. Na-sign out ka na sa lahat ng device. Kung hindi ikaw ito, makipag-ugnayan agad sa iyong akademya.",
  },
  account_erased: {
    subject: "Binura na ang iyong account",
    eyebrow: "Privacy",
    body: "Binura na ang iyong Academorix account at personal na detalye, gaya ng hiniling mo. Ang mga record na kailangang itago ng akademya (attendance, invoice) ay mananatili nang wala ang iyong pangalan.",
  },
  role_granted: {
    subject: "Binigyan ka ng access",
    eyebrow: "Access",
    body: "Binigyan ka ng isang role. Mag-sign in para makita kung ano ang puwede mong gawin.",
    detailLabel: "Role",
    cta: "Buksan ang console",
  },
  role_changed: {
    subject: "Binago ang iyong access",
    eyebrow: "Access",
    body: "Na-update ang expiry o mga kondisyon ng iyong role.",
    detailLabel: "Role",
    cta: "Buksan ang console",
  },
  role_revoked: {
    subject: "Inalis ang iyong access",
    eyebrow: "Access",
    body: "Inalis ang isang role na hawak mo. Kung sa tingin mo ay pagkakamali ito, tanungin ang may-ari ng akademya.",
    detailLabel: "Role",
  },
  invite_expiring: {
    subject: "Malapit nang mag-expire ang iyong imbitasyon",
    eyebrow: "Imbitasyon",
    body: "Inimbitahan kang sumali sa staff ng akademya at hindi mo pa ito tinatanggap. Gamitin ang link sa orihinal na email ng imbitasyon, o humingi ng bago.",
    detailLabel: "Mag-e-expire",
  },
  dispute_opened: {
    subject: "May bayad na kinuwestiyon: sumagot bago ang deadline",
    eyebrow: "Mga bayad",
    body: "May card payment na kinuwestiyon (chargeback). Ipadala ang iyong ebidensya bago ang deadline, kung hindi ay mawawala ang halaga.",
    detailLabel: "Sumagot bago ang",
    cta: "Buksan ang dispute",
  },
  invoice_voided: {
    subject: "May invoice na kinansela",
    eyebrow: "Mga bayad",
    body: "Kinansela ng akademya ang isang invoice. Wala ka nang babayaran dito.",
    cta: "Tingnan ang iyong mga invoice",
  },
  plan_cancelled: {
    subject: "Kinansela ang iyong payment plan",
    eyebrow: "Mga bayad",
    body: "Kinansela ng akademya ang iyong payment plan. Hindi na sisingilin ang natitirang hulog. Makipag-ugnayan sa akademya kung may tanong ka.",
    cta: "Tingnan ang iyong mga invoice",
  },
  membership_paused: {
    subject: "May membership na naka-pause",
    eyebrow: "Mga bayad",
    body: "Ni-pause ng akademya ang isang membership. Iuurong ang iyong mga petsa ng billing nang kaparehong bilang ng araw.",
    detailLabel: "Naka-pause",
    cta: "Tingnan ang membership",
  },
  organization_added: {
    subject: "Idinagdag ka sa isang organisasyon",
    eyebrow: "Access",
    body: "Makikita mo na sa console ang mga akademya ng organisasyon.",
    detailLabel: "Role",
    cta: "Buksan ang console",
  },
  organization_removed: {
    subject: "Inalis ka sa isang organisasyon",
    eyebrow: "Access",
    body: "Hindi mo na makikita ang mga akademya ng organisasyong iyon.",
  },
  lead_received: {
    subject: "Natanggap namin ang iyong mensahe",
    eyebrow: "Contact",
    body: "Salamat sa pakikipag-ugnayan. Sasagot kami sa email sa lalong madaling panahon.",
  },
};

const fa: Table = {
  trial_ended: {
    subject: "دوره آزمایشی رایگان شما تمام شد",
    eyebrow: "صورت‌حساب",
    body: "دوره آزمایشی شما تمام شده است، بنابراین آکادمی تا وقتی طرحی انتخاب کنید فقط خواندنی است. چیزی حذف نشده و خانواده‌ها تحت تأثیر قرار نگرفته‌اند.",
    cta: "انتخاب طرح",
  },
  subscription_payment_failed: {
    subject: "پرداخت Academorix شما ناموفق بود",
    eyebrow: "صورت‌حساب",
    body: "نتوانستیم آخرین پرداخت اشتراک شما را دریافت کنیم. دوباره تلاش می‌کنیم؛ برای اینکه آکادمی کاملاً باز بماند، روش پرداخت خود را به‌روز کنید.",
    cta: "به‌روزرسانی روش پرداخت",
  },
  trial_extended: {
    subject: "دوره آزمایشی رایگان شما تمدید شد",
    eyebrow: "صورت‌حساب",
    body: "پشتیبانی Academorix دوره آزمایشی رایگان شما را تمدید کرد.",
    detailLabel: "پایان جدید دوره آزمایشی",
    cta: "باز کردن صورت‌حساب",
  },
  plan_changed: {
    subject: "طرح شما تغییر کرد",
    eyebrow: "صورت‌حساب",
    body: "پشتیبانی Academorix طرح آکادمی شما را تغییر داد.",
    detailLabel: "طرح جدید",
    cta: "باز کردن صورت‌حساب",
  },
  credit_applied: {
    subject: "اعتباری به حساب شما اضافه شد",
    eyebrow: "صورت‌حساب",
    body: "پشتیبانی Academorix اعتباری به حساب شما اضافه کرد. این مبلغ از فاکتور بعدی شما کسر می‌شود.",
    detailLabel: "اعتبار",
    cta: "باز کردن صورت‌حساب",
  },
  went_live: {
    subject: "آکادمی شما فعال شد",
    eyebrow: "راه‌اندازی",
    body: "آکادمی شما اکنون فعال است: خانواده‌ها اعلان‌های شما را از طریق پوش و ایمیل دریافت می‌کنند.",
    cta: "باز کردن کنسول",
  },
  closure_started: {
    subject: "آکادمی شما در حال بسته شدن است",
    eyebrow: "حساب",
    body: "بستن آکادمی شما آغاز شد. اکنون فقط خواندنی است و داده‌هایش پس از مهلت پاک می‌شود. تا آن زمان می‌توانید آن را لغو کنید.",
    detailLabel: "پاک‌شدن پس از",
    cta: "بررسی یا لغو",
  },
  closure_cancelled: {
    subject: "بستن آکادمی شما لغو شد",
    eyebrow: "حساب",
    body: "بستن آکادمی لغو شد. آکادمی شما به حالت عادی برگشته و چیزی پاک نشده است.",
    cta: "باز کردن کنسول",
  },
  account_deletion_requested: {
    subject: "درخواست حذف حساب شما را دریافت کردیم",
    eyebrow: "حریم خصوصی",
    body: "حساب شما پس از مهلت ۳۰ روزه پاک می‌شود. از همه دستگاه‌ها خارج شده‌اید. اگر این کار شما نبوده، فوراً با آکادمی خود تماس بگیرید.",
  },
  account_erased: {
    subject: "حساب شما پاک شد",
    eyebrow: "حریم خصوصی",
    body: "طبق درخواست شما، حساب Academorix و اطلاعات شخصی‌تان پاک شد. سوابقی که آکادمی باید نگه دارد (حضور و غیاب، فاکتورها) بدون نام شما باقی می‌ماند.",
  },
  role_granted: {
    subject: "به شما دسترسی داده شد",
    eyebrow: "دسترسی",
    body: "نقشی به شما داده شد. وارد شوید تا ببینید چه کارهایی می‌توانید انجام دهید.",
    detailLabel: "نقش",
    cta: "باز کردن کنسول",
  },
  role_changed: {
    subject: "دسترسی شما تغییر کرد",
    eyebrow: "دسترسی",
    body: "تاریخ انقضا یا شرایط نقش شما به‌روز شد.",
    detailLabel: "نقش",
    cta: "باز کردن کنسول",
  },
  role_revoked: {
    subject: "دسترسی شما برداشته شد",
    eyebrow: "دسترسی",
    body: "یکی از نقش‌های شما برداشته شد. اگر فکر می‌کنید اشتباهی رخ داده، از مالک آکادمی بپرسید.",
    detailLabel: "نقش",
  },
  invite_expiring: {
    subject: "دعوت‌نامه شما به‌زودی منقضی می‌شود",
    eyebrow: "دعوت‌نامه",
    body: "شما برای پیوستن به کادر آکادمی دعوت شده‌اید و هنوز آن را نپذیرفته‌اید. از پیوند موجود در ایمیل دعوت اصلی استفاده کنید یا دعوت‌نامه جدیدی بخواهید.",
    detailLabel: "تاریخ انقضا",
  },
  dispute_opened: {
    subject: "به یک پرداخت اعتراض شد: تا مهلت پاسخ دهید",
    eyebrow: "پرداخت‌ها",
    body: "به یک پرداخت کارتی اعتراض شده است (برگشت وجه). پیش از پایان مهلت مدارک خود را بفرستید، وگرنه مبلغ از دست می‌رود.",
    detailLabel: "مهلت پاسخ",
    cta: "باز کردن اعتراض",
  },
  invoice_voided: {
    subject: "یک فاکتور لغو شد",
    eyebrow: "پرداخت‌ها",
    body: "آکادمی یک فاکتور را لغو کرد. دیگر مبلغی بابت آن بدهکار نیستید.",
    cta: "مشاهده فاکتورهای شما",
  },
  plan_cancelled: {
    subject: "برنامه پرداخت شما لغو شد",
    eyebrow: "پرداخت‌ها",
    body: "آکادمی برنامه پرداخت شما را لغو کرد. اقساط باقی‌مانده دریافت نمی‌شود. برای پرسش‌ها با آکادمی تماس بگیرید.",
    cta: "مشاهده فاکتورهای شما",
  },
  membership_paused: {
    subject: "یک عضویت متوقف شد",
    eyebrow: "پرداخت‌ها",
    body: "آکادمی یک عضویت را متوقف کرد. تاریخ‌های صورت‌حساب شما به همان تعداد روز عقب می‌رود.",
    detailLabel: "متوقف‌شده",
    cta: "مشاهده عضویت",
  },
  organization_added: {
    subject: "شما به یک سازمان اضافه شدید",
    eyebrow: "دسترسی",
    body: "اکنون می‌توانید آکادمی‌های این سازمان را در کنسول ببینید.",
    detailLabel: "نقش",
    cta: "باز کردن کنسول",
  },
  organization_removed: {
    subject: "شما از یک سازمان حذف شدید",
    eyebrow: "دسترسی",
    body: "دیگر آکادمی‌های آن سازمان را نمی‌بینید.",
  },
  lead_received: {
    subject: "پیام شما را دریافت کردیم",
    eyebrow: "تماس",
    body: "از اینکه با ما تماس گرفتید سپاسگزاریم. به‌زودی از طریق ایمیل پاسخ می‌دهیم.",
  },
};

const zhHans: Table = {
  trial_ended: {
    subject: "你的免费试用已结束",
    eyebrow: "账单",
    body: "你的试用期已结束，在你选择方案之前，学院处于只读状态。没有任何内容被删除，家庭不受影响。",
    cta: "选择方案",
  },
  subscription_payment_failed: {
    subject: "你的 Academorix 付款失败",
    eyebrow: "账单",
    body: "我们未能收取你最近一笔订阅费用。我们会再次尝试；请更新付款方式，以保持学院完全开放。",
    cta: "更新付款方式",
  },
  trial_extended: {
    subject: "你的免费试用已延长",
    eyebrow: "账单",
    body: "Academorix 支持团队延长了你的免费试用。",
    detailLabel: "试用新的结束日期",
    cta: "打开账单",
  },
  plan_changed: {
    subject: "你的方案已更改",
    eyebrow: "账单",
    body: "Academorix 支持团队更改了你学院的方案。",
    detailLabel: "新方案",
    cta: "打开账单",
  },
  credit_applied: {
    subject: "你的账户已添加抵扣额",
    eyebrow: "账单",
    body: "Academorix 支持团队为你的账户添加了抵扣额，将从你的下一张发票中扣除。",
    detailLabel: "抵扣额",
    cta: "打开账单",
  },
  went_live: {
    subject: "你的学院已上线",
    eyebrow: "设置",
    body: "你的学院现已上线：家庭会通过推送和邮件收到你的通知。",
    cta: "打开控制台",
  },
  closure_started: {
    subject: "你的学院正在关闭",
    eyebrow: "账户",
    body: "学院关闭流程已开始。学院现在处于只读状态，宽限期结束后其数据将被清除。在此之前你可以取消。",
    detailLabel: "清除时间",
    cta: "查看或取消",
  },
  closure_cancelled: {
    subject: "你的学院关闭已取消",
    eyebrow: "账户",
    body: "关闭已取消。你的学院已恢复正常，没有任何数据被清除。",
    cta: "打开控制台",
  },
  account_deletion_requested: {
    subject: "我们已收到你的删除账户请求",
    eyebrow: "隐私",
    body: "30 天宽限期结束后，你的账户将被清除。你已在所有设备上退出登录。如果这不是你本人操作，请立即联系你的学院。",
  },
  account_erased: {
    subject: "你的账户已清除",
    eyebrow: "隐私",
    body: "按照你的要求，你的 Academorix 账户和个人信息已被清除。学院必须保留的记录（出勤、发票）会保留，但不再包含你的姓名。",
  },
  role_granted: {
    subject: "你已获得访问权限",
    eyebrow: "访问权限",
    body: "你已被分配一个角色。登录即可查看你能做什么。",
    detailLabel: "角色",
    cta: "打开控制台",
  },
  role_changed: {
    subject: "你的访问权限已更改",
    eyebrow: "访问权限",
    body: "你角色的到期时间或条件已更新。",
    detailLabel: "角色",
    cta: "打开控制台",
  },
  role_revoked: {
    subject: "你的访问权限已被移除",
    eyebrow: "访问权限",
    body: "你的一个角色已被收回。如果你认为这是误操作，请询问学院的所有者。",
    detailLabel: "角色",
  },
  invite_expiring: {
    subject: "你的邀请即将过期",
    eyebrow: "邀请",
    body: "你受邀加入学院的员工团队，但尚未接受。请使用原邀请邮件中的链接，或申请新的邀请。",
    detailLabel: "过期时间",
  },
  dispute_opened: {
    subject: "一笔付款被提出争议：请在截止日期前回复",
    eyebrow: "付款",
    body: "一笔银行卡付款被提出争议（拒付）。请在截止日期前提交证据，否则这笔款项将无法追回。",
    detailLabel: "回复截止",
    cta: "查看争议",
  },
  invoice_voided: {
    subject: "一张发票已取消",
    eyebrow: "付款",
    body: "学院取消了一张发票。这张发票已无需支付任何款项。",
    cta: "查看你的发票",
  },
  plan_cancelled: {
    subject: "你的分期付款计划已取消",
    eyebrow: "付款",
    body: "学院取消了你的分期付款计划，剩余分期将不再收取。如有疑问，请联系学院。",
    cta: "查看你的发票",
  },
  membership_paused: {
    subject: "一项会员资格已暂停",
    eyebrow: "付款",
    body: "学院暂停了一项会员资格。你的账单日期将顺延相同的天数。",
    detailLabel: "暂停",
    cta: "查看会员资格",
  },
  organization_added: {
    subject: "你已被添加到一个组织",
    eyebrow: "访问权限",
    body: "你现在可以在控制台中查看该组织的学院。",
    detailLabel: "角色",
    cta: "打开控制台",
  },
  organization_removed: {
    subject: "你已被移出一个组织",
    eyebrow: "访问权限",
    body: "你将无法再查看该组织的学院。",
  },
  lead_received: {
    subject: "我们已收到你的留言",
    eyebrow: "联系",
    body: "感谢你与我们联系。我们会尽快通过邮件回复。",
  },
};

const fr: Table = {
  trial_ended: {
    subject: "Votre essai gratuit est terminé",
    eyebrow: "Facturation",
    body: "Votre essai est terminé : l'académie reste en lecture seule jusqu'à ce que vous choisissiez une formule. Rien n'est supprimé et les familles ne sont pas concernées.",
    cta: "Choisir une formule",
  },
  subscription_payment_failed: {
    subject: "Votre paiement Academorix a échoué",
    eyebrow: "Facturation",
    body: "Nous n'avons pas pu prélever votre dernier paiement d'abonnement. Nous réessaierons ; mettez à jour votre moyen de paiement pour que l'académie reste pleinement ouverte.",
    cta: "Mettre à jour le moyen de paiement",
  },
  trial_extended: {
    subject: "Votre essai gratuit a été prolongé",
    eyebrow: "Facturation",
    body: "Le support Academorix a prolongé votre essai gratuit.",
    detailLabel: "Fin de l'essai",
    cta: "Ouvrir la facturation",
  },
  plan_changed: {
    subject: "Votre formule a été modifiée",
    eyebrow: "Facturation",
    body: "Le support Academorix a modifié la formule de votre académie.",
    detailLabel: "Nouvelle formule",
    cta: "Ouvrir la facturation",
  },
  credit_applied: {
    subject: "Un avoir a été ajouté à votre compte",
    eyebrow: "Facturation",
    body: "Le support Academorix a ajouté un avoir à votre compte. Il sera déduit de votre prochaine facture.",
    detailLabel: "Avoir",
    cta: "Ouvrir la facturation",
  },
  went_live: {
    subject: "Votre académie est en ligne",
    eyebrow: "Configuration",
    body: "Votre académie est en ligne : les familles reçoivent vos notifications par push et par e-mail.",
    cta: "Ouvrir la console",
  },
  closure_started: {
    subject: "Votre académie est en cours de fermeture",
    eyebrow: "Compte",
    body: "La fermeture de votre académie a commencé. Elle est désormais en lecture seule et ses données seront effacées à la fin du délai de grâce. Vous pouvez annuler d'ici là.",
    detailLabel: "Effacement après le",
    cta: "Vérifier ou annuler",
  },
  closure_cancelled: {
    subject: "La fermeture de votre académie a été annulée",
    eyebrow: "Compte",
    body: "La fermeture a été annulée. Votre académie fonctionne de nouveau normalement et rien n'a été effacé.",
    cta: "Ouvrir la console",
  },
  account_deletion_requested: {
    subject: "Nous avons reçu votre demande de suppression de compte",
    eyebrow: "Confidentialité",
    body: "Votre compte sera effacé après le délai de grâce de 30 jours. Vous avez été déconnecté partout. Si ce n'était pas vous, contactez immédiatement votre académie.",
  },
  account_erased: {
    subject: "Votre compte a été effacé",
    eyebrow: "Confidentialité",
    body: "Votre compte Academorix et vos données personnelles ont été effacés, comme demandé. Les registres qu'une académie doit conserver (présences, factures) restent, sans votre nom.",
  },
  role_granted: {
    subject: "Un accès vous a été accordé",
    eyebrow: "Accès",
    body: "Un rôle vous a été attribué. Connectez-vous pour voir ce que vous pouvez faire.",
    detailLabel: "Rôle",
    cta: "Ouvrir la console",
  },
  role_changed: {
    subject: "Votre accès a été modifié",
    eyebrow: "Accès",
    body: "L'échéance ou les conditions de votre rôle ont été mises à jour.",
    detailLabel: "Rôle",
    cta: "Ouvrir la console",
  },
  role_revoked: {
    subject: "Votre accès a été retiré",
    eyebrow: "Accès",
    body: "Un de vos rôles vous a été retiré. Si vous pensez qu'il s'agit d'une erreur, adressez-vous au propriétaire de l'académie.",
    detailLabel: "Rôle",
  },
  invite_expiring: {
    subject: "Votre invitation expire bientôt",
    eyebrow: "Invitation",
    body: "Vous avez été invité à rejoindre l'équipe de l'académie et n'avez pas encore accepté. Utilisez le lien de l'e-mail d'invitation d'origine, ou demandez-en un nouveau.",
    detailLabel: "Expire le",
  },
  dispute_opened: {
    subject: "Un paiement a été contesté : répondez avant la date limite",
    eyebrow: "Paiements",
    body: "Un paiement par carte a été contesté (rétrofacturation). Envoyez vos justificatifs avant la date limite, sinon le montant sera perdu.",
    detailLabel: "Répondre avant le",
    cta: "Ouvrir la contestation",
  },
  invoice_voided: {
    subject: "Une facture a été annulée",
    eyebrow: "Paiements",
    body: "L'académie a annulé une facture. Plus rien n'est dû à ce titre.",
    cta: "Voir vos factures",
  },
  plan_cancelled: {
    subject: "Votre échéancier de paiement a été annulé",
    eyebrow: "Paiements",
    body: "L'académie a annulé votre échéancier de paiement. Les échéances restantes ne seront pas prélevées. Contactez l'académie pour toute question.",
    cta: "Voir vos factures",
  },
  membership_paused: {
    subject: "Une adhésion a été suspendue",
    eyebrow: "Paiements",
    body: "L'académie a suspendu une adhésion. Vos dates de facturation sont décalées d'autant de jours.",
    detailLabel: "Suspendue",
    cta: "Voir l'adhésion",
  },
  organization_added: {
    subject: "Vous avez été ajouté à une organisation",
    eyebrow: "Accès",
    body: "Vous voyez désormais les académies de l'organisation dans la console.",
    detailLabel: "Rôle",
    cta: "Ouvrir la console",
  },
  organization_removed: {
    subject: "Vous avez été retiré d'une organisation",
    eyebrow: "Accès",
    body: "Vous ne voyez plus les académies de cette organisation.",
  },
  lead_received: {
    subject: "Nous avons bien reçu votre message",
    eyebrow: "Contact",
    body: "Merci de nous avoir écrit. Nous vous répondrons bientôt par e-mail.",
  },
};

const es: Table = {
  trial_ended: {
    subject: "Tu prueba gratuita ha terminado",
    eyebrow: "Facturación",
    body: "Tu prueba ha terminado, así que la academia queda en solo lectura hasta que elijas un plan. No se borra nada y las familias no se ven afectadas.",
    cta: "Elegir un plan",
  },
  subscription_payment_failed: {
    subject: "Tu pago de Academorix ha fallado",
    eyebrow: "Facturación",
    body: "No pudimos cobrar tu último pago de suscripción. Lo volveremos a intentar; actualiza tu método de pago para mantener la academia totalmente abierta.",
    cta: "Actualizar método de pago",
  },
  trial_extended: {
    subject: "Tu prueba gratuita se ha ampliado",
    eyebrow: "Facturación",
    body: "El equipo de soporte de Academorix amplió tu prueba gratuita.",
    detailLabel: "La prueba termina ahora el",
    cta: "Abrir facturación",
  },
  plan_changed: {
    subject: "Tu plan ha cambiado",
    eyebrow: "Facturación",
    body: "El equipo de soporte de Academorix cambió el plan de tu academia.",
    detailLabel: "Nuevo plan",
    cta: "Abrir facturación",
  },
  credit_applied: {
    subject: "Se añadió un crédito a tu cuenta",
    eyebrow: "Facturación",
    body: "El equipo de soporte de Academorix añadió un crédito a tu cuenta. Se descontará de tu próxima factura.",
    detailLabel: "Crédito",
    cta: "Abrir facturación",
  },
  went_live: {
    subject: "Tu academia ya está activa",
    eyebrow: "Configuración",
    body: "Tu academia ya está activa: las familias reciben tus notificaciones por push y correo.",
    cta: "Abrir la consola",
  },
  closure_started: {
    subject: "Tu academia se está cerrando",
    eyebrow: "Cuenta",
    body: "Comenzó el cierre de tu academia. Ahora está en solo lectura y sus datos se borrarán tras el periodo de gracia. Puedes cancelarlo hasta entonces.",
    detailLabel: "Se borra después del",
    cta: "Revisar o cancelar",
  },
  closure_cancelled: {
    subject: "Se canceló el cierre de tu academia",
    eyebrow: "Cuenta",
    body: "El cierre se canceló. Tu academia vuelve a funcionar con normalidad y no se borró nada.",
    cta: "Abrir la consola",
  },
  account_deletion_requested: {
    subject: "Recibimos tu solicitud para eliminar tu cuenta",
    eyebrow: "Privacidad",
    body: "Tu cuenta se borrará tras el periodo de gracia de 30 días. Se cerró tu sesión en todas partes. Si no fuiste tú, contacta con tu academia de inmediato.",
  },
  account_erased: {
    subject: "Tu cuenta se ha borrado",
    eyebrow: "Privacidad",
    body: "Tu cuenta de Academorix y tus datos personales se han borrado, como pediste. Los registros que una academia debe conservar (asistencia, facturas) se mantienen sin tu nombre.",
  },
  role_granted: {
    subject: "Te han dado acceso",
    eyebrow: "Acceso",
    body: "Te han asignado un rol. Inicia sesión para ver lo que puedes hacer.",
    detailLabel: "Rol",
    cta: "Abrir la consola",
  },
  role_changed: {
    subject: "Tu acceso ha cambiado",
    eyebrow: "Acceso",
    body: "Se actualizaron la caducidad o las condiciones de tu rol.",
    detailLabel: "Rol",
    cta: "Abrir la consola",
  },
  role_revoked: {
    subject: "Se retiró tu acceso",
    eyebrow: "Acceso",
    body: "Se te retiró un rol que tenías. Si crees que es un error, pregunta al propietario de la academia.",
    detailLabel: "Rol",
  },
  invite_expiring: {
    subject: "Tu invitación caduca pronto",
    eyebrow: "Invitación",
    body: "Te invitaron a unirte al personal de la academia y aún no has aceptado. Usa el enlace del correo de invitación original o pide uno nuevo.",
    detailLabel: "Caduca",
  },
  dispute_opened: {
    subject: "Se disputó un pago: responde antes de la fecha límite",
    eyebrow: "Pagos",
    body: "Se disputó un pago con tarjeta (un contracargo). Envía tus pruebas antes de la fecha límite o perderás el importe.",
    detailLabel: "Responder antes del",
    cta: "Abrir la disputa",
  },
  invoice_voided: {
    subject: "Se canceló una factura",
    eyebrow: "Pagos",
    body: "La academia canceló una factura. Ya no se debe nada por ella.",
    cta: "Ver tus facturas",
  },
  plan_cancelled: {
    subject: "Se canceló tu plan de pagos",
    eyebrow: "Pagos",
    body: "La academia canceló tu plan de pagos. No se cobrarán las cuotas restantes. Si tienes dudas, contacta con la academia.",
    cta: "Ver tus facturas",
  },
  membership_paused: {
    subject: "Se pausó una membresía",
    eyebrow: "Pagos",
    body: "La academia pausó una membresía. Tus fechas de facturación se aplazan el mismo número de días.",
    detailLabel: "En pausa",
    cta: "Ver la membresía",
  },
  organization_added: {
    subject: "Te añadieron a una organización",
    eyebrow: "Acceso",
    body: "Ahora puedes ver las academias de la organización en la consola.",
    detailLabel: "Rol",
    cta: "Abrir la consola",
  },
  organization_removed: {
    subject: "Te quitaron de una organización",
    eyebrow: "Acceso",
    body: "Ya no ves las academias de esa organización.",
  },
  lead_received: {
    subject: "Recibimos tu mensaje",
    eyebrow: "Contacto",
    body: "Gracias por escribirnos. Te responderemos pronto por correo.",
  },
};

const ptBR: Table = {
  trial_ended: {
    subject: "Seu teste grátis terminou",
    eyebrow: "Cobrança",
    body: "Seu teste terminou, então a academia fica somente leitura até você escolher um plano. Nada foi excluído e as famílias não são afetadas.",
    cta: "Escolher um plano",
  },
  subscription_payment_failed: {
    subject: "Seu pagamento da Academorix falhou",
    eyebrow: "Cobrança",
    body: "Não conseguimos cobrar seu último pagamento da assinatura. Vamos tentar de novo; atualize sua forma de pagamento para manter a academia totalmente aberta.",
    cta: "Atualizar forma de pagamento",
  },
  trial_extended: {
    subject: "Seu teste grátis foi estendido",
    eyebrow: "Cobrança",
    body: "O suporte da Academorix estendeu seu teste grátis.",
    detailLabel: "O teste agora termina em",
    cta: "Abrir cobrança",
  },
  plan_changed: {
    subject: "Seu plano foi alterado",
    eyebrow: "Cobrança",
    body: "O suporte da Academorix alterou o plano da sua academia.",
    detailLabel: "Novo plano",
    cta: "Abrir cobrança",
  },
  credit_applied: {
    subject: "Um crédito foi adicionado à sua conta",
    eyebrow: "Cobrança",
    body: "O suporte da Academorix adicionou um crédito à sua conta. Ele será descontado da sua próxima fatura.",
    detailLabel: "Crédito",
    cta: "Abrir cobrança",
  },
  went_live: {
    subject: "Sua academia está no ar",
    eyebrow: "Configuração",
    body: "Sua academia está no ar: as famílias recebem suas notificações por push e e-mail.",
    cta: "Abrir o console",
  },
  closure_started: {
    subject: "Sua academia está sendo encerrada",
    eyebrow: "Conta",
    body: "O encerramento da sua academia começou. Agora ela está somente leitura e os dados serão apagados após o período de carência. Você pode cancelar até lá.",
    detailLabel: "Apagada após",
    cta: "Revisar ou cancelar",
  },
  closure_cancelled: {
    subject: "O encerramento da sua academia foi cancelado",
    eyebrow: "Conta",
    body: "O encerramento foi cancelado. Sua academia voltou ao normal e nada foi apagado.",
    cta: "Abrir o console",
  },
  account_deletion_requested: {
    subject: "Recebemos seu pedido para excluir sua conta",
    eyebrow: "Privacidade",
    body: "Sua conta será apagada após o período de carência de 30 dias. Você foi desconectado em todos os lugares. Se não foi você, fale com sua academia imediatamente.",
  },
  account_erased: {
    subject: "Sua conta foi apagada",
    eyebrow: "Privacidade",
    body: "Sua conta da Academorix e seus dados pessoais foram apagados, como você pediu. Os registros que uma academia precisa manter (frequência, faturas) continuam, sem o seu nome.",
  },
  role_granted: {
    subject: "Você recebeu acesso",
    eyebrow: "Acesso",
    body: "Você recebeu uma função. Entre para ver o que você pode fazer.",
    detailLabel: "Função",
    cta: "Abrir o console",
  },
  role_changed: {
    subject: "Seu acesso foi alterado",
    eyebrow: "Acesso",
    body: "A validade ou as condições da sua função foram atualizadas.",
    detailLabel: "Função",
    cta: "Abrir o console",
  },
  role_revoked: {
    subject: "Seu acesso foi removido",
    eyebrow: "Acesso",
    body: "Uma função que você tinha foi removida. Se achar que é um erro, fale com o proprietário da academia.",
    detailLabel: "Função",
  },
  invite_expiring: {
    subject: "Seu convite expira em breve",
    eyebrow: "Convite",
    body: "Você foi convidado para a equipe da academia e ainda não aceitou. Use o link do e-mail de convite original ou peça um novo.",
    detailLabel: "Expira em",
  },
  dispute_opened: {
    subject: "Um pagamento foi contestado: responda até o prazo",
    eyebrow: "Pagamentos",
    body: "Um pagamento com cartão foi contestado (chargeback). Envie suas provas antes do prazo ou o valor será perdido.",
    detailLabel: "Responder até",
    cta: "Abrir a contestação",
  },
  invoice_voided: {
    subject: "Uma fatura foi cancelada",
    eyebrow: "Pagamentos",
    body: "A academia cancelou uma fatura. Não há mais nada a pagar por ela.",
    cta: "Ver suas faturas",
  },
  plan_cancelled: {
    subject: "Seu plano de pagamento foi cancelado",
    eyebrow: "Pagamentos",
    body: "A academia cancelou seu plano de pagamento. As parcelas restantes não serão cobradas. Fale com a academia se tiver dúvidas.",
    cta: "Ver suas faturas",
  },
  membership_paused: {
    subject: "Uma matrícula foi pausada",
    eyebrow: "Pagamentos",
    body: "A academia pausou uma matrícula. Suas datas de cobrança são adiadas pelo mesmo número de dias.",
    detailLabel: "Pausada",
    cta: "Ver a matrícula",
  },
  organization_added: {
    subject: "Você foi adicionado a uma organização",
    eyebrow: "Acesso",
    body: "Agora você vê as academias da organização no console.",
    detailLabel: "Função",
    cta: "Abrir o console",
  },
  organization_removed: {
    subject: "Você foi removido de uma organização",
    eyebrow: "Acesso",
    body: "Você não vê mais as academias dessa organização.",
  },
  lead_received: {
    subject: "Recebemos sua mensagem",
    eyebrow: "Contato",
    body: "Obrigado pelo contato. Vamos responder por e-mail em breve.",
  },
};

const de: Table = {
  trial_ended: {
    subject: "Ihre kostenlose Testphase ist beendet",
    eyebrow: "Abrechnung",
    body: "Ihre Testphase ist vorbei, daher ist die Akademie schreibgeschützt, bis Sie einen Tarif wählen. Es wird nichts gelöscht und Familien sind nicht betroffen.",
    cta: "Tarif wählen",
  },
  subscription_payment_failed: {
    subject: "Ihre Academorix-Zahlung ist fehlgeschlagen",
    eyebrow: "Abrechnung",
    body: "Wir konnten Ihre letzte Abo-Zahlung nicht einziehen. Wir versuchen es erneut; aktualisieren Sie Ihre Zahlungsmethode, damit die Akademie voll geöffnet bleibt.",
    cta: "Zahlungsmethode aktualisieren",
  },
  trial_extended: {
    subject: "Ihre kostenlose Testphase wurde verlängert",
    eyebrow: "Abrechnung",
    body: "Der Academorix-Support hat Ihre kostenlose Testphase verlängert.",
    detailLabel: "Testphase endet jetzt am",
    cta: "Abrechnung öffnen",
  },
  plan_changed: {
    subject: "Ihr Tarif wurde geändert",
    eyebrow: "Abrechnung",
    body: "Der Academorix-Support hat den Tarif Ihrer Akademie geändert.",
    detailLabel: "Neuer Tarif",
    cta: "Abrechnung öffnen",
  },
  credit_applied: {
    subject: "Ihrem Konto wurde eine Gutschrift hinzugefügt",
    eyebrow: "Abrechnung",
    body: "Der Academorix-Support hat Ihrem Konto eine Gutschrift hinzugefügt. Sie wird mit Ihrer nächsten Rechnung verrechnet.",
    detailLabel: "Gutschrift",
    cta: "Abrechnung öffnen",
  },
  went_live: {
    subject: "Ihre Akademie ist live",
    eyebrow: "Einrichtung",
    body: "Ihre Akademie ist jetzt live: Familien erhalten Ihre Benachrichtigungen per Push und E-Mail.",
    cta: "Konsole öffnen",
  },
  closure_started: {
    subject: "Ihre Akademie wird geschlossen",
    eyebrow: "Konto",
    body: "Die Schließung Ihrer Akademie hat begonnen. Sie ist jetzt schreibgeschützt und ihre Daten werden nach der Kulanzfrist gelöscht. Bis dahin können Sie abbrechen.",
    detailLabel: "Gelöscht nach dem",
    cta: "Prüfen oder abbrechen",
  },
  closure_cancelled: {
    subject: "Die Schließung Ihrer Akademie wurde abgebrochen",
    eyebrow: "Konto",
    body: "Die Schließung wurde abgebrochen. Ihre Akademie läuft wieder normal und es wurde nichts gelöscht.",
    cta: "Konsole öffnen",
  },
  account_deletion_requested: {
    subject: "Wir haben Ihre Anfrage zur Kontolöschung erhalten",
    eyebrow: "Datenschutz",
    body: "Ihr Konto wird nach der Kulanzfrist von 30 Tagen gelöscht. Sie wurden überall abgemeldet. Falls Sie das nicht waren, wenden Sie sich sofort an Ihre Akademie.",
  },
  account_erased: {
    subject: "Ihr Konto wurde gelöscht",
    eyebrow: "Datenschutz",
    body: "Ihr Academorix-Konto und Ihre persönlichen Daten wurden wie gewünscht gelöscht. Aufzeichnungen, die eine Akademie aufbewahren muss (Anwesenheit, Rechnungen), bleiben ohne Ihren Namen erhalten.",
  },
  role_granted: {
    subject: "Sie haben Zugriff erhalten",
    eyebrow: "Zugriff",
    body: "Ihnen wurde eine Rolle zugewiesen. Melden Sie sich an, um zu sehen, was Sie tun können.",
    detailLabel: "Rolle",
    cta: "Konsole öffnen",
  },
  role_changed: {
    subject: "Ihr Zugriff wurde geändert",
    eyebrow: "Zugriff",
    body: "Ablaufdatum oder Bedingungen Ihrer Rolle wurden aktualisiert.",
    detailLabel: "Rolle",
    cta: "Konsole öffnen",
  },
  role_revoked: {
    subject: "Ihr Zugriff wurde entfernt",
    eyebrow: "Zugriff",
    body: "Eine Ihrer Rollen wurde entzogen. Wenn Sie das für einen Fehler halten, fragen Sie die Inhaberin oder den Inhaber der Akademie.",
    detailLabel: "Rolle",
  },
  invite_expiring: {
    subject: "Ihre Einladung läuft bald ab",
    eyebrow: "Einladung",
    body: "Sie wurden in das Team der Akademie eingeladen und haben noch nicht angenommen. Nutzen Sie den Link aus der ursprünglichen Einladungs-E-Mail oder fordern Sie eine neue an.",
    detailLabel: "Läuft ab am",
  },
  dispute_opened: {
    subject: "Eine Zahlung wurde angefochten: Antworten Sie vor Fristende",
    eyebrow: "Zahlungen",
    body: "Eine Kartenzahlung wurde angefochten (Rückbuchung). Senden Sie Ihre Nachweise vor Fristende, sonst ist der Betrag verloren.",
    detailLabel: "Antwort bis",
    cta: "Anfechtung öffnen",
  },
  invoice_voided: {
    subject: "Eine Rechnung wurde storniert",
    eyebrow: "Zahlungen",
    body: "Die Akademie hat eine Rechnung storniert. Darauf ist nichts mehr zu zahlen.",
    cta: "Ihre Rechnungen ansehen",
  },
  plan_cancelled: {
    subject: "Ihr Ratenplan wurde storniert",
    eyebrow: "Zahlungen",
    body: "Die Akademie hat Ihren Ratenplan storniert. Die restlichen Raten werden nicht eingezogen. Wenden Sie sich bei Fragen an die Akademie.",
    cta: "Ihre Rechnungen ansehen",
  },
  membership_paused: {
    subject: "Eine Mitgliedschaft wurde pausiert",
    eyebrow: "Zahlungen",
    body: "Die Akademie hat eine Mitgliedschaft pausiert. Ihre Abrechnungstermine verschieben sich um dieselbe Anzahl Tage.",
    detailLabel: "Pausiert",
    cta: "Mitgliedschaft ansehen",
  },
  organization_added: {
    subject: "Sie wurden einer Organisation hinzugefügt",
    eyebrow: "Zugriff",
    body: "Sie sehen jetzt die Akademien der Organisation in der Konsole.",
    detailLabel: "Rolle",
    cta: "Konsole öffnen",
  },
  organization_removed: {
    subject: "Sie wurden aus einer Organisation entfernt",
    eyebrow: "Zugriff",
    body: "Sie sehen die Akademien dieser Organisation nicht mehr.",
  },
  lead_received: {
    subject: "Wir haben Ihre Nachricht erhalten",
    eyebrow: "Kontakt",
    body: "Danke für Ihre Nachricht. Wir antworten Ihnen bald per E-Mail.",
  },
};

const tr: Table = {
  trial_ended: {
    subject: "Ücretsiz denemeniz sona erdi",
    eyebrow: "Faturalandırma",
    body: "Deneme süreniz bitti; bu nedenle siz bir plan seçene kadar akademi salt okunur. Hiçbir şey silinmedi ve aileler etkilenmiyor.",
    cta: "Plan seçin",
  },
  subscription_payment_failed: {
    subject: "Academorix ödemeniz başarısız oldu",
    eyebrow: "Faturalandırma",
    body: "Son abonelik ödemenizi alamadık. Tekrar deneyeceğiz; akademinin tamamen açık kalması için ödeme yönteminizi güncelleyin.",
    cta: "Ödeme yöntemini güncelleyin",
  },
  trial_extended: {
    subject: "Ücretsiz denemeniz uzatıldı",
    eyebrow: "Faturalandırma",
    body: "Academorix destek ekibi ücretsiz denemenizi uzattı.",
    detailLabel: "Denemenin yeni bitiş tarihi",
    cta: "Faturalandırmayı açın",
  },
  plan_changed: {
    subject: "Planınız değiştirildi",
    eyebrow: "Faturalandırma",
    body: "Academorix destek ekibi akademinizin planını değiştirdi.",
    detailLabel: "Yeni plan",
    cta: "Faturalandırmayı açın",
  },
  credit_applied: {
    subject: "Hesabınıza kredi eklendi",
    eyebrow: "Faturalandırma",
    body: "Academorix destek ekibi hesabınıza kredi ekledi. Bu tutar bir sonraki faturanızdan düşülecek.",
    detailLabel: "Kredi",
    cta: "Faturalandırmayı açın",
  },
  went_live: {
    subject: "Akademiniz yayında",
    eyebrow: "Kurulum",
    body: "Akademiniz artık yayında: aileler bildirimlerinizi anlık bildirim ve e-posta ile alıyor.",
    cta: "Konsolu açın",
  },
  closure_started: {
    subject: "Akademiniz kapatılıyor",
    eyebrow: "Hesap",
    body: "Akademinizin kapatılması başladı. Artık salt okunur ve verileri ek süre bittikten sonra silinecek. O zamana kadar iptal edebilirsiniz.",
    detailLabel: "Silinme tarihi",
    cta: "İnceleyin veya iptal edin",
  },
  closure_cancelled: {
    subject: "Akademinizin kapatılması iptal edildi",
    eyebrow: "Hesap",
    body: "Kapatma iptal edildi. Akademiniz normale döndü ve hiçbir şey silinmedi.",
    cta: "Konsolu açın",
  },
  account_deletion_requested: {
    subject: "Hesabınızı silme talebinizi aldık",
    eyebrow: "Gizlilik",
    body: "Hesabınız 30 günlük ek sürenin ardından silinecek. Tüm cihazlarda oturumunuz kapatıldı. Bu siz değilseniz hemen akademinizle iletişime geçin.",
  },
  account_erased: {
    subject: "Hesabınız silindi",
    eyebrow: "Gizlilik",
    body: "İsteğiniz üzerine Academorix hesabınız ve kişisel bilgileriniz silindi. Bir akademinin saklaması gereken kayıtlar (yoklama, faturalar) adınız olmadan kalır.",
  },
  role_granted: {
    subject: "Size erişim verildi",
    eyebrow: "Erişim",
    body: "Size bir rol verildi. Neler yapabileceğinizi görmek için oturum açın.",
    detailLabel: "Rol",
    cta: "Konsolu açın",
  },
  role_changed: {
    subject: "Erişiminiz değiştirildi",
    eyebrow: "Erişim",
    body: "Rolünüzün bitiş tarihi veya koşulları güncellendi.",
    detailLabel: "Rol",
    cta: "Konsolu açın",
  },
  role_revoked: {
    subject: "Erişiminiz kaldırıldı",
    eyebrow: "Erişim",
    body: "Sahip olduğunuz bir rol geri alındı. Bunun bir hata olduğunu düşünüyorsanız akademinin sahibine sorun.",
    detailLabel: "Rol",
  },
  invite_expiring: {
    subject: "Davetinizin süresi yakında doluyor",
    eyebrow: "Davet",
    body: "Akademinin personeline katılmak için davet edildiniz ve henüz kabul etmediniz. İlk davet e-postasındaki bağlantıyı kullanın veya yeni bir davet isteyin.",
    detailLabel: "Bitiş",
  },
  dispute_opened: {
    subject: "Bir ödemeye itiraz edildi: son tarihe kadar yanıt verin",
    eyebrow: "Ödemeler",
    body: "Bir kart ödemesine itiraz edildi (ters ibraz). Son tarihten önce kanıtlarınızı gönderin, aksi halde tutar kaybedilir.",
    detailLabel: "Son yanıt tarihi",
    cta: "İtirazı açın",
  },
  invoice_voided: {
    subject: "Bir fatura iptal edildi",
    eyebrow: "Ödemeler",
    body: "Akademi bir faturayı iptal etti. Bu fatura için artık borcunuz yok.",
    cta: "Faturalarınızı görün",
  },
  plan_cancelled: {
    subject: "Ödeme planınız iptal edildi",
    eyebrow: "Ödemeler",
    body: "Akademi ödeme planınızı iptal etti. Kalan taksitler tahsil edilmeyecek. Sorularınız için akademiyle iletişime geçin.",
    cta: "Faturalarınızı görün",
  },
  membership_paused: {
    subject: "Bir üyelik duraklatıldı",
    eyebrow: "Ödemeler",
    body: "Akademi bir üyeliği duraklattı. Fatura tarihleriniz aynı gün sayısı kadar ileri kayar.",
    detailLabel: "Duraklatıldı",
    cta: "Üyeliği görün",
  },
  organization_added: {
    subject: "Bir kuruluşa eklendiniz",
    eyebrow: "Erişim",
    body: "Artık kuruluşun akademilerini konsolda görebilirsiniz.",
    detailLabel: "Rol",
    cta: "Konsolu açın",
  },
  organization_removed: {
    subject: "Bir kuruluştan çıkarıldınız",
    eyebrow: "Erişim",
    body: "Artık o kuruluşun akademilerini görmüyorsunuz.",
  },
  lead_received: {
    subject: "Mesajınızı aldık",
    eyebrow: "İletişim",
    body: "Bize ulaştığınız için teşekkürler. Yakında e-postayla yanıt vereceğiz.",
  },
};

const copy = bilingual({
  en,
  ar,
  hi,
  ur,
  bn,
  ml,
  fil,
  fa,
  ru,
  "zh-Hans": zhHans,
  fr,
  es,
  "pt-BR": ptBR,
  de,
  tr,
});
const greeting = bilingual({
  en: (n?: string | null) => (n ? `Hi ${n},` : "Hi,"),
  ar: (n?: string | null) => (n ? `مرحباً ${n}،` : "مرحباً،"),
  ru: (n?: string | null) => (n ? `Привет, ${n}!` : "Привет!"),
  hi: (n?: string | null) => (n ? `नमस्ते ${n},` : "नमस्ते,"),
  ur: (n?: string | null) => (n ? `السلام علیکم ${n}،` : "السلام علیکم،"),
  bn: (n?: string | null) => (n ? `নমস্কার ${n},` : "নমস্কার,"),
  ml: (n?: string | null) => (n ? `നമസ്കാരം ${n},` : "നമസ്കാരം,"),
  fil: (n?: string | null) => (n ? `Kumusta, ${n}!` : "Kumusta!"),
  fa: (n?: string | null) => (n ? `سلام ${n}،` : "سلام،"),
  "zh-Hans": (n?: string | null) => (n ? `${n}，你好：` : "你好："),
  fr: (n?: string | null) => (n ? `Bonjour ${n},` : "Bonjour,"),
  es: (n?: string | null) => (n ? `Hola, ${n}:` : "Hola:"),
  "pt-BR": (n?: string | null) => (n ? `Olá, ${n},` : "Olá,"),
  de: (n?: string | null) => (n ? `Hallo ${n},` : "Hallo,"),
  tr: (n?: string | null) => (n ? `Merhaba ${n},` : "Merhaba,"),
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
