/**
 * Arabic (landing polish, 2026-09-29; trial actions 2026-10-03): the free-trial primary actions,
 * the trial band, the Solutions menu's screenshot previews and the About page. See `./index.ts`
 * for the voice and the rules.
 */
export const STRINGS: Record<string, string> = {
  // Primary actions
  "Start free trial": "ابدأ التجربة المجانية",
  "Start 15-day free trial": "ابدأ تجربة مجانية لمدة 15 يومًا",
  "Open dashboard": "افتح لوحة التحكم",
  "Learn more": "اعرف المزيد",
  "Start a 15-day free trial with every Pro feature and no card, or see Academorix with your own sports, branches and squads in a 30-minute demo.":
    "ابدأ تجربة مجانية لمدة 15 يومًا بكل مزايا الخطة الاحترافية ودون بطاقة دفع، أو شاهد Academorix مع رياضاتك وفروعك وفرقك في عرض توضيحي مدته 30 دقيقة.",
  "Academies on Academorix": "أكاديميات تعمل على Academorix",

  // Solutions menu previews (real screens)
  "Real screens from the demo academy.": "شاشات حقيقية من الأكاديمية التجريبية.",
  "The console overview: active athletes, attendance, money collected and overdue, and a 12-week attendance chart":
    "نظرة عامة في لوحة التحكم: الرياضيون النشطون والحضور والمبالغ المحصّلة والمتأخرة ومخطط الحضور لـ 12 أسبوعاً",
  "The coach app's Today screen: the next training session, who is going, and registers due":
    "شاشة اليوم في تطبيق المدرّب: الحصة التدريبية التالية ومن سيحضر وسجلات الحضور المستحقة",
  "The family app's home screen: each child's team and attendance, and open invoices":
    "الشاشة الرئيسية في تطبيق العائلة: فريق كل طفل وحضوره والفواتير المفتوحة",
  "An athlete's profile in the app: attendance and a gold football progress card":
    "ملف الرياضي في التطبيق: الحضور وبطاقة تقدّم ذهبية لكرة القدم",
  "Every branch, team and season in one tree, with the right currency and tax for each.":
    "كل فرع وفريق وموسم في شجرة واحدة، بالعملة والضريبة الصحيحتين لكل منها.",
  "The console's organisations and branches: regions, branches, teams and athletes per branch":
    "المؤسسات والفروع في لوحة التحكم: المناطق والفروع والفرق والرياضيون في كل فرع",
  "Fixtures, competitions and results, entered by coaches and published to families.":
    "المباريات والمسابقات والنتائج، يدخلها المدرّبون وتُنشر للعائلات.",
  "The console's fixtures list: upcoming matches by competition and date":
    "قائمة المباريات في لوحة التحكم: المباريات القادمة حسب المسابقة والتاريخ",
  "Term timetables on one calendar, with every venue and coach in view.":
    "جداول الفصل الدراسي في تقويم واحد، مع كل موقع ومدرّب أمامك.",
  "The console's week calendar with recurring swim and football sessions":
    "تقويم الأسبوع في لوحة التحكم مع حصص سباحة وكرة قدم متكررة",
  "Every session's register, with late ones flagged before they're forgotten.":
    "سجل حضور كل حصة، مع تنبيه للمتأخر منها قبل أن يُنسى.",
  "The console's attendance registers: open, late, submitted and confirmed sessions":
    "سجلات الحضور في لوحة التحكم: حصص مفتوحة ومتأخرة ومُرسلة ومؤكَّدة",
  "One household per family, whatever each child trains in.":
    "أسرة واحدة لكل عائلة، مهما كانت رياضة كل طفل.",
  "The console's families and guardians: households, guardians, balances and consents":
    "العائلات وأولياء الأمور في لوحة التحكم: الأسر وأولياء الأمور والأرصدة والموافقات",
  "Spaces, capacity, opening hours and hire prices in one list.":
    "المساحات والطاقة الاستيعابية وساعات العمل وأسعار الاستئجار في قائمة واحدة.",
  "The console's facilities and resources: venues, pitches and courts with capacity and hire prices":
    "المرافق والموارد في لوحة التحكم: المواقع والملاعب مع الطاقة الاستيعابية وأسعار الاستئجار",

  // About
  "Our story": "قصتنا",
  "So we are building one place for the whole academy: an app for coaches, families and athletes, and a console for the people who run it. Every screen starts from a real job, from the register at the poolside to the receipt at the end of term.":
    "لذلك نبني مكاناً واحداً للأكاديمية كلها: تطبيقاً للمدرّبين والعائلات والرياضيين، ولوحة تحكم لمن يديرونها. كل شاشة تبدأ من مهمة حقيقية، من سجل الحضور بجانب المسبح إلى الإيصال في نهاية الفصل.",
  "Less admin at the touchline. More time for the session.":
    "أعمال إدارية أقل على خط الملعب. ووقت أكثر للحصة.",
  "Three commitments shape every screen": "ثلاثة التزامات تشكّل كل شاشة",
  "Every sport, no forks": "كل رياضة، دون نسخ منفصلة",
  "The platform speaks each sport's language — its sessions, squads, scores and cards — without special-case code.":
    "تتحدث المنصة لغة كل رياضة — حصصها وفرقها ونتائجها وبطاقاتها — دون شيفرة خاصة لكل حالة.",
  "Safety the product enforces": "حماية يفرضها المنتج",
  "Safe pickup, consent and access rules are checked by the software, not written in a policy nobody reads.":
    "الاستلام الآمن والموافقات وقواعد الوصول يتحقق منها البرنامج، لا سياسة مكتوبة لا يقرؤها أحد.",
  "Families never pay for the app": "العائلات لا تدفع أبداً مقابل التطبيق",
  "Academies subscribe. Guardians and athletes use the app free of charge, in English or Arabic.":
    "الأكاديميات هي التي تشترك. وأولياء الأمور والرياضيون يستخدمون التطبيق مجاناً، بالعربية أو الإنجليزية.",
  "Who we are, and where": "من نحن، وأين نعمل",
  "Figentra Technologies FZ-LLC": "Figentra Technologies FZ-LLC",
  "Registered in": "مسجّلة في",
  "Ras Al Khaimah, United Arab Emirates": "رأس الخيمة، الإمارات العربية المتحدة",
  Licence: "الرخصة",
  "RAKEZ Services Licence No. 47034892": "رخصة خدمات راكز رقم 47034892",
  "Where we operate": "أين نعمل",
  "We're building with our first academies in the Gulf, in English and Arabic from day one, with prices in UAE dirhams, Saudi riyals or US dollars.":
    "نبني مع أولى أكاديمياتنا في الخليج، بالعربية والإنجليزية منذ اليوم الأول، وبأسعار بالدرهم الإماراتي أو الريال السعودي أو الدولار الأمريكي.",
  "Across the Gulf": "في أنحاء الخليج",
  English: "English",
  Arabic: "العربية",
  "Questions about Academorix, a partnership or your data — write to us and a person replies.":
    "أسئلة عن Academorix أو شراكة أو بياناتك — راسلنا وسيرد عليك شخص حقيقي.",
  "General enquiries": "الاستفسارات العامة",
  "Legal and data protection": "الشؤون القانونية وحماية البيانات",
  "How we build": "كيف نبني",
  "Safe, private, and made for every sport": "آمن وخاص، ومصمَّم لكل رياضة",
  "Safety first": "الحماية أولاً",
  "Safe pickup, enforced consent and ratio checks are in every plan, because an academy is responsible for children.":
    "الاستلام الآمن والموافقات المُلزمة والتحقق من النسب موجودة في كل خطة، لأن الأكاديمية مسؤولة عن أطفال.",
  "Private by design": "الخصوصية في التصميم",
  "Access follows each person's role, families can see who viewed their child's data, and child data stays out of product analytics.":
    "الوصول يتبع دور كل شخص، والعائلات ترى من اطّلع على بيانات طفلها، وبيانات الأطفال تبقى خارج تحليلات المنتج.",
  "Pitches, pools, dojos and courts share one platform, each with its own words and its own progress card.":
    "الملاعب والمسابح وصالات الفنون القتالية تتشارك منصة واحدة، لكل منها مصطلحاتها وبطاقة تقدّمها.",
  "Visit the Trust center": "زر مركز الثقة",
  "Our first academies shape what we build next. Start a 15-day free trial, or see it with your own squads in a demo.":
    "أولى أكاديمياتنا تحدد ما نبنيه لاحقاً. ابدأ تجربة مجانية لمدة 15 يومًا، أو شاهده مع فرقك في عرض توضيحي.",

  // Home page AI section
  "✦ New": "✦ جديد",
  "On every plan": "على كل خطة",
  "A brief before every session": "موجز قبل كل حصة",
  "A weekly summary in their language": "ملخّص أسبوعي بلغتهم",
  // Academorix AI beta (row 5.11)
  "✦ Beta": "✦ نسخة تجريبية",
};

/** English title → Arabic `titleMark` (a substring of the Arabic title). */
export const MARKS: Record<string, string> = {
  "Three commitments shape every screen": "كل شاشة",
  "Who we are, and where": "وأين نعمل",
  "Safe, private, and made for every sport": "لكل رياضة",
};
