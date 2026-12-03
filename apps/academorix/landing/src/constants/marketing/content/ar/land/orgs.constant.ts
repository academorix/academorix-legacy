import { DATA_LOCATION } from "@academorix/domain/company-facts";

const DL_EN = DATA_LOCATION.en;
const DL_AR = DATA_LOCATION.ar;

/**
 * Arabic for the "orgs" area of the 2026-11 redesign. See `../index.ts` for the voice and the
 * rules. Only strings no other part of the dictionary has: the same English text never gets two
 * translations.
 */
export const STRINGS: Record<string, string> = {
  // Hero
  "Academorix for academy groups and authorities": "أكاديموريكس لمجموعات الأكاديميات والهيئات",
  [`One organization above every academy and branch you run. Figures add up across them, each academy keeps its own records, and every record is stored ${DL_EN.short}.`]: `منظمة واحدة فوق كل أكاديمية وفرع تديره. الأرقام تُجمع عبرها، وتحتفظ كل أكاديمية بسجلاتها، وكل سجل مخزّن ${DL_AR.short}.`,
  "Academorix for Enterprise": "أكاديموريكس لخطة Enterprise",
  "Groups, federations and authorities": "المجموعات والاتحادات والهيئات",
  "Security and residency": "الأمان وموقع البيانات",
  "Roll-up, sample data. Elite Sports Group: 616 active athletes and AED 18,682.00 collected, with SAR 7,950.00 on its own line. Under it three academies: Elite Sports Academy, UAE, 3 branches, 412 athletes, in AED; Elite Sports Riyadh, Saudi Arabia, 180 athletes, in its own currency, SAR; Elite Sports Abu Dhabi, in set-up mode, 24 athletes, not yet counted in money.":
    "ملخّص مجمّع، بيانات تجريبية. Elite Sports Group: 616 رياضياً نشطاً و AED 18,682.00 محصّلة، ومعها SAR 7,950.00 في سطر مستقل. تحتها ثلاث أكاديميات: Elite Sports Academy في الإمارات، 3 فروع، 412 رياضياً، بالدرهم؛ وElite Sports Riyadh في السعودية، 180 رياضياً، بعملتها الخاصة وهي الريال؛ وElite Sports Abu Dhabi في وضع الإعداد، 24 رياضياً، لم تُحتسب بعد في المبالغ.",
  "Elite Sports Group": "Elite Sports Group",
  "Organization · 3 academies · 2 countries": "منظمة · 3 أكاديميات · دولتان",
  "Organization · 3 academies": "منظمة · 3 أكاديميات",
  "Active athletes": "الرياضيون النشطون",
  "AED 18,682.00": "AED 18,682.00",
  "SAR 7,950.00": "SAR 7,950.00",
  "collected, on its own line": "محصّلة، في سطر مستقل",
  "on its own line": "في سطر مستقل",
  AE: "AE",
  "UAE · 3 branches": "الإمارات · 3 فروع",
  "Collected, last 30 days": "المحصّل في آخر 30 يوماً",
  "Elite Sports Riyadh": "Elite Sports Riyadh",
  SA: "SA",
  "Its own currency, never converted": "عملتها الخاصة، دون تحويل أبداً",
  "own currency": "عملة مستقلة",
  "Elite Sports Abu Dhabi": "Elite Sports Abu Dhabi",
  "Set-up mode": "وضع الإعداد",
  "UAE · 1 branch": "الإمارات · فرع واحد",
  None: "بلا",
  "Test payments only": "مدفوعات تجريبية فقط",
  "Not yet counted in money": "لم تُحتسب بعد في المبالغ",
  "Sample data: an invented group, three academies in two countries":
    "بيانات تجريبية: مجموعة خيالية، ثلاث أكاديميات في دولتين",
  "Sample data: an invented group, three academies": "بيانات تجريبية: مجموعة خيالية، ثلاث أكاديميات",
  "Who this page is for": "لمن هذه الصفحة",
  "Several academies under one organization, in one country or two.":
    "عدة أكاديميات تحت منظمة واحدة، في دولة أو دولتين.",
  "Many branches": "فروع متعددة",
  "One academy across sites, venues and timetables.": "أكاديمية واحدة عبر مواقع وملاعب وجداول.",
  "Federations and authorities": "الاتحادات والهيئات",
  "Oversight of licences, standards and counts. In beta, by invitation.":
    "متابعة التراخيص والمعايير والأعداد. تجريبي، بدعوة.",

  // What changes for a group
  "What changes for a group": "ما الذي يتغيّر للمجموعة",
  "One organization": "منظمة واحدة",
  "Above every academy you run, with one switcher and one place to add the next one.":
    "فوق كل أكاديمية تديرها، بمبدّل واحد ومكان واحد لإضافة الأكاديمية التالية.",
  "Records, files, video and backups, for every academy in the group.":
    "السجلات والملفات والفيديو والنسخ الاحتياطية، لكل أكاديمية في المجموعة.",
  "Every opening logged": "كل فتح لسجل مُسجَّل",
  "Who opened a record, when and why, for the academy to read.":
    "من فتح السجل ومتى ولماذا، لتطّلع عليه الأكاديمية.",
  "Sample data: the Elite Sports Group organization home, and the command centre of an invented authority. Oversight is in beta.":
    "بيانات تجريبية: الصفحة الرئيسية لمنظمة Elite Sports Group، ومركز القيادة لهيئة خيالية. Oversight في المرحلة التجريبية.",
  "Sample data: the Elite Sports Group organization home.":
    "بيانات تجريبية: الصفحة الرئيسية لمنظمة Elite Sports Group.",
  "Organization home · academies side by side": "الصفحة الرئيسية للمنظمة · الأكاديميات جنباً إلى جنب",
  "The organization home for the sample Elite Sports Group: active athletes, collected and overdue per currency, and the three academies side by side, worked out at 16:32":
    "الصفحة الرئيسية للمنظمة التجريبية Elite Sports Group: الرياضيون النشطون والمحصّل والمتأخر لكل عملة، والأكاديميات الثلاث جنباً إلى جنب، محسوبة عند 16:32",
  "The command centre of an invented authority, in beta: academies, licences, and licences expiring in 30 days, worked out at 02:00":
    "مركز القيادة لهيئة خيالية، في المرحلة التجريبية: الأكاديميات والتراخيص والتراخيص التي تنتهي خلال 30 يوماً، محسوبة عند 02:00",
  "Organization home": "الصفحة الرئيسية للمنظمة",
  "The organization home for the sample Elite Sports Group: active athletes and money collected per currency, and the academies side by side, worked out at 16:32":
    "الصفحة الرئيسية للمنظمة التجريبية Elite Sports Group: الرياضيون النشطون والمبالغ المحصّلة لكل عملة، والأكاديميات جنباً إلى جنب، محسوبة عند 16:32",

  // Set-up timeline
  "From sign-up to live": "من التسجيل إلى الانطلاق",
  "Set up side by side, open when it's ready": "أعدّ كل شيء بالتوازي، وافتح عندما تكون جاهزاً",
  "In set-up mode your staff work as normal and nothing reaches families. Steps run alongside each other, then one readiness check opens each academy.":
    "في وضع الإعداد يعمل فريقك كالمعتاد ولا يصل شيء إلى العائلات. الخطوات تسير معاً، ثم يفتح فحص جاهزية واحد كل أكاديمية.",
  "With Academorix, in set-up mode": "مع أكاديموريكس، في وضع الإعداد",
  "Separate tools, one after another": "أدوات منفصلة، واحدة بعد الأخرى",
  Key: "المفتاح",
  "What the product does": "ما يفعله المنتج",
  "Sign-up": "التسجيل",
  Readiness: "الجاهزية",
  Organization: "المنظمة",
  "Made at sign-up. Name it, invite an admin, and it sits above every academy.":
    "تُنشأ عند التسجيل. سمِّها وادعُ إدارياً، فتصبح فوق كل أكاديمية.",
  "No level above the academy": "لا مستوى فوق الأكاديمية",
  Academies: "الأكاديميات",
  "Add an academy inside the organization, or copy its structure from one you run.":
    "أضف أكاديمية داخل المنظمة، أو انسخ هيكلها من أكاديمية تديرها.",
  "Sites, venues and opening hours, each with its own timetable.":
    "المواقع والملاعب وساعات العمل، ولكل منها جدولها.",
  "Staff invites": "دعوات الفريق",
  "Roles by academy, branch or team. Checks with expiry dates block assignment.":
    "أدوار حسب الأكاديمية أو الفرع أو الفريق. الفحوصات المنتهية تمنع التعيين.",
  Imports: "الاستيراد",
  "Athletes, families, teams and staff from a spreadsheet. Rows to fix are flagged.":
    "الرياضيون والعائلات والفرق والموظفون من جدول بيانات. الصفوف التي تحتاج تصحيحاً تُعلَّم.",
  "Academorix Pay with {provider}, paid to each academy's own account, in its currency.":
    "أكاديموريكس Pay مع {provider}، تُدفع المبالغ إلى حساب كل أكاديمية بعملتها.",
  Website: "الموقع",
  "A free site from your teams and times, with trial requests into Enrolment.":
    "موقع مجاني يُبنى من فرقك ومواعيدك، وطلبات التجربة تصل إلى التسجيل.",
  "The system checks payments, safety and messages first. Safety lines can't be skipped.":
    "يفحص النظام أولاً المدفوعات والسلامة والرسائل. بنود السلامة لا يمكن تجاوزها.",
  "Readiness check, then live": "فحص الجاهزية، ثم الانطلاق",
  "Readiness check": "فحص الجاهزية",
  "Typical set-up path, illustrative. With Academorix the organization comes first and academies, branches, staff invites, imports, payments and the website overlap in set-up mode before a readiness check opens the academy. With separate tools the same steps follow one another and there is no level above the academy. No time scale.":
    "مسار إعداد نموذجي، للتوضيح. مع أكاديموريكس تأتي المنظمة أولاً، ثم تتداخل الأكاديميات والفروع ودعوات الفريق والاستيراد والمدفوعات والموقع في وضع الإعداد قبل أن يفتح فحص الجاهزية الأكاديمية. ومع الأدوات المنفصلة تتتابع الخطوات نفسها ولا يوجد مستوى فوق الأكاديمية. بلا مقياس زمني.",
  "Typical set-up path, illustrative": "مسار إعداد نموذجي، للتوضيح",
  "No time scale. Your path depends on your data and on the payment provider's checks.":
    "بلا مقياس زمني. مسارك يعتمد على بياناتك وعلى فحوصات مزوّد الدفع.",

  // The organization level
  "What groups get": "ما تحصل عليه المجموعات",
  "The organization level, and the rules under it": "مستوى المنظمة، والقواعد التي تحته",
  "The academy stays the wall. An organization reads its academies one at a time and adds the results up afterwards.":
    "تبقى الأكاديمية هي الجدار. تقرأ المنظمة أكاديمياتها واحدة واحدة ثم تجمع النتائج.",
  "One switcher for the organization and its academies, and one place to add the next. Each academy keeps its own records, money and settings.":
    "مبدّل واحد للمنظمة وأكاديمياتها، ومكان واحد لإضافة التالية. تحتفظ كل أكاديمية بسجلاتها ومبالغها وإعداداتها.",
  "The switcher of the sample Elite Sports Group: the organization, where you are the owner, and its three academies, two in AED and SAR and one in set-up":
    "مبدّل المنظمة التجريبية Elite Sports Group: المنظمة التي أنت مالكها، وأكاديمياتها الثلاث، اثنتان بالدرهم والريال وواحدة قيد الإعداد",
  "Athletes, attendance, collected against billed and overdue, side by side. Updated within 10 minutes of a change; money per currency, never converted.":
    "الرياضيون والحضور والمحصّل مقابل المفوتر والمتأخر، جنباً إلى جنب. تُحدَّث خلال 10 دقائق من أي تغيير، والمبالغ لكل عملة دون تحويل أبداً.",
  "Academies side by side for the sample group: athletes, attendance and overdue per academy, each in its own currency":
    "الأكاديميات جنباً إلى جنب للمجموعة التجريبية: الرياضيون والحضور والمتأخر لكل أكاديمية، كل منها بعملتها",
  "Roles and reach": "الأدوار ونطاق الوصول",
  "Owner, admin or viewer, reaching every academy or chosen ones. Out of reach means not there: not a row, a total or a hint.":
    "مالك أو إداري أو مشاهد، يصل إلى كل الأكاديميات أو إلى أكاديميات محددة. ما هو خارج النطاق غير موجود: لا صف ولا إجمالي ولا تلميح.",
  "The organization's members: Khalid Al Mansoori, owner of every academy; Mariam Saleh, admin of every academy and new ones; Omar Haddad, viewer of the Abu Dhabi academy":
    "أعضاء المنظمة: خالد المنصوري، مالك كل الأكاديميات؛ مريم صالح، إدارية لكل الأكاديميات والجديدة منها؛ عمر حداد، مشاهد لأكاديمية أبوظبي",
  "Data in Milan, Italy": "البيانات في ميلانو، إيطاليا",
  "Where your data is kept, checked today: records, files and video, backups and website form entries in Italy; the Assistant, when on, in the US or EU":
    "أين تُحفظ بياناتك، تم التحقق اليوم: السجلات والملفات والفيديو والنسخ الاحتياطية وإدخالات نماذج الموقع في إيطاليا؛ والمساعد، عند تشغيله، في الولايات المتحدة أو الاتحاد الأوروبي",
  Audit: "التدقيق",
  "Every change is written with who and when. Personal and special-category values stay hidden; a reveal needs a reason and is logged too.":
    "كل تغيير يُسجَّل مع من فعله ومتى. القيم الشخصية والحساسة تبقى مخفية، وكشفها يتطلب سبباً ويُسجَّل أيضاً.",
  "An audit line, pay profile updated by Mariam Saleh: the bank account shows its last four digits before and after, salary and routing code stay hidden":
    "سطر تدقيق: تحديث ملف الراتب بواسطة مريم صالح. الحساب البنكي يظهر بآخر أربعة أرقام قبل التغيير وبعده، والراتب ورمز التوجيه مخفيان",
  "Single sign-on, where offered": "تسجيل الدخول الموحّد، حيثما يتوفر",
  "Officials at an authority sign in with its own identity provider, with roles for each office. For academy groups, ask us.":
    "يسجّل مسؤولو الهيئة دخولهم عبر مزوّد الهوية الخاص بها، مع أدوار لكل مكتب. لمجموعات الأكاديميات، اسألنا.",
  "Sign in to Oversight for an invented authority: continue with its own sign-in, or use a passkey; roles come from the authority, one per office":
    "تسجيل الدخول إلى Oversight لهيئة خيالية: تابع بتسجيل الدخول الخاص بها أو استخدم مفتاح مرور؛ الأدوار تأتي من الهيئة، دور لكل مكتب",
  "Audit lines are recorded, and a reveal needs a reason and is logged too. Single sign-on is offered to authorities in beta.":
    "أسطر التدقيق تُسجَّل، والكشف يتطلب سبباً ويُسجَّل أيضاً. تسجيل الدخول الموحّد متاح للهيئات في المرحلة التجريبية.",

  // Security
  [`${DL_EN.label}, opened on the record`]: `${DL_AR.label}، وتُفتح بسجل`,
  "Academies trust you with children's records, and you trust us with them. Here is where they live and who can open them.":
    "تأتمنك الأكاديميات على سجلات الأطفال، وتأتمننا أنت عليها. هنا ترى أين تُحفظ ومن يستطيع فتحها.",
  "Each academy isolated in the application, and again by the database":
    "كل أكاديمية معزولة في التطبيق، ومرة أخرى في قاعدة البيانات",
  "Two-step sign-in and passkeys; require two-step sign-in for every admin":
    "تسجيل دخول بخطوتين ومفاتيح مرور، مع إلزام كل إداري بالخطوتين",
  "Encrypted in transit and at rest; backups with point-in-time recovery":
    "تشفير أثناء النقل وعند التخزين، ونسخ احتياطية مع استرجاع إلى لحظة محددة",
  "Families can read who opened their child's records": "تستطيع العائلات معرفة من فتح سجلات أطفالها",
  "Visit the trust centre": "زُر مركز الثقة",
  "Where each kind of data is kept": "أين يُحفظ كل نوع من البيانات",
  What: "ماذا",
  "Academy records, files, video and backups": "سجلات الأكاديمية وملفاتها والفيديو والنسخ الاحتياطية",
  "For every academy in the group, in one region with its own databases, files and backups.":
    "لكل أكاديمية في المجموعة، في منطقة واحدة بقواعد بياناتها وملفاتها ونسخها الاحتياطية.",
  "Amazon Web Services eu-south-1": "Amazon Web Services eu-south-1",
  "The Assistant, on from day one until an academy switches it off":
    "المساعد، مفعّل من اليوم الأول حتى توقفه الأكاديمية",
  "The facts a request needs, with contact details removed. Switch it off and that processing stops; everything else keeps working.":
    "الوقائع التي يحتاجها الطلب فقط، بعد حذف بيانات التواصل. أوقفه فتتوقف هذه المعالجة، ويستمر كل شيء آخر.",
  "Processed in the US or EU": "تُعالَج في الولايات المتحدة أو الاتحاد الأوروبي",
  "Website forms": "نماذج الموقع",
  [`Entries pass through the edge on the way and are stored only ${DL_EN.short}.`]: `تمرّ الإدخالات عبر الحافة في طريقها، ولا تُخزَّن إلا ${DL_AR.short}.`,
  "Passes through the edge": "تمرّ عبر الحافة",
  "Academorix support": "دعم أكاديموريكس",
  "Sees an academy only after the academy allows it, for a set time, and every request is recorded.":
    "لا يطّلع على أكاديمية إلا بعد أن تسمح هي بذلك، لمدة محددة، وكل طلب يُسجَّل.",
  "By the academy's grant": "بإذن من الأكاديمية",
  "Time-bound": "لمدة محددة",
  "What never rolls up to the organization": "ما لا يصل أبداً إلى المنظمة",
  "Set by Academorix": "تحدده أكاديموريكس",
  "A child's, family's or staff member's name": "اسم طفل أو عائلة أو موظف",
  "A safeguarding case, its detail or who raised it": "قضية حماية، أو تفاصيلها، أو من أبلغ عنها",
  "Medical, injury or clearance details": "تفاصيل طبية أو إصابات أو تصاريح لياقة",
  "Messages, notes and documents": "الرسائل والملاحظات والمستندات",
  "Money added across currencies": "مبالغ مجموعة عبر عملات مختلفة",
  "Any academy outside a member's reach": "أي أكاديمية خارج نطاق العضو",
  "SOC 2 Type I · preparing": "SOC 2 Type I · قيد التحضير",
  "Independent certification is next. We are preparing for SOC 2 Type I, starting with a review of how our controls are designed.":
    "الشهادة المستقلة هي الخطوة التالية. نستعد لـ SOC 2 Type I، ونبدأ بمراجعة كيفية تصميم ضوابطنا.",
  "We answer security questionnaires and supplier forms during onboarding, and sign a data processing agreement.":
    "نجيب عن استبيانات الأمان ونماذج الموردين أثناء الانضمام، ونوقّع اتفاقية معالجة البيانات.",

  // Sample stories
  "Sample stories": "قصص تجريبية",
  "An invented group, sample data": "مجموعة خيالية، بيانات تجريبية",
  "How a group runs on Academorix": "كيف تعمل مجموعة على أكاديموريكس",
  "Previous story": "القصة السابقة",
  "Next story": "القصة التالية",
  "Elite Sports Group · organization": "Elite Sports Group · منظمة",
  "Three academies, one home for the owner": "ثلاث أكاديميات، ومكان واحد للمالك",
  "Khalid sees each academy's athletes, attendance and money side by side, and opens any one of them from the same switcher.":
    "يرى خالد رياضيي كل أكاديمية وحضورها ومبالغها جنباً إلى جنب، ويفتح أيّاً منها من المبدّل نفسه.",
  "The sample Elite Sports Group: 616 active athletes across 3 academies, listed one by one":
    "المجموعة التجريبية Elite Sports Group: 616 رياضياً نشطاً في 3 أكاديميات، مرتبين واحدة بعد الأخرى",
  "Elite Sports Riyadh · Saudi Arabia": "Elite Sports Riyadh · السعودية",
  "A second country, a second currency": "دولة ثانية، وعملة ثانية",
  "Riyadh bills families in SAR and is paid to its own account. The group's totals keep AED and SAR on their own lines.":
    "تفوتر الرياض العائلات بالريال وتُدفع المبالغ إلى حسابها. وإجماليات المجموعة تُبقي الدرهم والريال في سطرين مستقلين.",
  "Collected of billed, per currency: one line in AED and one in SAR, never one converted figure":
    "المحصّل من المفوتر لكل عملة: سطر بالدرهم وسطر بالريال، ولا رقم واحد محوَّل أبداً",
  "Elite Sports Abu Dhabi · new academy": "Elite Sports Abu Dhabi · أكاديمية جديدة",
  "A new academy, opened in set-up mode": "أكاديمية جديدة، تُفتح في وضع الإعداد",
  "Staff build teams and import athletes while families hear nothing. One readiness check, then the held invitations go out.":
    "يبني الفريق الفرق ويستورد الرياضيين دون أن تعلم العائلات بشيء. فحص جاهزية واحد، ثم تُرسَل الدعوات المحجوزة.",
  "Set-up, 2 of 6 in set-up mode: first team added, a coach invited and athletes being added with 8 rows to fix, payments needing information":
    "الإعداد، 2 من 6 في وضع الإعداد: أُضيف أول فريق، ودُعي مدرّب، ويجري إضافة الرياضيين مع 8 صفوف تحتاج تصحيحاً، والمدفوعات تحتاج معلومات",
  "National Youth Sport Authority · invented": "الهيئة الوطنية لرياضة الشباب · خيالية",
  "A federation pilot on sample data": "تجربة اتحاد على بيانات تجريبية",
  "Officials see licences, staff checks and counts for every academy. Never a child's name.":
    "يرى المسؤولون التراخيص وفحوصات الموظفين والأعداد لكل أكاديمية. ولا يرون اسم طفل أبداً.",
  "The overview of an invented authority: academies, staff fully verified and licences expiring in 30 days":
    "نظرة عامة على هيئة خيالية: الأكاديميات، والموظفون المتحقَّق منهم بالكامل، والتراخيص التي تنتهي خلال 30 يوماً",

  // Contact
  "Tell us how your academies are set up": "أخبرنا كيف تُدار أكاديمياتك",
  "A person from our team reads every message and replies from hello@academorix.com.":
    "يقرأ شخص من فريقنا كل رسالة ويردّ من hello@academorix.com.",
  "A call about your academies, branches, currencies and how you report today.":
    "مكالمة عن أكاديمياتك وفروعك وعملاتك وكيف تُعدّ تقاريرك اليوم.",
  "A demo on the sample group, or on an invented authority for federations.":
    "عرض على المجموعة التجريبية، أو على هيئة خيالية للاتحادات.",
  "A set-up plan in the product's order: organization, academies, staff, imports, payments, website.":
    "خطة إعداد بترتيب المنتج: المنظمة، الأكاديميات، الفريق، الاستيراد، المدفوعات، الموقع.",
  "The Enterprise plan in short": "خطة Enterprise باختصار",
  Capacity: "السعة",
  "{{plan:enterprise.athletes}} athletes and {{plan:enterprise.academies}} academies, more as agreed":
    "{{plan:enterprise.athletes}} رياضي و{{plan:enterprise.academies}} أكاديميات، والمزيد حسب الاتفاق",
  Price: "السعر",
  "From {{price:plan.enterprise.month}} a month, {{plan:enterprise.term_months}} months. Prices exclude VAT":
    "من {{price:plan.enterprise.month}} شهرياً، لمدة {{plan:enterprise.term_months}} شهراً. الأسعار لا تشمل ضريبة القيمة المضافة",
  "Own domain": "نطاق خاص",
  "Add-on, {{price:addon.own_domain.starter}} a month, on every plan":
    "إضافة بـ {{price:addon.own_domain.starter}} شهرياً، على كل خطة",
  Billing: "الفوترة",
  "One invoice from us, in {{plan:plans.currency}}":
    "فاتورة واحدة منا، بالدرهم {{plan:plans.currency}}",
  "Group, federation or authority": "مجموعة أو اتحاد أو هيئة",
  "you@yourgroup.example": "you@yourgroup.example",
  "Operations or academy manager": "العمليات أو مدير أكاديمية",
  "Federation or authority official": "مسؤول في اتحاد أو هيئة",
  "IT or data protection": "تقنية المعلومات أو حماية البيانات",
  "One academy, several branches": "أكاديمية واحدة، عدة فروع",
  "One, several branches": "واحدة، عدة فروع",
  "2 to 5 academies": "من 2 إلى 5 أكاديميات",
  "2 to 5": "من 2 إلى 5",
  "More than 5 academies": "أكثر من 5 أكاديميات",
  "More than 5": "أكثر من 5",
  "A federation or authority": "اتحاد أو هيئة",
  "An authority": "هيئة",
  Message: "الرسالة",
  "Three academies in Dubai, Abu Dhabi and Riyadh. We want one view of attendance and fees, with each academy kept separate.":
    "ثلاث أكاديميات في دبي وأبوظبي والرياض. نريد رؤية واحدة للحضور والرسوم، مع إبقاء كل أكاديمية منفصلة.",
  "Academorix may contact me about this request. No newsletters unless I ask.":
    "يجوز لأكاديموريكس التواصل معي بشأن هذا الطلب. لا نشرات بريدية إلا إذا طلبتها.",
  "Send to our team": "أرسل إلى فريقنا",
  "Your message is hosted on Amazon Web Services in Milan, Italy.":
    "تُستضاف رسالتك على Amazon Web Services في ميلانو، إيطاليا.",
  "Thank you, your message is with our team": "شكراً لك، رسالتك وصلت إلى فريقنا",
  "A person from our team reads it and replies to {email}.":
    "يقرأها شخص من فريقنا ويردّ على {email}.",
  "Enter your organization's name.": "أدخل اسم منظمتك.",
  "Choose how many academies.": "اختر عدد الأكاديميات.",
  "We need your permission to contact you about this request.":
    "نحتاج إذنك للتواصل معك بشأن هذا الطلب.",
  [`Records, files and backups are stored ${DL_EN.short}. We give academies at least 14 days' written notice before a planned move to another location, naming the location and the date. If an outage or the impairment of a region forces a move, we tell them in writing within 72 hours after the move starts, naming the location and the reason.`]: `تُخزَّن السجلات والملفات والنسخ الاحتياطية ${DL_AR.short}. نُرسل إلى الأكاديميات إشعاراً كتابياً قبل ١٤ يوماً على الأقل من أي نقل مخطّط له إلى موقع آخر، نذكر فيه الموقع والتاريخ. وإذا فرض انقطاعٌ أو خللٌ في إحدى المناطق نقلَ البيانات، نُبلغها كتابياً خلال ٧٢ ساعة من بدء النقل، مع ذكر الموقع والسبب.`,
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {
  "Academorix for academy groups and authorities": "والهيئات",
};
