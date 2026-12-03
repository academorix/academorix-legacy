import { DATA_LOCATION } from "@academorix/domain/company-facts";

const DL_EN = DATA_LOCATION.en;
const DL_AR = DATA_LOCATION.ar;

/**
 * Arabic for the "tours-run" area of the 2026-11 redesign. See `../index.ts` for the voice and the
 * rules. Only strings no other part of the dictionary has: the same English text never gets two
 * translations.
 */
export const STRINGS: Record<string, string> = {
  "Send texts through your own Unifonic or Twilio account. Connecting is free. WhatsApp follows.":
    "أرسل الرسائل النصية عبر حسابك على Unifonic أو Twilio. الربط مجاني. وواتساب يأتي لاحقاً.",
  "Send texts through your own Unifonic or Twilio account. Connecting is free. Your own WhatsApp account is coming.":
    "أرسل الرسائل النصية عبر حسابك على Unifonic أو Twilio. الربط مجاني. وربط حسابك على واتساب قادم قريباً.",
  "Memberships, session packs and pay as you go on one invoice per family, paid from the phone, with the money going to your own Stripe account.":
    "اشتراكات وباقات حصص والدفع لكل حصة في فاتورة واحدة لكل عائلة، تُدفع من الهاتف، وتصل الأموال إلى حسابك على Stripe.",
  "Fees paid, not chased": "رسوم تُدفع بلا مطاردة",
  "Month end used to mean WhatsApp reminders and a spreadsheet of who paid. Academorix Pay puts memberships, packs and pay as you go on one invoice per family, which parents settle from their phone, and the money goes to your own Stripe account.":
    "كان آخر الشهر يعني تذكيرات واتساب وجدول بيانات لمن دفع. مع أكاديموريكس Pay تجتمع الاشتراكات والباقات والدفع لكل حصة في فاتورة واحدة لكل عائلة، يسددها ولي الأمر من هاتفه، وتصل الأموال إلى حسابك على Stripe.",
  "Membership plans": "خطط الاشتراك",
  "Session packs": "باقات الحصص",
  "Pay as you go": "الدفع لكل حصة",
  "A parent pays an invoice on a phone while the money-in ledger on the console updates: the Al Zaabi family invoice turns to Paid":
    "ولي أمر يدفع فاتورة من هاتفه بينما يتحدّث سجل المقبوضات في الكونسول: فاتورة عائلة الزعابي تتحول إلى مدفوعة",
  "A parent pays an invoice on a phone and the academy ledger shows Paid":
    "ولي أمر يدفع فاتورة من هاتفه وسجل الأكاديمية يعرض أنها مدفوعة",
  "Three ways to bill, one engine": "ثلاث طرق للفوترة، ومحرك واحد",
  "Some families pay a monthly plan, some buy a pack of sessions, some pay as they go. Academorix Pay bills all three from the same engine, so a family with two children on two models still gets one invoice and one place to pay.":
    "بعض العائلات تدفع خطة شهرية، وبعضها يشتري باقة حصص، وبعضها يدفع لكل حصة. يفوتر أكاديموريكس Pay الثلاثة من المحرك نفسه، فتبقى للعائلة التي لديها طفلان بنموذجين فاتورة واحدة ومكان واحد للدفع.",
  "Memberships that renew themselves": "اشتراكات تتجدد من تلقاء نفسها",
  "Monthly or termly plans renew on their own, retry a failed card on a schedule and pause while a child is injured or frozen.":
    "تتجدد الخطط الشهرية أو الفصلية تلقائياً، وتعيد محاولة البطاقة المرفوضة وفق جدول، وتتوقف مؤقتاً حين يُصاب الطفل أو يُجمَّد اشتراكه.",
  "Membership plans for Football U10 Boys, Swim Level 2 and Karate Juniors with their monthly prices, and what happens when a card payment fails":
    "خطط الاشتراك لكرة القدم تحت 10 بنين والسباحة المستوى 2 وبراعم الكاراتيه مع أسعارها الشهرية، وما يحدث عند فشل دفع البطاقة",
  "Packs with credits and expiry": "باقات برصيد وصلاحية",
  "Families buy a block of sessions. Credits pay after plan sessions, and a credit comes back when they cancel in time.":
    "تشتري العائلات مجموعة حصص. يُخصم الرصيد بعد حصص الخطة، ويعود الرصيد إذا ألغت العائلة في الوقت المناسب.",
  "Session packs with their credits, validity and the programmes they cover, and how credits are used":
    "باقات الحصص مع رصيدها ومدة صلاحيتها والبرامج التي تغطيها وكيفية استخدام الرصيد",
  "Pay as you go, with approval": "الدفع لكل حصة، بموافقة",
  "An extra session is billed per session once staff approve it, inside the booking policy for that athlete.":
    "تُفوتر الحصة الإضافية لكل حصة بعد موافقة الموظفين، ضمن سياسة الحجز الخاصة بذلك اللاعب.",
  "An extra session request for Adam Clarke that needs approval, with plan sessions and pack credits used and the pay as you go price":
    "طلب حصة إضافية لآدم كلارك يحتاج إلى موافقة، مع حصص الخطة ورصيد الباقة المستخدمين وسعر الدفع لكل حصة",
  "Invoices and payment links": "الفواتير وروابط الدفع",
  "One invoice per family, paid from the phone": "فاتورة واحدة لكل عائلة، تُدفع من الهاتف",
  "Siblings share one invoice with the sibling rule applied, a PDF with VAT lines and a link that opens a pay page. Parents pay by card, Apple Pay or Google Pay, and reminders go out before and after the due date without anyone typing them.":
    "يتشارك الإخوة فاتورة واحدة تُطبَّق عليها قاعدة الإخوة، بصيغة PDF فيها بنود الضريبة ورابط يفتح صفحة الدفع. يدفع أولياء الأمور بالبطاقة أو Apple Pay أو Google Pay، وتصل التذكيرات قبل الاستحقاق وبعده دون أن يكتبها أحد.",
  "A family invoice, not four": "فاتورة عائلة واحدة، لا أربع",
  "Both children, the sibling discount and the VAT lines on one PDF, with the payment link on it.":
    "الطفلان وخصم الإخوة وبنود الضريبة في ملف PDF واحد، وعليه رابط الدفع.",
  "The family invoice for Fatima Al Zaabi with both children, the sibling rule, the VAT line, a part payment and the amount still to pay":
    "فاتورة العائلة لفاطمة الزعابي مع الطفلين وقاعدة الإخوة وبند الضريبة ودفعة جزئية والمبلغ المتبقي",
  "A pay page that needs no login": "صفحة دفع لا تحتاج إلى تسجيل دخول",
  "Parents open the link, read what they are paying for and pay. The receipt comes back with it.":
    "يفتح ولي الأمر الرابط، ويقرأ ما يدفعه ثم يدفع. ويصله الإيصال معه.",
  "The secure pay page for the invoice with Apple Pay and a card form":
    "صفحة الدفع الآمنة للفاتورة مع Apple Pay ونموذج البطاقة",
  "Part payments, refunds, disputes": "دفعات جزئية واستردادات ونزاعات",
  "Put it right where the invoice lives": "صحّح الأمر في مكان الفاتورة نفسه",
  "The pain.": "المشكلة.",
  "A parent pays half in cash. Another asks for a refund after moving away. A card payment is disputed with four days to answer.":
    "ولي أمر يدفع نصف المبلغ نقداً. وآخر يطلب استرداداً بعد انتقاله. ونزاع على دفعة بطاقة أمامك أربعة أيام للرد عليه.",
  "Every fix happens on the invoice itself, with a record of who did it and why, so the books and the family always agree.":
    "كل تصحيح يتم على الفاتورة نفسها، مع سجل بمن أجراه ولماذا، فتتفق الدفاتر والعائلة دائماً.",
  "Record a part payment and the reminders ask for the rest":
    "سجّل دفعة جزئية وستطلب التذكيرات الباقي",
  "Refund to the card or to wallet credit, with a credit note":
    "استرداد إلى البطاقة أو إلى رصيد المحفظة، مع إشعار دائن",
  "A second person approves a refund over AED 500.00":
    "شخص ثانٍ يوافق على أي استرداد فوق AED 500.00",
  "Answer a dispute with the register as evidence, before the deadline":
    "ردّ على النزاع بسجل الحضور دليلاً، قبل الموعد النهائي",
  "Issuing a refund of part of a paid invoice to the card or to wallet credit, sent to a second person for approval, and recording a part payment in cash":
    "إصدار استرداد لجزء من فاتورة مدفوعة إلى البطاقة أو إلى رصيد المحفظة، وإرساله إلى شخص ثانٍ للموافقة، وتسجيل دفعة جزئية نقداً",
  "Issuing a refund sent for approval, and recording a part payment":
    "إصدار استرداد وإرساله للموافقة، وتسجيل دفعة جزئية",
  Fees: "الرسوم",
  "What a card payment costs you": "كم تكلّفك دفعة البطاقة",
  "A small fee on each family card payment, lower on larger plans. It appears on your payout statement line by line, next to Stripe's own processing fee. Prices exclude VAT; VAT is added where the law requires it.":
    "رسم صغير على كل دفعة بطاقة من العائلات، ويقل في الخطط الأكبر. يظهر في كشف التحويلات بنداً بنداً، إلى جانب رسوم المعالجة من Stripe. الأسعار لا تشمل ضريبة القيمة المضافة؛ تُضاف الضريبة حيث يفرضها القانون.",
  "of each family card payment": "من كل دفعة بطاقة من العائلات",
  "Balance and payouts": "الرصيد والتحويلات",
  "See what reaches your bank, and why": "اعرف ما يصل إلى بنكك، ولماذا",
  "Card payments go to your own Stripe account and on to your bank automatically. Every payout lists its payments, the refunds taken off and the fees, and the balance is checked against Stripe each night.":
    "تذهب دفعات البطاقة إلى حسابك على Stripe ثم إلى بنكك تلقائياً. يعرض كل تحويل دفعاته والمبالغ المستردة منه والرسوم، ويُطابَق الرصيد مع Stripe كل ليلة.",
  "Payouts that explain themselves": "تحويلات تشرح نفسها",
  "Each payout lists its payments, refunds and fees, so the bank line matches the books.":
    "يعرض كل تحويل دفعاته واسترداداته ورسومه، فيطابق سطر البنك الدفاتر.",
  "Balance and payouts: the balance available today, checked against Stripe, and payouts on the way, paid and failed":
    "الرصيد والتحويلات: الرصيد المتاح اليوم ومطابقته مع Stripe، والتحويلات في الطريق والمدفوعة والفاشلة",
  "Family wallet credit": "رصيد محفظة العائلة",
  "Refunds to wallet, make-up credit and promotions sit in one balance, used first on the next invoice.":
    "الاستردادات إلى المحفظة ورصيد التعويض والعروض في رصيد واحد، يُستخدم أولاً في الفاتورة التالية.",
  "The Al Zaabi family wallet with a refund to wallet, make-up credit and credit used on an invoice":
    "محفظة عائلة الزعابي مع استرداد إلى المحفظة ورصيد تعويض ورصيد مستخدم في فاتورة",
  "Built for how you work": "مصمَّم لطريقة عملك",
  "Everything that touches a family's fees": "كل ما يمسّ رسوم العائلة",
  "Bill the way families pay": "فوتِر بالطريقة التي تدفع بها العائلات",
  "Membership plans with renewals and retries": "خطط اشتراك مع تجديد وإعادة محاولة",
  "Freeze and injury pause": "تجميد الاشتراك وإيقافه عند الإصابة",
  "Session packs with credit lots and expiry": "باقات حصص بدفعات رصيد وانتهاء صلاحية",
  "Pay as you go and extra sessions with approval": "الدفع لكل حصة والحصص الإضافية بموافقة",
  "Booking policies and entitlements per athlete": "سياسات الحجز والاستحقاقات لكل لاعب",
  "Sibling rule, promotions and promo codes": "قاعدة الإخوة والعروض ورموز الخصم",
  "Collect without chasing": "حصّل دون مطاردة",
  "One invoice per family, as a PDF with VAT lines":
    "فاتورة واحدة لكل عائلة، بصيغة PDF مع بنود الضريبة",
  "Payment links and a public invoice pay page": "روابط الدفع وصفحة عامة لدفع الفاتورة",
  "Reminders and dunning on a schedule": "تذكيرات ومتابعة للمتأخرات وفق جدول",
  "Late fees": "رسوم التأخير",
  "Part payments recorded by staff": "دفعات جزئية يسجّلها الموظفون",
  "What families read before they pay": "ما تقرؤه العائلات قبل أن تدفع",
  "Put mistakes right": "صحّح الأخطاء",
  "Refunds to the card or to wallet credit": "استردادات إلى البطاقة أو إلى رصيد المحفظة",
  "A second approver over AED 500.00": "موافق ثانٍ فوق AED 500.00",
  "A credit note with each refund": "إشعار دائن مع كل استرداد",
  "Disputes with a deadline and evidence": "نزاعات بموعد نهائي وأدلة",
  "Family wallet with expiry": "محفظة العائلة مع تاريخ انتهاء",
  "Registers and pickup never blocked by an unpaid invoice":
    "لا يتعطّل سجل الحضور ولا الاستلام بسبب فاتورة غير مدفوعة",
  "Get paid, and stay in order": "استلم أموالك وابقَ منظّماً",
  "Your own Stripe account, set up in four steps": "حسابك الخاص على Stripe، يُجهَّز في أربع خطوات",
  "Automatic payouts to your bank": "تحويلات تلقائية إلى بنكك",
  "Balance checked against Stripe each night": "الرصيد يُطابَق مع Stripe كل ليلة",
  "Schools: purchase orders and split billing": "المدارس: أوامر الشراء وتقسيم الفواتير",
  "E-invoices for Saudi Arabia (ZATCA)": "فواتير إلكترونية للسعودية (ZATCA)",
  "Tap to Pay on iPhone at the desk": "Tap to Pay على iPhone عند مكتب الاستقبال",
  "How November closes at Elite Sports Academy": "كيف يُقفل نوفمبر في Elite Sports Academy",
  "A family of two, one invoice": "عائلة من طفلين، وفاتورة واحدة",
  "Fatima Al Zaabi has two children in two programmes. Mariam, the academy admin, sees one invoice for both, part paid, with the next reminder already written.":
    "لدى فاطمة الزعابي طفلان في برنامجين. ترى مريم، مديرة الأكاديمية، فاتورة واحدة للاثنين، مدفوعة جزئياً، وتذكير التالي مكتوب مسبقاً.",
  "The family invoice goes out on the 1st": "تصدر فاتورة العائلة في اليوم الأول من الشهر",
  "with the sibling rule applied.": "مع تطبيق قاعدة الإخوة.",
  "Fatima pays part of it by card": "تدفع فاطمة جزءاً منها بالبطاقة",
  "from the link on her phone.": "من الرابط على هاتفها.",
  "The reminder for the rest is ready for the 17th,": "تذكير الباقي جاهز ليوم 17،",
  "and nobody types it.": "ولا يكتبه أحد.",
  "The next payout shows": "يعرض التحويل التالي",
  "the payment, the fee and the bank line.": "الدفعة والرسوم وسطر البنك.",
  "The November invoice for the Al Zaabi family, sent, opened, part paid and with a reminder ready, and the payout that carries the payment with its fees":
    "فاتورة نوفمبر لعائلة الزعابي: مرسلة ومفتوحة ومدفوعة جزئياً مع تذكير جاهز، والتحويل الذي يحمل الدفعة مع رسومه",
  "Keep exploring Money and growth": "واصل استكشاف المال والنمو",
  "Send the invoice, skip the chasing": "أرسل الفاتورة، ودع المطاردة",
  "Academorix Pay is on every plan, with card payments switched on for your academy once Stripe approves it. Book a demo and we will walk through one month of fees with you.":
    "أكاديموريكس Pay متاح في كل الخطط، ويُفعَّل الدفع بالبطاقة لأكاديميتك بعد موافقة Stripe. احجز عرضاً توضيحياً ونمرّ معك على رسوم شهر كامل.",
  "The trial needs no card. Prices exclude VAT; VAT is added where the law requires it.":
    "التجربة لا تحتاج إلى بطاقة. الأسعار لا تشمل ضريبة القيمة المضافة؛ تُضاف الضريبة حيث يفرضها القانون.",
  "The ledger, expenses, pay runs and exports in one place, worked out from the same invoices and registers you run the academy on, with a WPS salary file for the UAE.":
    "دفتر الأستاذ والمصروفات وكشوف الرواتب والتصدير في مكان واحد، تُحسب من الفواتير وسجلات الحضور نفسها التي تدير بها الأكاديمية، مع ملف رواتب WPS للإمارات.",
  "The books, without the spreadsheet": "الحسابات، دون جدول بيانات",
  "Payroll in Excel and a WPS file built by hand is how a month end goes wrong. Finance keeps the ledger, expenses, pay runs and exports in one place, worked out from the same invoices and registers you already run the academy on.":
    "الرواتب في Excel وملف WPS المبني يدوياً هما ما يُفسد إقفال الشهر. يجمع Finance دفتر الأستاذ والمصروفات وكشوف الرواتب والتصدير في مكان واحد، تُحسب من الفواتير وسجلات الحضور نفسها التي تدير بها الأكاديمية.",
  Ledger: "دفتر الأستاذ",
  "A November pay run for 14 people with its WPS salary file ready to download, a budget bar showing kit over by AED 90.00, and the ledger journal where debits equal credits":
    "كشف رواتب نوفمبر لـ 14 شخصاً مع ملف WPS جاهز للتنزيل، وشريط ميزانية يُظهر أن بند الأطقم تجاوز بمقدار AED 90.00، ودفتر اليومية حيث المدين يساوي الدائن",
  "A November pay run with its WPS salary file ready, and a budget bar showing kit over by AED 90.00":
    "كشف رواتب نوفمبر مع ملف WPS جاهز، وشريط ميزانية يُظهر أن بند الأطقم تجاوز بمقدار AED 90.00",
  "Know where the month stands": "اعرف أين يقف الشهر",
  "Open Finance and the brief is already written: what came in, what is overdue, what is not due yet and what is left after payroll. Every figure comes from the ledger, so it matches what your accountant sees.":
    "افتح Finance وسيكون الملخص مكتوباً: ما دخل، وما تأخر، وما لم يحن موعده، وما تبقى بعد الرواتب. كل رقم يأتي من دفتر الأستاذ، فيطابق ما يراه محاسبك.",
  "A brief before you open a report": "ملخص قبل أن تفتح أي تقرير",
  "The Assistant writes the month in plain words, from figures only. No family or child is named.":
    "يكتب المساعد الشهر بلغة بسيطة، من الأرقام فقط. لا يُذكر اسم عائلة ولا طفل.",
  "The finance overview with the Assistant's brief of the month: collected, overdue, not yet due and left after payroll":
    "النظرة العامة على المالية مع ملخص المساعد للشهر: المحصّل والمتأخر وغير المستحق بعد والمتبقي بعد الرواتب",
  "Money for sessions not yet used": "أموال حصص لم تُستخدم بعد",
  "Liability, deferred, recognised and expiring credits, so a pack paid in November is not counted as November revenue.":
    "رصيد التزامات ومؤجَّل ومعترف به وقريب الانتهاء، فلا تُحسب باقة دُفعت في نوفمبر إيراداً لنوفمبر.",
  "Session money split into liability, deferred, recognised and expiring credits":
    "أموال الحصص موزعة بين التزامات ومؤجَّل ومعترف به وقريب الانتهاء",
  "A ledger you can reconcile": "دفتر أستاذ يمكنك مطابقته",
  "Every invoice, payment, refund and payout posts to the ledger, and debits equal credits.":
    "كل فاتورة ودفعة واسترداد وتحويل يُرحَّل إلى دفتر الأستاذ، والمدين يساوي الدائن.",
  "The ledger with invoices, payments, refunds and payouts posted, and debits equal to credits":
    "دفتر الأستاذ مع ترحيل الفواتير والدفعات والاستردادات والتحويلات، والمدين يساوي الدائن",
  "Expenses and budgets": "المصروفات والميزانيات",
  "See the overspend while there is still time": "شاهد تجاوز الإنفاق والوقت ما زال متاحاً",
  "Staff submit bills and claims with a receipt. Over a set amount an owner or admin approves. Budgets by branch and category show an overspend on the 14th, not at month end.":
    "يرفع الموظفون الفواتير والمطالبات مع إيصال. فوق مبلغ محدد يوافق المالك أو المدير. وتُظهر الميزانيات حسب الفرع والفئة التجاوز يوم 14، لا عند نهاية الشهر.",
  "Expenses with receipts and an approval rule": "مصروفات مع إيصالات وقاعدة موافقة",
  "A receipt is required over AED 100.00, and anything over AED 5,000.00 goes to an owner or admin.":
    "يُطلب إيصال فوق AED 100.00، وأي مبلغ فوق AED 5,000.00 يذهب إلى المالك أو المدير.",
  "The expenses list with receipts attached and one waiting for an owner's approval":
    "قائمة المصروفات مع إيصالات مرفقة وواحد ينتظر موافقة المالك",
  "Budgets against the ledger": "ميزانيات مقابل دفتر الأستاذ",
  "Court hire is over by AED 360.00 with 17 days left, found on the 14th.":
    "استئجار الملعب تجاوز الميزانية بمقدار AED 360.00 وبقي 17 يوماً، واكتُشف يوم 14.",
  "Budgets by category against the ledger, with court hire over budget with 17 days left in the month":
    "ميزانيات حسب الفئة مقابل دفتر الأستاذ، مع تجاوز بند استئجار الملعب وبقاء 17 يوماً من الشهر",
  "Payroll without the spreadsheet": "رواتب بلا جدول بيانات",
  "Payroll is a spreadsheet, the WPS file is typed by hand and a late change means starting again.":
    "الرواتب جدول بيانات، وملف WPS يُكتب يدوياً، وأي تعديل متأخر يعني البدء من جديد.",
  "A monthly pay run builds salary, allowances and pay for each delivered session from the pay profile and the registers. Approve it, export the WPS file or a bank sheet, and every person gets a payslip.":
    "يبني كشف الرواتب الشهري الراتب والبدلات وأجر كل حصة نُفِّذت من ملف الراتب وسجلات الحضور. وافق عليه، وصدّر ملف WPS أو كشف البنك، ويحصل كل شخص على قسيمة راتب.",
  "Pay for each session comes from the register, split by branch":
    "أجر كل حصة يأتي من سجل الحضور، موزعاً حسب الفرع",
  "Payslips for everyone, with their own copy in their account":
    "قسائم راتب للجميع، ونسخة كل شخص في حسابه",
  "UAE WPS salary file and a bank transfer sheet": "ملف رواتب WPS للإمارات وكشف تحويل بنكي",
  "Bank details masked on screen, in full only inside the export":
    "بيانات البنك مخفية على الشاشة، وكاملة داخل التصدير فقط",
  "Included on Business with {{plan:addon.payroll.business.included}} employees and on Enterprise with {{plan:addon.payroll.enterprise.included}}. As an add-on on Starter and Pro:":
    "مشمول في Business لـ {{plan:addon.payroll.business.included}} موظفاً وفي Enterprise لـ {{plan:addon.payroll.enterprise.included}}. وكإضافة في Starter وPro:",
  "The November pay run with salary, allowances and session pay for each person, approved, with the WPS salary file and the bank sheet to export and IBANs masked":
    "كشف رواتب نوفمبر بالراتب والبدلات وأجر الحصص لكل شخص، معتمد، مع ملف WPS وكشف البنك للتصدير وأرقام IBAN مخفية",
  "The November pay run approved, with the WPS salary file to export":
    "كشف رواتب نوفمبر معتمد، مع ملف WPS للتصدير",
  "Hand over the books": "سلّم الحسابات",
  "Give your accountant the ledger, not a screenshot": "أعطِ محاسبك دفتر الأستاذ، لا لقطة شاشة",
  "Export the ledger journal for any period as one row per entry, with references only and no family or child named. Connect an accounting app when you want entries to flow straight across.":
    "صدّر دفتر اليومية لأي فترة بسطر لكل قيد، بالمراجع فقط دون ذكر عائلة أو طفل. واربط تطبيق محاسبة حين تريد أن تنتقل القيود مباشرة.",
  "The ledger journal, as a file": "دفتر اليومية، كملف",
  "One row per entry, debits equal credits, a reference on every row and no child's name.":
    "سطر لكل قيد، والمدين يساوي الدائن، ومرجع في كل سطر، ولا اسم طفل.",
  "Exporting the ledger journal for October as a CSV, one row per entry with references only":
    "تصدير دفتر اليومية لشهر أكتوبر بصيغة CSV، بسطر لكل قيد وبالمراجع فقط",
  [`QuickBooks, Xero and Odoo are on the way. An app that processes data ${DL_EN.outside} needs an owner's yes first.`]: `QuickBooks وXero وOdoo قادمة. أي تطبيق يعالج البيانات ${DL_AR.outside} يحتاج أولاً إلى موافقة المالك.`,
  [`Accounting apps QuickBooks, Xero and Odoo, each marked coming, with the note that an app processing data ${DL_EN.outside} needs an owner's yes`]: `تطبيقات المحاسبة QuickBooks وXero وOdoo، كلٌّ منها موسوم بأنه قريب، مع ملاحظة أن أي تطبيق يعالج البيانات ${DL_AR.outside} يحتاج إلى موافقة المالك`,
  "Everything between an invoice and the accountant": "كل ما بين الفاتورة والمحاسب",
  "See the month": "شاهد الشهر",
  "Finance overview with the Assistant brief": "نظرة عامة على المالية مع ملخص المساعد",
  "Ledger, reconciliation and journal": "دفتر الأستاذ والمطابقة ودفتر اليومية",
  "Session money: liability, deferred, recognised and expiring":
    "أموال الحصص: التزامات ومؤجَّلة ومعترف بها وقريبة الانتهاء",
  "Session funding report": "تقرير تمويل الحصص",
  "Reports in your currency, at each payment's frozen rate":
    "تقارير بعملتك، بسعر الصرف المثبّت لكل دفعة",
  "Profit worked out after refunds, expenses and payroll":
    "الربح بعد الاستردادات والمصروفات والرواتب",
  "Spend with control": "أنفق بتحكّم",
  "Expenses and claims with receipts": "مصروفات ومطالبات مع إيصالات",
  "Approval by an owner or admin over AED 5,000.00": "موافقة المالك أو المدير فوق AED 5,000.00",
  "Recurring expenses, vendors and categories": "مصروفات متكررة وموردون وفئات",
  "Budgets by branch and category": "ميزانيات حسب الفرع والفئة",
  "VAT to reclaim on approved expenses": "ضريبة قيمة مضافة قابلة للاسترداد على المصروفات المعتمدة",
  "Reimbursements marked paid": "تعويضات تُوسَم مدفوعة",
  "Pay your people": "ادفع لفريقك",
  "Monthly pay runs with approval": "كشوف رواتب شهرية بموافقة",
  "Salary, allowances, session pay and match pay": "راتب وبدلات وأجر الحصص وأجر المباريات",
  "Payslips with the branch split": "قسائم راتب بتوزيع الفروع",
  "WPS salary file for the UAE": "ملف رواتب WPS للإمارات",
  "Bank transfer sheet": "كشف تحويل بنكي",
  "IBAN and MOL number masked on screen": "IBAN ورقم وزارة العمل مخفيان على الشاشة",
  "Close and hand over": "أقفل وسلّم",
  "Ledger journal export": "تصدير دفتر اليومية",
  "Tax export": "تصدير ضريبي",
  "Exports kept for one day, for the person who made them":
    "تبقى الملفات المصدَّرة يوماً واحداً، لمن أنشأها",
  "Every export logged with who, what and when": "كل تصدير مسجّل: من ولماذا ومتى",
  "QuickBooks, Xero and Odoo": "QuickBooks وXero وOdoo",
  "Accountant CSV from the invoice list": "ملف CSV للمحاسب من قائمة الفواتير",
  "How October closes at Elite Sports Academy": "كيف يُقفل أكتوبر في Elite Sports Academy",
  "A month closed with a file, not a chase": "شهر يُقفل بملف، لا بمطاردة",
  "Mariam, the academy admin, closes October with the books open in front of her. The ledger balances, the exports are logged and the accountant gets one file.":
    "تقفل مريم، مديرة الأكاديمية، شهر أكتوبر والحسابات مفتوحة أمامها. دفتر الأستاذ متوازن، والتصديرات مسجّلة، ويحصل المحاسب على ملف واحد.",
  "The ledger journal for 1 to 31 October": "دفتر اليومية من 1 إلى 31 أكتوبر",
  "is exported as CSV, with debits equal to credits.": "يُصدَّر بصيغة CSV، والمدين يساوي الدائن.",
  "Yusuf, the finance manager,": "يوسف، المدير المالي،",
  "exports the WPS file for the October pay run.": "يصدّر ملف WPS لكشف رواتب أكتوبر.",
  "The accountant gets the journal": "يحصل المحاسب على دفتر اليومية",
  "with references only, and no family or child named.": "بالمراجع فقط، دون ذكر عائلة أو طفل.",
  "The export log keeps": "يحتفظ سجل التصدير",
  "who made each file and when.": "بمن أنشأ كل ملف ومتى.",
  "The export log for October with the ledger journal and the WPS file, who made each one and when":
    "سجل التصدير لشهر أكتوبر مع دفتر اليومية وملف WPS، ومن أنشأ كلاً منهما ومتى",
  "Run payroll, not spreadsheets": "شغّل الرواتب، لا جداول البيانات",
  "Finance comes with Academorix, and payroll with WPS is included from Business. Book a demo and we will close a sample month with you.":
    "Finance يأتي مع أكاديموريكس، والرواتب مع WPS مشمولة من Business. احجز عرضاً توضيحياً ونقفل معك شهراً تجريبياً.",
  "Assessments read against the child's age, goals, gradings and awards, and a player card the family opens on their phone once the coach approves it.":
    "تقييمات تُقرأ وفق عمر الطفل وأهدافه واختباراته وجوائزه، وبطاقة لاعب تفتحها العائلة على هاتفها بعد أن يعتمدها المدرّب.",
  "Show parents progress, not a feeling": "أرِ أولياء الأمور تقدّماً، لا انطباعاً",
  "Parents ask how their child is doing, and the honest answer is often a feeling. Academorix gives coaches assessments read against the child's age, goals, gradings and awards, and turns what they approve into a player card the family can open on their phone.":
    "يسأل أولياء الأمور كيف حال طفلهم، والجواب الصادق كثيراً ما يكون انطباعاً. يمنح أكاديموريكس المدرّبين تقييمات تُقرأ وفق عمر الطفل وأهدافه واختباراته وجوائزه، ويحوّل ما يعتمدونه إلى بطاقة لاعب تفتحها العائلة على هاتفها.",
  "Hana's karate belt ladder with her orange belt passed, a Gold swimming card with personal bests, Layla's Gold volleyball card approved by Omar Haddad and a certificate of achievement for Maya":
    "مراتب أحزمة الكاراتيه لهناء مع اجتيازها الحزام البرتقالي، وبطاقة سباحة ذهبية بأفضل أرقام شخصية، وبطاقة ليلى الذهبية للكرة الطائرة معتمدة من عمر حداد، وشهادة إنجاز لمايا",
  "Layla's Gold volleyball card, approved by the coach":
    "بطاقة ليلى الذهبية للكرة الطائرة، معتمدة من المدرّب",
  "Assess against the age, then show the family": "قيّم وفق العمر، ثم أرِ العائلة",
  "Test days stop being a sheet of paper. Coaches enter results for a whole team on a phone or at a desk, each result is read against what is expected at that age, and personal bests carry into the next round.":
    "لم تعد أيام الاختبار ورقة على طاولة. يدخل المدرّبون نتائج فريق كامل من الهاتف أو من المكتب، وتُقرأ كل نتيجة وفق المتوقع لذلك العمر، وتنتقل الأرقام الشخصية القياسية إلى الجولة التالية.",
  "One round for the whole team": "جولة واحدة للفريق كله",
  "Enter results pitch-side for every child, and see each one against what the age expects.":
    "أدخل النتائج عند حافة الملعب لكل طفل، وشاهد كل نتيجة مقابل ما يتوقعه العمر.",
  "Group assessment grid for a swim squad, autumn round: free, kick set, turns and breath control results with a bar against what U10 expects":
    "شبكة تقييم جماعي لفريق سباحة، جولة الخريف: نتائج الحرة وضربات الرجل واللفّات والتحكم بالتنفس مع شريط مقابل المتوقع لتحت 10",
  "Goals, nudges and notes": "أهداف وتنبيهات وملاحظات",
  "A goal for each child, a nudge when it stalls, and notes you choose to share with the family.":
    "هدف لكل طفل، وتنبيه حين يتعثر، وملاحظات تختار مشاركتها مع العائلة.",
  "Lina's goals with progress bars, and a coach note with a switch to share it with the family":
    "أهداف لينا مع أشرطة التقدّم، وملاحظة مدرّب مع مفتاح لمشاركتها مع العائلة",
  "Suggestions you approve": "اقتراحات توافق عليها",
  "Test results and wearable data pre-fill a draft. Nothing reaches a family until the coach approves.":
    "نتائج الاختبارات وبيانات الأجهزة القابلة للارتداء تملأ مسوّدة مسبقاً. لا يصل شيء إلى العائلة قبل أن يعتمده المدرّب.",
  "Two suggestions waiting for approval: sprint results and Footbar top speed raise Zayd's pace, a dribble course best raises Adam's dribbling":
    "اقتراحان ينتظران الموافقة: نتائج العدو وأعلى سرعة من Footbar ترفعان سرعة زيد، وأفضل نتيجة في مسار المراوغة ترفع مراوغة آدم",
  Recognition: "التكريم",
  "Gradings, awards and certificates that mean something": "اختبارات وجوائز وشهادات لها قيمة",
  "Recognition is only worth having when it is earned and recorded. Gradings, awards and certificates sit on the same record as the assessments, so a family sees a child's story in one place.":
    "لا قيمة للتكريم إلا إذا كان مستحقاً ومسجّلاً. تُحفظ الاختبارات والجوائز والشهادات في السجل نفسه الذي تُحفظ فيه التقييمات، فترى العائلة قصة طفلها في مكان واحد.",
  "Record the grading, pass or not yet. The belt and stripes change only when it is passed.":
    "سجّل الاختبار: اجتاز أم لا بعد. لا يتغير الحزام والخطوط إلا عند الاجتياز.",
  "A grading for Karate Juniors: three candidates with their current and next belt, kihon and kata results, and a Record and promote button":
    "اختبار لبراعم الكاراتيه: ثلاثة مرشحين مع حزامهم الحالي والتالي ونتائج الكيهون والكاتا وزر التسجيل والترقية",
  "Issue your own award templates in two taps, with the reason attached and a certificate to print.":
    "أصدر قوالب جوائزك بنقرتين، مع السبب وشهادة للطباعة.",
  "Issuing an award: three templates, a reason, and the certificate preview for Maya with a certificate seal":
    "إصدار جائزة: ثلاثة قوالب وسبب ومعاينة شهادة مايا مع ختم الشهادة",
  "Medals and the trophy shelf": "الميداليات ورف الكؤوس",
  "Medals and badges collect on a shelf the family keeps. They follow the first release.":
    "تتجمع الميداليات والشارات على رف تحتفظ به العائلة. وهي تأتي بعد الإصدار الأول.",
  "Medals and badges collect on a shelf the family keeps.":
    "تتجمع الميداليات والشارات على رف تحتفظ به العائلة.",
  "The trophy shelf: medals for a coach's award, an orange belt, ten appearances and a full term, and a certificate for the Wallet":
    "رف الكؤوس: ميداليات لجائزة مدرّب وحزام برتقالي وعشر مشاركات وفصل كامل، وشهادة لـ Wallet",
  "A card that moves when the child does": "بطاقة تتحرك مع حركة الطفل",
  "The old choices are a report that arrives once a term, or a leaderboard that teaches a nine-year-old where she finishes.":
    "الخياران القديمان: تقرير يصل مرة كل فصل، أو لوحة ترتيب تعلّم طفلة في التاسعة مكانها بين الآخرين.",
  "One card layout for each sport, tiers instead of rankings, and numbers only from the age your academy chooses.":
    "تصميم بطاقة واحد لكل رياضة، وفئات بدل الترتيب، وأرقام لا تظهر إلا من العمر الذي تحدده أكاديميتك.",
  "Bronze, Silver, Gold and Elite, set by the child's own ratings":
    "برونزي وفضي وذهبي ونخبة، تحددها تقييمات الطفل نفسه",
  "Belt cards, lane cards and ladder cards as well as ratings":
    "بطاقات أحزمة وبطاقات مسارات وبطاقات سلالم إلى جانب التقييمات",
  "Share a card as an image, only after the coach approves":
    "شارك البطاقة صورةً، بعد اعتماد المدرّب فقط",
  "See the card by sport": "شاهد البطاقة لكل رياضة",
  "Card Studio with the Gold volleyball card for Layla, and two more cards in front of it: a swimming lane card and a karate belt card":
    "Card Studio مع بطاقة ليلى الذهبية للكرة الطائرة، وبطاقتان أخريان أمامها: بطاقة مسار سباحة وبطاقة حزام كاراتيه",
  "Card Studio with Layla's Gold volleyball card, a swimming lane card and a karate belt card":
    "Card Studio مع بطاقة ليلى الذهبية للكرة الطائرة وبطاقة مسار سباحة وبطاقة حزام كاراتيه",
  "Everything below is part of coaching. Items marked Coming follow the first release.":
    "كل ما يلي جزء من التدريب. العناصر الموسومة بـ «قريباً» تأتي بعد الإصدار الأول.",
  "Develop and assess": "طوّر وقيّم",
  "Test grids with norms for each age": "شبكات اختبار بمعايير لكل عمر",
  "Personal bests kept for every test": "أفضل الأرقام الشخصية محفوظة لكل اختبار",
  "Group assessment, one round for a team": "تقييم جماعي، جولة واحدة للفريق",
  "Goals and nudges when a goal stalls": "أهداف وتنبيهات حين يتعثر الهدف",
  "Coach notes, shared or kept private": "ملاحظات المدرّب، مشتركة أو خاصة",
  "Pathways, scouting and prospects": "مسارات الترقي والاستكشاف والمواهب",
  "Match call-up, availability and live scoring": "استدعاء للمباراة والتوافر والتسجيل المباشر",
  "Competitions, fixtures and standings": "بطولات ومباريات وجداول ترتيب",
  "Video analysis and highlight reels": "تحليل الفيديو ومقاطع الأبرز",
  "Recognise and share": "كرّم وشارك",
  "One card layout for each sport": "تصميم بطاقة واحد لكل رياضة",
  "Card Studio: style, picture and stats": "Card Studio: الأسلوب والصورة والإحصاءات",
  "Numbers shown only from the academy's age": "أرقام تظهر من عمر تحدده الأكاديمية فقط",
  "Gradings and promotions with belts and stripes": "اختبارات وترقيات بالأحزمة والخطوط",
  "Awards and certificates from your templates": "جوائز وشهادات من قوالبك",
  "Suggestions from tests and Footbar, coach approves":
    "اقتراحات من الاختبارات ومن Footbar، ويعتمدها المدرّب",
  "Medals, badges and the family trophy shelf": "ميداليات وشارات ورف كؤوس العائلة",
  "Public certificate check and Wallet certificate": "التحقق العام من الشهادة وشهادة في Wallet",
  "Media day portraits": "صور يوم التصوير",
  "Elite Sports Academy, an invented academy": "Elite Sports Academy، أكاديمية مُختلَقة",
  "Test day for Level 4 gymnastics": "يوم اختبار للمستوى 4 في الجمباز",
  "A coach, a Saturday morning and a squad that rotates through four stations. By Sunday every family has an answer to the question they always ask.":
    "مدرّب وصباح سبت وفريق يتنقل بين أربع محطات. بحلول الأحد يكون لدى كل عائلة جواب عن السؤال الذي تسأله دائماً.",
  "Enter the results": "أدخل النتائج",
  "Omar types floor, vault, bars and beam results on his phone while the squad rotates through apparatus.":
    "يكتب عمر نتائج الأرضي والقفز والمتوازي والعارضة على هاتفه بينما يتنقل الفريق بين الأجهزة.",
  "Drafts wait": "المسوّدات تنتظر",
  "Each child with new results has a draft card. The family sees nothing yet.":
    "لكل طفل لديه نتائج جديدة بطاقة مسوّدة. ولا ترى العائلة شيئاً بعد.",
  "Approve, add a sentence": "اعتمد وأضف جملة",
  "He approves the drafts he agrees with, edits one, and writes a line for each family.":
    "يعتمد المسوّدات التي يوافق عليها، ويعدّل واحدة، ويكتب سطراً لكل عائلة.",
  "The family opens the card": "تفتح العائلة البطاقة",
  "Next morning each family has a notification, the updated card and the shared note.":
    "في الصباح التالي تصل كل عائلة إشعاراً والبطاقة المحدَّثة والملاحظة المشتركة.",
  "Maya's card on a family phone, with a notification that Omar approved it and a coach note shared":
    "بطاقة مايا على هاتف عائلة، مع إشعار بأن عمر اعتمدها وملاحظة مدرّب مشتركة",
  "Keep exploring Coaching and the app": "واصل استكشاف التدريب والتطبيق",
  "Give every family an answer": "امنح كل عائلة جواباً",
  "Assessments, gradings, awards and player cards are part of Academorix. Book a demo and we will set up your first test round with you.":
    "التقييمات والاختبارات والجوائز وبطاقات اللاعبين جزء من أكاديموريكس. احجز عرضاً توضيحياً ونجهّز معك أول جولة اختبار.",
  "One app for families, coaches and staff: the week, the register, the pass and the pay sheet in one place, in Arabic, English and Russian.":
    "تطبيق واحد للعائلات والمدرّبين والموظفين: الأسبوع وسجل الحضور والبطاقة وكشف الدفع في مكان واحد، بالعربية والإنجليزية والروسية.",
  "One app instead of five and a clipboard": "تطبيق واحد بدل خمسة ولوح كتابة",
  "Families juggle a group chat, a payments page, a calendar and a form for every child, and coaches type attendance on a clipboard. The Academorix app puts the week, the register, the pass and the pay sheet in one place, and opens on your academy.":
    "تتنقل العائلات بين مجموعة محادثة وصفحة مدفوعات وتقويم ونموذج لكل طفل، ويكتب المدرّبون الحضور على لوح. يجمع تطبيق أكاديموريكس الأسبوع وسجل الحضور والبطاقة وكشف الدفع في مكان واحد، ويفتح على أكاديميتك.",
  "Get the Academorix app for iPhone": "احصل على تطبيق أكاديموريكس لـ iPhone",
  "The family week in the app for Zayd and Layla with a fee waiting, tonight's training with a Going button and Saturday's away match, between the coach register and an athlete's card":
    "أسبوع العائلة في التطبيق لزيد وليلى مع رسوم بانتظار الدفع وتدريب الليلة بزر «قادم» ومباراة السبت خارج الملعب، بين سجل حضور المدرّب وبطاقة لاعب",
  "The family week in the app: Zayd and Layla, a fee waiting and tonight's training with a Going button":
    "أسبوع العائلة في التطبيق: زيد وليلى، ورسوم بانتظار الدفع وتدريب الليلة بزر «قادم»",
  "One app, a different home for each person": "تطبيق واحد، وشاشة رئيسية مختلفة لكل شخص",
  "Sign in once and the app shows what that person needs: the family week, the coach's register, an athlete's card and goals. Staff tools arrive as staff mode, wave by wave.":
    "سجّل الدخول مرة واحدة ويعرض التطبيق ما يحتاجه ذلك الشخص: أسبوع العائلة وسجل المدرّب وبطاقة اللاعب وأهدافه. وتصل أدوات الموظفين في وضع الموظفين، موجة بعد موجة.",
  "Families: the week": "العائلات: الأسبوع",
  "Every child's sessions, RSVPs and absence reports in one list, and the pay sheet when something is due.":
    "حصص كل طفل وردود الحضور وبلاغات الغياب في قائمة واحدة، وكشف الدفع حين يحين استحقاق.",
  "The family week for two children, with a fee waiting and a Going button":
    "أسبوع العائلة لطفلين، مع رسوم بانتظار الدفع وزر «قادم»",
  "Coaches: the register": "المدرّبون: سجل الحضور",
  "Mark attendance on the phone, see the medical flag while you are on duty, release a child to a named pickup person.":
    "سجّل الحضور على الهاتف، وشاهد العلامة الطبية وأنت في المناوبة، وسلّم الطفل إلى شخص مسمّى للاستلام.",
  "The coach register with Present, Late, Absent and Excused marks and a medical flag":
    "سجل حضور المدرّب بعلامات حاضر ومتأخر وغائب ومعذور وعلامة طبية",
  "Athletes: card and goals": "اللاعبون: البطاقة والأهداف",
  "A card, goals and awards, with numbers shown only from the age your academy chooses.":
    "بطاقة وأهداف وجوائز، مع أرقام لا تظهر إلا من العمر الذي تحدده أكاديميتك.",
  "An athlete's player card in the app": "بطاقة لاعب داخل التطبيق",
  "Staff mode, one wave at a time": "وضع الموظفين، موجة بعد موجة",
  "Front desk, duty managers and medical staff get the tools for their role inside the same app, behind the same sign-in. Coaches already have the register and the medical flag; the rest of the working day follows after launch.":
    "يحصل الاستقبال ومديرو المناوبة والطاقم الطبي على أدوات دورهم داخل التطبيق نفسه، وبتسجيل الدخول نفسه. لدى المدرّبين سجل الحضور والعلامة الطبية، وبقية يوم العمل تأتي بعد الإطلاق.",
  "Front desk, duty managers and medical staff get the tools for their role inside the same app, behind the same sign-in. Coaches have the register and the medical flag, and the rest of the working day sits beside them: checklists, the duty rota and stock checks.":
    "يحصل الاستقبال ومديرو المناوبة والطاقم الطبي على أدوات دورهم داخل التطبيق نفسه، وبتسجيل الدخول نفسه. لدى المدرّبين سجل الحضور والعلامة الطبية، وبقية يوم العمل بجانبهم: قوائم التحقق وجدول المناوبات وجرد المخزون.",
  "Coach register with a medical flag": "سجل حضور المدرّب مع علامة طبية",
  "Opening and closing checklists with photo evidence": "قوائم فتح وإغلاق مع صور إثبات",
  "Inventory and stock checks on the phone": "المخزون وجرده على الهاتف",
  "On the move": "أثناء التنقل",
  "Made for car parks and touchlines": "مصمَّم للمواقف وحواف الملاعب",
  "The app stays out of the way. A pass in the Wallet, pushes that are worth the buzz, and a queue that holds a coach's changes until the signal is back.":
    "يبقى التطبيق بعيداً عن الطريق. بطاقة في Wallet، وإشعارات تستحق الاهتزاز، وطابور يحفظ تغييرات المدرّب حتى تعود الإشارة.",
  "A pass in the Wallet": "بطاقة في Wallet",
  "A membership and check-in pass for Apple Wallet. Hold the phone near the reader at the gate.":
    "بطاقة عضوية وتسجيل وصول لـ Apple Wallet. قرّب الهاتف من القارئ عند البوابة.",
  "The membership and check-in pass with a code to scan at the gate and an Add to Wallet button":
    "بطاقة العضوية وتسجيل الوصول مع رمز يُمسح عند البوابة وزر إضافة إلى Wallet",
  "Notifications that matter": "إشعارات تهمّك",
  "Training moved, a card approved, a fee due: one push, one tap, and the right screen opens.":
    "تغيّر التدريب، اعتُمدت بطاقة، استُحقت رسوم: إشعار واحد، ونقرة واحدة، وتفتح الشاشة الصحيحة.",
  "The notifications list: training moved, a new card, a fee due, an absence recorded and a message":
    "قائمة الإشعارات: تغيير موعد التدريب، وبطاقة جديدة، ورسوم مستحقة، وغياب مسجّل، ورسالة",
  "A queue for the touchline": "طابور لحافة الملعب",
  "When the signal drops, changes wait on the phone and go in order, with a conflict shown when two phones disagree.":
    "حين تنقطع الإشارة، تنتظر التغييرات على الهاتف وتُرسَل بالترتيب، ويظهر تعارض حين يختلف هاتفان.",
  "Waiting changes on a coach's phone while offline, with a conflict to resolve":
    "تغييرات بانتظار الإرسال على هاتف مدرّب دون اتصال، مع تعارض يحتاج إلى حل",
  Languages: "اللغات",
  "Arabic first, not Arabic added": "العربية أولاً، لا عربية مضافة",
  "Software that treats Arabic as a translation, with screens that break when the text turns around.":
    "برامج تعامل العربية كترجمة، وشاشات تنكسر حين ينقلب النص.",
  "Arabic, English and Russian, with the whole layout turning right to left. Each person picks their own language, whatever the academy uses.":
    "العربية والإنجليزية والروسية، والتصميم كله ينقلب من اليمين إلى اليسار. يختار كل شخص لغته بغض النظر عن لغة الأكاديمية.",
  "Layouts mirror, including arrows, tabs and swipes":
    "التصميم ينعكس، بما فيه الأسهم والتبويبات والسحب",
  "Arabic type designed for screens, never squeezed into a Latin face":
    "خط عربي مصمَّم للشاشات، لا يُضغط أبداً في خط لاتيني",
  "Dates, times and amounts read correctly in both directions":
    "التواريخ والأوقات والمبالغ تُقرأ بشكل صحيح في الاتجاهين",
  "All the languages": "كل اللغات",
  "The family week in Arabic, right to left, beside the same screen in English":
    "أسبوع العائلة بالعربية من اليمين إلى اليسار، بجانب الشاشة نفسها بالإنجليزية",
  "The family week in Arabic beside the same screen in English":
    "أسبوع العائلة بالعربية بجانب الشاشة نفسها بالإنجليزية",
  "One app for every role, in Arabic, English and Russian. Items marked Coming follow the first release. The Android listing on Google Play follows too.":
    "تطبيق واحد لكل دور، بالعربية والإنجليزية والروسية. العناصر الموسومة بـ «قريباً» تأتي بعد الإصدار الأول. وتأتي بعده أيضاً صفحة Android على Google Play.",
  "One app for every role, in Arabic, English and Russian. The Android app on Google Play is in review.":
    "تطبيق واحد لكل دور، بالعربية والإنجليزية والروسية. تطبيق Android على Google Play قيد المراجعة.",
  "Every child's week in one list": "أسبوع كل طفل في قائمة واحدة",
  "RSVP and absence report in two taps": "تأكيد الحضور وبلاغ الغياب بنقرتين",
  "Calendar feeds for the whole family": "تقاويم مشتركة للعائلة كلها",
  "Family pay sheet and balance": "كشف دفع العائلة ورصيدها",
  "Guest invite and free trial sessions": "دعوة ضيف وحصص تجريبية مجانية",
  "Private sessions: request, pay, cancel": "حصص خاصة: اطلب وادفع وألغِ",
  "Push notifications, one tap to the screen": "إشعارات فورية، ونقرة واحدة إلى الشاشة",
  "Community stories and live, in the 1.1 release": "القصص والبث المباشر في الإصدار 1.1",
  "Community stories and live": "قصص المجتمع والبث المباشر",
  "For coaches and staff": "للمدرّبين والموظفين",
  "Register on the phone": "سجل الحضور على الهاتف",
  "Medical flag while you are on duty": "العلامة الطبية وأنت في المناوبة",
  "Pickup release with a one-time code": "تسليم الطفل للاستلام برمز يُستخدم مرة واحدة",
  "Test results and trial attendance pitch-side": "نتائج الاختبارات وحضور التجارب عند حافة الملعب",
  "Live scoring on match day": "تسجيل مباشر في يوم المباراة",
  "Footbar connection on the phone": "ربط Footbar على الهاتف",
  "Staff mode, wave by wave": "وضع الموظفين، موجة بعد موجة",
  "Offline queue with conflicts": "طابور دون اتصال مع معالجة التعارضات",
  "A Thursday for the Al Zaabi family": "يوم خميس لعائلة الزعابي",
  "Two children, two parents and one phone each. Here is a day with the app, from the first push to the last receipt.":
    "طفلان ووالدان وهاتف لكل منهما. هذا يوم مع التطبيق، من أول إشعار إلى آخر إيصال.",
  "Morning: a push": "الصباح: إشعار",
  "Training is moved to lanes 4 to 6. Ahmed taps the notification and sees the new time.":
    "نُقل التدريب إلى المسارات من 4 إلى 6. ينقر أحمد على الإشعار فيرى الوقت الجديد.",
  "Before school: two taps": "قبل المدرسة: نقرتان",
  "He confirms Zayd is going to swim and tells the coach Layla will miss Saturday's match.":
    "يؤكد أن زيداً قادم إلى السباحة، ويخبر المدرّب أن ليلى ستغيب عن مباراة السبت.",
  "At the gate: the pass": "عند البوابة: البطاقة",
  "Layla holds the phone near the reader. No list, no queue at the desk.":
    "تقرّب ليلى الهاتف من القارئ. لا قائمة، ولا طابور عند المكتب.",
  "Evening: the pay sheet": "المساء: كشف الدفع",
  "A fee is waiting. Fatima pays from the same app and the receipt arrives.":
    "رسوم بانتظار الدفع. تدفعها فاطمة من التطبيق نفسه ويصلها الإيصال.",
  "The notification list on a family phone, with Layla's pass ready at the gate and a receipt for term 2 beside it":
    "قائمة الإشعارات على هاتف عائلة، مع بطاقة ليلى جاهزة عند البوابة وإيصال الفصل 2 بجانبها",
  "Get the app on your phone": "احصل على التطبيق على هاتفك",
  "Families and coaches download the Academorix app and sign in to their academy. It is on the App Store now, and Android on Google Play is in review.":
    "تنزّل العائلات والمدرّبون تطبيق أكاديموريكس ويسجّلون الدخول إلى أكاديميتهم. وهو على App Store الآن، وتطبيق Android على Google Play قيد المراجعة.",
  "Arabic and English, laid out right to left where it should be":
    "العربية والإنجليزية، والتصميم من اليمين إلى اليسار حيث ينبغي",
  "A membership pass for Apple Wallet, scanned at the gate":
    "بطاقة عضوية لـ Apple Wallet، تُمسح عند البوابة",
  "Push notifications that are worth the buzz": "إشعارات تستحق الاهتزاز",
  "Put the whole week in a pocket": "ضع الأسبوع كله في جيبك",
  "Families find their academy by name and sign in with a link or a code. Coaches and staff sign in the same way and see their own home.":
    "تجد العائلات أكاديميتها بالاسم وتسجّل الدخول برابط أو رمز. ويسجّل المدرّبون والموظفون الدخول بالطريقة نفسها ويرون شاشتهم الخاصة.",
  "One academy inbox for threads, announcements and a members-only community, with a guardian copied on every staff thread with a child under 18.":
    "صندوق وارد واحد للأكاديمية للمحادثات والإعلانات ومجتمع للأعضاء فقط، مع ولي أمر في نسخة من كل محادثة مع طفل دون 18.",
  "Stop texting children from personal phones": "توقّف عن مراسلة الأطفال من الهواتف الشخصية",
  "Coaches text from their own numbers, families sit in five WhatsApp groups, and nobody can show what was said. Academorix gives the academy one inbox for threads, announcements and a members-only community, and a guardian is copied on every thread with a child under 18.":
    "يراسل المدرّبون من أرقامهم الخاصة، وتجلس العائلات في خمس مجموعات واتساب، ولا أحد يستطيع إثبات ما قيل. يمنح أكاديموريكس الأكاديمية صندوق وارد واحداً للمحادثات والإعلانات ومجتمعاً للأعضاء فقط، ويكون ولي الأمر في نسخة من كل محادثة مع طفل دون 18.",
  "One inbox for threads, announcements and a members-only community. A guardian is copied on every thread with a child under 18.":
    "صندوق وارد واحد للمحادثات والإعلانات ومجتمع للأعضاء فقط. ولي الأمر في نسخة من كل محادثة مع طفل دون 18.",
  "Threads and announcements are live. The community follows launch.":
    "المحادثات والإعلانات متاحة الآن. والمجتمع يأتي بعد الإطلاق.",
  "Threads, announcements and the community are live.": "المحادثات والإعلانات والمجتمع متاحة الآن.",
  "A staff thread with the guardian copied, a team announcement being read by 31 of 38, and the same inbox on a phone":
    "محادثة موظف مع ولي أمر في النسخة، وإعلان لفريق قرأه 31 من 38، وصندوق الوارد نفسه على هاتف",
  "A staff thread on a phone with the guardian copied, and an announcement read by 31 of 38":
    "محادثة موظف على هاتف مع ولي أمر في النسخة، وإعلان قرأه 31 من 38",
  "Threads that protect everyone in them": "محادثات تحمي كل من فيها",
  "Direct, group, team and broadcast threads live in the academy inbox, not on anyone's personal phone. A guardian is copied on every staff thread with a child under 18, and messages are kept for safeguarding.":
    "تعيش المحادثات المباشرة والجماعية ومحادثات الفرق والبث في صندوق وارد الأكاديمية، لا على هاتف أي شخص. ولي الأمر في نسخة من كل محادثة موظف مع طفل دون 18، وتُحفظ الرسائل لأغراض الحماية.",
  "A guardian is always copied": "ولي الأمر في النسخة دائماً",
  "The rule adds her to the thread and says so, so the child, the coach and the family all know. Nobody at the academy can remove her.":
    "تضيفه القاعدة إلى المحادثة وتُعلن ذلك، فيعرف الطفل والمدرّب والعائلة. ولا يستطيع أحد في الأكاديمية إزالته.",
  "Holiday training plan thread: a notice says the guardian is copied":
    "محادثة خطة تدريب العطلة: إشعار يذكر أن ولي الأمر في النسخة",
  "Oversight that leaves a trail": "إشراف يترك أثراً",
  "Families can report a message. The safeguarding lead reads any thread, and every read is logged with a name, a time and a reason.":
    "تستطيع العائلات الإبلاغ عن رسالة. ويقرأ مسؤول الحماية أي محادثة، وتُسجَّل كل قراءة باسم ووقت وسبب.",
  "Safeguarding oversight on a thread: the read is logged with a name and a time":
    "إشراف الحماية على محادثة: القراءة مسجّلة باسم ووقت",
  "The same thread on the phone": "المحادثة نفسها على الهاتف",
  "Coaches and families answer from the Academorix app, with a push when something new arrives.":
    "يرد المدرّبون والعائلات من تطبيق أكاديموريكس، مع إشعار حين يصل جديد.",
  "A staff thread with an athlete under 18 on a phone: the guardian is copied and a notice says so":
    "محادثة موظف مع لاعب دون 18 على هاتف: ولي الأمر في النسخة وإشعار يذكر ذلك",
  "Announcements and notices that arrive": "إعلانات وتنبيهات تصل",
  "Tell a whole team about a pitch change and see who has read it. Push, email and text follow each person's own settings, with quiet hours and a weekly digest for families, coaches and owners. WhatsApp is coming.":
    "أخبر فريقاً كاملاً بتغيير الملعب وشاهد من قرأ. تتبع الإشعارات الفورية والبريد والرسائل النصية إعدادات كل شخص، مع ساعات هدوء وملخص أسبوعي للعائلات والمدرّبين والمالكين. وواتساب قادم قريباً.",
  "Announcements with read receipts": "إعلانات مع إيصالات قراءة",
  "Choose an audience, write once, and see who has read it and who has not yet.":
    "اختر الجمهور، واكتب مرة واحدة، وشاهد من قرأ ومن لم يقرأ بعد.",
  "A new announcement to U10 Boys families with push, email and text chosen":
    "إعلان جديد لعائلات تحت 10 بنين مع اختيار الإشعار الفوري والبريد والرسالة النصية",
  "Your wording, in each language": "صياغتك، بكل لغة",
  "Change how any notice reads for push, texts and the first lines of an email.":
    "غيّر طريقة قراءة أي تنبيه في الإشعارات الفورية والرسائل النصية وأول أسطر البريد.",
  "Notification wording settings with the session moved, session cancelled and payment notices":
    "إعدادات صياغة الإشعارات مع تغيير موعد الحصة وإلغائها وتنبيهات الدفع",
  "Your own channels": "قنواتك الخاصة",
  "Send texts and WhatsApp through your own Unifonic, Twilio or WhatsApp account. Connecting is free.":
    "أرسل الرسائل النصية وواتساب عبر حسابك على Unifonic أو Twilio أو واتساب. الربط مجاني.",
  "Channel settings with the app, push, email, text messages through Unifonic and WhatsApp":
    "إعدادات القنوات مع التطبيق والإشعارات الفورية والبريد والرسائل النصية عبر Unifonic وواتساب",
  "A members-only community you can see into": "مجتمع للأعضاء فقط، ترى ما يجري فيه",
  "Parents' groups grow without you": "مجموعات أولياء الأمور تكبر دونك",
  "No rules, no moderator, and photos of children shared that nobody agreed to.":
    "بلا قواعد، ولا مشرف، وصور أطفال تُشارَك دون موافقة أحد.",
  "Spaces for every team and branch, inside your own academy. Nothing is public, and nothing from an athlete under 18 appears until a moderator approves it.":
    "مساحات لكل فريق وفرع داخل أكاديميتك. لا شيء علني، ولا يظهر شيء من لاعب دون 18 حتى يوافق مشرف.",
  "Spaces for each team, branch and the whole academy": "مساحات لكل فريق وفرع وللأكاديمية كلها",
  "Posts and photos only with the family's yes": "منشورات وصور بموافقة العائلة فقط",
  "A moderation queue with a reason on every item": "قائمة إشراف مع سبب على كل عنصر",
  "Stories that last 24 hours, with counts and never names": "قصص تدوم 24 ساعة، بأعداد لا بأسماء",
  "The community moderation queue with posts held for child safety, bullying reports and an author under 18, beside a family home with the community strip":
    "قائمة إشراف المجتمع مع منشورات محجوزة لسلامة الأطفال وبلاغات تنمّر وكاتب دون 18، بجانب شاشة رئيسية للعائلة فيها شريط المجتمع",
  "The community moderation queue with posts held for review":
    "قائمة إشراف المجتمع مع منشورات محجوزة للمراجعة",
  "Stories from the touchline": "قصص من حافة الملعب",
  "Coaches share a short story with a team space: a result, a gala, a first dive. Members see it in the community, and the academy moderates it.":
    "يشارك المدرّبون قصة قصيرة مع مساحة فريق: نتيجة أو بطولة أو أول غطسة. يراها الأعضاء في المجتمع، وتشرف الأكاديمية عليها.",
  "Saturday: 3 to 1 at home": "السبت: 3 مقابل 1 على أرضنا",
  "Posted by Omar Haddad in U12 Boys": "نشره عمر حداد في تحت 12 بنين",
  "Gala day, first dive": "يوم البطولة، أول غطسة",
  "Seen by 24 of 31 members of the space": "شاهده 24 من 31 عضواً في المساحة",
  "Members only": "للأعضاء فقط",
  "Moderated before it shows": "يُراجَع قبل أن يظهر",
  "A coach or the front desk can hold, hide or remove a story":
    "يستطيع المدرّب أو الاستقبال حجب القصة أو إخفاءها أو إزالتها",
  "Rules the academy cannot switch off": "قواعد لا تستطيع الأكاديمية إيقافها",
  "The protections sit in the product, not in a policy document. They apply to every staff thread with a child, and every read of a reported thread leaves a trail.":
    "الحماية جزء من المنتج، لا من وثيقة سياسة. تنطبق على كل محادثة موظف مع طفل، وكل قراءة لمحادثة مُبلَّغ عنها تترك أثراً.",
  "A guardian is copied": "ولي الأمر في النسخة",
  "Added by the rule on any staff thread with a child under 18, and nobody at the academy can remove her":
    "تضيفه القاعدة إلى أي محادثة موظف مع طفل دون 18، ولا يستطيع أحد في الأكاديمية إزالته",
  "Staff cannot delete": "لا يستطيع الموظفون الحذف",
  "Families hide a message for themselves only": "تُخفي العائلات الرسالة عن نفسها فقط",
  "The safeguarding lead can read a reported thread": "يستطيع مسؤول الحماية قراءة محادثة مُبلَّغ عنها",
  "Every read is logged with a name, a time and a reason": "كل قراءة تُسجَّل باسم ووقت وسبب",
  "Kept 7 years for a minor, 2 years for an adult": "تُحفظ 7 سنوات للقاصر وسنتين للبالغ",
  "Previews never show an attachment name": "المعاينات لا تُظهر اسم المرفق أبداً",
  "Keep children safe": "احمِ الأطفال",
  "A guardian copied on every staff thread with a child under 18":
    "ولي أمر في نسخة من كل محادثة موظف مع طفل دون 18",
  "Staff cannot delete messages; families hide for themselves":
    "لا يستطيع الموظفون حذف الرسائل؛ وتخفيها العائلات عن نفسها",
  "Report a message in two taps": "بلّغ عن رسالة بنقرتين",
  "Safeguarding lead reads any thread, every read logged":
    "مسؤول الحماية يقرأ أي محادثة، وكل قراءة مسجّلة",
  "Reach everyone": "صِل إلى الجميع",
  "Direct, group, team and broadcast threads": "محادثات مباشرة وجماعية وللفرق وللبث",
  "Announcements to an audience with read receipts": "إعلانات لجمهور مع إيصالات قراءة",
  "Push, email and text with retries": "إشعارات فورية وبريد ورسائل نصية مع إعادة محاولة",
  "Quiet hours and digest mode per person": "ساعات هدوء ونمط ملخص لكل شخص",
  "Weekly digests for families, coaches and owners": "ملخصات أسبوعية للعائلات والمدرّبين والمالكين",
  "Notice wording per academy and language": "صياغة الإشعارات لكل أكاديمية ولغة",
  "Bring your own channels": "أحضر قنواتك الخاصة",
  "Your own Unifonic account, free to connect": "حسابك الخاص على Unifonic، والربط مجاني",
  "Your own Twilio account, free to connect": "حسابك الخاص على Twilio، والربط مجاني",
  "Your own WhatsApp account, free to connect": "حسابك الخاص على واتساب، والربط مجاني",
  "An own WhatsApp number on Academorix's account": "رقم واتساب خاص على حساب أكاديموريكس",
  "Delivery log with the provider's error": "سجل التسليم مع خطأ المزوّد",
  "Texts to people who said yes only": "رسائل نصية لمن وافق فقط",
  "Spaces, posts, polls and events": "مساحات ومنشورات واستطلاعات وفعاليات",
  "Moderation queue with the reason shown": "قائمة إشراف مع إظهار السبب",
  "Stories gone in 24 hours": "قصص تختفي بعد 24 ساعة",
  "Rules per space, set by the academy": "قواعد لكل مساحة، تحددها الأكاديمية",
  "Live streaming control room": "غرفة تحكم البث المباشر",
  "Stories and live on the phone, in version 1.1.0":
    "القصص والبث المباشر على الهاتف، في الإصدار 1.1.0",
  "Stories and live on the phone": "القصص والبث المباشر على الهاتف",
  "A sample case": "حالة نموذجية",
  "Saturday's away match, told to every family": "مباراة السبت خارج الملعب، تُبلَّغ لكل عائلة",
  "One pitch change, 38 families, no personal phones": "تغيير ملعب واحد، 38 عائلة، دون هواتف شخصية",
  "Omar Haddad announces that Thursday's U10 Boys session moves to Pitch 3. Each guardian gets it the way they chose, and Omar sees who has read it before he leaves home.":
    "يعلن عمر حداد أن حصة الخميس لتحت 10 بنين تنتقل إلى الملعب 3. يصل الإعلان إلى كل ولي أمر بالطريقة التي اختارها، ويرى عمر من قرأه قبل أن يغادر بيته.",
  "Announcement sent": "أُرسل الإعلان",
  "to U10 Boys families, 38 recipients.": "إلى عائلات تحت 10 بنين، 38 مستلماً.",
  "The first guardians read it.": "قرأه أول أولياء الأمور.",
  "Replies arrive in the same thread.": "تصل الردود في المحادثة نفسها.",
  "Six families have not yet read it.": "ست عائلات لم تقرأه بعد.",
  "Omar sends one reminder.": "يرسل عمر تذكيراً واحداً.",
  "Held for quiet hours:": "محجوز بسبب ساعات الهدوء:",
  "the reminder goes out when they end.": "يُرسَل التذكير حين تنتهي.",
  "The announcement to U10 Boys families with read receipts, beside a staff thread on a phone where the guardian is copied":
    "الإعلان لعائلات تحت 10 بنين مع إيصالات القراءة، بجانب محادثة موظف على هاتف يكون فيها ولي الأمر في النسخة",
  "See messages on your own academy": "شاهد الرسائل على أكاديميتك أنت",
  "We show you the inbox on a practice academy, set up with your teams, branches and families.":
    "نعرض لك صندوق الوارد على أكاديمية تدريبية، مجهّزة بفرقك وفروعك وعائلاتك.",
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {
  "Fees paid, not chased": "بلا مطاردة",
  "Send the invoice, skip the chasing": "ودع المطاردة",
  "The books, without the spreadsheet": "جدول بيانات",
  "Run payroll, not spreadsheets": "لا جداول البيانات",
  "Show parents progress, not a feeling": "تقدّماً",
  "Give every family an answer": "جواباً",
  "One app instead of five and a clipboard": "تطبيق واحد",
  "Put the whole week in a pocket": "في جيبك",
  "Stop texting children from personal phones": "من الهواتف الشخصية",
};
