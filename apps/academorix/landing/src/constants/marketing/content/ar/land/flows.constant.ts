/**
 * Arabic for the "flows" area of the 2026-11 redesign. See `../index.ts` for the voice and the
 * rules. Only strings no other part of the dictionary has: the same English text never gets two
 * translations.
 */
export const STRINGS: Record<string, string> = {
  // System status page (/status)
  "Whether the console, the app, academy websites, payments, notifications and AI are working.":
    "هل تعمل لوحة التحكم والتطبيق ومواقع الأكاديميات والمدفوعات والإشعارات والذكاء الاصطناعي.",
  "A preview of our status page with sample figures. Live status opens at status.academorix.com.":
    "معاينة لصفحة الحالة بأرقام تجريبية. الحالة المباشرة تُفتح على status.academorix.com.",
  "Live status": "الحالة المباشرة",
  "All systems working": "كل الأنظمة تعمل",
  "Checked 1 minute ago, 16:40 GST, Saturday 14 Nov 2026":
    "تم الفحص قبل دقيقة، 16:40 بتوقيت الخليج، السبت 14 نوفمبر 2026",
  Working: "يعمل",
  "Last 90 days": "آخر 90 يوماً",
  "No problems": "بلا مشكلات",
  "Short slowdown": "بطء قصير",
  Outage: "انقطاع",
  "90 days ago": "قبل 90 يوماً",
  "console.academorix.com and the desktop app": "console.academorix.com وتطبيق سطح المكتب",
  "99.98% uptime": "توافر 99.98%",
  "Console: 99.98% uptime over the last 90 days, 1 day with a short slowdown":
    "لوحة التحكم: توافر 99.98% خلال آخر 90 يوماً، يوم واحد ببطء قصير",
  "Coach, family and athlete app": "تطبيق المدرّب والعائلة واللاعب",
  "iPhone and Android": "iPhone وAndroid",
  "99.97% uptime": "توافر 99.97%",
  "Coach, family and athlete app: 99.97% uptime over the last 90 days, 2 days with a short slowdown":
    "تطبيق المدرّب والعائلة واللاعب: توافر 99.97% خلال آخر 90 يوماً، يومان ببطء قصير",
  "<slug>.academorix.com and own domains": "<slug>.academorix.com ونطاقات الأكاديمية الخاصة",
  "100.00% uptime": "توافر 100.00%",
  "Academy websites: 100.00% uptime over the last 90 days, no problems":
    "مواقع الأكاديميات: توافر 100.00% خلال آخر 90 يوماً، بلا مشكلات",
  "Payments and invoices": "المدفوعات والفواتير",
  "Card, Apple Pay and Google Pay": "البطاقة وApple Pay وGoogle Pay",
  "99.99% uptime": "توافر 99.99%",
  "Payments and invoices: 99.99% uptime over the last 90 days, 1 day with a short slowdown":
    "المدفوعات والفواتير: توافر 99.99% خلال آخر 90 يوماً، يوم واحد ببطء قصير",
  "Push, email and text messages": "إشعارات فورية وبريد إلكتروني ورسائل نصية",
  "99.95% uptime": "توافر 99.95%",
  "Notifications: 99.95% uptime over the last 90 days, 1 day with a short slowdown":
    "الإشعارات: توافر 99.95% خلال آخر 90 يوماً، يوم واحد ببطء قصير",
  "The Assistant and drafts": "المساعد والمسودات",
  "99.90% uptime": "توافر 99.90%",
  "Academorix AI: 99.90% uptime over the last 90 days, 2 days with a short slowdown":
    "أكاديموريكس AI: توافر 99.90% خلال آخر 90 يوماً، يومان ببطء قصير",
  "academorix.com": "academorix.com",
  "This website and Book a demo": "هذا الموقع وحجز العرض التوضيحي",
  "academorix.com: 100.00% uptime over the last 90 days, no problems":
    "academorix.com: توافر 100.00% خلال آخر 90 يوماً، بلا مشكلات",
  "Uptime counts every minute a service answered. Planned maintenance is announced at least 7 days before.":
    "يحسب التوافر كل دقيقة استجابت فيها الخدمة. نعلن عن الصيانة المجدولة قبل 7 أيام على الأقل.",
  "Past incidents": "الحوادث السابقة",
  "11 Nov 2026": "11 نوفمبر 2026",
  "Push notifications arrived late": "تأخر وصول الإشعارات الفورية",
  Resolved: "تم الحل",
  "Resolved.": "تم الحل.",
  "Every queued notification has been delivered. Nothing was lost.":
    "وصلت كل الإشعارات المنتظرة. لم يضِع شيء.",
  "Found.": "تم تحديد السبب.",
  "A delivery queue fell behind after a provider slowdown. We moved traffic to the second route.":
    "تأخر طابور الإرسال بعد بطء لدى المزوّد. حوّلنا الحركة إلى المسار الثاني.",
  "Looking into it.": "نتحقق من الأمر.",
  "Some families got session reminders up to 15 minutes late.":
    "وصلت تذكيرات الحصص إلى بعض العائلات متأخرة حتى 15 دقيقة.",
  "Affected: Notifications, Academorix AI · 39 minutes":
    "المتأثر: الإشعارات وأكاديموريكس AI · 39 دقيقة",
  "3 Nov 2026": "3 نوفمبر 2026",
  "Planned maintenance: database upgrade": "صيانة مجدولة: ترقية قاعدة البيانات",
  Completed: "اكتملت",
  "Completed.": "اكتملت.",
  "Finished 10 minutes early. The console was read-only for 4 minutes.":
    "انتهت قبل الموعد بـ 10 دقائق. كانت لوحة التحكم للقراءة فقط لمدة 4 دقائق.",
  "Started.": "بدأت.",
  "Announced to every academy 7 days before, by email and in the console.":
    "أُعلن عنها لكل أكاديمية قبل 7 أيام، بالبريد الإلكتروني وفي لوحة التحكم.",
  "Affected: Console, Coach, family and athlete app · planned":
    "المتأثر: لوحة التحكم وتطبيق المدرّب والعائلة واللاعب · مجدولة",
  "Earlier in November": "في وقت سابق من نوفمبر",
  "No other incidents.": "لا حوادث أخرى.",
  "See the incident history": "شاهد سجل الحوادث",
  "Every academy's personal data is hosted on Amazon Web Services in Milan, Italy (eu-south-1), for now. Some features also process data in other places: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic).":
    "تُستضاف البيانات الشخصية لكل أكاديمية حالياً على Amazon Web Services في ميلانو، إيطاليا (eu-south-1). تعالج بعض الميزات البيانات في أماكن أخرى أيضاً: ميزات الذكاء الاصطناعي في السويد (Amazon Bedrock) والولايات المتحدة (Anthropic).",
  "Times in Gulf Standard Time (GST) · Run on Better Stack":
    "الأوقات بتوقيت الخليج (GST) · يعمل على Better Stack",
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {};
