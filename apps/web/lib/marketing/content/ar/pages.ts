/**
 * Arabic (pages): English text → Arabic draft. Generated from the translation worksheet; edit
 * freely — the seed (`pnpm --filter @academorix/studio seed`) checks every entry is used and
 * every English string has one. See `./index.ts` for the voice and the rules.
 */
import { REGISTRY_SPORT_COUNT, SPORT_PAGE_COUNT, SPORTS_FAQ_ANSWER } from "../sport-counts";

/**
 * "{n} sports coded" with the Arabic counted noun and its adjective in agreement (Western digits,
 * as on the rest of the site): 1 رياضة واحدة مبرمجة, 2 رياضتان مبرمجتان, 3–10 رياضات, 11+ رياضة.
 */
function arSportsCoded(n: number): string {
  if (n === 1) return "رياضة واحدة مبرمجة";
  if (n === 2) return "رياضتان مبرمجتان";
  return n % 100 >= 3 && n % 100 <= 10 ? `${n} رياضات مبرمجة` : `${n} رياضة مبرمجة`;
}

export const STRINGS: Record<string, string> = {
  Home: "الرئيسية",
  "Schedules, squads, attendance, progress, safeguarding and payments for every sport. One app for coaches, families and athletes, and a console for academy owners.":
    "الجداول والفرق والحضور والتقدّم والحماية والمدفوعات لكل رياضة. تطبيق واحد للمدرّبين والعائلات والرياضيين، ولوحة تحكم لمالكي الأكاديميات.",
  "The operating system for sports academies": "نظام التشغيل للأكاديميات الرياضية",
  "Every sport. One academy.": "كل الرياضات. أكاديمية واحدة.",
  "Schedules, squads, attendance, progress, safe pickup and payments — for football pitches and swimming pools, dojos and courts, across every branch.":
    "الجداول والفرق والحضور والتقدّم والاستلام الآمن والمدفوعات — لملاعب كرة القدم وأحواض السباحة، وصالات الفنون القتالية والملاعب، في كل الفروع.",
  Owner: "المالك",
  "The whole academy on one screen": "الأكاديمية كلها على شاشة واحدة",
  "Every branch's sessions, athletes and capacity": "حصص كل فرع ورياضيوه وطاقته الاستيعابية",
  "Collected, due and overdue in one ledger": "المحصَّل والمستحق والمتأخر في دفتر واحد",
  "Ratio and credential alerts before they bite": "تنبيهات النسب والاعتمادات قبل أن تتحوّل إلى مشكلة",
  "Today's sessions and who's actually coming": "حصص اليوم ومن سيحضر فعلاً",
  "The register in a few taps, even offline": "سجل الحضور بلمسات قليلة، حتى دون اتصال",
  "Assess players on their sport's own card": "قيّم اللاعبين على بطاقة رياضتهم",
  "All your children's weeks together": "أسابيع كل أطفالك في مكان واحد",
  "Reply going or not going in one tap": "ردّ بالحضور أو الاعتذار بلمسة واحدة",
  "Pay invoices and see every receipt": "ادفع الفواتير واطّلع على كل الإيصالات",
  "Your card, your progress": "بطاقتك، تقدّمك",
  "A card shaped by your sport": "بطاقة على مقاس رياضتك",
  "Attendance streaks and gradings": "سلاسل الحضور واختبارات الترقية",
  "What to work on next, from your coach": "ما تعمل عليه بعد ذلك، من مدرّبك",
  "Academorix at a glance": "Academorix في لمحة",
  "sports coded in the registry, plus a universal profile for any other":
    "رياضات مبرمجة في السجل، إضافة إلى ملف عام لأي رياضة أخرى",
  "personas: owner, coach, family and athlete": "أدوار: المالك، والمدرّب، والعائلة، والرياضي",
  "access layers: academy, branch, team, person":
    "مستويات وصول: الأكاديمية، والفرع، والفريق، والشخص",
  "languages written first-hand, with right-to-left":
    "لغتان مكتوبتان أصلاً، مع دعم الكتابة من اليمين إلى اليسار",
  "A day at the academy": "يوم في الأكاديمية",
  "From sign-up to receipt, one thread": "من التسجيل حتى الإيصال، خيط واحد",
  "Follow one child through one day. Every step is recorded once and shown to the right people — nobody re-types anything.":
    "تابِع طفلاً واحداً خلال يوم واحد. كل خطوة تُسجَّل مرة واحدة وتظهر للأشخاص المعنيين — لا أحد يعيد إدخال شيء.",
  Registration: "التسجيل",
  "Guardian · app": "وليّ الأمر · التطبيق",
  "Mariam registers Lina for U10 Swim. Photo and medical consent are recorded with the registration, not in a separate form.":
    "تسجّل مريم ابنتها لينا في سباحة تحت 10 سنوات. موافقة الصور والموافقة الطبية تُسجَّلان مع التسجيل نفسه، لا في نموذج منفصل.",
  "Session reminder": "تذكير بالحصة",
  "Coach · app": "المدرّب · التطبيق",
  "Families get one reminder and reply going or not going. The coach sees the count before picking the squad.":
    "تتلقى العائلات تذكيراً واحداً وتردّ بالحضور أو الاعتذار. ويرى المدرّب العدد قبل اختيار الفريق.",
  Attendance: "الحضور",
  "Coach · offline": "المدرّب · دون اتصال",
  "The register is taken at the poolside with no signal and syncs later. Late and excused are recorded, not guessed.":
    "يُسجَّل الحضور بجانب المسبح دون إشارة ويُزامَن لاحقاً. التأخّر والغياب بعذر يُسجَّلان، لا يُخمَّنان.",
  "Head coach · console": "المدرّب الرئيسي · لوحة التحكم",
  "The assessment lands on the sport's own card. The head coach reviews it before the family sees the change.":
    "يصل التقييم إلى بطاقة الرياضة نفسها. ويراجعه المدرّب الرئيسي قبل أن ترى العائلة التغيير.",
  Payment: "الدفع",
  "Payer · app": "الدافع · التطبيق",
  "The term invoice is paid by card. Both guardians see the receipt; only the payer is charged.":
    "تُدفع فاتورة الفصل بالبطاقة. يرى وليّا الأمر الإيصال؛ ولا يُحاسَب إلا الدافع.",
  "Switch sport, watch the card change": "بدّل الرياضة وشاهد البطاقة تتغيّر",
  "One player card, driven by the sport registry. Football gets a rating card, swimming a lane card with PBs, karate a belt card — the brand stays, the sport changes the pattern, pictogram and words.":
    "بطاقة لاعب واحدة يقودها سجل الرياضات. كرة القدم لها بطاقة تقييم، والسباحة بطاقة مسار بأفضل الأزمنة، والكاراتيه بطاقة حزام — الهوية ثابتة، والرياضة تغيّر النقش والرمز والمصطلحات.",
  "Explore every sport": "استكشف كل الرياضات",
  "Families know the moment training ends": "تعرف العائلات لحظة انتهاء التمرين",
  "Academorix tells guardians who collected their child, and when. Safety that runs on its own, without adding a single job for your coaches.":
    "يُخبر Academorix أولياء الأمور بمن استلم طفلهم ومتى. سلامة تعمل من تلقاء نفسها، دون أن تضيف مهمة واحدة على مدرّبيك.",
  Lina: "لينا",
  Dad: "بابا",
  "QR scanned by Coach Dana": "رمز QR مسحته المدرّبة دانة",
  Arrived: "وصلت",
  Training: "التمرين",
  "Pickup by code": "الاستلام برمز",
  "Nobody leaves with a child unless a guardian named them.":
    "لا يغادر أحد مع طفل ما لم يسمّه وليّ أمره.",
  "An access log for guardians": "سجل وصول لأولياء الأمور",
  "Families see which staff opened their child's record.": "ترى العائلات أيّ الموظفين فتح ملف طفلها.",
  "Ratios checked before kick-off": "التحقق من النسب قبل بداية الحصة",
  "Short-staffed sessions are stopped before they start.":
    "الحصص الناقصة الطاقم تتوقف قبل أن تبدأ.",
  "Explore guardian safety": "استكشف سلامة الأطفال",
  "See the academy": "شاهِد الأكاديمية",
  "Know which days fill and who owes what": "اعرف أي الأيام تمتلئ ومن عليه مستحقات",
  "Attendance by day and week, and collections against overdue — the console turns the week's records into two charts an owner reads in seconds.":
    "الحضور حسب اليوم والأسبوع، والتحصيل مقابل المتأخرات — تحوّل لوحة التحكم سجلات الأسبوع إلى رسمين بيانيين يقرؤهما المالك في ثوانٍ.",
  "Demo data in the shape of a real academy's records. Your console shows your own.":
    "بيانات تجريبية بشكل سجلات أكاديمية حقيقية. لوحة تحكمك تعرض بياناتك أنت.",
  "An assistant for everyone at the academy": "مساعد للجميع في الأكاديمية",
  "Your records in, explainable suggestions out, and a person makes every call.":
    "سجلاتك دخلاً، واقتراحات مُفسَّرة خروجاً، والقرار للشخص دائماً.",
  "Plans and a pre-session heads-up": "خطط وتنبيهات قبل الحصص",
  Owners: "المالكون",
  "Answers in plain language": "إجابات بلغة بسيطة",
  "One thing to work on next": "أمر واحد للعمل عليه لاحقاً",
  "A weekly digest, EN or AR": "ملخّص أسبوعي، بالعربية أو الإنجليزية",
  "Explore Academorix AI": "استكشف ذكاء Academorix",
  AED: "AED",
  "Why switch": "لماذا الانتقال",
  "Academorix vs the usual toolkit": "Academorix مقابل الأدوات المعتادة",
  "Most academies run on spreadsheets and group chats, or on gym software built for memberships rather than athletes.":
    "تعمل معظم الأكاديميات على جداول البيانات ومجموعات الدردشة، أو على برامج صالات رياضية صُمّمت للاشتراكات لا للرياضيين.",
  "Spreadsheets + WhatsApp": "جداول البيانات + واتساب",
  "Generic gym software": "برامج الصالات العامة",
  "Sport-specific progress cards": "بطاقات تقدّم خاصة بكل رياضة",
  "Squads, fixtures and RSVP together": "الفرق والمباريات والرد على الدعوات معاً",
  "Attendance register that works offline": "سجل حضور يعمل دون اتصال",
  Paper: "ورقي",
  "Safe pickup with one-time codes": "استلام آمن برموز تُستخدم مرة واحدة",
  "Families see who viewed their child's data": "ترى العائلات من اطّلع على بيانات أطفالها",
  "Guardian copied on every coach message": "وليّ الأمر في نسخة من كل رسالة للمدرّب",
  "One account for several children": "حساب واحد لعدة أطفال",
  "Card payments with automatic reminders": "دفع بالبطاقة مع تذكيرات تلقائية",
  "Branches with scoped staff access": "فروع بصلاحيات موظفين محدّدة",
  "Arabic, right to left": "العربية، من اليمين إلى اليسار",
  "Based on typical setups. Individual products vary — ask us to compare against yours in a demo.":
    "استناداً إلى الإعدادات الشائعة. تختلف المنتجات من واحد لآخر — اطلب منا المقارنة مع ما تستخدمه في عرض توضيحي.",
  "English and العربية": "English والعربية",
  "Right to left, done properly": "من اليمين إلى اليسار، كما ينبغي",
  "Arabic isn't a translation layer bolted on. Layout, navigation and numbers mirror correctly, and every string is written first-hand.":
    "العربية ليست طبقة ترجمة مضافة. التخطيط والتنقّل والأرقام تنعكس بشكل صحيح، وكل نص مكتوب بالعربية أصلاً.",
  "The whole layout mirrors — tabs, cards, progress bars and arrows":
    "التخطيط كله ينعكس — التبويبات والبطاقات وأشرطة التقدّم والأسهم",
  "Each family chooses their language; the academy doesn't have to":
    "كل عائلة تختار لغتها؛ ولا تُضطر الأكاديمية إلى ذلك",
  "Times and amounts stay readable in both directions": "الأوقات والمبالغ تبقى مقروءة في الاتجاهين",
  "One app, three personas": "تطبيق واحد لثلاثة أدوار",
  "The academy in their pocket": "الأكاديمية في جيوبهم",
  "Coaches, families and athletes share one app. It opens on what matters to each of them, and anyone who is both a coach and a guardian switches in one tap.":
    "يتشارك المدرّبون والعائلات والرياضيون تطبيقاً واحداً. يفتح على ما يهمّ كلاً منهم، ومن كان مدرّباً ووليّ أمر معاً ينتقل بين الدورين بلمسة واحدة.",
  "Next session, replies, attendance due.": "الحصة التالية، والردود، والحضور المطلوب.",
  "Coach's Today screen": "شاشة «اليوم» للمدرّب",
  Family: "العائلة",
  "Every child's week, RSVP and invoices.": "أسبوع كل طفل، والرد على الدعوات، والفواتير.",
  "Family home screen with two children and an invoice": "الشاشة الرئيسية للعائلة مع طفلين وفاتورة",
  "Progress card and attendance this term.": "بطاقة التقدّم والحضور هذا الفصل.",
  "Athlete progress screen with a rating card": "شاشة تقدّم الرياضي مع بطاقة تقييم",
  Questions: "أسئلة",
  "Before you book a demo": "قبل أن تحجز عرضاً توضيحياً",
  "What is Academorix?": "ما هو Academorix؟",
  "The operating system for sports academies: scheduling, attendance, player development, safeguarding and payments in one platform — a mobile app for coaches, families and athletes, and a web console for owners and admins.":
    "نظام التشغيل للأكاديميات الرياضية: الجدولة والحضور وتطوير اللاعبين والحماية والمدفوعات في منصة واحدة — تطبيق جوال للمدرّبين والعائلات والرياضيين، ولوحة تحكم على الويب للمالكين والإداريين.",
  "Which sports does it support?": "ما الرياضات التي يدعمها؟",
  // 2026-11-14: counted from the registry and the sport pages (../sport-counts.ts). DRAFT for a native read.
  [SPORTS_FAQ_ANSWER]: `${arSportsCoded(REGISTRY_SPORT_COUNT)} في سجل الرياضات لدى Academorix، لكلٍّ منها مصطلحاتها الخاصة، ولـ ${SPORT_PAGE_COUNT} منها صفحات على هذا الموقع. وأي رياضة أخرى تعمل اليوم على الملف العام.`,
  "How is children's data protected?": "كيف تُحمى بيانات الأطفال؟",
  "Access is scoped to each person's role, medical details are shown only to the right coaches, families can see who viewed their child's data, and child data stays out of product analytics. The Trust center has the detail.":
    "الوصول محدود بدور كل شخص، والتفاصيل الطبية لا تظهر إلا للمدرّبين المعنيين، وترى العائلات من اطّلع على بيانات أطفالها، وتبقى بيانات الأطفال خارج تحليلات المنتج. ستجد التفاصيل في مركز الثقة.",
  "Can we move over from spreadsheets?": "هل يمكننا الانتقال من جداول البيانات؟",
  "Yes. We help you import squads, athletes and guardians, and families are invited to the app by email or phone.":
    "نعم. نساعدك في استيراد الفرق والرياضيين وأولياء الأمور، وتُدعى العائلات إلى التطبيق بالبريد الإلكتروني أو الهاتف.",
  "Does it work for several branches?": "هل يعمل مع عدة فروع؟",
  "Yes. Branches, divisions and teams form one tree; each person sees the part of it their role allows.":
    "نعم. الفروع والأقسام والفرق تشكّل شجرة واحدة؛ وكل شخص يرى الجزء الذي يسمح به دوره.",
  "Bring your whole academy with you": "أحضِر أكاديميتك كاملة",
  "See Academorix with your own sports, branches and squads in a 30-minute demo.":
    "شاهد Academorix برياضاتك وفروعك وفرقك في عرض توضيحي مدته 30 دقيقة.",
  "Football, swimming, tennis, basketball and martial arts — each with its own words, assessments and player card. Any other sport runs on the universal profile.":
    "كرة القدم والسباحة والتنس وكرة السلة والفنون القتالية — لكل منها مصطلحاتها وتقييماتها وبطاقة لاعبها. وأي رياضة أخرى تعمل على الملف العام.",
  "Speaks your sport": "يتحدّث لغة رياضتك",
  "A football coach runs a Match on a Pitch; a karate sensei runs a Grading in a Dojo. Each sport brings its own words, its own assessments and its own card — from one registry, with no forks.":
    "مدرّب كرة القدم يدير مباراة على الملعب، ومدرّب الكاراتيه يدير اختبار ترقية في الدوجو. كل رياضة تأتي بمصطلحاتها وتقييماتها وبطاقتها — من سجل واحد، دون نسخ منفصلة.",
  "See the cards": "شاهد البطاقات",
  "Pick a sport": "اختر رياضة",
  "Sports in Academorix": "الرياضات في Academorix",
  "Squads, positions, matches and a rating card every player wants to level up.":
    "فرق ومراكز ومباريات، وبطاقة تقييم يريد كل لاعب أن يرفع مستواها.",
  "Lanes, sets, personal bests and meets — progress measured in hundredths.":
    "مسارات ومجموعات تدريب وأفضل أرقام شخصية وبطولات — تقدّم يُقاس بأجزاء المئة من الثانية.",
  "Courts, groups, a club ladder and a stroke-by-stroke rating.":
    "ملاعب ومجموعات وترتيب للنادي وتقييم ضربة بضربة.",
  "Rosters, games, a stat line per player and skill ratings.":
    "قوائم لاعبين ومباريات وسطر إحصاءات لكل لاعب وتقييمات للمهارات.",
  "Classes, belts and stripes, gradings and technique ratings — karate first.":
    "فصول وأحزمة وأشرطة واختبارات ترقية وتقييمات للتقنيات — الكاراتيه أولاً.",
  "Levels and apparatus skills — runs on the universal profile today.":
    "مستويات ومهارات الأجهزة — تعمل اليوم على الملف العام.",
  "Events, PBs and season bests — runs on the universal profile today.":
    "مسابقات وأرقام شخصية وأفضل أرقام الموسم — تعمل اليوم على الملف العام.",
  "Card gallery": "معرض البطاقات",
  "Seven layouts, one component": "سبعة تصاميم، مكوّن واحد",
  "Swipe through every card layout. Registry sports are live today; planned cards are previews. All athletes are illustrative, first names only.":
    "تصفّح كل تصاميم البطاقات. بطاقات رياضات السجل متاحة اليوم؛ والبطاقات المخطَّطة معاينات. كل الرياضيين توضيحيون، بالاسم الأول فقط.",
  "How it works": "كيف يعمل",
  "One registry, no forks": "سجل واحد، دون نسخ منفصلة",
  "Behaviour lives in code, words can be relabelled":
    "السلوك في الكود، والمصطلحات قابلة لإعادة التسمية",
  "Each sport's terminology, capabilities, scoring and attributes are versioned code, identical for every academy. An academy switches sports on and may rename a term — Squad to Team, say — but never changes how the sport behaves.":
    "مصطلحات كل رياضة وقدراتها وطريقة تسجيلها وسماتها كود ذو إصدارات، متطابق لكل أكاديمية. تفعّل الأكاديمية الرياضات وقد تعيد تسمية مصطلح — «Squad» إلى «Team» مثلاً — لكنها لا تغيّر أبداً طريقة عمل الرياضة.",
  "Not coded yet? The universal profile runs sessions, attendance and progress from day one":
    "رياضتك غير مبرمجة بعد؟ الملف العام يدير الحصص والحضور والتقدّم من اليوم الأول",
  "Attribute sets are versioned, so last season's records keep the version they were recorded under":
    "مجموعات السمات ذات إصدارات، فتحتفظ سجلات الموسم الماضي بالإصدار الذي سُجّلت به",
  "A sport with active enrolments can't be switched off by accident":
    "لا يمكن إيقاف رياضة فيها تسجيلات نشطة عن طريق الخطأ",
  "Running more than one sport?": "تدير أكثر من رياضة؟",
  "Multi-sport academies run every programme in one place — one family account, one invoice, every card.":
    "الأكاديميات متعددة الرياضات تدير كل برامجها في مكان واحد — حساب عائلي واحد، وفاتورة واحدة، وكل البطاقات.",
  "Guides, templates, help and the changelog for academies running on Academorix.":
    "أدلة وقوالب ومساعدة وسجل تغييرات للأكاديميات التي تعمل على Academorix.",
  "Learn, plan, get help": "تعلّم، خطّط، واحصل على المساعدة",
  "Playbooks and templates for running an academy, help for every persona, and a public record of what shipped.":
    "كتيّبات عمل وقوالب لإدارة الأكاديمية، ومساعدة لكل دور، وسجل علني لما أطلقناه.",
  "Notes on running a sports academy: scheduling, retention, safeguarding and money.":
    "ملاحظات حول إدارة أكاديمية رياضية: الجدولة، والاحتفاظ بالأعضاء، والحماية، والمال.",
  "Step-by-step playbooks for owners and coaches.": "كتيّبات عمل خطوة بخطوة للمالكين والمدرّبين.",
  "Session plans, waivers and consent forms you can adapt.":
    "خطط حصص ونماذج إعفاء ونماذج موافقة يمكنك تكييفها.",
  "How academies run on Academorix — published with their permission.":
    "كيف تعمل الأكاديميات على Academorix — تُنشر بإذنها.",
  "Live walkthroughs and Q&A with the team.": "جولات مباشرة وأسئلة وأجوبة مع الفريق.",
  "Answers for owners, coaches, families and athletes.":
    "إجابات للمالكين والمدرّبين والعائلات والرياضيين.",
  "What shipped, and when.": "ما أطلقناه، ومتى.",
  "Uptime and incidents for the app and the console.": "مدة التشغيل والأعطال للتطبيق ولوحة التحكم.",
  "Terms, privacy, data processing and cookies.":
    "الشروط والخصوصية ومعالجة البيانات وملفات تعريف الارتباط.",
  "Terms, privacy, data processing and cookies from Figentra Technologies LLC, which operates Academorix. The terms, privacy policy and data processing agreement are version 1.0, effective 1 December 2026; a document marked Draft is still awaiting legal review. If a translation differs from the English version, the English version prevails.":
    "الشروط والخصوصية ومعالجة البيانات وملفات تعريف الارتباط من شركة Figentra Technologies LLC المشغّلة لـ Academorix. الشروط وسياسة الخصوصية واتفاقية معالجة البيانات في إصدارها 1.0 الساري اعتباراً من 1 ديسمبر 2026، وأي وثيقة عليها شارة «مسوّدة» لا تزال بانتظار المراجعة القانونية. وإذا اختلفت أي ترجمة عن النص الإنجليزي، يسود النص الإنجليزي.",
  // ACA-2326: the /legal intro once no document is a draft.
  "Terms, privacy, data processing and cookies from Figentra Technologies LLC, which operates Academorix. The terms, privacy policy and data processing agreement are version 1.0, effective 1 December 2026. If a translation differs from the English version, the English version prevails.":
    "الشروط والخصوصية ومعالجة البيانات وملفات تعريف الارتباط من شركة Figentra Technologies LLC المشغّلة لـ Academorix. الشروط وسياسة الخصوصية واتفاقية معالجة البيانات في إصدارها 1.0 الساري اعتباراً من 1 ديسمبر 2026. وإذا اختلفت أي ترجمة عن النص الإنجليزي، يسود النص الإنجليزي.",
  "Terms of service": "شروط الخدمة",
  "The agreement between Academorix and the academies that use it.":
    "الاتفاقية بين Academorix والأكاديميات التي تستخدمه.",
  Draft: "مسوّدة",
  "Privacy policy": "سياسة الخصوصية",
  "How personal data — including children's data — is collected, used and protected.":
    "كيف تُجمع البيانات الشخصية — بما فيها بيانات الأطفال — وتُستخدم وتُحمى.",
  "Data processing agreement": "اتفاقية معالجة البيانات",
  "The data processing terms between Academorix (processor) and your academy (controller).":
    "شروط معالجة البيانات بين Academorix (المعالِج) وأكاديميتك (المتحكّم).",
  "Cookie policy": "سياسة ملفات تعريف الارتباط",
  "Which cookies this site and the console use, and why.":
    "ملفات تعريف الارتباط التي يستخدمها هذا الموقع ولوحة التحكم، ولماذا.",
  "Security practices, data residency, sub-processors and the certification roadmap.":
    "الممارسات الأمنية، وإقامة البيانات، والمعالِجون الفرعيون، وخارطة طريق الشهادات.",
  "About Academorix": "عن Academorix",
  "Why we're building the operating system for sports academies.":
    "لماذا نبني نظام التشغيل للأكاديميات الرياضية.",
  "Built for the people who run the session": "صُمّم لمن يديرون الحصة",
  "Academorix exists so coaches coach, families know what's happening, athletes see their progress, and owners run a calm, safe, solvent academy.":
    "وُجد Academorix ليتفرّغ المدرّبون للتدريب، وتعرف العائلات ما يجري، ويرى الرياضيون تقدّمهم، ويدير المالكون أكاديمية هادئة وآمنة وسليمة مالياً.",
  "Why sports academies": "لماذا الأكاديميات الرياضية",
  "Academies run on a patchwork of spreadsheets, group chats and payment links. It works until it doesn't — a missed pickup, a lost medical note, a term of unpaid invoices. We think the people responsible for children's sport deserve software made for exactly that.":
    "تعمل الأكاديميات على خليط من جداول البيانات ومجموعات الدردشة وروابط الدفع. ينجح ذلك إلى أن يفشل — استلام فائت، أو ملاحظة طبية ضائعة، أو فصل كامل من الفواتير غير المدفوعة. نؤمن بأن المسؤولين عن رياضة الأطفال يستحقون برنامجاً صُنع لهذا تحديداً.",
  "What we believe": "ما نؤمن به",
  "Three commitments shape every screen.": "ثلاثة التزامات تشكّل كل شاشة.",
  "Every sport, no forks: the platform speaks each sport's language without special-case code":
    "كل الرياضات، دون نسخ منفصلة: المنصة تتحدّث لغة كل رياضة دون كود استثنائي",
  "Safety is enforced by the product, not written in a policy nobody reads":
    "السلامة يفرضها المنتج، لا سياسة مكتوبة لا يقرؤها أحد",
  "Families never pay to use the app": "العائلات لا تدفع أبداً مقابل استخدام التطبيق",
  "Where we are": "أين نحن اليوم",
  "We're building with our first academies in the Gulf, in English and Arabic from day one. If you'd like to be one of them, book a demo.":
    "نبني مع أولى أكاديمياتنا في الخليج، بالعربية والإنجليزية من اليوم الأول. إن أردت أن تكون منها، احجز عرضاً توضيحياً.",
  "Help shape Academorix": "ساهم في تشكيل Academorix",
  "Our first academies shape what we build next.": "أكاديمياتنا الأولى تحدّد ما نبنيه بعد ذلك.",
  "Work on software that keeps children's sport safe and well run.":
    "اعمل على برنامج يحافظ على رياضة الأطفال آمنة وحسنة الإدارة.",
  "We care about craft, accessibility and getting the details right for families.":
    "نهتم بالإتقان وسهولة الوصول وإتقان التفاصيل من أجل العائلات.",
  "Want to work with us?": "هل تودّ العمل معنا؟",
  "Every role we open is posted here with its description, location and salary range. Until one fits, tell us about yourself through the contact page — we read every message.":
    "ننشر هنا كل وظيفة نفتحها مع وصفها وموقعها ونطاق راتبها. وإلى أن تجد ما يناسبك، عرّفنا بنفسك عبر صفحة التواصل — فنحن نقرأ كل رسالة.",
  "Get the app": "احصل على التطبيق",
  "Get the Academorix app": "احصل على تطبيق Academorix",
  "The Academorix app for families, athletes and coaches on iPhone and Android. Join the beta through TestFlight or Google Play testing.":
    "تطبيق Academorix للعائلات والرياضيين والمدربين على iPhone وAndroid. انضم إلى النسخة التجريبية عبر TestFlight أو اختبار Google Play.",
  "Your academy in your pocket": "أكاديميتك في جيبك",
  pocket: "جيبك",
  "Schedules, attendance, progress and messages from your academy, on iPhone and Android. The app is free for families and athletes; your academy invites you.":
    "الجداول والحضور والتقدّم والرسائل من أكاديميتك، على iPhone وAndroid. التطبيق مجاني للعائلات والرياضيين، وأكاديميتك هي من ترسل إليك الدعوة.",
  Beta: "النسخة التجريبية",
  "Join the app beta": "انضم إلى النسخة التجريبية من التطبيق",
  beta: "التجريبية",
  "We're testing the app with our first academies. Join the beta and we'll email you an invitation: TestFlight on iPhone, Google Play testing on Android.":
    "نختبر التطبيق مع أولى أكاديمياتنا. انضم إلى النسخة التجريبية وسنرسل إليك دعوة بالبريد الإلكتروني: عبر TestFlight على iPhone، وعبر اختبار Google Play على Android.",
  "Free for families and athletes": "مجاني للعائلات والرياضيين",
  "Sign in with the account your academy invited you with":
    "سجّل الدخول بالحساب الذي دعتك به أكاديميتك",
  "Tell us what works and what doesn't — we read every report":
    "أخبرنا بما ينجح وما لا ينجح — فنحن نقرأ كل بلاغ",
  Desktop: "سطح المكتب",
  "The console on your desktop": "لوحة التحكم على جهازك المكتبي",
  "SHA-256": "SHA-256",
  "For academy staff: the same console as the web, in its own window, with automatic updates. One macOS download runs on Apple silicon and Intel Macs. Check a download against its SHA-256 checksum before you install it.":
    "لفريق الأكاديمية: لوحة التحكم نفسها التي على الويب، في نافذتها الخاصة، مع تحديثات تلقائية. ملف macOS واحد يعمل على أجهزة Mac بمعالجات Apple وIntel. تحقّق من الملف الذي نزّلته بمقارنته ببصمة SHA-256 الخاصة به قبل تثبيته.",
  "Install from the browser": "التثبيت من المتصفح",
  "Install the console": "ثبّت لوحة التحكم",
  Install: "ثبّت",
  "No download needed: install the console from your browser and it opens in its own window, like an app. Sign in first, then:":
    "لا حاجة إلى تنزيل: ثبّت لوحة التحكم من متصفحك لتفتح في نافذتها الخاصة مثل التطبيق. سجّل الدخول أولاً، ثم:",
  "Chrome or Edge": "Chrome أو Edge",
  "On a computer or Android phone, choose Install in the address bar (or the menu → Install Academorix), then Install.":
    "على الكمبيوتر أو هاتف Android، اختر «تثبيت» في شريط العنوان (أو القائمة ← تثبيت Academorix)، ثم «تثبيت».",
  "Safari on a Mac": "Safari على Mac",
  "Choose File → Add to Dock (macOS Sonoma or later), then Add.":
    "اختر «ملف» ← «إضافة إلى Dock» (macOS Sonoma أو أحدث)، ثم «إضافة».",
  "Safari on iPhone or iPad": "Safari على iPhone أو iPad",
  "Tap Share, then Add to Home Screen, then Add.":
    "اضغط «مشاركة»، ثم «إضافة إلى الشاشة الرئيسية»، ثم «إضافة».",
  Firefox: "Firefox",
  "If Firefox offers no install option on your computer, use Chrome, Edge or Safari, or keep the console in a pinned tab.":
    "إذا لم يعرض Firefox خيار التثبيت على جهازك، فاستخدم Chrome أو Edge أو Safari، أو أبقِ لوحة التحكم في علامة تبويب مثبّتة.",
  "The desktop app for macOS, Windows and Linux is coming soon. Until then, the console works in any modern browser.":
    "تطبيق سطح المكتب لأنظمة macOS وWindows وLinux قادم قريباً. وإلى ذلك الحين، تعمل لوحة التحكم في أي متصفح حديث.",
  "Talk to sales, get help, or find out how safeguarding concerns are handled.":
    "تحدّث إلى المبيعات، أو احصل على المساعدة، أو اعرف كيف تُعالَج مخاوف الحماية.",
  "Talk to us": "تحدّث إلينا",
  "Choose the route that fits — we'll get you to the right person.":
    "اختر الطريق المناسب — وسنوصلك إلى الشخص المناسب.",
  "Sales and demos": "المبيعات والعروض التوضيحية",
  "Schools, multi-branch academies and enterprise pricing.":
    "المدارس والأكاديميات متعددة الفروع وأسعار المؤسسات.",
  "Help for families": "مساعدة للعائلات",
  "Your academy is your first stop — the help center covers the app.":
    "أكاديميتك هي محطتك الأولى — ومركز المساعدة يغطي التطبيق.",
  "Data and privacy": "البيانات والخصوصية",
  "DPA requests, sub-processors and data questions.":
    "طلبات اتفاقية معالجة البيانات والمعالِجون الفرعيون وأسئلة البيانات.",
  "How concerns reach the academy's designated safeguarding lead.":
    "كيف تصل المخاوف إلى مسؤول الحماية المعيّن في الأكاديمية.",
  "Solutions by role and organisation": "الحلول حسب الدور والمؤسسة",
  "Academorix for academy owners, coaches, families and athletes, and for sports academies, clubs, schools, swim schools, multi-sport centres and gyms.":
    "Academorix لمالكي الأكاديميات والمدرّبين والعائلات والرياضيين، وللأكاديميات الرياضية والأندية والمدارس ومدارس السباحة والمراكز متعددة الرياضات والصالات.",
  "Built for everyone on the team": "صُمّم لكل من في الفريق",
  "Start with who you are, or with the kind of organisation you run. Each page shows the jobs Academorix takes off your plate, with the screens you'll use.":
    "ابدأ بمن أنت، أو بنوع المؤسسة التي تديرها. كل صفحة تعرض المهام التي يرفعها Academorix عن كاهلك، مع الشاشات التي ستستخدمها.",
  "Browse by organisation": "تصفّح حسب المؤسسة",
  "Find your role": "اعثر على دورك",
  "Owners run the console; coaches, families and athletes use the app.":
    "المالكون يديرون لوحة التحكم؛ والمدرّبون والعائلات والرياضيون يستخدمون التطبيق.",
  "Find your organisation": "اعثر على مؤسستك",
  "Schools, swim schools and clubs work differently. These pages cover terms, billing, procurement and integrations for each.":
    "المدارس ومدارس السباحة والأندية تعمل بطرق مختلفة. تغطي هذه الصفحات الشروط والفوترة والمشتريات والتكاملات لكل منها.",
  "Live uptime and incident history for the app and the console.":
    "التوافر المباشر وسجل الأعطال للتطبيق ولوحة التحكم.",
  // Home pricing teaser (owner-approved pricing, 2026-09-29).
  "Try it free, then grow into it": "جرّبه مجاناً، ثم انمُ معه",
  "Four plans, sized by athletes, branches and staff, and a 15-day free trial with every Pro feature. Guardian safety and the coach, family and athlete apps are in every plan.":
    "أربع خطط بحسب عدد الرياضيين والفروع والموظفين، وتجربة مجانية لمدة 15 يومًا بكل مزايا الخطة الاحترافية. حماية أولياء الأمور وتطبيقات المدرّب والعائلة والرياضي في كل خطة.",
  "See pricing and compare plans": "اطّلع على الأسعار وقارِن الخطط",
  "Who we are": "من نحن",
  "Academorix is a brand of Figentra Technologies LLC, a software company in the United Arab Emirates.":
    "Academorix علامة تجارية لشركة Figentra Technologies LLC، وهي شركة برمجيات في الإمارات العربية المتحدة.",
  "Which cookies and similar storage the Academorix website and console use, why, and how to change your choices.":
    "ما ملفات تعريف الارتباط ووسائل التخزين المماثلة التي يستخدمها موقع Academorix ولوحة التحكم، ولماذا، وكيف تغيّر خياراتك.",
  Download: "التنزيل",
  "Download Academorix for Mac, Windows, iPhone and Android":
    "نزّل Academorix لأجهزة Mac وWindows وiPhone وAndroid",
  "Get the Academorix apps: the console for academy staff on Mac and Windows, and the app for coaches, families and athletes on iPhone, iPad and Android.":
    "احصل على تطبيقات Academorix: لوحة التحكم لفريق الأكاديمية على Mac وWindows، والتطبيق للمدرّبين والعائلات والرياضيين على iPhone وiPad وAndroid.",
  "Academorix on every device": "Academorix على كل جهاز",
  "The console for academy staff on Mac and Windows. The app for coaches, families and athletes on iPhone, iPad and Android. Free to download; you sign in with the account your academy invited.":
    "لوحة التحكم لفريق الأكاديمية على Mac وWindows. والتطبيق للمدرّبين والعائلات والرياضيين على iPhone وiPad وAndroid. التنزيل مجاني، وتسجّل الدخول بالحساب الذي دعته أكاديميتك.",
  "All downloads": "كل التنزيلات",
  "Choose your device": "اختر جهازك",
  "Get Academorix for {platform}": "احصل على Academorix لـ {platform}",
  "Get the Academorix apps": "احصل على تطبيقات Academorix",
  "Choose your device below. Each app signs in with the same account.":
    "اختر جهازك أدناه. تسجّل الدخول في كل تطبيق بالحساب نفسه.",
  Mac: "Mac",
  Windows: "Windows",
  Android: "Android",
  "iPhone and iPad": "iPhone وiPad",
  "The console for academy staff": "لوحة التحكم لفريق الأكاديمية",
  "For coaches, families and athletes": "للمدرّبين والعائلات والرياضيين",
  "macOS 10.13 or later, on Apple silicon or Intel.":
    "macOS 10.13 أو أحدث، بمعالجات Apple أو Intel.",
  "Windows 10 or 11, 64-bit (x64 or Arm).": "Windows 10 أو 11، 64 بت (x64 أو Arm).",
  "iOS or iPadOS 16.4 or later.": "iOS أو iPadOS 16.4 أو أحدث.",
  "Android 7.0 or later.": "Android 7.0 أو أحدث.",
  "Download for {platform}": "نزّل لـ {platform}",
  "Email me when it's ready": "راسلوني بالبريد عند جاهزيته",
  Requires: "المتطلبات",
  "What you get in the app": "ما تحصل عليه في التطبيق",
  "Notifications the moment a session moves, a payment lands or a message arrives.":
    "إشعارات لحظة تغيّر موعد حصة أو وصول دفعة أو رسالة.",
  "One tap from your dock, taskbar or home screen, and you stay signed in.":
    "ضغطة واحدة من شريط التطبيقات أو شريط المهام أو الشاشة الرئيسية، وتبقى مسجّلاً الدخول.",
  "Updates install themselves, so every device runs the latest version.":
    "التحديثات تُثبَّت تلقائياً، فيعمل كل جهاز بأحدث إصدار.",
  "Your first launch": "التشغيل الأول",
  "On a Mac, open the download and drag Academorix to Applications. The Mac app is signed with our Apple Developer ID and notarised by Apple, so it opens like any other app. On Windows, run the installer; it is not code signed yet, so Windows may warn about an unknown publisher: choose More info, then Run anyway.":
    "على Mac، افتح الملف الذي نزّلته واسحب Academorix إلى مجلد التطبيقات. تطبيق Mac موقّع بمعرّف المطوّر الخاص بنا لدى Apple وموثّق من Apple، فيفتح مثل أي تطبيق آخر. على Windows، شغّل برنامج التثبيت؛ وهو غير موقّع رقمياً بعد، فقد يحذّرك Windows من ناشر غير معروف: اختر «مزيد من المعلومات» ثم «تشغيل على أي حال».",
  "Then sign in with the email or phone your academy invited. On a computer, the app opens your browser to confirm it is you, once.":
    "ثم سجّل الدخول بالبريد الإلكتروني أو رقم الهاتف الذي دعته أكاديميتك. على الكمبيوتر، يفتح التطبيق متصفحك مرة واحدة للتأكد من أنه أنت.",
  "We're testing the apps with our first academies. Join the beta and we'll email you an invitation: TestFlight on iPhone and iPad, Google Play testing on Android. Choose Mac or Windows and we'll email you the day the desktop app is ready.":
    "نختبر التطبيقات مع أولى أكاديمياتنا. انضم إلى النسخة التجريبية وسنرسل لك دعوة بالبريد الإلكتروني: TestFlight على iPhone وiPad، واختبار Google Play على Android. اختر Mac أو Windows وسنراسلك يوم يصبح تطبيق سطح المكتب جاهزاً.",
  "For academy staff: the same console as the web, in its own window, with automatic updates. One Mac download runs on Apple silicon and Intel, signed with our Apple Developer ID and notarised by Apple. Check a download against its SHA-256 checksum before you install it.":
    "لفريق الأكاديمية: لوحة التحكم نفسها التي على الويب، في نافذتها الخاصة، مع تحديثات تلقائية. ملف Mac واحد يعمل بمعالجات Apple وIntel، موقّع بمعرّف المطوّر الخاص بنا لدى Apple وموثّق من Apple. تحقّق من الملف الذي نزّلته بمقارنته ببصمة SHA-256 الخاصة به قبل تثبيته.",
  "The desktop app for Mac and Windows is coming soon as a direct download from this page. Until then, the console works in any modern browser.":
    "تطبيق سطح المكتب لأجهزة Mac وWindows قادم قريباً بتنزيل مباشر من هذه الصفحة. وإلى ذلك الحين، تعمل لوحة التحكم في أي متصفح حديث.",
};

/** English title → Arabic `titleMark` (a substring of the Arabic title). */
export const MARKS: Record<string, string> = {
  "The console on your desktop": "جهازك المكتبي",
  "Try it free, then grow into it": "انمُ معه",
  "Every sport. One academy.": "واحدة",
  "From sign-up to receipt, one thread": "خيط واحد",
  "Families know the moment training ends": "لحظة",
  "An assistant for everyone at the academy": "للجميع",
  "Speaks your sport": "رياضتك",
  "Learn, plan, get help": "احصل على المساعدة",
  "Built for the people who run the session": "الحصة",
  "Build for the touchline": "خط الملعب",
  "Talk to us": "إلينا",
  "Built for everyone on the team": "لكل من",
  "Academorix on every device": "كل جهاز",
  "Choose your device": "جهازك",
};
