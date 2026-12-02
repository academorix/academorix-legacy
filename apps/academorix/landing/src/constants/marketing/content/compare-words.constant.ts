/**
 * The words of the compare pages (ACA-3094, CTO option B for ACA-2795): the Arabic of the shared
 * Academorix column and the connecting words of the hub (`/compare`) and of each page
 * (`/compare/<competitor>`).
 *
 * Why here and not in `public/i18n/ar.json`: the landing's flat catalogues may not grow past their
 * contribution-boundaries baseline (`locale-undeclared`, "landing catalogue"), so the compare pages
 * keep their own hand-written copy table, like the facts page (`facts-labels.function.ts`):
 * English and Arabic are written here; Russian and the twelve on-demand languages read the English
 * (and stay `noindex` once published, `COMPARE_DRAFT_LOCALES`) until a translation with a native
 * read is added. Strings the dictionaries already translate (the legend words "Yes" and "Coming",
 * the plan names, "WhatsApp", the languages, guardian and certification lines) are not repeated:
 * the column's reader reads them from the locale's dictionary after this table.
 *
 * Arabic is written first-hand, the brand as أكاديموريكس (owner's table of 2 Dec). `{name}`
 * placeholders and `{{plan:…}}` / `{{price:…}}` tokens are kept exactly as in English. Nothing here
 * states a fact about Academorix or about a competitor: the facts are the column
 * (`compare-column.constant.ts`) and the cited competitor facts (`compare-pages.constant.ts`).
 */
import type { CompareTopic } from "./compare-column.constant";

/** Arabic for the Academorix column's own sentences, keyed by their English (`COMPARE_WORDS`). */
export const COMPARE_COLUMN_AR: Readonly<Record<string, string>> = {
  "Software for sports academies: a web console for staff, and apps for coaches, families and athletes. Works for many sports.":
    "برنامج للأكاديميات الرياضية: لوحة تحكم على الويب للطاقم، وتطبيقات للمدربين والعائلات والرياضيين. يعمل مع رياضات كثيرة.",
  "Web console: {console}. iPhone app: {iphone}. Android app: {android}.":
    "لوحة التحكم على الويب: {console}. تطبيق iPhone: {iphone}. تطبيق Android: {android}.",
  "Prices are published per academy and per month: {plans}.":
    "الأسعار منشورة لكل أكاديمية ولكل شهر: {plans}.",
  "{plan} from {price}": "{plan} ابتداء من {price}",
  "Prices exclude VAT; VAT is added where the law requires it.":
    "الأسعار لا تشمل ضريبة القيمة المضافة؛ تُضاف الضريبة حيث يفرضها القانون.",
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

/** The connecting words of the compare pages in one language. */
export interface CompareCopy {
  /** The hub's title (its h1). */
  readonly hubTitle: string;
  /** The hub's opening paragraph. */
  readonly hubLede: string;
  /** The hub's search and share description; `{list}` is the products it links to. */
  readonly hubDescription: string;
  /** A page's title (its h1), and the hub's link to it; `{name}` is the other product. */
  readonly pageTitle: string;
  /** A page's opening paragraph. */
  readonly pageLede: string;
  /** A page's search and share description. */
  readonly pageDescription: string;
  /** The table's caption. */
  readonly caption: string;
  /** The heading of the topic column. */
  readonly topicHeader: string;
  /** The heading of the Academorix column (the brand, as this language writes it). */
  readonly ours: string;
  /** The link to the public page a competitor fact was read from. */
  readonly source: string;
  /** The date a competitor fact was read; `{date}` is the date. */
  readonly checkedOn: string;
  /** A competitor cell with no cited public source yet (never published: `isPublishable`). */
  readonly placeholder: string;
  /** The note under the table. */
  readonly disclaimer: string;
  /** The link from the note to the contact page. */
  readonly contact: string;
  /** The link to the pricing page. */
  readonly seePricing: string;
  /** Each row's heading. */
  readonly topics: Readonly<Record<CompareTopic, string>>;
}

/** The languages with their own copy: English (authored) and Arabic (written first-hand). */
export type CompareCopyLocale = "en" | "ar";

export const COMPARE_COPY: Readonly<Record<CompareCopyLocale, CompareCopy>> = {
  en: {
    hubTitle: "Academorix compared",
    hubLede:
      "How Academorix compares with other software academies use. Each page puts the same Academorix facts beside another product's, with the public page each of its facts was read from.",
    hubDescription: "Academorix side by side with {list}.",
    pageTitle: "Academorix and {name}",
    pageLede:
      "The same questions for both products. The Academorix column comes from this site's own pages; each {name} fact links to the public page it was read from.",
    pageDescription:
      "Academorix and {name} side by side: pricing, payments, attendance, safeguarding and more.",
    caption: "Academorix and {name}, topic by topic",
    topicHeader: "Topic",
    ours: "Academorix",
    source: "Source",
    checkedOn: "checked on {date}",
    placeholder: "To be confirmed from a public source.",
    disclaimer:
      "{name} is a trademark of its owner. Facts about {name} come from its public pages on the date shown beside each one and may have changed since. To correct one, contact us.",
    contact: "Contact us",
    seePricing: "Academorix pricing",
    topics: {
      whatItIs: "What it is",
      platforms: "Web and phone apps",
      languages: "Arabic",
      pricing: "Pricing",
      cardPayments: "Card payments",
      paymentReminders: "Payment reminders",
      attendance: "Attendance",
      guardianMessages: "Messages with under-18s",
      severalChildren: "Several children, one account",
      safePickup: "Safe pickup",
      medical: "Medical information",
      familyAccessLog: "Family access log",
      branches: "Branches and teams",
      playerDevelopment: "Player development",
      video: "Video analysis",
      hosting: "Where data is stored",
      compliance: "Certifications",
      integrations: "Integrations",
    },
  },
  ar: {
    hubTitle: "مقارنات أكاديموريكس",
    hubLede:
      "كيف يقارَن أكاديموريكس ببرامج أخرى تستخدمها الأكاديميات. تضع كل صفحة حقائق أكاديموريكس نفسها بجانب حقائق منتج آخر، مع الصفحة العامة التي أُخذت منها كل حقيقة.",
    hubDescription: "أكاديموريكس جنبًا إلى جنب مع {list}.",
    pageTitle: "أكاديموريكس و{name}",
    pageLede:
      "الأسئلة نفسها للمنتجَين. عمود أكاديموريكس مأخوذ من صفحات هذا الموقع، وكل حقيقة عن {name} مرتبطة بالصفحة العامة التي أُخذت منها.",
    pageDescription:
      "أكاديموريكس و{name} جنبًا إلى جنب: الأسعار والمدفوعات والحضور وحماية الأطفال وغير ذلك.",
    caption: "أكاديموريكس و{name}، موضوعًا بموضوع",
    topicHeader: "الموضوع",
    ours: "أكاديموريكس",
    source: "المصدر",
    checkedOn: "تم التحقق في {date}",
    placeholder: "يُؤكَّد لاحقًا من مصدر عام.",
    disclaimer:
      "{name} علامة تجارية مملوكة لصاحبها. الحقائق عن {name} مأخوذة من صفحاته العامة في التاريخ المذكور بجانب كل منها، وقد تكون تغيّرت منذ ذلك الحين. لتصحيح أي منها، تواصل معنا.",
    contact: "تواصل معنا",
    seePricing: "أسعار أكاديموريكس",
    topics: {
      whatItIs: "ما هو",
      platforms: "الويب وتطبيقات الهاتف",
      languages: "اللغة العربية",
      pricing: "الأسعار",
      cardPayments: "الدفع بالبطاقة",
      paymentReminders: "تذكيرات الدفع",
      attendance: "الحضور",
      guardianMessages: "الرسائل مع من هم دون 18 عامًا",
      severalChildren: "عدة أطفال في حساب واحد",
      safePickup: "الاستلام الآمن",
      medical: "المعلومات الطبية",
      familyAccessLog: "سجل اطلاع العائلة",
      branches: "الفروع والفرق",
      playerDevelopment: "تطوير اللاعبين",
      video: "تحليل الفيديو",
      hosting: "مكان تخزين البيانات",
      compliance: "الشهادات",
      integrations: "التكاملات",
    },
  },
};
