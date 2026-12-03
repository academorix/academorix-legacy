/** Dictionary part for the "integrations" area of the 2026-11 redesign. See `../index.ts`. */
import { DATA_LOCATION } from "@academorix/domain/company-facts";

const DL_EN = DATA_LOCATION.en;
const DL_AR = DATA_LOCATION.ar;

export const STRINGS: Record<string, string> = {
  "Each connection's page says what it costs. Your provider bills you for its own service.":
    "صفحة كل ربط توضح كم يكلف. وتحاسبك الجهة المزودة على خدمتها.",
  "WhatsApp, QuickBooks, Xero, Odoo, Zendesk, Freshdesk and Tawk.to are on the way because academies asked, and so is connecting your own Resend account. Write to hello@academorix.com with the tool you need.":
    "WhatsApp وQuickBooks وXero وOdoo وZendesk وFreshdesk وTawk.to قادمة لأن الأكاديميات طلبتها، وكذلك ربط حسابك الخاص في Resend. اكتب إلى hello@academorix.com بالأداة التي تحتاجها.",
  "Start the trial, connect Stripe and your own text accounts, and add the rest as it arrives.":
    "ابدأ التجربة، واربط Stripe وحساباتك للرسائل النصية، وأضف الباقي عند توفره.",
  "Coming: families will get messages on your own WhatsApp account, billed by Meta. What it does with your data, what is coming, and the questions academies ask.":
    "قريباً: ستصل الرسائل إلى العائلات عبر حسابك في WhatsApp، وتحاسبك Meta عليه. ماذا يفعل ببياناتك، وما القادم، وأسئلة الأكاديميات.",
  "Reminders and announcements will reach families on WhatsApp, on your own account, billed by Meta.":
    "ستصل التذكيرات والإعلانات إلى العائلات على WhatsApp من حسابك، وتحاسبك Meta عليها.",
  "Invoices, reminders and messages by email": "الفواتير والتذكيرات والرسائل بالبريد الإلكتروني",
  "Can I connect my own Resend account?": "هل أستطيع ربط حسابي الخاص في Resend؟",
  "Not yet. Resend is our email provider and sends your email on every plan. Connecting your own Resend account is coming.":
    "ليس بعد. Resend هو مزوّد البريد الإلكتروني لدينا ويرسل بريدك على كل الباقات. وربط حسابك الخاص في Resend قادم.",
  "Sessions in the calendar staff and families already open. Outlook follows. What it does with your data, how to connect it, and the questions academies ask.":
    "الحصص في التقويم الذي يفتحه الموظفون والعائلات أصلاً. وسيتبعه Outlook. ماذا يفعل ببياناتك، وكيف تربطه، وأسئلة الأكاديميات.",
  "Integrations: Stripe, texts, email, calendars and more":
    "التكاملات: Stripe والرسائل النصية والبريد الإلكتروني والتقويمات وغيرها",
  "Every connection Academorix offers, what it does with your data, and what is live today and what is coming.":
    "كل ربط تقدمه أكاديموريكس، وماذا يفعل ببياناتك، وما هو متاح اليوم وما هو قادم.",
  "Get paid by card, with the money going straight to your academy.":
    "استلم المدفوعات بالبطاقة، والمبلغ يصل مباشرة إلى أكاديميتك.",
  "Reach families where they read: texts and email. WhatsApp is coming.":
    "تواصل مع العائلات حيث تقرأ: رسائل نصية وبريد إلكتروني. وWhatsApp قادم قريباً.",
  "Keep your books in step with every invoice and payment.": "اجعل دفاترك مطابقة لكل فاتورة ودفعة.",
  Calendar: "التقويم",
  "Sessions in the calendars people already open.": "الحصص في التقويمات التي يفتحها الناس أصلاً.",
  Wearables: "الأجهزة القابلة للارتداء",
  "Measured data, with a guardian's yes first.": "بيانات مقيسة، بعد موافقة ولي الأمر أولاً.",
  "Ads and social": "الإعلانات والتواصل الاجتماعي",
  "Coming with the Ads connector: ads that find new families and show which ad worked.":
    "قريباً مع موصّل الإعلانات: إعلانات تجد عائلات جديدة وتوضح أي إعلان نجح.",
  "Sign-in": "تسجيل الدخول",
  "Adults sign in with the identity they already have.": "يسجل البالغون الدخول بهويتهم الحالية.",
  "Support desks": "مكاتب الدعم",
  "Answer families from the help desk your team already uses.":
    "أجب العائلات من مكتب الدعم الذي يستخدمه فريقك.",
  "Automation and developers": "الأتمتة والمطورون",
  "Send events to your own tools and read your own data.":
    "أرسل الأحداث إلى أدواتك واقرأ بياناتك بنفسك.",
  "Take card payments from families and get paid out to your bank.":
    "استلم مدفوعات العائلات بالبطاقة وحولها إلى حسابك البنكي.",
  "Free · every plan": "مجاني · في كل الباقات",
  "Free to connect · card fee by plan": "الربط مجاني · رسوم البطاقة حسب الباقة",
  "Every plan. Free to connect": "كل الباقات. الربط مجاني",
  "Send texts under your own sender name through your Unifonic account.":
    "أرسل رسائل نصية باسم المرسل الخاص بك عبر حسابك في Unifonic.",
  "Send texts through your own Twilio account, billed by Twilio.":
    "أرسل رسائل نصية عبر حسابك في Twilio، وتحاسبك Twilio عليها.",
  "Coming: families will get messages on your own WhatsApp account, billed by Meta.":
    "قريباً: ستصل الرسائل إلى العائلات عبر حسابك في WhatsApp، وتحاسبك Meta عليه.",
  "Email delivery for invoices, reminders and messages from your address.":
    "إرسال الفواتير والتذكيرات والرسائل بالبريد من عنوانك.",
  "Post invoices and payments to your QuickBooks books as they happen.":
    "ترحل الفواتير والمدفوعات إلى دفاترك في QuickBooks فور حدوثها.",
  "Post invoices and payments to your Xero books as they happen.":
    "ترحل الفواتير والمدفوعات إلى دفاترك في Xero فور حدوثها.",
  "Post invoices and payments to your Odoo books as they happen.":
    "ترحل الفواتير والمدفوعات إلى دفاترك في Odoo فور حدوثها.",
  "Sessions in the calendar staff and families already open. Outlook follows.":
    "الحصص في التقويم الذي يفتحه الموظفون والعائلات أصلاً. وسيتبعه Outlook.",
  "Bring measured session data into athlete records, with a guardian's yes.":
    "أدخل بيانات الحصص المقيسة إلى ملفات اللاعبين، بموافقة ولي الأمر.",
  "Facebook and Instagram: audiences, lead forms and results from your console.":
    "Facebook وInstagram: الجمهور ونماذج العملاء المحتملين والنتائج من لوحة التحكم.",
  "Reach families on TikTok from the same ads app.":
    "تواصل مع العائلات على TikTok من تطبيق الإعلانات نفسه.",
  "Let adults sign in with their UAE PASS.": "اسمح للبالغين بتسجيل الدخول عبر UAE PASS.",
  "Turn families' questions into tickets in your academy's own Zendesk.":
    "حول أسئلة العائلات إلى تذاكر في Zendesk الخاص بأكاديميتك.",
  "Turn families' questions into tickets in your academy's own Freshdesk.":
    "حول أسئلة العائلات إلى تذاكر في Freshdesk الخاص بأكاديميتك.",
  "Answer website visitors in your academy's own Tawk.to chat.":
    "أجب زوار موقعك من دردشة Tawk.to الخاصة بأكاديميتك.",
  "Connect Academorix to the other apps you use, through signed webhooks.":
    "اربط أكاديموريكس بالتطبيقات الأخرى التي تستخدمها عبر webhooks موقعة.",
  "Signed events with retries and a delivery log, and an API from Business.":
    "أحداث موقعة مع إعادة المحاولة وسجل تسليم، وواجهة API من باقة Business.",
  "API from Business": "API من باقة Business",
  "By Academorix": "من أكاديموريكس",
  "{name}, {status}": "{name}، {status}",
  "{count} connections, one directory": "دليل واحد يضم {count} تكاملاً",
  "Does it work with Stripe, our texts, our calendar?":
    "هل يعمل مع Stripe ورسائلنا النصية وتقويمنا؟",
  "Yes, and each connection says what it does with your data and what it costs. Connect your own accounts from the console, and see what is live today and what is coming next.":
    "نعم، وكل ربط يوضح ماذا يفعل ببياناتك وكم يكلف. اربط حساباتك من لوحة التحكم، وتعرف على ما هو متاح اليوم وما هو قادم.",
  "How Apps works": "كيف يعمل Apps",
  "Providers an academy can connect, by what they do":
    "الجهات التي يمكن للأكاديمية ربطها، مرتبة حسب وظيفتها",
  Automation: "الأتمتة",
  "Live today: {count}": "متاح اليوم: {count}",
  "Coming: {count}": "قريباً: {count}",
  "Works with, not endorsed by": "يعمل مع هذه الجهات دون أن تزكيه",
  "How connections work": "كيف تعمل عمليات الربط",
  "What it costs, said first": "التكلفة واضحة من البداية",
  "Connecting your own Stripe, Unifonic, Twilio, WhatsApp or Footbar account costs nothing.":
    "ربط حسابك في Stripe أو Unifonic أو Twilio أو WhatsApp أو Footbar لا يكلف شيئاً.",
  "Told before, logged after": "نخبرك قبل الربط ونسجل بعده",
  "What it reads, what it changes and where it runs, in plain words.":
    "ماذا يقرأ وماذا يغير وأين يعمل، بكلمات واضحة.",
  "Yours to switch off": "لك أن توقفه متى شئت",
  "Disconnect any time. The screen says what stops and what stays.":
    "افصل الربط في أي وقت. وتوضح الشاشة ما يتوقف وما يبقى.",
  "Filter integrations": "تصفية التكاملات",
  View: "العرض",
  "Search integrations": "ابحث في التكاملات",
  "All categories": "كل الفئات",
  Category: "الفئة",
  "Show categories": "اعرض الفئات",
  Status: "الحالة",
  "All {count}": "الكل {count}",
  "Live {count}": "متاح {count}",
  "Coming {count}": "قريباً {count}",
  Categories: "الفئات",
  "Every connection here is built and kept up by Academorix.":
    "كل ربط هنا تبنيه أكاديموريكس وتتولى صيانته.",
  "Build your own": "ابن تكاملك الخاص",
  "Webhooks and the developer API are live. Send events to any tool, or read your own data.":
    "الـ webhooks وواجهة المطورين متاحة الآن. أرسل الأحداث إلى أي أداة، أو اقرأ بياناتك بنفسك.",
  "Developer tools": "أدوات المطورين",
  "No integration matches": "لا يوجد تكامل مطابق",
  "Try another name, or show every category.": "جرب اسماً آخر، أو اعرض كل الفئات.",
  "Show all integrations": "اعرض كل التكاملات",
  "{count} integrations shown": "عدد التكاملات المعروضة: {count}",
  "The same controls everywhere": "الضوابط نفسها في كل مكان",
  "Every connection is yours to read and switch off": "كل ربط يمكنك الاطلاع عليه وإيقافه",
  "Each connection's page says what it costs, and your provider bills you for its own service.":
    "صفحة كل ربط توضح كم يكلف، وتحاسبك الجهة المزودة على خدمتها.",
  "Each connection lists what it can read, what it can change, and where it is processed.":
    "يوضح كل ربط ما يمكنه قراءته وما يمكنه تغييره وأين تعالج البيانات.",
  "The audit log records who connected it and when.": "يسجل سجل التدقيق من أجرى الربط ومتى.",
  "Disconnecting shows what stops and what stays, before you confirm.":
    "عند فصل الربط يظهر ما يتوقف وما يبقى قبل أن تؤكد.",
  [`Apps that process data ${DL_EN.outside} need an owner's yes first, and name their country.`]: `التطبيقات التي تعالج البيانات ${DL_AR.outside} تحتاج أولاً إلى موافقة المالك، وتذكر اسم دولتها.`,
  "Children's details, medical notes, safeguarding cases and messages are never sent to an accounting or advertising connection.":
    "بيانات الأطفال والملاحظات الطبية وحالات الحماية والرسائل لا ترسل أبداً إلى ربط محاسبي أو إعلاني.",
  "A connector's own page: what it can see and change, who connected it, and what stops and what stays if it is disconnected":
    "صفحة الربط نفسه: ما يمكنه رؤيته وتغييره، ومن ربطه، وما يتوقف وما يبقى عند فصله",
  "A connector's own page in the console: what it can see, who connected it, and what happens on disconnect.":
    "صفحة الربط في لوحة التحكم: ما يمكنه رؤيته، ومن ربطه، وماذا يحدث عند الفصل.",
  "Not in the list": "غير موجود في القائمة",
  "A tool we do not list? You can still reach it": "أداة غير مدرجة لدينا؟ يمكنك الوصول إليها أيضاً",
  "Zapier and webhooks": "Zapier والـ webhooks",
  "Signed events on invoices, registrations and attendance go to Zapier or your own endpoint, with retries and a delivery log.":
    "تذهب الأحداث الموقعة عن الفواتير والتسجيلات والحضور إلى Zapier أو إلى نقطة الاستقبال الخاصة بك، مع إعادة المحاولة وسجل تسليم.",
  "The developer API": "واجهة المطورين",
  "Keys, a requests meter and private apps your academy builds. Included from Business, with {{plan:addon.developer_api.business.included}} requests a month.":
    "مفاتيح وعداد للطلبات وتطبيقات خاصة تبنيها أكاديميتك. مضمنة من باقة Business، مع {{plan:addon.developer_api.business.included}} طلب شهرياً.",
  "Tell us which tool": "أخبرنا بالأداة التي تحتاجها",
  "QuickBooks, Xero, Odoo, Google Calendar, Zendesk, Freshdesk and Tawk.to are on the way because academies asked. Write to hello@academorix.com with the tool you need.":
    "QuickBooks وXero وOdoo وGoogle Calendar وZendesk وFreshdesk وTawk.to قادمة لأن الأكاديميات طلبتها. اكتب إلى hello@academorix.com بالأداة التي تحتاجها.",
  "Suggest an integration": "اقترح تكاملاً",
  "Keep exploring the platform": "واصل استكشاف المنصة",
  "Your tools, connected.": "أدواتك، مترابطة.",
  "Start the trial, connect Stripe and your own text and WhatsApp accounts, and add the rest as it arrives.":
    "ابدأ التجربة، واربط Stripe وحساباتك للرسائل النصية وWhatsApp، وأضف الباقي عند توفره.",
  "The trial needs no card. Prices exclude VAT; VAT is added where the law requires it.":
    "التجربة لا تحتاج إلى بطاقة. الأسعار لا تشمل ضريبة القيمة المضافة؛ تُضاف الضريبة حيث يفرضها القانون.",
  "Stripe integration: Get paid by card, straight to your bank":
    "تكامل Stripe: استلم المدفوعات بالبطاقة مباشرة في حسابك البنكي",
  "Take card payments from families and get paid out to your bank. What it does with your data, how to connect it, and the questions academies ask.":
    "استلم مدفوعات العائلات بالبطاقة وحولها إلى حسابك البنكي. ماذا يفعل ببياناتك، وكيف تربطه، وأسئلة الأكاديميات.",
  "All integrations": "كل التكاملات",
  "Payments · built by Academorix": "المدفوعات · من تطوير أكاديموريكس",
  "Get paid by card, straight to your bank": "استلم المدفوعات بالبطاقة مباشرة في حسابك البنكي",
  "Connect your own Stripe account and families pay invoices and the shop by card, Apple Pay or Google Pay, with payouts to your bank account.":
    "اربط حسابك في Stripe وستدفع العائلات الفواتير والمتجر بالبطاقة أو Apple Pay أو Google Pay، مع تحويل المبالغ إلى حسابك البنكي.",
  "Stripe for Academorix": "Stripe مع أكاديموريكس",
  "What it does": "ماذا يفعل",
  "Card, Apple Pay and Google Pay payments on invoices and the shop":
    "الدفع بالبطاقة وApple Pay وGoogle Pay على الفواتير والمتجر",
  "Payouts to your bank account": "تحويل المبالغ إلى حسابك البنكي",
  "Refunds and disputes in the console": "الاستردادات والنزاعات في لوحة التحكم",
  "What it can see": "ماذا يمكنه أن يرى",
  "Each payment's amount, currency and reference ids; no payer names or emails are sent":
    "مبلغ كل دفعة وعملتها ومعرفات المرجع؛ ولا ترسل أسماء الدافعين أو بريدهم الإلكتروني",
  "Your academy's business and bank details, held by Stripe":
    "بيانات نشاط أكاديميتك وبياناتها البنكية، لدى Stripe",
  "Does it cost anything?": "هل يكلف شيئاً؟",
  "No. Connecting is free on every plan. Stripe bills you for its own service.":
    "لا. الربط مجاني في كل الباقات، وتحاسبك Stripe على خدمتها.",
  "What stops if I disconnect?": "ماذا يتوقف إذا فصلت الربط؟",
  "Card and wallet payments on invoices and the shop, and new payouts to your bank.":
    "الدفع بالبطاقة والمحافظ الرقمية على الفواتير والمتجر، والتحويلات الجديدة إلى حسابك البنكي.",
  "What is kept?": "ماذا يبقى؟",
  "Invoices, payments already taken, refunds and payout history stay in Academorix. Your Stripe account itself is not deleted.":
    "تبقى في أكاديموريكس الفواتير والدفعات المستلمة والاستردادات وسجل التحويلات. ولا يحذف حسابك في Stripe نفسه.",
  "About this integration": "عن هذا التكامل",
  "Built by": "من تطوير",
  "Every plan. Free to connect and never metered": "كل الباقات. الربط مجاني وبلا عداد",
  "Live today": "متاح اليوم",
  "All payments apps": "كل تطبيقات المدفوعات",
  "You may also like": "قد يعجبك أيضاً",
  "Browse all integrations": "تصفح كل التكاملات",
  "Keep exploring integrations": "واصل استكشاف التكاملات",
  "Webhooks and API": "الـ webhooks وواجهة API",
  Unifonic: "Unifonic",
  "Unifonic integration: Texts under your own sender name":
    "تكامل Unifonic: رسائل نصية باسم المرسل الخاص بك",
  "Send texts under your own sender name through your Unifonic account. What it does with your data, how to connect it, and the questions academies ask.":
    "أرسل رسائل نصية باسم المرسل الخاص بك عبر حسابك في Unifonic. ماذا يفعل ببياناتك، وكيف تربطه، وأسئلة الأكاديميات.",
  "Messaging · built by Academorix": "المراسلة · من تطوير أكاديموريكس",
  "Texts under your own sender name": "رسائل نصية باسم المرسل الخاص بك",
  "Send SMS through Unifonic, on our account or yours: campaigns and reminders go out under your academy's own sender name.":
    "أرسل رسائل SMS عبر Unifonic، من حسابنا أو من حسابك: تخرج الحملات والتذكيرات باسم المرسل الخاص بأكاديميتك.",
  "Unifonic for Academorix": "Unifonic مع أكاديموريكس",
  "SMS as a channel for campaigns and reminders": "SMS كقناة للحملات والتذكيرات",
  "Your own sender name": "اسم المرسل الخاص بك",
  "The recipient's phone number and the message text": "رقم هاتف المستلم ونص الرسالة",
  "No other personal details are sent": "لا ترسل أي بيانات شخصية أخرى",
  "No. Connecting is free on every plan. Unifonic bills you for its own service.":
    "لا. الربط مجاني في كل الباقات، وتحاسبك Unifonic على خدمتها.",
  "SMS stops as a channel: campaigns and reminders go by email, push and in-app only.":
    "تتوقف SMS كقناة: تصل الحملات والتذكيرات بالبريد الإلكتروني والإشعارات وداخل التطبيق فقط.",
  "The delivery log and campaign reports stay. Your own provider keys are deleted, never shown.":
    "يبقى سجل التسليم وتقارير الحملات. أما مفاتيح مزودك الخاصة فتحذف ولا تعرض أبداً.",
  "All messaging apps": "كل تطبيقات المراسلة",
  "Keep exploring messaging integrations": "واصل استكشاف تكاملات المراسلة",
  Twilio: "Twilio",
  "Twilio integration: Texts through your own Twilio account":
    "تكامل Twilio: رسائل نصية عبر حسابك في Twilio",
  "Send texts through your own Twilio account, billed by Twilio. What it does with your data, how to connect it, and the questions academies ask.":
    "أرسل رسائل نصية عبر حسابك في Twilio، وتحاسبك Twilio عليها. ماذا يفعل ببياناتك، وكيف تربطه، وأسئلة الأكاديميات.",
  "Texts through your own Twilio account": "رسائل نصية عبر حسابك في Twilio",
  "Send SMS through Twilio, on our account or yours. On yours, Twilio bills you for what you send.":
    "أرسل رسائل SMS عبر Twilio، من حسابنا أو من حسابك. وإن أرسلت من حسابك، تحاسبك Twilio على ما ترسله.",
  "Twilio for Academorix": "Twilio مع أكاديموريكس",
  "No. Connecting is free on every plan. Twilio bills you for its own service.":
    "لا. الربط مجاني في كل الباقات، وتحاسبك Twilio على خدمتها.",
  "WhatsApp integration: Message families where they read": "تكامل WhatsApp: راسل العائلات حيث تقرأ",
  "Message families on your own WhatsApp account, billed by Meta. What it does with your data, how to connect it, and the questions academies ask.":
    "راسل العائلات عبر حسابك في WhatsApp، وتحاسبك Meta عليه. ماذا يفعل ببياناتك، وكيف تربطه، وأسئلة الأكاديميات.",
  "Message families where they read": "راسل العائلات حيث تقرأ",
  "Reminders and announcements reach families on WhatsApp, on your own account, billed by Meta.":
    "تصل التذكيرات والإعلانات إلى العائلات على WhatsApp من حسابك، وتحاسبك Meta عليها.",
  "WhatsApp for Academorix": "WhatsApp مع أكاديموريكس",
  "Reminders and announcements on WhatsApp": "التذكيرات والإعلانات على WhatsApp",
  "Replies land in your inbox": "تصل الردود إلى صندوق الوارد لديك",
  "Not today. WhatsApp is not on sale yet, and nothing is charged before it opens.":
    "ليس الآن. WhatsApp لم يُطرح للبيع بعد، ولا يُحتسب أي مبلغ قبل إطلاقه.",
  "Resend integration: Email that reaches families": "تكامل Resend: بريد إلكتروني يصل إلى العائلات",
  "Email delivery for invoices, reminders and messages from your address. What it does with your data, how to connect it, and the questions academies ask.":
    "إرسال الفواتير والتذكيرات والرسائل بالبريد من عنوانك. ماذا يفعل ببياناتك، وكيف تربطه، وأسئلة الأكاديميات.",
  "Email that reaches families": "بريد إلكتروني يصل إلى العائلات",
  "Invoices, reminders and messages go out by email through Resend, with delivery and bounce reports. It is part of every plan.":
    "ترسل الفواتير والتذكيرات والرسائل بالبريد عبر Resend، مع تقارير التسليم والارتداد. وهو جزء من كل الباقات.",
  "Resend for Academorix": "Resend مع أكاديموريكس",
  "Email from your own address": "بريد من عنوانك الخاص",
  "Delivery and bounce reports": "تقارير التسليم والارتداد",
  "Part of every plan": "جزء من كل الباقات",
  QuickBooks: "QuickBooks",
  "QuickBooks integration: Stop retyping invoices into QuickBooks":
    "تكامل QuickBooks: كفى إعادة كتابة الفواتير في QuickBooks",
  "Post invoices and payments to your QuickBooks books as they happen. What it does with your data, what is coming, and the questions academies ask.":
    "ترحل الفواتير والمدفوعات إلى دفاترك في QuickBooks فور حدوثها. ماذا يفعل ببياناتك، وما القادم، وأسئلة الأكاديميات.",
  "Accounting · built by Academorix": "المحاسبة · من تطوير أكاديموريكس",
  "Stop retyping invoices into QuickBooks": "كفى إعادة كتابة الفواتير في QuickBooks",
  "Month end should not mean copying invoices into a second system. Connect your QuickBooks account and every invoice, payment and refund reaches your books as it happens, with the branch it belongs to.":
    "لا ينبغي أن يعني إقفال الشهر نسخ الفواتير إلى نظام ثان. اربط حسابك في QuickBooks لتصل كل فاتورة ودفعة واسترداد إلى دفاترك فور حدوثها، مع الفرع الذي تتبع له.",
  "Posts to your books": "يرحل إلى دفاترك",
  "The QuickBooks sync log: invoices, payments and refunds posted, and one invoice waiting for a tax code":
    "سجل مزامنة QuickBooks: فواتير ومدفوعات واستردادات مرحلة، وفاتورة واحدة تنتظر رمزاً ضريبياً",
  "Family invoice": "فاتورة العائلة",
  "INV-2026-1208": "INV-2026-1208",
  "Training fees": "رسوم التدريب",
  "AED 285.00": "AED 285.00",
  "AED 30.00": "AED 30.00",
  Total: "الإجمالي",
  "AED 315.00": "AED 315.00",
  "Posted as INV-3381": "رحلت باسم INV-3381",
  "in QuickBooks, 09:12": "في QuickBooks، 09:12",
  "A family invoice of AED 315.00 posted to QuickBooks":
    "فاتورة عائلة بقيمة AED 315.00 رحلت إلى QuickBooks",
  "Sync log": "سجل المزامنة",
  "The QuickBooks sync log: three posted, one waiting for a tax code":
    "سجل مزامنة QuickBooks: ثلاثة رحلت وواحد ينتظر رمزاً ضريبياً",
  "Invoice · AED 315.00": "فاتورة · AED 315.00",
  Posted: "رحلت",
  "PAY-2026-4410": "PAY-2026-4410",
  "Card payment · AED 578.88": "دفعة بالبطاقة · AED 578.88",
  "RF-2026-0044": "RF-2026-0044",
  "Refund · AED 225.00": "استرداد · AED 225.00",
  "INV-2026-1220": "INV-2026-1220",
  "Invoice · AED 1,078.88": "فاتورة · AED 1,078.88",
  "Needs a tax code": "يحتاج إلى رمز ضريبي",
  "QuickBooks for Academorix": "QuickBooks مع أكاديموريكس",
  "Month end should not mean copying invoices into a second system. Connect your own QuickBooks account and Academorix posts each invoice, card payment, refund and credit note to your books as it happens, with the VAT lines and the branch it belongs to.":
    "لا ينبغي أن يعني إقفال الشهر نسخ الفواتير إلى نظام ثان. اربط حسابك في QuickBooks وسترحل أكاديموريكس كل فاتورة ودفعة بالبطاقة واسترداد وإشعار دائن إلى دفاترك فور حدوثها، مع بنود ضريبة القيمة المضافة والفرع الذي تتبع له.",
  "Your finance team sees on every invoice what reached QuickBooks. Anything that cannot post is flagged with the reason, so the books and the academy agree on the day you close.":
    "يرى فريقك المالي في كل فاتورة ما وصل إلى QuickBooks. وما تعذر ترحيله يعلم مع السبب، فتتطابق الدفاتر مع الأكاديمية يوم الإقفال.",
  "What syncs": "ما الذي يزامن",
  "What syncs between Academorix and QuickBooks": "ما الذي يزامن بين أكاديموريكس وQuickBooks",
  "In Academorix": "في أكاديموريكس",
  "In QuickBooks": "في QuickBooks",
  When: "متى",
  "Family invoices": "فواتير العائلات",
  Invoices: "الفواتير",
  "Posted within minutes of being issued": "ترحل خلال دقائق من إصدارها",
  "Card payments": "المدفوعات بالبطاقة",
  "Matched to their invoice": "تطابق مع فواتيرها",
  "Refunds and credit notes": "الاستردادات والإشعارات الدائنة",
  "Credit memos": "مذكرات الائتمان",
  "Posted with the original invoice": "ترحل مع الفاتورة الأصلية",
  "Payouts on the way": "التحويلات في الطريق",
  "Bank deposits": "الإيداعات البنكية",
  "Reconciled automatically": "تسوى تلقائياً",
  "The payer's billing name": "اسم الدافع في الفاتورة",
  Customer: "العميل",
  "Matched, never a child's name": "يطابق، ولا يكون اسم طفل أبداً",
  Locations: "المواقع",
  "Each branch posts to its own location": "يرحل كل فرع إلى موقعه الخاص",
  "VAT lines": "بنود ضريبة القيمة المضافة",
  "Tax codes": "الرموز الضريبية",
  "One code per rate and branch, mapped once": "رمز واحد لكل نسبة وفرع، يربط مرة واحدة",
  "What never leaves Academorix": "ما لا يغادر أكاديموريكس أبداً",
  "Athletes' details, medical notes, safeguarding cases or messages":
    "بيانات اللاعبين أو ملاحظاتهم الطبية أو حالات الحماية أو الرسائل",
  "Bank numbers, and it can never move money": "الأرقام البنكية، ولا يمكنه أبداً تحريك الأموال",
  "Anything outside the invoices, payments and branches you mapped":
    "أي شيء خارج الفواتير والمدفوعات والفروع التي ربطتها",
  "Mapping Academorix fee types to QuickBooks accounts and tax codes":
    "ربط أنواع الرسوم في أكاديموريكس بحسابات QuickBooks ورموزها الضريبية",
  "Accounts and tax: map each fee type to an account once.":
    "الحسابات والضريبة: اربط كل نوع رسوم بحساب مرة واحدة.",
  "Set up in five steps": "الإعداد في خمس خطوات",
  "Open Apps, Accounting and choose QuickBooks": "افتح التطبيقات ثم المحاسبة واختر QuickBooks",
  "Finance staff can ask for it. The request waits for an owner.":
    "يستطيع موظفو المالية طلبه، ويبقى الطلب بانتظار المالك.",
  [`An owner allows apps ${DL_EN.outside}, once`]: `يسمح المالك بالتطبيقات ${DL_AR.outside}، مرة واحدة`,
  "QuickBooks processes data in the United States, so Academorix asks first and names the country.":
    "تعالج QuickBooks البيانات في الولايات المتحدة، لذا تسأل أكاديموريكس أولاً وتذكر اسم الدولة.",
  "Sign in on QuickBooks' own page": "سجل الدخول في صفحة QuickBooks نفسها",
  "You pick the company. Academorix never sees your QuickBooks password.":
    "أنت تختار الشركة. ولا ترى أكاديموريكس كلمة مرور QuickBooks أبداً.",
  "Map your accounts and tax codes": "اربط حساباتك ورموزك الضريبية",
  "Training fees, registration fees, discounts and card fees each point to an account of yours, one tax code per rate and branch.":
    "كل من رسوم التدريب والتسجيل والخصومات ورسوم البطاقات يرتبط بحساب لديك، مع رمز ضريبي واحد لكل نسبة وفرع.",
  "Watch the sync log": "تابع سجل المزامنة",
  "Anything that cannot post is flagged with the reason, like a missing tax code. Fix it and press Retry.":
    "ما تعذر ترحيله يعلم مع السبب، مثل رمز ضريبي ناقص. صححه ثم اضغط «إعادة المحاولة».",
  "No. Accounting is free to connect on every plan. QuickBooks bills you for itself.":
    "لا. ربط المحاسبة مجاني في كل الباقات، وتحاسبك QuickBooks على خدمتها.",
  "Can I switch to another provider later?": "هل أستطيع التحويل إلى مزود آخر لاحقاً؟",
  "One provider is connected at a time. Switching keeps everything already posted, and new records go to the new provider from the moment it connects.":
    "يربط مزود واحد في كل مرة. وعند التحويل يبقى كل ما رحل سابقاً، وتذهب السجلات الجديدة إلى المزود الجديد من لحظة ربطه.",
  "Where does the data go?": "إلى أين تذهب البيانات؟",
  [`Academorix stores your records ${DL_EN.short}. QuickBooks processes what it receives in the United States, which is why an owner allows it first.`]: `تخزّن أكاديموريكس سجلاتك ${DL_AR.short}. وتعالج QuickBooks ما تتلقاه في الولايات المتحدة، ولهذا يوافق المالك أولاً.`,
  "Can it move money?": "هل يستطيع تحريك الأموال؟",
  "Never. It posts records to your books and cannot touch a bank account.":
    "أبداً. إنه يرحل السجلات إلى دفاترك ولا يستطيع الوصول إلى أي حساب بنكي.",
  "Coming. It appears in Apps when it ships": "قريباً. يظهر في التطبيقات عند إطلاقه",
  "Connects by": "طريقة الربط",
  "Signing in on QuickBooks' own page": "تسجيل الدخول في صفحة QuickBooks نفسها",
  "Data sent": "البيانات المرسلة",
  "Amounts, dates, VAT lines, the payer's billing name, branch names":
    "المبالغ والتواريخ وبنود ضريبة القيمة المضافة واسم الدافع في الفاتورة وأسماء الفروع",
  "Processed in": "مكان المعالجة",
  "United States, after an owner allows it": "الولايات المتحدة، بعد موافقة المالك",
  "Works instead": "البديل",
  "Xero or Odoo, one provider at a time": "Xero أو Odoo، مزود واحد في كل مرة",
  "All accounting apps": "كل تطبيقات المحاسبة",
  "Keep exploring accounting integrations": "واصل استكشاف تكاملات المحاسبة",
  Odoo: "Odoo",
  Xero: "Xero",
  "Books that balance.": "دفاتر متوازنة.",
  "Start the trial and connect Stripe today. QuickBooks, Xero and Odoo arrive as accounting apps in Apps.":
    "ابدأ التجربة واربط Stripe اليوم. وتصل QuickBooks وXero وOdoo كتطبيقات محاسبة ضمن التطبيقات.",
  "Xero integration: Stop retyping invoices into Xero":
    "تكامل Xero: كفى إعادة كتابة الفواتير في Xero",
  "Post invoices and payments to your Xero books as they happen. What it does with your data, what is coming, and the questions academies ask.":
    "ترحل الفواتير والمدفوعات إلى دفاترك في Xero فور حدوثها. ماذا يفعل ببياناتك، وما القادم، وأسئلة الأكاديميات.",
  "Stop retyping invoices into Xero": "كفى إعادة كتابة الفواتير في Xero",
  "Month end should not mean copying invoices into a second system. Connect your Xero account and every invoice, payment and refund reaches your books as it happens, with the branch it belongs to.":
    "لا ينبغي أن يعني إقفال الشهر نسخ الفواتير إلى نظام ثان. اربط حسابك في Xero لتصل كل فاتورة ودفعة واسترداد إلى دفاترك فور حدوثها، مع الفرع الذي تتبع له.",
  "Xero for Academorix": "Xero مع أكاديموريكس",
  "Month end should not mean copying invoices into a second system. Connect your own Xero account and Academorix posts each invoice, card payment, refund and credit note to your books as it happens, with the VAT lines and the branch it belongs to.":
    "لا ينبغي أن يعني إقفال الشهر نسخ الفواتير إلى نظام ثان. اربط حسابك في Xero وسترحل أكاديموريكس كل فاتورة ودفعة بالبطاقة واسترداد وإشعار دائن إلى دفاترك فور حدوثها، مع بنود ضريبة القيمة المضافة والفرع الذي تتبع له.",
  "Your finance team sees on every invoice what reached Xero. Anything that cannot post is flagged with the reason, so the books and the academy agree on the day you close.":
    "يرى فريقك المالي في كل فاتورة ما وصل إلى Xero. وما تعذر ترحيله يعلم مع السبب، فتتطابق الدفاتر مع الأكاديمية يوم الإقفال.",
  "Invoices and payments posted to your ledger": "الفواتير والمدفوعات مرحلة إلى دفترك",
  "Payouts reconciled automatically": "التحويلات تسوى تلقائياً",
  "Open Apps, Accounting and choose Xero": "افتح التطبيقات ثم المحاسبة واختر Xero",
  "Academorix asks first and names the country where Xero processes data.":
    "تسأل أكاديموريكس أولاً وتذكر الدولة التي تعالج فيها Xero البيانات.",
  "Sign in on Xero's own page": "سجل الدخول في صفحة Xero نفسها",
  "You pick the company. Academorix never sees your Xero password.":
    "أنت تختار الشركة. ولا ترى أكاديموريكس كلمة مرور Xero أبداً.",
  "No. Accounting is free to connect on every plan. Xero bills you for itself.":
    "لا. ربط المحاسبة مجاني في كل الباقات، وتحاسبك Xero على خدمتها.",
  [`Academorix stores your records ${DL_EN.short}. Xero processes what it receives in its own country, which an owner allows first.`]: `تخزّن أكاديموريكس سجلاتك ${DL_AR.short}. وتعالج Xero ما تتلقاه في دولتها، ولهذا يوافق المالك أولاً.`,
  "Signing in on Xero's own page": "تسجيل الدخول في صفحة Xero نفسها",
  "QuickBooks or Odoo, one provider at a time": "QuickBooks أو Odoo، مزود واحد في كل مرة",
  "Odoo integration: Stop retyping invoices into Odoo":
    "تكامل Odoo: كفى إعادة كتابة الفواتير في Odoo",
  "Post invoices and payments to your Odoo books as they happen. What it does with your data, what is coming, and the questions academies ask.":
    "ترحل الفواتير والمدفوعات إلى دفاترك في Odoo فور حدوثها. ماذا يفعل ببياناتك، وما القادم، وأسئلة الأكاديميات.",
  "Stop retyping invoices into Odoo": "كفى إعادة كتابة الفواتير في Odoo",
  "Month end should not mean copying invoices into a second system. Connect your Odoo account and every invoice, payment and refund reaches your books as it happens, with the branch it belongs to.":
    "لا ينبغي أن يعني إقفال الشهر نسخ الفواتير إلى نظام ثان. اربط حسابك في Odoo لتصل كل فاتورة ودفعة واسترداد إلى دفاترك فور حدوثها، مع الفرع الذي تتبع له.",
  "Odoo for Academorix": "Odoo مع أكاديموريكس",
  "Month end should not mean copying invoices into a second system. Connect your own Odoo account and Academorix posts each invoice, card payment, refund and credit note to your books as it happens, with the VAT lines and the branch it belongs to.":
    "لا ينبغي أن يعني إقفال الشهر نسخ الفواتير إلى نظام ثان. اربط حسابك في Odoo وسترحل أكاديموريكس كل فاتورة ودفعة بالبطاقة واسترداد وإشعار دائن إلى دفاترك فور حدوثها، مع بنود ضريبة القيمة المضافة والفرع الذي تتبع له.",
  "Your finance team sees on every invoice what reached Odoo. Anything that cannot post is flagged with the reason, so the books and the academy agree on the day you close.":
    "يرى فريقك المالي في كل فاتورة ما وصل إلى Odoo. وما تعذر ترحيله يعلم مع السبب، فتتطابق الدفاتر مع الأكاديمية يوم الإقفال.",
  "Open Apps, Accounting and choose Odoo": "افتح التطبيقات ثم المحاسبة واختر Odoo",
  "Academorix asks first and names the country where Odoo processes data.":
    "تسأل أكاديموريكس أولاً وتذكر الدولة التي تعالج فيها Odoo البيانات.",
  "Sign in on Odoo's own page": "سجل الدخول في صفحة Odoo نفسها",
  "You pick the company. Academorix never sees your Odoo password.":
    "أنت تختار الشركة. ولا ترى أكاديموريكس كلمة مرور Odoo أبداً.",
  "No. Accounting is free to connect on every plan. Odoo bills you for itself.":
    "لا. ربط المحاسبة مجاني في كل الباقات، وتحاسبك Odoo على خدمتها.",
  [`Academorix stores your records ${DL_EN.short}. Odoo processes what it receives in its own country, which an owner allows first.`]: `تخزّن أكاديموريكس سجلاتك ${DL_AR.short}. وتعالج Odoo ما تتلقاه في دولتها، ولهذا يوافق المالك أولاً.`,
  "Signing in on Odoo's own page": "تسجيل الدخول في صفحة Odoo نفسها",
  "QuickBooks or Xero, one provider at a time": "QuickBooks أو Xero، مزود واحد في كل مرة",
  "Google Calendar: Sessions in the calendars people already open":
    "Google Calendar: الحصص في التقويمات التي يفتحها الناس أصلاً",
  "Sessions in the calendar staff and families already open. Outlook follows. What it does with your data, what is coming, and the questions academies ask.":
    "الحصص في التقويم الذي يفتحه الموظفون والعائلات أصلاً. وسيتبعه Outlook. ماذا يفعل ببياناتك، وما القادم، وأسئلة الأكاديميات.",
  "Calendar · built by Academorix": "التقويم · من تطوير أكاديموريكس",
  "Sessions in the calendars people already open": "الحصص في التقويمات التي يفتحها الناس أصلاً",
  "Sync sessions with coaches' Google calendars, and see their busy times on the academy agenda. Outlook follows.":
    "زامن الحصص مع تقويمات Google الخاصة بالمدربين، وشاهد أوقات انشغالهم في جدول الأكاديمية. وسيتبعه Outlook.",
  "Google Calendar for Academorix": "Google Calendar مع أكاديموريكس",
  "Sessions appear in each coach's own calendar": "تظهر الحصص في تقويم كل مدرب",
  "Coaches' busy times show on the academy agenda": "تظهر أوقات انشغال المدربين في جدول الأكاديمية",
  "Writes session time, title and venue to the coach's own calendar":
    "يكتب وقت الحصة وعنوانها ومكانها في تقويم المدرب",
  "Reads only free or busy times, never the coach's own events":
    "يقرأ أوقات الفراغ أو الانشغال فقط، ولا يقرأ أحداث المدرب الخاصة أبداً",
  "No. Connecting is free on every plan, and nothing is metered.":
    "لا. الربط مجاني في كل الباقات، ولا يُحتسب أي استخدام.",
  "Sessions stop appearing in coaches' calendars and their busy times leave the academy agenda.":
    "تتوقف الحصص عن الظهور في تقويمات المدربين، وتختفي أوقات انشغالهم من جدول الأكاديمية.",
  "Your schedule in Academorix is untouched. Events already written to a coach's calendar stay there until the coach removes them.":
    "يبقى جدولك في أكاديموريكس كما هو. وتبقى الأحداث المكتوبة سابقاً في تقويم المدرب إلى أن يحذفها بنفسه.",
  "All calendar apps": "كل تطبيقات التقويم",
  "Footbar integration: Measured sessions, with a guardian's yes":
    "تكامل Footbar: حصص مقيسة، بموافقة ولي الأمر",
  "Bring measured session data into athlete records, with a guardian's yes. What it does with your data, how to connect it, and the questions academies ask.":
    "أدخل بيانات الحصص المقيسة إلى ملفات اللاعبين، بموافقة ولي الأمر. ماذا يفعل ببياناتك، وكيف تربطه، وأسئلة الأكاديميات.",
  "Wearables · built by Academorix": "الأجهزة القابلة للارتداء · من تطوير أكاديموريكس",
  "Measured sessions, with a guardian's yes": "حصص مقيسة، بموافقة ولي الأمر",
  "Measured session data from Footbar trackers reaches athlete records only after a guardian has said yes.":
    "لا تصل بيانات الحصص المقيسة من أجهزة Footbar إلى ملفات اللاعبين إلا بعد موافقة ولي الأمر.",
  "Footbar for Academorix": "Footbar مع أكاديموريكس",
  "Distance, sprints, speeds and shots per session":
    "المسافة والانطلاقات والسرعات والتسديدات في كل حصة",
  "Team load over the weeks": "حمل الفريق على مدى الأسابيع",
  "PlayerCard suggestions a coach approves": "اقتراحات لبطاقة اللاعب يعتمدها المدرب",
  "Tracker sessions for football athletes whose guardian recorded consent":
    "حصص الأجهزة للاعبي كرة القدم الذين سجل أولياء أمورهم موافقتهم",
  "Birth date, height and weight from Footbar are dropped, never kept":
    "تاريخ الميلاد والطول والوزن القادمة من Footbar تسقط ولا تحفظ أبداً",
  "New tracker sessions stop syncing and the Footbar sign-in is removed for every athlete.":
    "تتوقف مزامنة حصص الأجهزة الجديدة، ويزال تسجيل الدخول إلى Footbar لكل لاعب.",
  "Sessions already imported are kept or deleted as your retention setting says. Guardian consent records stay.":
    "تحفظ الحصص المستوردة سابقاً أو تحذف وفق إعداد الاحتفاظ لديك. وتبقى سجلات موافقة أولياء الأمور.",
  "All wearables apps": "كل تطبيقات الأجهزة القابلة للارتداء",
  Meta: "Meta",
  "Meta integration: Find new families on Facebook and Instagram":
    "تكامل Meta: اعثر على عائلات جديدة على Facebook وInstagram",
  "Facebook and Instagram: audiences, lead forms and results from your console. What it does with your data, what is coming, and the questions academies ask.":
    "Facebook وInstagram: الجمهور ونماذج العملاء المحتملين والنتائج من لوحة التحكم. ماذا يفعل ببياناتك، وما القادم، وأسئلة الأكاديميات.",
  "Ads and social · built by Academorix": "الإعلانات والتواصل الاجتماعي · من تطوير أكاديموريكس",
  "Find new families on Facebook and Instagram": "اعثر على عائلات جديدة على Facebook وInstagram",
  "Meta for Academorix": "Meta مع أكاديموريكس",
  "Children's details, medical notes, safeguarding cases and messages are never sent to an advertising connection":
    "بيانات الأطفال والملاحظات الطبية وحالات الحماية والرسائل لا ترسل أبداً إلى ربط إعلاني",
  "All ads and social apps": "كل تطبيقات الإعلانات والتواصل الاجتماعي",
  TikTok: "TikTok",
  "TikTok integration: Reach families on TikTok": "تكامل TikTok: تواصل مع العائلات على TikTok",
  "Reach families on TikTok from the same ads app. What it does with your data, what is coming, and the questions academies ask.":
    "تواصل مع العائلات على TikTok من تطبيق الإعلانات نفسه. ماذا يفعل ببياناتك، وما القادم، وأسئلة الأكاديميات.",
  "Reach families on TikTok": "تواصل مع العائلات على TikTok",
  "Reach families on TikTok from the same ads app as Facebook and Instagram.":
    "تواصل مع العائلات على TikTok من تطبيق الإعلانات نفسه الذي تستخدمه لـ Facebook وInstagram.",
  "TikTok for Academorix": "TikTok مع أكاديموريكس",
  "UAE PASS": "UAE PASS",
  "UAE PASS integration: Sign in with UAE PASS": "تكامل UAE PASS: سجل الدخول عبر UAE PASS",
  "Let adults sign in with their UAE PASS. What it does with your data, how to connect it, and the questions academies ask.":
    "اسمح للبالغين بتسجيل الدخول عبر UAE PASS. ماذا يفعل ببياناتك، وكيف تربطه، وأسئلة الأكاديميات.",
  "Sign-in · built by Academorix": "تسجيل الدخول · من تطوير أكاديموريكس",
  "Sign in with UAE PASS": "سجل الدخول عبر UAE PASS",
  "Let adults sign in with their UAE PASS. A verified identity fills empty name fields in English and Arabic.":
    "اسمح للبالغين بتسجيل الدخول عبر UAE PASS. وتملأ الهوية الموثقة حقول الاسم الفارغة بالإنجليزية والعربية.",
  "UAE PASS for Academorix": "UAE PASS مع أكاديموريكس",
  "The Emirates ID number is never kept": "رقم الهوية الإماراتية لا يحفظ أبداً",
  "All sign-in apps": "كل تطبيقات تسجيل الدخول",
  "Support desks · built by Academorix": "مكاتب الدعم · من تطوير أكاديموريكس",
  "All support desks apps": "كل تطبيقات مكاتب الدعم",
  "Keep exploring support desks integrations": "واصل استكشاف تكاملات مكاتب الدعم",
  "Tawk.to": "Tawk.to",
  Zendesk: "Zendesk",
  "Zendesk integration: Answer families from your own Zendesk":
    "تكامل Zendesk: أجب العائلات من Zendesk الخاص بك",
  "Turn families' questions into tickets in your academy's own Zendesk. What it does with your data, what is coming, and the questions academies ask.":
    "حول أسئلة العائلات إلى تذاكر في Zendesk الخاص بأكاديميتك. ماذا يفعل ببياناتك، وما القادم، وأسئلة الأكاديميات.",
  "Answer families from your own Zendesk": "أجب العائلات من Zendesk الخاص بك",
  "Zendesk for Academorix": "Zendesk مع أكاديموريكس",
  Freshdesk: "Freshdesk",
  "Freshdesk integration: Answer families from your own Freshdesk":
    "تكامل Freshdesk: أجب العائلات من Freshdesk الخاص بك",
  "Turn families' questions into tickets in your academy's own Freshdesk. What it does with your data, what is coming, and the questions academies ask.":
    "حول أسئلة العائلات إلى تذاكر في Freshdesk الخاص بأكاديميتك. ماذا يفعل ببياناتك، وما القادم، وأسئلة الأكاديميات.",
  "Answer families from your own Freshdesk": "أجب العائلات من Freshdesk الخاص بك",
  "Freshdesk for Academorix": "Freshdesk مع أكاديموريكس",
  "Tawk.to integration: Answer families from your own Tawk.to":
    "تكامل Tawk.to: أجب العائلات من Tawk.to الخاص بك",
  "Answer website visitors in your academy's own Tawk.to chat. What it does with your data, what is coming, and the questions academies ask.":
    "أجب زوار موقعك من دردشة Tawk.to الخاصة بأكاديميتك. ماذا يفعل ببياناتك، وما القادم، وأسئلة الأكاديميات.",
  "Answer families from your own Tawk.to": "أجب العائلات من Tawk.to الخاص بك",
  "Tawk.to for Academorix": "Tawk.to مع أكاديموريكس",
  Zapier: "Zapier",
  "Zapier integration: Connect Academorix to the apps you use":
    "تكامل Zapier: اربط أكاديموريكس بالتطبيقات التي تستخدمها",
  "Connect Academorix to the other apps you use, through signed webhooks. What it does with your data, how to connect it, and the questions academies ask.":
    "اربط أكاديموريكس بالتطبيقات الأخرى التي تستخدمها عبر webhooks موقعة. ماذا يفعل ببياناتك، وكيف تربطه، وأسئلة الأكاديميات.",
  "Automation and developers · built by Academorix": "الأتمتة والمطورون · من تطوير أكاديموريكس",
  "Connect Academorix to the apps you use": "اربط أكاديموريكس بالتطبيقات التي تستخدمها",
  "Send academy events to Zapier through signed webhooks, and on to the other apps you use.":
    "أرسل أحداث الأكاديمية إلى Zapier عبر webhooks موقعة، ومنه إلى التطبيقات الأخرى التي تستخدمها.",
  "Zapier for Academorix": "Zapier مع أكاديموريكس",
  "Signed events when records change": "أحداث موقعة عند تغير السجلات",
  "Delivery log with replay": "سجل تسليم مع إعادة الإرسال",
  "Only the events each endpoint subscribes to": "فقط الأحداث التي تشترك فيها كل نقطة استقبال",
  "Every delivery is signed so your system can verify it": "كل عملية تسليم موقعة ليتحقق منها نظامك",
  "No. Connecting is free on every plan. Zapier bills you for its own service.":
    "لا. الربط مجاني في كل الباقات، وتحاسبك Zapier على خدمتها.",
  "Events stop going to the endpoints you remove or pause.":
    "تتوقف الأحداث عن الذهاب إلى نقاط الاستقبال التي تزيلها أو توقفها مؤقتاً.",
  "Academy data is untouched. The delivery log stays until it ages out.":
    "تبقى بيانات الأكاديمية كما هي. ويبقى سجل التسليم إلى أن ينتهي وقت الاحتفاظ به.",
  "All automation and developers apps": "كل تطبيقات الأتمتة والمطورين",
  "Webhooks and API integration: Your events, your tools":
    "تكامل الـ webhooks وواجهة API: أحداثك، وأدواتك",
  "Signed events with retries and a delivery log, and an API from Business. What it does with your data, how to connect it, and the questions academies ask.":
    "أحداث موقعة مع إعادة المحاولة وسجل تسليم، وواجهة API من باقة Business. ماذا يفعل ببياناتك، وكيف تربطه، وأسئلة الأكاديميات.",
  "Your events, your tools": "أحداثك، وأدواتك",
  "Send academy events to your own systems, with retries and a delivery log, and read your own data through the developer API. Included from Business, with {{plan:addon.developer_api.business.included}} requests a month.":
    "أرسل أحداث الأكاديمية إلى أنظمتك مع إعادة المحاولة وسجل تسليم، واقرأ بياناتك عبر واجهة المطورين. مضمنة من باقة Business، مع {{plan:addon.developer_api.business.included}} طلب شهرياً.",
  "Webhooks and API for Academorix": "الـ webhooks وواجهة API مع أكاديموريكس",
  // ACA-2280: the provider page's Connectors preview, sample screens, pricing and setup.
  "{name} in the console's Connectors: what it does and what it can access":
    "{name} في صفحة الروابط بلوحة التحكم: ماذا يفعل وما الذي يصل إليه",
  Connectors: "الروابط",
  Connected: "مرتبط",
  "What it can access": "ما الذي يصل إليه",
  "If you disconnect": "إذا ألغيت الربط",
  "What stops": "ما يتوقف",
  "Sample screens · an invented academy": "شاشات نموذجية · أكاديمية متخيلة",
  "A pay page: invoice INV-2026-1163 for the Al Zaabi family, AED 310.00, with Apple Pay and card":
    "صفحة دفع: الفاتورة INV-2026-1163 لعائلة الزعابي بمبلغ AED 310.00، مع Apple Pay والبطاقة",
  "Families pay from the link on the invoice, by card, Apple Pay or Google Pay.":
    "تدفع العائلات من الرابط الموجود في الفاتورة، بالبطاقة أو Apple Pay أو Google Pay.",
  "INV-2026-1163": "INV-2026-1163",
  "Zayd and Aisha Al Zaabi · November fees": "زايد وعائشة الزعابي · رسوم نوفمبر",
  "AED 310.00": "AED 310.00",
  "Pay with Apple Pay": "ادفع عبر Apple Pay",
  "Pay by card": "ادفع بالبطاقة",
  "Balance and payouts: AED 3,180.00 available today, one payout on the way and two paid":
    "الرصيد والتحويلات: AED 3,180.00 متاحة اليوم، وتحويل في الطريق وتحويلان مدفوعان",
  "The balance is worked out from your books and checked against Stripe each night.":
    "يُحسب الرصيد من دفاترك ويُطابق مع Stripe كل ليلة.",
  "Available today": "متاح اليوم",
  "AED 3,180.00": "AED 3,180.00",
  "16 Nov · On the way": "16 نوفمبر · في الطريق",
  "AED 9,420.00": "AED 9,420.00",
  "6 Nov · Paid": "6 نوفمبر · مدفوع",
  "AED 14,860.25": "AED 14,860.25",
  "30 Oct · Paid": "30 أكتوبر · مدفوع",
  "AED 8,915.50": "AED 8,915.50",
  "Paid to AE07 •••• 3456. Payouts are automatic.": "تُحوَّل إلى AE07 •••• 3456. التحويلات تلقائية.",
  "A refund of AED 600.00 on a paid invoice, sent to a second person because it is over AED 500.00":
    "استرداد AED 600.00 من فاتورة مدفوعة، أُرسل إلى شخص ثانٍ لأنه يتجاوز AED 500.00",
  "Refunds and disputes are handled in the console, on the invoice itself.":
    "تُعالج الاستردادات والنزاعات في لوحة التحكم، على الفاتورة نفسها.",
  "Issue refund": "إصدار استرداد",
  "INV-2026-1013 · Swim Level 2, term 1": "INV-2026-1013 · السباحة المستوى 2، الفصل 1",
  "Paid by card ending 4242": "مدفوعة ببطاقة تنتهي بـ 4242",
  "AED 1,350.00": "AED 1,350.00",
  "Amount to refund": "المبلغ المسترد",
  "AED 600.00": "AED 600.00",
  "Over AED 500.00, a second person approves.": "فوق AED 500.00 يوافق شخص ثانٍ.",
  "Send for approval": "أرسل للموافقة",
  "Families pay your academy directly through your own Stripe account: your academy appears on their card statements and handles VAT, refunds and disputes.":
    "تدفع العائلات لأكاديميتك مباشرة عبر حسابك في Stripe: يظهر اسم أكاديميتك في كشوف بطاقاتهم، وتتولى أكاديميتك ضريبة القيمة المضافة والاستردادات والنزاعات.",
  "Every payment lands on its invoice in Academorix, every payout lists the payments and fees it carries, and the balance is checked against Stripe each night.":
    "تصل كل دفعة إلى فاتورتها في أكاديموريكس، ويعرض كل تحويل الدفعات والرسوم التي يحملها، ويُطابق الرصيد مع Stripe كل ليلة.",
  "From invoice to payout: one family's November at an invented academy, sample data.":
    "من الفاتورة إلى التحويل: شهر نوفمبر لعائلة واحدة في أكاديمية متخيلة، بيانات نموذجية.",
  "Set up in four steps": "الإعداد في أربع خطوات",
  "Open Connectors and choose Stripe": "افتح الروابط واختر Stripe",
  "Online card payments switch on once your Stripe account is connected.":
    "يبدأ الدفع بالبطاقة عبر الإنترنت بمجرد ربط حسابك في Stripe.",
  "Create an account or link yours": "أنشئ حساباً أو اربط حسابك",
  "Create a new Stripe account (about ten minutes on Stripe's site) or link the one you already have.":
    "أنشئ حساباً جديداً في Stripe (نحو عشر دقائق على موقع Stripe) أو اربط الحساب الذي لديك.",
  "Answer what Stripe asks": "أجب عما تطلبه Stripe",
  "Stripe may need more details or review them first. The console says what it still needs.":
    "قد تحتاج Stripe إلى تفاصيل أكثر أو تراجعها أولاً. وتوضح لوحة التحكم ما لا يزال مطلوباً.",
  "Send invoices with a pay link": "أرسل الفواتير برابط دفع",
  "Families pay from their phone, and Stripe pays your balance out to your bank on its schedule.":
    "تدفع العائلات من هواتفها، وتحوّل Stripe رصيدك إلى بنكك وفق جدولها.",
  "Connecting Stripe is free on every plan and never metered. On each family card payment, Stripe takes its card processing fee and Academorix Pay keeps a small fee, lower on larger plans.":
    "ربط Stripe مجاني في كل الباقات ولا يُحتسب بالاستخدام. ومن كل دفعة بطاقة من عائلة تأخذ Stripe رسوم معالجة البطاقة ويحتفظ أكاديموريكس Pay برسوم صغيرة، أقل في الباقات الأكبر.",
  "Both fees appear on your payout statement, each on its own line. Prices exclude VAT; VAT is added where the law requires it.":
    "تظهر الرسوم في كشف التحويل، كلٌّ في سطره. الأسعار لا تشمل ضريبة القيمة المضافة؛ تُضاف الضريبة حيث يفرضها القانون.",
  "Connecting is free on every plan. Each card payment carries Stripe's processing fee and the Academorix Pay fee of your plan, shown above.":
    "الربط مجاني في كل الباقات. وتحمل كل دفعة بطاقة رسوم معالجة Stripe ورسوم أكاديموريكس Pay لباقتك، الموضحة أعلاه.",
  "Who is the seller?": "من هو البائع؟",
  "Your academy. Families pay you directly through your own Stripe account, and your academy handles VAT, refunds and disputes.":
    "أكاديميتك. تدفع لك العائلات مباشرة عبر حسابك في Stripe، وتتولى أكاديميتك ضريبة القيمة المضافة والاستردادات والنزاعات.",
  "Where do I see payouts?": "أين أرى التحويلات؟",
  "In the console, with the payments and fees of each payout. Bank details, disputes and Stripe statements are in your Stripe Dashboard.":
    "في لوحة التحكم، مع دفعات كل تحويل ورسومه. أما البيانات البنكية والنزاعات وكشوف Stripe ففي لوحة Stripe الخاصة بك.",
  "How Academorix Pay works": "كيف يعمل أكاديموريكس Pay",
  "Creating or linking your Stripe account on Stripe's site":
    "إنشاء حسابك في Stripe أو ربطه على موقع Stripe",
  "Each payment's amount, currency and reference ids": "مبلغ كل دفعة وعملتها ومعرّفات المرجع",
  "Invoices, the shop and Academorix Pay": "الفواتير والمتجر وأكاديموريكس Pay",
  Payouts: "التحويلات",
  "To your bank, on Stripe's schedule": "إلى بنكك، وفق جدول Stripe",
  "Coming soon. Nothing to set up yet.": "قريباً. لا شيء لإعداده بعد.",
  // Coming providers' questions (ACA-2280).
  "When can I use it?": "متى أستطيع استخدامه؟",
  "No. Connecting will be free on every plan.": "لا. سيكون الربط مجانياً في كل الباقات.",
  "When Meta ships, it appears in Apps in your console and you connect it there. There is nothing to set up before then.":
    "عند إطلاق Meta يظهر في التطبيقات في لوحة التحكم وتربطه من هناك. لا شيء لإعداده قبل ذلك.",
  "When TikTok ships, it appears in Apps in your console and you connect it there. There is nothing to set up before then.":
    "عند إطلاق TikTok يظهر في التطبيقات في لوحة التحكم وتربطه من هناك. لا شيء لإعداده قبل ذلك.",
  "When Zendesk ships, it appears in Apps in your console and you connect it there. There is nothing to set up before then.":
    "عند إطلاق Zendesk يظهر في التطبيقات في لوحة التحكم وتربطه من هناك. لا شيء لإعداده قبل ذلك.",
  "When Freshdesk ships, it appears in Apps in your console and you connect it there. There is nothing to set up before then.":
    "عند إطلاق Freshdesk يظهر في التطبيقات في لوحة التحكم وتربطه من هناك. لا شيء لإعداده قبل ذلك.",
  "When Tawk.to ships, it appears in Apps in your console and you connect it there. There is nothing to set up before then.":
    "عند إطلاق Tawk.to يظهر في التطبيقات في لوحة التحكم وتربطه من هناك. لا شيء لإعداده قبل ذلك.",
  // Meta and TikTok of the Ads connector while it is off sale (CTO 28 Nov): Coming, future tense.
  "Coming: Facebook and Instagram audiences, lead forms and results will reach your console.":
    "قريباً: ستصل جماهير Facebook وInstagram ونماذج العملاء المحتملين والنتائج إلى لوحة التحكم.",
  "Coming: TikTok will join Facebook and Instagram in the same Ads connector.":
    "قريباً: سينضم TikTok إلى Facebook وInstagram في موصّل الإعلانات نفسه.",
  "Coming: Facebook and Instagram audiences, lead forms and results will reach your console. What it does with your data, what is coming, and the questions academies ask.":
    "قريباً: ستصل جماهير Facebook وInstagram ونماذج العملاء المحتملين والنتائج إلى لوحة التحكم. ماذا يفعل ببياناتك، وما القادم، وأسئلة الأكاديميات.",
  "Coming: TikTok will join Facebook and Instagram in the same Ads connector. What it does with your data, what is coming, and the questions academies ask.":
    "قريباً: سينضم TikTok إلى Facebook وInstagram في موصّل الإعلانات نفسه. ماذا يفعل ببياناتك، وما القادم، وأسئلة الأكاديميات.",
  "Facebook and Instagram ads, coming to your console":
    "إعلانات Facebook وInstagram، قريباً في لوحة التحكم",
  "TikTok ads, coming to the same console": "إعلانات TikTok، قريباً في لوحة التحكم نفسها",
  "Meta integration: Facebook and Instagram ads, coming to your console":
    "تكامل Meta: إعلانات Facebook وInstagram، قريباً في لوحة التحكم",
  "TikTok integration: TikTok ads, coming to the same console":
    "تكامل TikTok: إعلانات TikTok، قريباً في لوحة التحكم نفسها",
  "The Ads connector will bring Facebook and Instagram audiences, lead forms and results into your console. It is not on sale yet, and nothing is charged before it opens.":
    "سيجلب موصّل الإعلانات جماهير Facebook وInstagram ونماذج العملاء المحتملين والنتائج إلى لوحة التحكم. وهو غير معروض للبيع بعد، ولا نحتسب أي رسوم قبل إطلاقه.",
  "The Ads connector will reach families on TikTok from the same place as Facebook and Instagram. It is not on sale yet, and nothing is charged before it opens.":
    "سيصل موصّل الإعلانات إلى العائلات على TikTok من المكان نفسه الذي تستخدمه لـ Facebook وInstagram. وهو غير معروض للبيع بعد، ولا نحتسب أي رسوم قبل إطلاقه.",
  "Children's details, medical notes, safeguarding cases and messages will never be sent to an advertising connection":
    "لن ترسل بيانات الأطفال والملاحظات الطبية وحالات الحماية والرسائل أبداً إلى ربط إعلاني",
  "When the Ads connector opens, it appears in Apps in your console and you connect your Meta account there. There is nothing to set up before then.":
    "عند إطلاق موصّل الإعلانات يظهر في التطبيقات في لوحة التحكم، وتربط حسابك في Meta من هناك. لا يوجد ما تعده قبل ذلك.",
  "When the Ads connector opens, it appears in Apps in your console and you connect your TikTok account there. There is nothing to set up before then.":
    "عند إطلاق موصّل الإعلانات يظهر في التطبيقات في لوحة التحكم، وتربط حسابك في TikTok من هناك. لا يوجد ما تعده قبل ذلك.",
  "Not today. The Ads connector is not on sale yet, and nothing is charged before it opens.":
    "ليس اليوم. موصّل الإعلانات غير معروض للبيع بعد، ولا نحتسب أي رسوم قبل إطلاقه.",
  "About the Ads connector": "عن موصّل الإعلانات",
  "Pro or higher, when it opens": "خطة Pro أو أعلى، عند إطلاقه",
  "The Ads connector is not on sale yet, and nothing is charged before it opens. The connections that are live today are in the directory.":
    "موصّل الإعلانات غير معروض للبيع بعد، ولا نحتسب أي رسوم قبل إطلاقه. والروابط المتاحة اليوم موجودة في الدليل.",
  "Prices exclude VAT; VAT is added where the law requires it.":
    "الأسعار لا تشمل ضريبة القيمة المضافة؛ تُضاف الضريبة حيث يفرضها القانون.",
  // The integrations hub (ACA-2609, boards AppsStoreHub v94). Drafted MSA, in the native-review queue.
  "{count} connections": "الروابط: {count}",
  "Yes, and each connection says what it does with your data. Connect your own accounts inside the apps, free on every plan, and see what is live today and what is coming.":
    "نعم، وكل ربط يوضح ماذا يفعل ببياناتك. اربط حساباتك الخاصة داخل التطبيقات، مجاناً في كل الباقات، واعرف ما هو متاح اليوم وما هو قادم.",
  "Every connection, by what it does": "كل ربط، بحسب ما يفعله",
  "Each one lives inside an app of the store, with its price and what it reads.":
    "كل ربط موجود داخل تطبيق من المتجر، مع سعره وما يقرؤه من بيانات.",
  "In the app: {app}.": "في تطبيق: {app}.",
  "Email delivery": "إرسال البريد الإلكتروني",

  "Support desk": "مكتب الدعم",
  // The hub's "not in the list" boxes, each drawn only where true (ACA-2609 r3). Drafted MSA.
  "Keys and a requests meter, to read your own data from your own tools. Included from Business, with 100,000 requests a month.":
    "مفاتيح وعداد للطلبات، لقراءة بياناتك من أدواتك الخاصة. مضمنة من باقة Business، مع 100,000 طلب شهرياً.",
  "Write to hello@academorix.com with the tool you need.":
    "اكتب إلى hello@academorix.com بالأداة التي تحتاجها.",
};

export const MARKS: Record<string, string> = {
  "Does it work with Stripe, our texts, our calendar?": "تقويمنا؟",
  "Every connection is yours to read and switch off": "الاطلاع عليه وإيقافه",
  "A tool we do not list? You can still reach it": "يمكنك الوصول إليها أيضاً",
  "Your tools, connected.": "مترابطة.",
  "Get paid by card, straight to your bank": "مباشرة في حسابك البنكي",
  "Texts under your own sender name": "باسم المرسل الخاص بك",
  "Texts through your own Twilio account": "حسابك في Twilio",
  "Message families where they read": "حيث تقرأ",
  "Email that reaches families": "يصل إلى العائلات",
  "Stop retyping invoices into QuickBooks": "في QuickBooks",
  "Books that balance.": "متوازنة.",
  "Stop retyping invoices into Xero": "في Xero",
  "Stop retyping invoices into Odoo": "في Odoo",
  "Sessions in the calendars people already open": "يفتحها الناس أصلاً",
  "Measured sessions, with a guardian's yes": "بموافقة ولي الأمر",
  "Find new families on Facebook and Instagram": "Facebook وInstagram",
  "Reach families on TikTok": "على TikTok",
  "Answer families from your own Zendesk": "Zendesk الخاص بك",
  "Answer families from your own Freshdesk": "Freshdesk الخاص بك",
  "Answer families from your own Tawk.to": "Tawk.to الخاص بك",
  "Connect Academorix to the apps you use": "بالتطبيقات التي تستخدمها",
  "Your events, your tools": "وأدواتك",
  "Facebook and Instagram ads, coming to your console": "قريباً في لوحة التحكم",
  "TikTok ads, coming to the same console": "قريباً في لوحة التحكم نفسها",
};
