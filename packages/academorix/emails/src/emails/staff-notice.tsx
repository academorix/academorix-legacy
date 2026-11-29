import { Layout, type Academy } from "../components/layout";
import { Cta, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../core/i18n";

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
  hi: {
    subject: {
      registration_submitted: "एक नया पंजीकरण समीक्षा की प्रतीक्षा में है",
      incident_reported_staff: "एक सत्र के लिए घटना दर्ज की गई",
      approval_requested: "एक अनुरोध आपके निर्णय की प्रतीक्षा में है",
      expense_submitted: "एक व्यय दावा समीक्षा की प्रतीक्षा में है",
      emergency_alert: "एक आपातकालीन अलर्ट पर आपका ध्यान चाहिए",
      concern_raised: "एक बाल सुरक्षा चिंता दर्ज की गई",
      pickup_blocked: "एक पिकअप रोका गया",
      late_pickup: "सत्र के बाद पिकअप में देर हो रही है",
      welfare_check: "एक कुशलता जाँच पर आपका ध्यान चाहिए",
      concern_update: "एक बाल सुरक्षा मामला अपडेट हुआ",
    },
    preview: {
      registration_submitted: "समीक्षा के लिए पंजीकरण खोलें।",
      incident_reported_staff: "विवरण केवल कंसोल में हैं।",
      approval_requested: "निर्णय के लिए स्वीकृतियाँ खोलें।",
      expense_submitted: "समीक्षा के लिए व्यय खोलें।",
      emergency_alert: "पढ़ने और पुष्टि करने के लिए ऐप खोलें।",
      concern_raised: "विवरण केवल ऐप में हैं।",
      pickup_blocked: "विवरण केवल ऐप में हैं।",
      late_pickup: "पिकअप सूची देखने के लिए ऐप खोलें।",
      welfare_check: "विवरण केवल ऐप में हैं।",
      concern_update: "विवरण केवल ऐप में हैं।",
    },
    eyebrow: {
      registration_submitted: "पंजीकरण",
      incident_reported_staff: "बाल सुरक्षा",
      approval_requested: "स्वीकृतियाँ",
      expense_submitted: "व्यय",
      emergency_alert: "बाल सुरक्षा",
      concern_raised: "बाल सुरक्षा",
      pickup_blocked: "बाल सुरक्षा",
      late_pickup: "बाल सुरक्षा",
      welfare_check: "बाल सुरक्षा",
      concern_update: "बाल सुरक्षा",
    },
    body: (p: StaffNoticeEmailProps) =>
      p.kind === "registration_submitted"
        ? `नमस्ते ${p.recipientFirstName}, ${p.academy.name} में एक नया पंजीकरण अनुरोध समीक्षा की प्रतीक्षा में है।`
        : p.kind === "incident_reported_staff"
          ? `नमस्ते ${p.recipientFirstName}, ${p.academy.name} में एक सत्र के लिए घटना दर्ज की गई है। गोपनीयता के लिए विवरण केवल कंसोल में हैं — कृपया वहीं रिपोर्ट खोलें।`
          : p.kind === "approval_requested"
            ? `नमस्ते ${p.recipientFirstName}, ${p.academy.name} में एक अनुरोध आपके निर्णय की प्रतीक्षा में है।`
            : `नमस्ते ${p.recipientFirstName}, ${p.academy.name} में एक व्यय दावा समीक्षा की प्रतीक्षा में है।`,
    cta: {
      registration_submitted: "पंजीकरण देखें",
      incident_reported_staff: "रिपोर्ट खोलें",
      approval_requested: "स्वीकृतियाँ खोलें",
      expense_submitted: "व्यय देखें",
      emergency_alert: "अलर्ट खोलें",
      concern_raised: "मामला खोलें",
      pickup_blocked: "ऐप खोलें",
      late_pickup: "पिकअप सूची खोलें",
      welfare_check: "ऐप खोलें",
      concern_update: "मामला खोलें",
    },
    mandatory: "घटना सूचनाएँ बाल सुरक्षा नियमों का पालन करती हैं और इन्हें बंद नहीं किया जा सकता।",
    safeguarding: {
      emergency_alert: (p: StaffNoticeEmailProps) =>
        `नमस्ते ${p.recipientFirstName}, ${p.academy.name} ने एक आपातकालीन अलर्ट भेजा है। कृपया अभी ऐप खोलकर उसे पढ़ें और पुष्टि करें कि आपने देख लिया है।`,
      concern_raised: (p: StaffNoticeEmailProps) =>
        `नमस्ते ${p.recipientFirstName}, ${p.academy.name} में एक बाल सुरक्षा चिंता दर्ज की गई है। गोपनीयता के लिए विवरण केवल ऐप में हैं — कृपया वहीं मामला खोलें।`,
      pickup_blocked: (p: StaffNoticeEmailProps) =>
        `नमस्ते ${p.recipientFirstName}, ${p.academy.name} में एक पिकअप रोका गया क्योंकि वह व्यक्ति पिकअप सूची में नहीं था। गोपनीयता के लिए विवरण केवल ऐप में हैं — कृपया इसे अभी खोलें।`,
      late_pickup: (p: StaffNoticeEmailProps) =>
        `नमस्ते ${p.recipientFirstName}, ${p.academy.name} में सत्र समाप्त होने के कुछ समय बाद भी पिकअप जारी है। कृपया पिकअप सूची देखने के लिए ऐप खोलें।`,
      welfare_check: (p: StaffNoticeEmailProps) =>
        `नमस्ते ${p.recipientFirstName}, ${p.academy.name} में एक कुशलता जाँच पर आपका ध्यान चाहिए। गोपनीयता के लिए विवरण केवल ऐप में हैं।`,
      concern_update: (p: StaffNoticeEmailProps) =>
        `नमस्ते ${p.recipientFirstName}, ${p.academy.name} के एक बाल सुरक्षा मामले में अपडेट है। गोपनीयता के लिए विवरण केवल ऐप में हैं — कृपया वहीं मामला खोलें।`,
    },
    mandatorySafeguarding: "बाल सुरक्षा सूचनाएँ हमेशा भेजी जाती हैं और इन्हें बंद नहीं किया जा सकता।",
  },
  ur: {
    subject: {
      registration_submitted: "ایک نئی رجسٹریشن جائزے کی منتظر ہے",
      incident_reported_staff: "ایک سیشن کے لیے واقعہ درج کیا گیا",
      approval_requested: "ایک درخواست آپ کے فیصلے کی منتظر ہے",
      expense_submitted: "اخراجات کا ایک دعویٰ جائزے کا منتظر ہے",
      emergency_alert: "ایک ہنگامی الرٹ پر آپ کی توجہ درکار ہے",
      concern_raised: "تحفظ اطفال سے متعلق ایک تشویش درج کی گئی",
      pickup_blocked: "ایک پک اپ روک دیا گیا",
      late_pickup: "سیشن کے بعد پک اپ میں تاخیر ہو رہی ہے",
      welfare_check: "خیریت کی ایک جانچ پر آپ کی توجہ درکار ہے",
      concern_update: "تحفظ اطفال کا ایک کیس اپ ڈیٹ ہوا",
    },
    preview: {
      registration_submitted: "جائزے کے لیے رجسٹریشنز کھولیں۔",
      incident_reported_staff: "تفصیلات صرف کنسول میں ہیں۔",
      approval_requested: "فیصلے کے لیے منظوریاں کھولیں۔",
      expense_submitted: "جائزے کے لیے اخراجات کھولیں۔",
      emergency_alert: "پڑھنے اور تصدیق کے لیے ایپ کھولیں۔",
      concern_raised: "تفصیلات صرف ایپ میں ہیں۔",
      pickup_blocked: "تفصیلات صرف ایپ میں ہیں۔",
      late_pickup: "پک اپ فہرست دیکھنے کے لیے ایپ کھولیں۔",
      welfare_check: "تفصیلات صرف ایپ میں ہیں۔",
      concern_update: "تفصیلات صرف ایپ میں ہیں۔",
    },
    eyebrow: {
      registration_submitted: "رجسٹریشنز",
      incident_reported_staff: "تحفظ اطفال",
      approval_requested: "منظوریاں",
      expense_submitted: "اخراجات",
      emergency_alert: "تحفظ اطفال",
      concern_raised: "تحفظ اطفال",
      pickup_blocked: "تحفظ اطفال",
      late_pickup: "تحفظ اطفال",
      welfare_check: "تحفظ اطفال",
      concern_update: "تحفظ اطفال",
    },
    body: (p: StaffNoticeEmailProps) =>
      p.kind === "registration_submitted"
        ? `السلام علیکم ${p.recipientFirstName}، ${p.academy.name} میں رجسٹریشن کی ایک نئی درخواست جائزے کی منتظر ہے۔`
        : p.kind === "incident_reported_staff"
          ? `السلام علیکم ${p.recipientFirstName}، ${p.academy.name} میں ایک سیشن کے لیے واقعہ درج کیا گیا ہے۔ رازداری کے لیے تفصیلات صرف کنسول میں ہیں — براہ کرم وہیں رپورٹ کھولیں۔`
          : p.kind === "approval_requested"
            ? `السلام علیکم ${p.recipientFirstName}، ${p.academy.name} میں ایک درخواست آپ کے فیصلے کی منتظر ہے۔`
            : `السلام علیکم ${p.recipientFirstName}، ${p.academy.name} میں اخراجات کا ایک دعویٰ جائزے کا منتظر ہے۔`,
    cta: {
      registration_submitted: "رجسٹریشنز دیکھیں",
      incident_reported_staff: "رپورٹ کھولیں",
      approval_requested: "منظوریاں کھولیں",
      expense_submitted: "اخراجات دیکھیں",
      emergency_alert: "الرٹ کھولیں",
      concern_raised: "کیس کھولیں",
      pickup_blocked: "ایپ کھولیں",
      late_pickup: "پک اپ فہرست کھولیں",
      welfare_check: "ایپ کھولیں",
      concern_update: "کیس کھولیں",
    },
    mandatory: "واقعے کی اطلاعات تحفظ اطفال کے قواعد کے تحت ہیں اور انہیں بند نہیں کیا جا سکتا۔",
    safeguarding: {
      emergency_alert: (p: StaffNoticeEmailProps) =>
        `السلام علیکم ${p.recipientFirstName}، ${p.academy.name} نے ہنگامی الرٹ بھیجا ہے۔ براہ کرم ابھی ایپ کھول کر اسے پڑھیں اور تصدیق کریں کہ آپ نے دیکھ لیا ہے۔`,
      concern_raised: (p: StaffNoticeEmailProps) =>
        `السلام علیکم ${p.recipientFirstName}، ${p.academy.name} میں تحفظ اطفال سے متعلق ایک تشویش درج کی گئی ہے۔ رازداری کے لیے تفصیلات صرف ایپ میں ہیں — براہ کرم وہیں کیس کھولیں۔`,
      pickup_blocked: (p: StaffNoticeEmailProps) =>
        `السلام علیکم ${p.recipientFirstName}، ${p.academy.name} میں ایک پک اپ روک دیا گیا کیونکہ وہ شخص پک اپ فہرست میں نہیں تھا۔ رازداری کے لیے تفصیلات صرف ایپ میں ہیں — براہ کرم ابھی کھولیں۔`,
      late_pickup: (p: StaffNoticeEmailProps) =>
        `السلام علیکم ${p.recipientFirstName}، ${p.academy.name} میں سیشن ختم ہونے کے کچھ دیر بعد بھی پک اپ جاری ہے۔ براہ کرم پک اپ فہرست دیکھنے کے لیے ایپ کھولیں۔`,
      welfare_check: (p: StaffNoticeEmailProps) =>
        `السلام علیکم ${p.recipientFirstName}، ${p.academy.name} میں خیریت کی ایک جانچ پر آپ کی توجہ درکار ہے۔ رازداری کے لیے تفصیلات صرف ایپ میں ہیں۔`,
      concern_update: (p: StaffNoticeEmailProps) =>
        `السلام علیکم ${p.recipientFirstName}، ${p.academy.name} میں تحفظ اطفال کے ایک کیس میں اپ ڈیٹ ہے۔ رازداری کے لیے تفصیلات صرف ایپ میں ہیں — براہ کرم وہیں کیس کھولیں۔`,
    },
    mandatorySafeguarding:
      "تحفظ اطفال کی اطلاعات ہمیشہ بھیجی جاتی ہیں اور انہیں بند نہیں کیا جا سکتا۔",
  },
  bn: {
    subject: {
      registration_submitted: "একটি নতুন নিবন্ধন পর্যালোচনার অপেক্ষায়",
      incident_reported_staff: "একটি সেশনের জন্য একটি ঘটনা জানানো হয়েছে",
      approval_requested: "একটি অনুরোধ আপনার সিদ্ধান্তের অপেক্ষায়",
      expense_submitted: "একটি খরচের দাবি পর্যালোচনার অপেক্ষায়",
      emergency_alert: "একটি জরুরি সতর্কতায় আপনার মনোযোগ দরকার",
      concern_raised: "একটি শিশু সুরক্ষা উদ্বেগ জানানো হয়েছে",
      pickup_blocked: "একটি পিকআপ আটকানো হয়েছে",
      late_pickup: "সেশনের পরে পিকআপে দেরি হচ্ছে",
      welfare_check: "একটি কল্যাণ যাচাইয়ে আপনার মনোযোগ দরকার",
      concern_update: "একটি শিশু সুরক্ষা কেস আপডেট হয়েছে",
    },
    preview: {
      registration_submitted: "পর্যালোচনার জন্য নিবন্ধনগুলো খুলুন।",
      incident_reported_staff: "বিস্তারিত শুধু কনসোলে আছে।",
      approval_requested: "সিদ্ধান্তের জন্য অনুমোদনগুলো খুলুন।",
      expense_submitted: "পর্যালোচনার জন্য খরচগুলো খুলুন।",
      emergency_alert: "পড়তে ও নিশ্চিত করতে অ্যাপটি খুলুন।",
      concern_raised: "বিস্তারিত শুধু অ্যাপে আছে।",
      pickup_blocked: "বিস্তারিত শুধু অ্যাপে আছে।",
      late_pickup: "পিকআপ তালিকা দেখতে অ্যাপটি খুলুন।",
      welfare_check: "বিস্তারিত শুধু অ্যাপে আছে।",
      concern_update: "বিস্তারিত শুধু অ্যাপে আছে।",
    },
    eyebrow: {
      registration_submitted: "নিবন্ধন",
      incident_reported_staff: "শিশু সুরক্ষা",
      approval_requested: "অনুমোদন",
      expense_submitted: "খরচ",
      emergency_alert: "শিশু সুরক্ষা",
      concern_raised: "শিশু সুরক্ষা",
      pickup_blocked: "শিশু সুরক্ষা",
      late_pickup: "শিশু সুরক্ষা",
      welfare_check: "শিশু সুরক্ষা",
      concern_update: "শিশু সুরক্ষা",
    },
    body: (p: StaffNoticeEmailProps) =>
      p.kind === "registration_submitted"
        ? `নমস্কার ${p.recipientFirstName}, ${p.academy.name}-এ একটি নতুন নিবন্ধনের অনুরোধ পর্যালোচনার অপেক্ষায় আছে।`
        : p.kind === "incident_reported_staff"
          ? `নমস্কার ${p.recipientFirstName}, ${p.academy.name}-এ একটি সেশনের জন্য একটি ঘটনা জানানো হয়েছে। গোপনীয়তার জন্য বিস্তারিত শুধু কনসোলে আছে — অনুগ্রহ করে সেখানে রিপোর্টটি খুলুন।`
          : p.kind === "approval_requested"
            ? `নমস্কার ${p.recipientFirstName}, ${p.academy.name}-এ একটি অনুরোধ আপনার সিদ্ধান্তের অপেক্ষায় আছে।`
            : `নমস্কার ${p.recipientFirstName}, ${p.academy.name}-এ একটি খরচের দাবি পর্যালোচনার অপেক্ষায় আছে।`,
    cta: {
      registration_submitted: "নিবন্ধন দেখুন",
      incident_reported_staff: "রিপোর্ট খুলুন",
      approval_requested: "অনুমোদন খুলুন",
      expense_submitted: "খরচ দেখুন",
      emergency_alert: "সতর্কতা খুলুন",
      concern_raised: "কেস খুলুন",
      pickup_blocked: "অ্যাপ খুলুন",
      late_pickup: "পিকআপ তালিকা খুলুন",
      welfare_check: "অ্যাপ খুলুন",
      concern_update: "কেস খুলুন",
    },
    mandatory: "ঘটনার নোটিশ শিশু সুরক্ষা নিয়ম মেনে চলে এবং বন্ধ করা যায় না।",
    safeguarding: {
      emergency_alert: (p: StaffNoticeEmailProps) =>
        `নমস্কার ${p.recipientFirstName}, ${p.academy.name} একটি জরুরি সতর্কতা পাঠিয়েছে। অনুগ্রহ করে এখনই অ্যাপ খুলে এটি পড়ুন এবং দেখেছেন তা নিশ্চিত করুন।`,
      concern_raised: (p: StaffNoticeEmailProps) =>
        `নমস্কার ${p.recipientFirstName}, ${p.academy.name}-এ একটি শিশু সুরক্ষা উদ্বেগ জানানো হয়েছে। গোপনীয়তার জন্য বিস্তারিত শুধু অ্যাপে আছে — অনুগ্রহ করে সেখানে কেসটি খুলুন।`,
      pickup_blocked: (p: StaffNoticeEmailProps) =>
        `নমস্কার ${p.recipientFirstName}, ${p.academy.name}-এ একটি পিকআপ আটকানো হয়েছে কারণ ব্যক্তিটি পিকআপ তালিকায় ছিলেন না। গোপনীয়তার জন্য বিস্তারিত শুধু অ্যাপে আছে — অনুগ্রহ করে এখনই খুলুন।`,
      late_pickup: (p: StaffNoticeEmailProps) =>
        `নমস্কার ${p.recipientFirstName}, ${p.academy.name}-এ সেশন শেষ হওয়ার কিছুক্ষণ পরেও পিকআপ চলছে। অনুগ্রহ করে পিকআপ তালিকা দেখতে অ্যাপটি খুলুন।`,
      welfare_check: (p: StaffNoticeEmailProps) =>
        `নমস্কার ${p.recipientFirstName}, ${p.academy.name}-এ একটি কল্যাণ যাচাইয়ে আপনার মনোযোগ দরকার। গোপনীয়তার জন্য বিস্তারিত শুধু অ্যাপে আছে।`,
      concern_update: (p: StaffNoticeEmailProps) =>
        `নমস্কার ${p.recipientFirstName}, ${p.academy.name}-এর একটি শিশু সুরক্ষা কেসে আপডেট আছে। গোপনীয়তার জন্য বিস্তারিত শুধু অ্যাপে আছে — অনুগ্রহ করে সেখানে কেসটি খুলুন।`,
    },
    mandatorySafeguarding: "শিশু সুরক্ষা নোটিশ সবসময় পাঠানো হয় এবং বন্ধ করা যায় না।",
  },
  ml: {
    subject: {
      registration_submitted: "ഒരു പുതിയ രജിസ്ട്രേഷൻ പരിശോധനയ്ക്കായി കാത്തിരിക്കുന്നു",
      incident_reported_staff: "ഒരു സെഷനിൽ ഒരു സംഭവം റിപ്പോർട്ട് ചെയ്തു",
      approval_requested: "ഒരു അഭ്യർത്ഥന നിങ്ങളുടെ തീരുമാനത്തിനായി കാത്തിരിക്കുന്നു",
      expense_submitted: "ഒരു ചെലവ് ക്ലെയിം പരിശോധനയ്ക്കായി കാത്തിരിക്കുന്നു",
      emergency_alert: "ഒരു അടിയന്തര അലേർട്ടിന് നിങ്ങളുടെ ശ്രദ്ധ ആവശ്യമാണ്",
      concern_raised: "കുട്ടികളുടെ സുരക്ഷയെക്കുറിച്ച് ഒരു ആശങ്ക ഉന്നയിച്ചു",
      pickup_blocked: "ഒരു പിക്കപ്പ് തടഞ്ഞു",
      late_pickup: "സെഷനു ശേഷം പിക്കപ്പ് വൈകുന്നു",
      welfare_check: "ഒരു ക്ഷേമ പരിശോധനയ്ക്ക് നിങ്ങളുടെ ശ്രദ്ധ ആവശ്യമാണ്",
      concern_update: "കുട്ടികളുടെ സുരക്ഷാ കേസ് അപ്ഡേറ്റ് ചെയ്തു",
    },
    preview: {
      registration_submitted: "പരിശോധിക്കാൻ രജിസ്ട്രേഷനുകൾ തുറക്കുക.",
      incident_reported_staff: "വിശദാംശങ്ങൾ കൺസോളിൽ മാത്രമാണ്.",
      approval_requested: "തീരുമാനിക്കാൻ അംഗീകാരങ്ങൾ തുറക്കുക.",
      expense_submitted: "പരിശോധിക്കാൻ ചെലവുകൾ തുറക്കുക.",
      emergency_alert: "വായിച്ച് സ്ഥിരീകരിക്കാൻ ആപ്പ് തുറക്കുക.",
      concern_raised: "വിശദാംശങ്ങൾ ആപ്പിൽ മാത്രമാണ്.",
      pickup_blocked: "വിശദാംശങ്ങൾ ആപ്പിൽ മാത്രമാണ്.",
      late_pickup: "പിക്കപ്പ് പട്ടിക പരിശോധിക്കാൻ ആപ്പ് തുറക്കുക.",
      welfare_check: "വിശദാംശങ്ങൾ ആപ്പിൽ മാത്രമാണ്.",
      concern_update: "വിശദാംശങ്ങൾ ആപ്പിൽ മാത്രമാണ്.",
    },
    eyebrow: {
      registration_submitted: "രജിസ്ട്രേഷനുകൾ",
      incident_reported_staff: "കുട്ടികളുടെ സുരക്ഷ",
      approval_requested: "അംഗീകാരങ്ങൾ",
      expense_submitted: "ചെലവുകൾ",
      emergency_alert: "കുട്ടികളുടെ സുരക്ഷ",
      concern_raised: "കുട്ടികളുടെ സുരക്ഷ",
      pickup_blocked: "കുട്ടികളുടെ സുരക്ഷ",
      late_pickup: "കുട്ടികളുടെ സുരക്ഷ",
      welfare_check: "കുട്ടികളുടെ സുരക്ഷ",
      concern_update: "കുട്ടികളുടെ സുരക്ഷ",
    },
    body: (p: StaffNoticeEmailProps) =>
      p.kind === "registration_submitted"
        ? `നമസ്കാരം ${p.recipientFirstName}, ${p.academy.name}-ൽ ഒരു പുതിയ രജിസ്ട്രേഷൻ അഭ്യർത്ഥന പരിശോധനയ്ക്കായി കാത്തിരിക്കുന്നു.`
        : p.kind === "incident_reported_staff"
          ? `നമസ്കാരം ${p.recipientFirstName}, ${p.academy.name}-ലെ ഒരു സെഷനിൽ ഒരു സംഭവം റിപ്പോർട്ട് ചെയ്തു. സ്വകാര്യതയ്ക്കായി വിശദാംശങ്ങൾ കൺസോളിൽ മാത്രമാണ് — ദയവായി അവിടെ റിപ്പോർട്ട് തുറക്കുക.`
          : p.kind === "approval_requested"
            ? `നമസ്കാരം ${p.recipientFirstName}, ${p.academy.name}-ൽ ഒരു അഭ്യർത്ഥന നിങ്ങളുടെ തീരുമാനത്തിനായി കാത്തിരിക്കുന്നു.`
            : `നമസ്കാരം ${p.recipientFirstName}, ${p.academy.name}-ൽ ഒരു ചെലവ് ക്ലെയിം പരിശോധനയ്ക്കായി കാത്തിരിക്കുന്നു.`,
    cta: {
      registration_submitted: "രജിസ്ട്രേഷനുകൾ പരിശോധിക്കുക",
      incident_reported_staff: "റിപ്പോർട്ട് തുറക്കുക",
      approval_requested: "അംഗീകാരങ്ങൾ തുറക്കുക",
      expense_submitted: "ചെലവുകൾ പരിശോധിക്കുക",
      emergency_alert: "അലേർട്ട് തുറക്കുക",
      concern_raised: "കേസ് തുറക്കുക",
      pickup_blocked: "ആപ്പ് തുറക്കുക",
      late_pickup: "പിക്കപ്പ് പട്ടിക തുറക്കുക",
      welfare_check: "ആപ്പ് തുറക്കുക",
      concern_update: "കേസ് തുറക്കുക",
    },
    mandatory: "സംഭവ അറിയിപ്പുകൾ കുട്ടികളുടെ സുരക്ഷാ നിയമങ്ങൾ പാലിക്കുന്നു, അവ ഓഫാക്കാനാവില്ല.",
    safeguarding: {
      emergency_alert: (p: StaffNoticeEmailProps) =>
        `നമസ്കാരം ${p.recipientFirstName}, ${p.academy.name} ഒരു അടിയന്തര അലേർട്ട് അയച്ചു. ദയവായി ഇപ്പോൾ ആപ്പ് തുറന്ന് അത് വായിച്ച് കണ്ടതായി സ്ഥിരീകരിക്കുക.`,
      concern_raised: (p: StaffNoticeEmailProps) =>
        `നമസ്കാരം ${p.recipientFirstName}, ${p.academy.name}-ൽ കുട്ടികളുടെ സുരക്ഷയെക്കുറിച്ച് ഒരു ആശങ്ക ഉന്നയിച്ചു. സ്വകാര്യതയ്ക്കായി വിശദാംശങ്ങൾ ആപ്പിൽ മാത്രമാണ് — ദയവായി അവിടെ കേസ് തുറക്കുക.`,
      pickup_blocked: (p: StaffNoticeEmailProps) =>
        `നമസ്കാരം ${p.recipientFirstName}, ആ വ്യക്തി പിക്കപ്പ് പട്ടികയിൽ ഇല്ലാത്തതിനാൽ ${p.academy.name}-ൽ ഒരു പിക്കപ്പ് തടഞ്ഞു. സ്വകാര്യതയ്ക്കായി വിശദാംശങ്ങൾ ആപ്പിൽ മാത്രമാണ് — ദയവായി ഇപ്പോൾ തുറക്കുക.`,
      late_pickup: (p: StaffNoticeEmailProps) =>
        `നമസ്കാരം ${p.recipientFirstName}, ${p.academy.name}-ൽ ഒരു സെഷൻ കഴിഞ്ഞ് കുറച്ചു സമയമായിട്ടും പിക്കപ്പ് തുടരുന്നു. പിക്കപ്പ് പട്ടിക പരിശോധിക്കാൻ ദയവായി ആപ്പ് തുറക്കുക.`,
      welfare_check: (p: StaffNoticeEmailProps) =>
        `നമസ്കാരം ${p.recipientFirstName}, ${p.academy.name}-ലെ ഒരു ക്ഷേമ പരിശോധനയ്ക്ക് നിങ്ങളുടെ ശ്രദ്ധ ആവശ്യമാണ്. സ്വകാര്യതയ്ക്കായി വിശദാംശങ്ങൾ ആപ്പിൽ മാത്രമാണ്.`,
      concern_update: (p: StaffNoticeEmailProps) =>
        `നമസ്കാരം ${p.recipientFirstName}, ${p.academy.name}-ലെ കുട്ടികളുടെ സുരക്ഷാ കേസിൽ ഒരു അപ്ഡേറ്റ് ഉണ്ട്. സ്വകാര്യതയ്ക്കായി വിശദാംശങ്ങൾ ആപ്പിൽ മാത്രമാണ് — ദയവായി അവിടെ കേസ് തുറക്കുക.`,
    },
    mandatorySafeguarding: "കുട്ടികളുടെ സുരക്ഷാ അറിയിപ്പുകൾ എപ്പോഴും അയയ്ക്കും, അവ ഓഫാക്കാനാവില്ല.",
  },
  fil: {
    subject: {
      registration_submitted: "May bagong registration na naghihintay ng review",
      incident_reported_staff: "May iniulat na insidente sa isang session",
      approval_requested: "May kahilingang naghihintay ng iyong desisyon",
      expense_submitted: "May expense claim na naghihintay ng review",
      emergency_alert: "May emergency alert na nangangailangan ng iyong pansin",
      concern_raised: "May iniulat na alalahanin sa pangangalaga ng bata",
      pickup_blocked: "May pinigilang pickup",
      late_pickup: "Naaantala ang pickup pagkatapos ng isang session",
      welfare_check: "May welfare check na nangangailangan ng iyong pansin",
      concern_update: "May update sa isang kaso sa pangangalaga ng bata",
    },
    preview: {
      registration_submitted: "Buksan ang mga registration para i-review ito.",
      incident_reported_staff: "Nasa console lang ang mga detalye.",
      approval_requested: "Buksan ang mga approval para magdesisyon.",
      expense_submitted: "Buksan ang mga expense para i-review ito.",
      emergency_alert: "Buksan ang app para basahin at kumpirmahin ito.",
      concern_raised: "Nasa app lang ang mga detalye.",
      pickup_blocked: "Nasa app lang ang mga detalye.",
      late_pickup: "Buksan ang app para tingnan ang pickup list.",
      welfare_check: "Nasa app lang ang mga detalye.",
      concern_update: "Nasa app lang ang mga detalye.",
    },
    eyebrow: {
      registration_submitted: "Mga registration",
      incident_reported_staff: "Pangangalaga sa bata",
      approval_requested: "Mga approval",
      expense_submitted: "Mga expense",
      emergency_alert: "Pangangalaga sa bata",
      concern_raised: "Pangangalaga sa bata",
      pickup_blocked: "Pangangalaga sa bata",
      late_pickup: "Pangangalaga sa bata",
      welfare_check: "Pangangalaga sa bata",
      concern_update: "Pangangalaga sa bata",
    },
    body: (p: StaffNoticeEmailProps) =>
      p.kind === "registration_submitted"
        ? `Kumusta, ${p.recipientFirstName}! May bagong registration request na naghihintay ng review sa ${p.academy.name}.`
        : p.kind === "incident_reported_staff"
          ? `Kumusta, ${p.recipientFirstName}! May iniulat na insidente sa isang session sa ${p.academy.name}. Para sa privacy, nasa console lang ang mga detalye — pakibuksan doon ang report.`
          : p.kind === "approval_requested"
            ? `Kumusta, ${p.recipientFirstName}! May kahilingang naghihintay ng iyong desisyon sa ${p.academy.name}.`
            : `Kumusta, ${p.recipientFirstName}! May expense claim na naghihintay ng review sa ${p.academy.name}.`,
    cta: {
      registration_submitted: "I-review ang mga registration",
      incident_reported_staff: "Buksan ang report",
      approval_requested: "Buksan ang mga approval",
      expense_submitted: "I-review ang mga expense",
      emergency_alert: "Buksan ang alert",
      concern_raised: "Buksan ang kaso",
      pickup_blocked: "Buksan ang app",
      late_pickup: "Buksan ang pickup list",
      welfare_check: "Buksan ang app",
      concern_update: "Buksan ang kaso",
    },
    mandatory:
      "Sumusunod sa mga patakaran sa pangangalaga ng bata ang mga abiso ng insidente at hindi ito maaaring i-off.",
    safeguarding: {
      emergency_alert: (p: StaffNoticeEmailProps) =>
        `Kumusta, ${p.recipientFirstName}! Nagpadala ang ${p.academy.name} ng emergency alert. Pakibuksan ngayon ang app para basahin ito at kumpirmahing nakita mo.`,
      concern_raised: (p: StaffNoticeEmailProps) =>
        `Kumusta, ${p.recipientFirstName}! May iniulat na alalahanin sa pangangalaga ng bata sa ${p.academy.name}. Para sa privacy, nasa app lang ang mga detalye — pakibuksan doon ang kaso.`,
      pickup_blocked: (p: StaffNoticeEmailProps) =>
        `Kumusta, ${p.recipientFirstName}! Pinigilan ang isang pickup sa ${p.academy.name} dahil wala sa pickup list ang tao. Para sa privacy, nasa app lang ang mga detalye — pakibuksan ito ngayon.`,
      late_pickup: (p: StaffNoticeEmailProps) =>
        `Kumusta, ${p.recipientFirstName}! Tuloy pa rin ang pickup ilang sandali matapos ang isang session sa ${p.academy.name}. Pakibuksan ang app para tingnan ang pickup list.`,
      welfare_check: (p: StaffNoticeEmailProps) =>
        `Kumusta, ${p.recipientFirstName}! May welfare check sa ${p.academy.name} na nangangailangan ng iyong pansin. Para sa privacy, nasa app lang ang mga detalye.`,
      concern_update: (p: StaffNoticeEmailProps) =>
        `Kumusta, ${p.recipientFirstName}! May update sa isang kaso sa pangangalaga ng bata sa ${p.academy.name}. Para sa privacy, nasa app lang ang mga detalye — pakibuksan doon ang kaso.`,
    },
    mandatorySafeguarding:
      "Laging ipinapadala ang mga abiso sa pangangalaga ng bata at hindi ito maaaring i-off.",
  },
  fa: {
    subject: {
      registration_submitted: "یک ثبت‌نام تازه منتظر بررسی است",
      incident_reported_staff: "برای یک جلسه حادثه‌ای گزارش شد",
      approval_requested: "یک درخواست منتظر تصمیم شماست",
      expense_submitted: "یک درخواست هزینه منتظر بررسی است",
      emergency_alert: "یک هشدار اضطراری به توجه شما نیاز دارد",
      concern_raised: "یک نگرانی حفاظت از کودک ثبت شد",
      pickup_blocked: "یک تحویل کودک متوقف شد",
      late_pickup: "تحویل کودکان پس از جلسه طول کشیده است",
      welfare_check: "یک بررسی رفاه کودک به توجه شما نیاز دارد",
      concern_update: "یک پرونده حفاظت از کودک به‌روز شد",
    },
    preview: {
      registration_submitted: "برای بررسی، بخش ثبت‌نام‌ها را باز کنید.",
      incident_reported_staff: "جزئیات فقط در کنسول است.",
      approval_requested: "برای تصمیم‌گیری، بخش تأییدها را باز کنید.",
      expense_submitted: "برای بررسی، بخش هزینه‌ها را باز کنید.",
      emergency_alert: "برای خواندن و تأیید، اپ را باز کنید.",
      concern_raised: "جزئیات فقط در اپ است.",
      pickup_blocked: "جزئیات فقط در اپ است.",
      late_pickup: "برای بررسی فهرست تحویل، اپ را باز کنید.",
      welfare_check: "جزئیات فقط در اپ است.",
      concern_update: "جزئیات فقط در اپ است.",
    },
    eyebrow: {
      registration_submitted: "ثبت‌نام‌ها",
      incident_reported_staff: "حفاظت از کودکان",
      approval_requested: "تأییدها",
      expense_submitted: "هزینه‌ها",
      emergency_alert: "حفاظت از کودکان",
      concern_raised: "حفاظت از کودکان",
      pickup_blocked: "حفاظت از کودکان",
      late_pickup: "حفاظت از کودکان",
      welfare_check: "حفاظت از کودکان",
      concern_update: "حفاظت از کودکان",
    },
    body: (p: StaffNoticeEmailProps) =>
      p.kind === "registration_submitted"
        ? `سلام ${p.recipientFirstName}، یک درخواست ثبت‌نام تازه در ${p.academy.name} منتظر بررسی است.`
        : p.kind === "incident_reported_staff"
          ? `سلام ${p.recipientFirstName}، برای یک جلسه در ${p.academy.name} حادثه‌ای گزارش شده است. برای حفظ حریم خصوصی، جزئیات فقط در کنسول است — لطفاً گزارش را همان‌جا باز کنید.`
          : p.kind === "approval_requested"
            ? `سلام ${p.recipientFirstName}، یک درخواست در ${p.academy.name} منتظر تصمیم شماست.`
            : `سلام ${p.recipientFirstName}، یک درخواست هزینه در ${p.academy.name} منتظر بررسی است.`,
    cta: {
      registration_submitted: "بررسی ثبت‌نام‌ها",
      incident_reported_staff: "باز کردن گزارش",
      approval_requested: "باز کردن تأییدها",
      expense_submitted: "بررسی هزینه‌ها",
      emergency_alert: "باز کردن هشدار",
      concern_raised: "باز کردن پرونده",
      pickup_blocked: "باز کردن اپ",
      late_pickup: "باز کردن فهرست تحویل",
      welfare_check: "باز کردن اپ",
      concern_update: "باز کردن پرونده",
    },
    mandatory: "اعلان‌های حادثه تابع قواعد حفاظت از کودکان است و خاموش نمی‌شود.",
    safeguarding: {
      emergency_alert: (p: StaffNoticeEmailProps) =>
        `سلام ${p.recipientFirstName}، ${p.academy.name} یک هشدار اضطراری فرستاده است. لطفاً همین حالا اپ را باز کنید، آن را بخوانید و تأیید کنید که دیده‌اید.`,
      concern_raised: (p: StaffNoticeEmailProps) =>
        `سلام ${p.recipientFirstName}، در ${p.academy.name} یک نگرانی حفاظت از کودک ثبت شده است. برای حفظ حریم خصوصی، جزئیات فقط در اپ است — لطفاً پرونده را همان‌جا باز کنید.`,
      pickup_blocked: (p: StaffNoticeEmailProps) =>
        `سلام ${p.recipientFirstName}، در ${p.academy.name} یک تحویل کودک متوقف شد، چون آن فرد در فهرست تحویل نبود. برای حفظ حریم خصوصی، جزئیات فقط در اپ است — لطفاً همین حالا آن را باز کنید.`,
      late_pickup: (p: StaffNoticeEmailProps) =>
        `سلام ${p.recipientFirstName}، مدتی پس از پایان یک جلسه در ${p.academy.name}، تحویل کودکان هنوز ادامه دارد. لطفاً برای بررسی فهرست تحویل، اپ را باز کنید.`,
      welfare_check: (p: StaffNoticeEmailProps) =>
        `سلام ${p.recipientFirstName}، یک بررسی رفاه کودک در ${p.academy.name} به توجه شما نیاز دارد. برای حفظ حریم خصوصی، جزئیات فقط در اپ است.`,
      concern_update: (p: StaffNoticeEmailProps) =>
        `سلام ${p.recipientFirstName}، یک پرونده حفاظت از کودک در ${p.academy.name} به‌روز شده است. برای حفظ حریم خصوصی، جزئیات فقط در اپ است — لطفاً پرونده را همان‌جا باز کنید.`,
    },
    mandatorySafeguarding: "اعلان‌های حفاظت از کودکان همیشه ارسال می‌شود و خاموش نمی‌شود.",
  },
  "zh-Hans": {
    subject: {
      registration_submitted: "有一条新的报名待审核",
      incident_reported_staff: "某节课程报告了一起事件",
      approval_requested: "有一项请求等待你的决定",
      expense_submitted: "有一项报销申请待审核",
      emergency_alert: "有一条紧急警报需要你处理",
      concern_raised: "有人提出了儿童保护关切",
      pickup_blocked: "一次接送被拦下",
      late_pickup: "课程结束后接送仍在进行",
      welfare_check: "有一项关怀检查需要你处理",
      concern_update: "一个儿童保护案例有更新",
    },
    preview: {
      registration_submitted: "打开报名列表进行审核。",
      incident_reported_staff: "详情仅在控制台中提供。",
      approval_requested: "打开审批列表作出决定。",
      expense_submitted: "打开报销列表进行审核。",
      emergency_alert: "打开应用阅读并确认。",
      concern_raised: "详情仅在应用中提供。",
      pickup_blocked: "详情仅在应用中提供。",
      late_pickup: "打开应用查看接送名单。",
      welfare_check: "详情仅在应用中提供。",
      concern_update: "详情仅在应用中提供。",
    },
    eyebrow: {
      registration_submitted: "报名",
      incident_reported_staff: "儿童保护",
      approval_requested: "审批",
      expense_submitted: "报销",
      emergency_alert: "儿童保护",
      concern_raised: "儿童保护",
      pickup_blocked: "儿童保护",
      late_pickup: "儿童保护",
      welfare_check: "儿童保护",
      concern_update: "儿童保护",
    },
    body: (p: StaffNoticeEmailProps) =>
      p.kind === "registration_submitted"
        ? `${p.recipientFirstName}，你好：${p.academy.name} 有一条新的报名申请待审核。`
        : p.kind === "incident_reported_staff"
          ? `${p.recipientFirstName}，你好：${p.academy.name} 的某节课程报告了一起事件。出于隐私考虑，详情仅在控制台中提供——请在控制台打开报告。`
          : p.kind === "approval_requested"
            ? `${p.recipientFirstName}，你好：${p.academy.name} 有一项请求等待你的决定。`
            : `${p.recipientFirstName}，你好：${p.academy.name} 有一项报销申请待审核。`,
    cta: {
      registration_submitted: "审核报名",
      incident_reported_staff: "打开报告",
      approval_requested: "打开审批",
      expense_submitted: "审核报销",
      emergency_alert: "打开警报",
      concern_raised: "打开案例",
      pickup_blocked: "打开应用",
      late_pickup: "打开接送名单",
      welfare_check: "打开应用",
      concern_update: "打开案例",
    },
    mandatory: "事件通知遵循儿童保护规则，无法关闭。",
    safeguarding: {
      emergency_alert: (p: StaffNoticeEmailProps) =>
        `${p.recipientFirstName}，你好：${p.academy.name} 发出了一条紧急警报。请立即打开应用阅读，并确认你已看到。`,
      concern_raised: (p: StaffNoticeEmailProps) =>
        `${p.recipientFirstName}，你好：${p.academy.name} 有人提出了儿童保护关切。出于隐私考虑，详情仅在应用中提供——请在应用中打开案例。`,
      pickup_blocked: (p: StaffNoticeEmailProps) =>
        `${p.recipientFirstName}，你好：${p.academy.name} 的一次接送被拦下，因为接送人不在接送名单上。出于隐私考虑，详情仅在应用中提供——请立即打开查看。`,
      late_pickup: (p: StaffNoticeEmailProps) =>
        `${p.recipientFirstName}，你好：${p.academy.name} 的一节课程结束一段时间后，接送仍在进行。请打开应用查看接送名单。`,
      welfare_check: (p: StaffNoticeEmailProps) =>
        `${p.recipientFirstName}，你好：${p.academy.name} 有一项关怀检查需要你处理。出于隐私考虑，详情仅在应用中提供。`,
      concern_update: (p: StaffNoticeEmailProps) =>
        `${p.recipientFirstName}，你好：${p.academy.name} 的一个儿童保护案例有更新。出于隐私考虑，详情仅在应用中提供——请在应用中打开案例。`,
    },
    mandatorySafeguarding: "儿童保护通知始终会发送，无法关闭。",
  },
  fr: {
    subject: {
      registration_submitted: "Une nouvelle inscription attend d’être examinée",
      incident_reported_staff: "Un incident a été signalé pour une séance",
      approval_requested: "Une demande attend votre décision",
      expense_submitted: "Une note de frais attend d’être examinée",
      emergency_alert: "Une alerte d’urgence demande votre attention",
      concern_raised: "Une préoccupation de protection de l’enfance a été signalée",
      pickup_blocked: "Une récupération a été bloquée",
      late_pickup: "La récupération des enfants se prolonge après une séance",
      welfare_check: "Une vérification de bien-être demande votre attention",
      concern_update: "Un dossier de protection de l’enfance a été mis à jour",
    },
    preview: {
      registration_submitted: "Ouvrez les inscriptions pour l’examiner.",
      incident_reported_staff: "Les détails ne figurent que dans la console.",
      approval_requested: "Ouvrez les validations pour décider.",
      expense_submitted: "Ouvrez les notes de frais pour l’examiner.",
      emergency_alert: "Ouvrez l’app pour la lire et en accuser réception.",
      concern_raised: "Les détails ne figurent que dans l’app.",
      pickup_blocked: "Les détails ne figurent que dans l’app.",
      late_pickup: "Ouvrez l’app pour consulter la liste de récupération.",
      welfare_check: "Les détails ne figurent que dans l’app.",
      concern_update: "Les détails ne figurent que dans l’app.",
    },
    eyebrow: {
      registration_submitted: "Inscriptions",
      incident_reported_staff: "Protection de l’enfance",
      approval_requested: "Validations",
      expense_submitted: "Notes de frais",
      emergency_alert: "Protection de l’enfance",
      concern_raised: "Protection de l’enfance",
      pickup_blocked: "Protection de l’enfance",
      late_pickup: "Protection de l’enfance",
      welfare_check: "Protection de l’enfance",
      concern_update: "Protection de l’enfance",
    },
    body: (p: StaffNoticeEmailProps) =>
      p.kind === "registration_submitted"
        ? `Bonjour ${p.recipientFirstName}, une nouvelle demande d’inscription attend d’être examinée chez ${p.academy.name}.`
        : p.kind === "incident_reported_staff"
          ? `Bonjour ${p.recipientFirstName}, un incident a été signalé pour une séance chez ${p.academy.name}. Pour des raisons de confidentialité, les détails ne figurent que dans la console : ouvrez-y le rapport.`
          : p.kind === "approval_requested"
            ? `Bonjour ${p.recipientFirstName}, une demande attend votre décision chez ${p.academy.name}.`
            : `Bonjour ${p.recipientFirstName}, une note de frais attend d’être examinée chez ${p.academy.name}.`,
    cta: {
      registration_submitted: "Examiner les inscriptions",
      incident_reported_staff: "Ouvrir le rapport",
      approval_requested: "Ouvrir les validations",
      expense_submitted: "Examiner les notes de frais",
      emergency_alert: "Ouvrir l’alerte",
      concern_raised: "Ouvrir le dossier",
      pickup_blocked: "Ouvrir l’app",
      late_pickup: "Ouvrir la liste de récupération",
      welfare_check: "Ouvrir l’app",
      concern_update: "Ouvrir le dossier",
    },
    mandatory:
      "Les avis d’incident suivent les règles de protection de l’enfance et ne peuvent pas être désactivés.",
    safeguarding: {
      emergency_alert: (p: StaffNoticeEmailProps) =>
        `Bonjour ${p.recipientFirstName}, ${p.academy.name} a envoyé une alerte d’urgence. Ouvrez l’app maintenant pour la lire et confirmer que vous l’avez vue.`,
      concern_raised: (p: StaffNoticeEmailProps) =>
        `Bonjour ${p.recipientFirstName}, une préoccupation de protection de l’enfance a été signalée chez ${p.academy.name}. Pour des raisons de confidentialité, les détails ne figurent que dans l’app : ouvrez-y le dossier.`,
      pickup_blocked: (p: StaffNoticeEmailProps) =>
        `Bonjour ${p.recipientFirstName}, une récupération a été bloquée chez ${p.academy.name} car la personne ne figurait pas sur la liste de récupération. Pour des raisons de confidentialité, les détails ne figurent que dans l’app : ouvrez-la maintenant.`,
      late_pickup: (p: StaffNoticeEmailProps) =>
        `Bonjour ${p.recipientFirstName}, la récupération des enfants se poursuit un moment après la fin d’une séance chez ${p.academy.name}. Ouvrez l’app pour consulter la liste de récupération.`,
      welfare_check: (p: StaffNoticeEmailProps) =>
        `Bonjour ${p.recipientFirstName}, une vérification de bien-être chez ${p.academy.name} demande votre attention. Pour des raisons de confidentialité, les détails ne figurent que dans l’app.`,
      concern_update: (p: StaffNoticeEmailProps) =>
        `Bonjour ${p.recipientFirstName}, un dossier de protection de l’enfance chez ${p.academy.name} a été mis à jour. Pour des raisons de confidentialité, les détails ne figurent que dans l’app : ouvrez-y le dossier.`,
    },
    mandatorySafeguarding:
      "Les avis de protection de l’enfance sont toujours envoyés et ne peuvent pas être désactivés.",
  },
  es: {
    subject: {
      registration_submitted: "Una nueva inscripción espera revisión",
      incident_reported_staff: "Se registró un incidente en una sesión",
      approval_requested: "Una solicitud espera tu decisión",
      expense_submitted: "Un gasto espera revisión",
      emergency_alert: "Una alerta de emergencia necesita tu atención",
      concern_raised: "Se planteó una preocupación de protección infantil",
      pickup_blocked: "Se detuvo una recogida",
      late_pickup: "La recogida se está alargando después de una sesión",
      welfare_check: "Una comprobación de bienestar necesita tu atención",
      concern_update: "Se actualizó un caso de protección infantil",
    },
    preview: {
      registration_submitted: "Abre las inscripciones para revisarla.",
      incident_reported_staff: "Los detalles solo están en la consola.",
      approval_requested: "Abre las aprobaciones para decidir.",
      expense_submitted: "Abre los gastos para revisarlo.",
      emergency_alert: "Abre la app para leerla y confirmarla.",
      concern_raised: "Los detalles solo están en la app.",
      pickup_blocked: "Los detalles solo están en la app.",
      late_pickup: "Abre la app para revisar la lista de recogida.",
      welfare_check: "Los detalles solo están en la app.",
      concern_update: "Los detalles solo están en la app.",
    },
    eyebrow: {
      registration_submitted: "Inscripciones",
      incident_reported_staff: "Protección infantil",
      approval_requested: "Aprobaciones",
      expense_submitted: "Gastos",
      emergency_alert: "Protección infantil",
      concern_raised: "Protección infantil",
      pickup_blocked: "Protección infantil",
      late_pickup: "Protección infantil",
      welfare_check: "Protección infantil",
      concern_update: "Protección infantil",
    },
    body: (p: StaffNoticeEmailProps) =>
      p.kind === "registration_submitted"
        ? `Hola, ${p.recipientFirstName}: una nueva solicitud de inscripción espera revisión en ${p.academy.name}.`
        : p.kind === "incident_reported_staff"
          ? `Hola, ${p.recipientFirstName}: se registró un incidente en una sesión de ${p.academy.name}. Por privacidad, los detalles solo están en la consola; abre allí el informe.`
          : p.kind === "approval_requested"
            ? `Hola, ${p.recipientFirstName}: una solicitud espera tu decisión en ${p.academy.name}.`
            : `Hola, ${p.recipientFirstName}: un gasto espera revisión en ${p.academy.name}.`,
    cta: {
      registration_submitted: "Revisar inscripciones",
      incident_reported_staff: "Abrir el informe",
      approval_requested: "Abrir aprobaciones",
      expense_submitted: "Revisar gastos",
      emergency_alert: "Abrir la alerta",
      concern_raised: "Abrir el caso",
      pickup_blocked: "Abrir la app",
      late_pickup: "Abrir la lista de recogida",
      welfare_check: "Abrir la app",
      concern_update: "Abrir el caso",
    },
    mandatory:
      "Los avisos de incidentes siguen las normas de protección infantil y no se pueden desactivar.",
    safeguarding: {
      emergency_alert: (p: StaffNoticeEmailProps) =>
        `Hola, ${p.recipientFirstName}: ${p.academy.name} envió una alerta de emergencia. Abre la app ahora para leerla y confirmar que la has visto.`,
      concern_raised: (p: StaffNoticeEmailProps) =>
        `Hola, ${p.recipientFirstName}: se planteó una preocupación de protección infantil en ${p.academy.name}. Por privacidad, los detalles solo están en la app; abre allí el caso.`,
      pickup_blocked: (p: StaffNoticeEmailProps) =>
        `Hola, ${p.recipientFirstName}: se detuvo una recogida en ${p.academy.name} porque la persona no estaba en la lista de recogida. Por privacidad, los detalles solo están en la app; ábrela ahora.`,
      late_pickup: (p: StaffNoticeEmailProps) =>
        `Hola, ${p.recipientFirstName}: la recogida sigue en curso un tiempo después de que terminara una sesión en ${p.academy.name}. Abre la app para revisar la lista de recogida.`,
      welfare_check: (p: StaffNoticeEmailProps) =>
        `Hola, ${p.recipientFirstName}: una comprobación de bienestar en ${p.academy.name} necesita tu atención. Por privacidad, los detalles solo están en la app.`,
      concern_update: (p: StaffNoticeEmailProps) =>
        `Hola, ${p.recipientFirstName}: un caso de protección infantil en ${p.academy.name} tiene novedades. Por privacidad, los detalles solo están en la app; abre allí el caso.`,
    },
    mandatorySafeguarding:
      "Los avisos de protección infantil se envían siempre y no se pueden desactivar.",
  },
  "pt-BR": {
    subject: {
      registration_submitted: "Uma nova matrícula aguarda análise",
      incident_reported_staff: "Um incidente foi registrado em uma sessão",
      approval_requested: "Uma solicitação aguarda sua decisão",
      expense_submitted: "Um reembolso de despesa aguarda análise",
      emergency_alert: "Um alerta de emergência precisa da sua atenção",
      concern_raised: "Uma preocupação de proteção infantil foi registrada",
      pickup_blocked: "Uma retirada foi bloqueada",
      late_pickup: "A retirada está atrasando após uma sessão",
      welfare_check: "Uma verificação de bem-estar precisa da sua atenção",
      concern_update: "Um caso de proteção infantil foi atualizado",
    },
    preview: {
      registration_submitted: "Abra as matrículas para analisar.",
      incident_reported_staff: "Os detalhes estão apenas no console.",
      approval_requested: "Abra as aprovações para decidir.",
      expense_submitted: "Abra as despesas para analisar.",
      emergency_alert: "Abra o app para ler e confirmar.",
      concern_raised: "Os detalhes estão apenas no app.",
      pickup_blocked: "Os detalhes estão apenas no app.",
      late_pickup: "Abra o app para conferir a lista de retirada.",
      welfare_check: "Os detalhes estão apenas no app.",
      concern_update: "Os detalhes estão apenas no app.",
    },
    eyebrow: {
      registration_submitted: "Matrículas",
      incident_reported_staff: "Proteção infantil",
      approval_requested: "Aprovações",
      expense_submitted: "Despesas",
      emergency_alert: "Proteção infantil",
      concern_raised: "Proteção infantil",
      pickup_blocked: "Proteção infantil",
      late_pickup: "Proteção infantil",
      welfare_check: "Proteção infantil",
      concern_update: "Proteção infantil",
    },
    body: (p: StaffNoticeEmailProps) =>
      p.kind === "registration_submitted"
        ? `Olá, ${p.recipientFirstName}! Uma nova solicitação de matrícula aguarda análise em ${p.academy.name}.`
        : p.kind === "incident_reported_staff"
          ? `Olá, ${p.recipientFirstName}! Um incidente foi registrado em uma sessão de ${p.academy.name}. Por privacidade, os detalhes estão apenas no console — abra o relatório lá.`
          : p.kind === "approval_requested"
            ? `Olá, ${p.recipientFirstName}! Uma solicitação aguarda sua decisão em ${p.academy.name}.`
            : `Olá, ${p.recipientFirstName}! Um reembolso de despesa aguarda análise em ${p.academy.name}.`,
    cta: {
      registration_submitted: "Analisar matrículas",
      incident_reported_staff: "Abrir o relatório",
      approval_requested: "Abrir aprovações",
      expense_submitted: "Analisar despesas",
      emergency_alert: "Abrir o alerta",
      concern_raised: "Abrir o caso",
      pickup_blocked: "Abrir o app",
      late_pickup: "Abrir a lista de retirada",
      welfare_check: "Abrir o app",
      concern_update: "Abrir o caso",
    },
    mandatory:
      "Avisos de incidente seguem as regras de proteção infantil e não podem ser desativados.",
    safeguarding: {
      emergency_alert: (p: StaffNoticeEmailProps) =>
        `Olá, ${p.recipientFirstName}! ${p.academy.name} enviou um alerta de emergência. Abra o app agora para ler e confirmar que você viu.`,
      concern_raised: (p: StaffNoticeEmailProps) =>
        `Olá, ${p.recipientFirstName}! Uma preocupação de proteção infantil foi registrada em ${p.academy.name}. Por privacidade, os detalhes estão apenas no app — abra o caso lá.`,
      pickup_blocked: (p: StaffNoticeEmailProps) =>
        `Olá, ${p.recipientFirstName}! Uma retirada foi bloqueada em ${p.academy.name} porque a pessoa não estava na lista de retirada. Por privacidade, os detalhes estão apenas no app — abra agora.`,
      late_pickup: (p: StaffNoticeEmailProps) =>
        `Olá, ${p.recipientFirstName}! A retirada ainda está acontecendo algum tempo depois do fim de uma sessão em ${p.academy.name}. Abra o app para conferir a lista de retirada.`,
      welfare_check: (p: StaffNoticeEmailProps) =>
        `Olá, ${p.recipientFirstName}! Uma verificação de bem-estar em ${p.academy.name} precisa da sua atenção. Por privacidade, os detalhes estão apenas no app.`,
      concern_update: (p: StaffNoticeEmailProps) =>
        `Olá, ${p.recipientFirstName}! Um caso de proteção infantil em ${p.academy.name} foi atualizado. Por privacidade, os detalhes estão apenas no app — abra o caso lá.`,
    },
    mandatorySafeguarding:
      "Avisos de proteção infantil são sempre enviados e não podem ser desativados.",
  },
  de: {
    subject: {
      registration_submitted: "Eine neue Anmeldung wartet auf Prüfung",
      incident_reported_staff: "Für eine Einheit wurde ein Vorfall gemeldet",
      approval_requested: "Eine Anfrage wartet auf Ihre Entscheidung",
      expense_submitted: "Eine Spesenabrechnung wartet auf Prüfung",
      emergency_alert: "Ein Notfallalarm braucht Ihre Aufmerksamkeit",
      concern_raised: "Ein Kinderschutz-Anliegen wurde gemeldet",
      pickup_blocked: "Eine Abholung wurde gestoppt",
      late_pickup: "Die Abholung nach einer Einheit dauert an",
      welfare_check: "Eine Wohlergehensprüfung braucht Ihre Aufmerksamkeit",
      concern_update: "Ein Kinderschutzfall wurde aktualisiert",
    },
    preview: {
      registration_submitted: "Öffnen Sie die Anmeldungen, um sie zu prüfen.",
      incident_reported_staff: "Die Details stehen nur in der Konsole.",
      approval_requested: "Öffnen Sie die Freigaben, um zu entscheiden.",
      expense_submitted: "Öffnen Sie die Spesen, um sie zu prüfen.",
      emergency_alert: "Öffnen Sie die App, um ihn zu lesen und zu bestätigen.",
      concern_raised: "Die Details stehen nur in der App.",
      pickup_blocked: "Die Details stehen nur in der App.",
      late_pickup: "Öffnen Sie die App, um die Abholliste zu prüfen.",
      welfare_check: "Die Details stehen nur in der App.",
      concern_update: "Die Details stehen nur in der App.",
    },
    eyebrow: {
      registration_submitted: "Anmeldungen",
      incident_reported_staff: "Kinderschutz",
      approval_requested: "Freigaben",
      expense_submitted: "Spesen",
      emergency_alert: "Kinderschutz",
      concern_raised: "Kinderschutz",
      pickup_blocked: "Kinderschutz",
      late_pickup: "Kinderschutz",
      welfare_check: "Kinderschutz",
      concern_update: "Kinderschutz",
    },
    body: (p: StaffNoticeEmailProps) =>
      p.kind === "registration_submitted"
        ? `Hallo ${p.recipientFirstName}, bei ${p.academy.name} wartet eine neue Anmeldung auf Prüfung.`
        : p.kind === "incident_reported_staff"
          ? `Hallo ${p.recipientFirstName}, bei ${p.academy.name} wurde für eine Einheit ein Vorfall gemeldet. Aus Datenschutzgründen stehen die Details nur in der Konsole – bitte öffnen Sie den Bericht dort.`
          : p.kind === "approval_requested"
            ? `Hallo ${p.recipientFirstName}, bei ${p.academy.name} wartet eine Anfrage auf Ihre Entscheidung.`
            : `Hallo ${p.recipientFirstName}, bei ${p.academy.name} wartet eine Spesenabrechnung auf Prüfung.`,
    cta: {
      registration_submitted: "Anmeldungen prüfen",
      incident_reported_staff: "Bericht öffnen",
      approval_requested: "Freigaben öffnen",
      expense_submitted: "Spesen prüfen",
      emergency_alert: "Alarm öffnen",
      concern_raised: "Fall öffnen",
      pickup_blocked: "App öffnen",
      late_pickup: "Abholliste öffnen",
      welfare_check: "App öffnen",
      concern_update: "Fall öffnen",
    },
    mandatory:
      "Vorfallhinweise folgen den Kinderschutzregeln und können nicht abgeschaltet werden.",
    safeguarding: {
      emergency_alert: (p: StaffNoticeEmailProps) =>
        `Hallo ${p.recipientFirstName}, ${p.academy.name} hat einen Notfallalarm gesendet. Bitte öffnen Sie jetzt die App, lesen Sie ihn und bestätigen Sie, dass Sie ihn gesehen haben.`,
      concern_raised: (p: StaffNoticeEmailProps) =>
        `Hallo ${p.recipientFirstName}, bei ${p.academy.name} wurde ein Kinderschutz-Anliegen gemeldet. Aus Datenschutzgründen stehen die Details nur in der App – bitte öffnen Sie den Fall dort.`,
      pickup_blocked: (p: StaffNoticeEmailProps) =>
        `Hallo ${p.recipientFirstName}, bei ${p.academy.name} wurde eine Abholung gestoppt, weil die Person nicht auf der Abholliste stand. Aus Datenschutzgründen stehen die Details nur in der App – bitte öffnen Sie sie jetzt.`,
      late_pickup: (p: StaffNoticeEmailProps) =>
        `Hallo ${p.recipientFirstName}, bei ${p.academy.name} läuft die Abholung einige Zeit nach Ende einer Einheit noch. Bitte öffnen Sie die App, um die Abholliste zu prüfen.`,
      welfare_check: (p: StaffNoticeEmailProps) =>
        `Hallo ${p.recipientFirstName}, eine Wohlergehensprüfung bei ${p.academy.name} braucht Ihre Aufmerksamkeit. Aus Datenschutzgründen stehen die Details nur in der App.`,
      concern_update: (p: StaffNoticeEmailProps) =>
        `Hallo ${p.recipientFirstName}, ein Kinderschutzfall bei ${p.academy.name} wurde aktualisiert. Aus Datenschutzgründen stehen die Details nur in der App – bitte öffnen Sie den Fall dort.`,
    },
    mandatorySafeguarding:
      "Kinderschutzhinweise werden immer gesendet und können nicht abgeschaltet werden.",
  },
  tr: {
    subject: {
      registration_submitted: "Yeni bir kayıt incelenmeyi bekliyor",
      incident_reported_staff: "Bir seans için olay bildirildi",
      approval_requested: "Bir talep kararınızı bekliyor",
      expense_submitted: "Bir masraf talebi incelenmeyi bekliyor",
      emergency_alert: "Bir acil durum uyarısı ilginizi bekliyor",
      concern_raised: "Bir çocuk koruma endişesi bildirildi",
      pickup_blocked: "Bir teslim alma durduruldu",
      late_pickup: "Seans sonrası teslim alma gecikiyor",
      welfare_check: "Bir iyilik hali kontrolü ilginizi bekliyor",
      concern_update: "Bir çocuk koruma vakası güncellendi",
    },
    preview: {
      registration_submitted: "İncelemek için kayıtları açın.",
      incident_reported_staff: "Ayrıntılar yalnızca konsolda.",
      approval_requested: "Karar vermek için onayları açın.",
      expense_submitted: "İncelemek için masrafları açın.",
      emergency_alert: "Okumak ve onaylamak için uygulamayı açın.",
      concern_raised: "Ayrıntılar yalnızca uygulamada.",
      pickup_blocked: "Ayrıntılar yalnızca uygulamada.",
      late_pickup: "Teslim listesini kontrol etmek için uygulamayı açın.",
      welfare_check: "Ayrıntılar yalnızca uygulamada.",
      concern_update: "Ayrıntılar yalnızca uygulamada.",
    },
    eyebrow: {
      registration_submitted: "Kayıtlar",
      incident_reported_staff: "Çocuk koruma",
      approval_requested: "Onaylar",
      expense_submitted: "Masraflar",
      emergency_alert: "Çocuk koruma",
      concern_raised: "Çocuk koruma",
      pickup_blocked: "Çocuk koruma",
      late_pickup: "Çocuk koruma",
      welfare_check: "Çocuk koruma",
      concern_update: "Çocuk koruma",
    },
    body: (p: StaffNoticeEmailProps) =>
      p.kind === "registration_submitted"
        ? `Merhaba ${p.recipientFirstName}, ${p.academy.name} bünyesinde yeni bir kayıt talebi incelenmeyi bekliyor.`
        : p.kind === "incident_reported_staff"
          ? `Merhaba ${p.recipientFirstName}, ${p.academy.name} bünyesinde bir seans için olay bildirildi. Gizlilik nedeniyle ayrıntılar yalnızca konsolda — lütfen raporu orada açın.`
          : p.kind === "approval_requested"
            ? `Merhaba ${p.recipientFirstName}, ${p.academy.name} bünyesinde bir talep kararınızı bekliyor.`
            : `Merhaba ${p.recipientFirstName}, ${p.academy.name} bünyesinde bir masraf talebi incelenmeyi bekliyor.`,
    cta: {
      registration_submitted: "Kayıtları incele",
      incident_reported_staff: "Raporu aç",
      approval_requested: "Onayları aç",
      expense_submitted: "Masrafları incele",
      emergency_alert: "Uyarıyı aç",
      concern_raised: "Vakayı aç",
      pickup_blocked: "Uygulamayı aç",
      late_pickup: "Teslim listesini aç",
      welfare_check: "Uygulamayı aç",
      concern_update: "Vakayı aç",
    },
    mandatory: "Olay bildirimleri çocuk koruma kurallarına tabidir ve kapatılamaz.",
    safeguarding: {
      emergency_alert: (p: StaffNoticeEmailProps) =>
        `Merhaba ${p.recipientFirstName}, ${p.academy.name} bir acil durum uyarısı gönderdi. Lütfen uygulamayı şimdi açıp uyarıyı okuyun ve gördüğünüzü onaylayın.`,
      concern_raised: (p: StaffNoticeEmailProps) =>
        `Merhaba ${p.recipientFirstName}, ${p.academy.name} bünyesinde bir çocuk koruma endişesi bildirildi. Gizlilik nedeniyle ayrıntılar yalnızca uygulamada — lütfen vakayı orada açın.`,
      pickup_blocked: (p: StaffNoticeEmailProps) =>
        `Merhaba ${p.recipientFirstName}, kişi teslim listesinde olmadığı için ${p.academy.name} bünyesinde bir teslim alma durduruldu. Gizlilik nedeniyle ayrıntılar yalnızca uygulamada — lütfen hemen açın.`,
      late_pickup: (p: StaffNoticeEmailProps) =>
        `Merhaba ${p.recipientFirstName}, ${p.academy.name} bünyesinde bir seans bittikten bir süre sonra teslim alma hâlâ sürüyor. Teslim listesini kontrol etmek için lütfen uygulamayı açın.`,
      welfare_check: (p: StaffNoticeEmailProps) =>
        `Merhaba ${p.recipientFirstName}, ${p.academy.name} bünyesindeki bir iyilik hali kontrolü ilginizi bekliyor. Gizlilik nedeniyle ayrıntılar yalnızca uygulamada.`,
      concern_update: (p: StaffNoticeEmailProps) =>
        `Merhaba ${p.recipientFirstName}, ${p.academy.name} bünyesindeki bir çocuk koruma vakasında güncelleme var. Gizlilik nedeniyle ayrıntılar yalnızca uygulamada — lütfen vakayı orada açın.`,
    },
    mandatorySafeguarding: "Çocuk koruma bildirimleri her zaman gönderilir ve kapatılamaz.",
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
