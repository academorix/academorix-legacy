/**
 * Arabic for the Academorix column of the compare pages (ACA-3056, `../../compare-column.constant.ts`).
 * See `../index.ts` for the voice and the rules. Only strings no other part of the dictionary has:
 * the legend words ("Yes", "Coming"), the plan names, "WhatsApp", the languages line, the guardian
 * line and the certification line are already translated elsewhere and are read from there. The brand is written أكاديموريكس.
 * `{name}` placeholders and `{{plan:…}}` / `{{price:…}}` tokens are kept exactly as in English.
 */
export const STRINGS: Record<string, string> = {
  "Software for sports academies: a web console for staff, and apps for coaches, families and athletes. Works for many sports.":
    "برنامج للأكاديميات الرياضية: لوحة تحكم على الويب للطاقم، وتطبيقات للمدربين والعائلات والرياضيين. يعمل مع رياضات كثيرة.",
  "Web console: {console}. iPhone app: {iphone}. Android app: {android}.":
    "لوحة التحكم على الويب: {console}. تطبيق iPhone: {iphone}. تطبيق Android: {android}.",
  "Prices are published per academy and per month: {plans}.":
    "الأسعار منشورة لكل أكاديمية ولكل شهر: {plans}.",
  "{plan} from {price}": "{plan} ابتداء من {price}",
  "No VAT charged.": "لا تُحتسب ضريبة القيمة المضافة.",
  "{days}-day free trial on {plan}, no card needed.":
    "تجربة مجانية لمدة {days} يوما على خطة {plan}، دون الحاجة إلى بطاقة.",
  "Families pay invoices by card through the academy's own Stripe account, once the academy connects it.":
    "تدفع العائلات الفواتير بالبطاقة عبر حساب Stripe الخاص بالأكاديمية، بعد أن تربطه الأكاديمية.",
  "Academorix adds a fee to each card payment: {fees}.":
    "تضيف أكاديموريكس رسما على كل دفعة بالبطاقة: {fees}.",
  "{fee}% on {plan}": "{fee}% على خطة {plan}",
  "Staff send reminders for overdue invoices.": "يرسل الطاقم تذكيرات بالفواتير المتأخرة.",
  "Coaches take the register in the app, including offline; marks sync when the signal returns.":
    "يسجّل المدربون الحضور في التطبيق، حتى دون اتصال؛ وتُزامَن العلامات عند عودة الإشارة.",
  "One guardian account holds several children.": "حساب واحد لوليّ الأمر يضم عدة أطفال.",
  "Children are released only to people their guardians approved, checked with a one-time code.":
    "لا يُسلَّم الأطفال إلا لأشخاص وافق عليهم أولياء أمورهم، مع التحقق برمز يُستخدم مرة واحدة.",
  "Guardians see their child's medical card. A coach sees it only while on duty for a session with the child, from 30 minutes before to 30 minutes after. Every read is logged.":
    "يرى أولياء الأمور البطاقة الطبية لطفلهم. ولا يراها المدرب إلا أثناء مناوبته في حصة مع الطفل، من 30 دقيقة قبلها إلى 30 دقيقة بعدها. وتُسجَّل كل قراءة.",
  "Families read an access log of who viewed their child's data.":
    "تطّلع العائلات على سجل يبيّن من اطّلع على بيانات طفلها.",
  "Staff access is scoped to the branches and teams they work in. The branches each plan includes are on the pricing page.":
    "يقتصر وصول الطاقم على الفروع والفرق التي يعملون فيها. وعدد الفروع في كل خطة مذكور في صفحة الأسعار.",
  "Player cards with attributes for the athlete's sport.":
    "بطاقات اللاعبين بسمات تخص رياضة الرياضي.",
  "Video analysis, as an add-on.": "تحليل الفيديو، كإضافة.",
  "Works with {list}.": "يعمل مع {list}.",
  "Coming: {list}.": "قريباً: {list}.",
  "Stripe for card payments": "Stripe لمدفوعات البطاقات",
  "Unifonic for texts": "Unifonic للرسائل النصية",
  "Twilio for texts": "Twilio للرسائل النصية",
  "calendar feeds": "روابط اشتراك التقويم",
  "Footbar trackers for football": "أجهزة تتبع Footbar لكرة القدم",
  "your own email sender": "مرسل بريد خاص بك",
  webhooks: "خطافات الويب",
  "accounting tools": "أدوات المحاسبة",
  "XbotGo cameras": "كاميرات XbotGo",
};

export const MARKS: Record<string, string> = {};
