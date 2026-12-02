/**
 * Arabic for the snapshot strings added after the 2026-11 redesign dictionary parts were written
 * (own domain on Starter and Pro, the XbotGo page, the marketing and reports captions, the trust
 * analytics line, the e-signature step). See `../index.ts` for the voice and the rules. Only strings
 * no other part of the dictionary has: the same English text never gets two translations (ACA-2793).
 */
export const STRINGS: Record<string, string> = {
  "Add your own domain: {{price:addon.own_domain.starter}} a month on Starter and Pro, included on Business and Enterprise. Each step says what happens next, and a stuck domain says which record is wrong and how to fix it.":
    "أضف نطاقك الخاص: {{price:addon.own_domain.starter}} شهرياً على البداية والاحترافية، ومشمول في الأعمال والمؤسسات. كل خطوة تقول ما سيحدث بعدها، والنطاق المتعثر يبيّن أي سجل خاطئ وكيف تصلحه.",
  "{{price:addon.own_domain.starter}} a month on Starter and Pro, included on Business and Enterprise":
    "{{price:addon.own_domain.starter}} شهرياً على البداية والاحترافية، ومشمول في الأعمال والمؤسسات",
  "Add the own domain elitesports.example: {{price:addon.own_domain.starter}} a month on Starter and Pro, included on Business and Enterprise.":
    "أضف النطاق الخاص elitesports.example: {{price:addon.own_domain.starter}} شهرياً على البداية والاحترافية، ومشمول في الأعمال والمؤسسات.",
  "The audience builder: five saved audiences with their rules and how many people each one matches":
    "منشئ الجماهير: خمسة جماهير محفوظة بقواعدها وعدد الأشخاص الذين يطابقهم كل جمهور",
  "The text part of a campaign: the allowance left this month, the English text with its opt-out line, and the cost in message parts for each language":
    "الجزء النصي من الحملة: ما تبقّى من الحصة هذا الشهر، والنص الإنجليزي مع سطر إلغاء الاشتراك، وتكلفة كل لغة بأجزاء الرسالة",
  "From delivery to results for a sent campaign: delivered, opened, clicked, then the registrations and purchases that followed within 14 days":
    "من التسليم إلى النتائج في حملة مُرسَلة: التسليم، ثم الفتح، ثم النقر، ثم التسجيلات والمشتريات التي تلتها خلال 14 يوماً",
  "Automations: the trial follow-up journey with its trigger, a two-day wait, the checks before every message and a push and email":
    "الأتمتة: رحلة متابعة التجربة بمحفّزها وانتظار يومين والفحوصات قبل كل رسالة، وإشعار وبريد إلكتروني",
  "Website and sign-up totals: 4,820 visits, 16 trial bookings, 9 registrations and 7 purchases":
    "إجماليات الموقع والتسجيل: 4,820 زيارة و16 حجز تجربة و9 تسجيلات و7 مشتريات",
  "The Ads audience: 214 guardians and adult athletes who said yes to ads, when it was last sent to Meta and Google, and the 104 left out":
    "جمهور الإعلانات: 214 من أولياء الأمور والرياضيين البالغين الذين وافقوا على الإعلانات، ومتى أُرسل آخر مرة إلى Meta وGoogle، و104 مستبعَدون",
  "The owner's overview: athletes active, attendance over 30 days, collected against billed, overdue and new registrations, each with its change":
    "نظرة المالك العامة: الرياضيون النشطون، والحضور خلال 30 يوماً، والمحصّل مقابل المفوتر، والمتأخرات، والتسجيلات الجديدة، مع التغيّر في كل منها",
  "The dashboard per role: overview, finance, marketing, enrolment, analytics, coach, front desk and medical, who each opens first for and its main button":
    "لوحة كل دور: النظرة العامة والمالية والتسويق والتسجيل والتحليلات والمدرب والاستقبال والطبي، ولمن تُفتح أولاً وما زرّها الرئيسي",
  "A reception wall screen in kiosk mode: sessions on now and next with the coach on duty, today's attendance and a closure notice":
    "شاشة جدار الاستقبال بوضع الكشك: الجلسات الجارية والتالية مع المدرب المناوب، وحضور اليوم، وإعلان إغلاق",
  "The reports catalogue: starred reports, then the attendance group with each report and what it answers":
    "كتالوج التقارير: التقارير المميّزة بنجمة، ثم مجموعة الحضور مع كل تقرير وما يجيب عنه",
  "The export menu of a report: CSV, Excel or PDF of what you see, recorded with your name, the filters and the row count":
    "قائمة تصدير التقرير: CSV أو Excel أو PDF لما تراه، مع تسجيل اسمك والمرشّحات وعدد الصفوف",
  "Scheduled reports: each report, how often it is sent and its last result, one failed with a button to send it now":
    "التقارير المجدولة: كل تقرير وتكرار إرساله ونتيجته الأخيرة، وأحدها فشل وبجانبه زر لإرساله الآن",
  "The enrolment dashboard figures: open leads, trials in the next 7 days, offers waiting for an answer, the waiting list and places left":
    "أرقام لوحة التسجيل: العملاء المحتملون المفتوحون، والتجارب خلال 7 أيام، والعروض التي تنتظر ردّاً، وقائمة الانتظار، والمقاعد المتبقية",
  "The marketing dashboard figures: new leads, trial bookings, registrations from leads and conversion, each with its change":
    "أرقام لوحة التسويق: العملاء المحتملون الجدد، وحجوزات التجربة، والتسجيلات من العملاء المحتملين، والتحويل، مع التغيّر في كل منها",
  "Product analytics receive opaque ids only. Children's names, photos and medical notes never leave the product.":
    "تستقبل تحليلات المنتج معرّفات مجهولة فقط. أسماء الأطفال وصورهم وملاحظاتهم الطبية لا تغادر المنتج أبداً.",
  "From {{price:addon.wearables.enterprise.unit}} per athlete a month":
    "من {{price:addon.wearables.enterprise.unit}} لكل رياضي في الشهر",
  "In development: match recordings from your XbotGo camera, on your sessions and matches.":
    "قيد التطوير: تسجيلات المباريات من كاميرا XbotGo، على حصصك ومبارياتك.",
  "Keys and a requests meter, to read your own data from your own tools. Included from Business, with {{plan:addon.developer_api.business.included}} requests a month.":
    "مفاتيح وعدّاد للطلبات، لقراءة بياناتك من أدواتك أنت. مضمنة من باقة Business، مع {{plan:addon.developer_api.business.included}} طلب شهرياً.",
  XbotGo: "XbotGo",
  "XbotGo integration: Match recordings from your XbotGo camera":
    "تكامل XbotGo: تسجيلات المباريات من كاميرا XbotGo",
  "In development: match recordings from your XbotGo camera, on your sessions and matches. What it does with your data, what is coming, and the questions academies ask.":
    "قيد التطوير: تسجيلات المباريات من كاميرا XbotGo، على حصصك ومبارياتك. ماذا يفعل ببياناتك، وما القادم، وأسئلة الأكاديميات.",
  "Match recordings from your XbotGo camera": "تسجيلات المباريات من كاميرا XbotGo",
  "XbotGo for Academorix": "XbotGo مع Academorix",
  "When XbotGo ships, it appears in Apps in your console and you connect it there. There is nothing to set up before then.":
    "عند إطلاق XbotGo يظهر في التطبيقات في لوحة التحكم وتربطه من هناك. لا شيء لإعداده قبل ذلك.",
  "{{price:addon.own_domain.starter}} a month on Starter and Pro. Included on Business and Enterprise. Needs any plan.":
    "{{price:addon.own_domain.starter}} شهرياً على البداية والاحترافية. مشمولة في الأعمال والمؤسسات. تناسب أي خطة.",
  "{{price:addon.own_domain.starter}} a month on Starter and Pro":
    "{{price:addon.own_domain.starter}} شهرياً على البداية والاحترافية",
  Locked: "مقفل",
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {};
