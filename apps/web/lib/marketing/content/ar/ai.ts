/**
 * Arabic (ai): English text → Arabic draft for `/ai`, "The Academorix Engine". Edit freely —
 * the seed (`pnpm --filter @academorix/studio seed`) checks every English string has an entry
 * and no entry conflicts with another part. See `./index.ts` for the voice and the rules.
 */
export const STRINGS: Record<string, string> = {
  "The Academorix Engine": "محرّك Academorix",
  "The Academorix Engine: AI for sports academies (coming soon)":
    "محرّك Academorix: ذكاء اصطناعي للأكاديميات الرياضية (قريباً)",
  "Coming soon: AI that turns what your academy already records into briefs, summaries and suggestions a coach checks. Sources shown, people decide.":
    "قريباً: ذكاء اصطناعي يحوّل ما تسجّله أكاديميتك أصلاً إلى موجزات وملخّصات واقتراحات يراجعها المدرّب. المصادر ظاهرة، والقرار للبشر.",

  // Hero
  "Academorix Engine": "محرّك Academorix",
  "AI built for the people who coach kids": "ذكاء اصطناعي صُمّم لمن يدرّبون الأطفال",
  "The Academorix Engine reads what your academy already records and turns it into briefs, summaries and suggestions a coach can check. It shows its sources, it never decides for you, and it isn't live yet.":
    "يقرأ محرّك Academorix ما تسجّله أكاديميتك أصلاً، ويحوّله إلى موجزات وملخّصات واقتراحات يستطيع المدرّب التحقق منها. يعرض مصادره، ولا يقرّر عنك أبداً، ولم يُطلق بعد.",
  "Academorix Engine · Coming soon": "محرّك Academorix · قريباً",
  "See how it works": "شاهد كيف يعمل",

  // Engine
  "How it works": "كيف يعمل",
  "Eight phases, from data in to data out": "ثماني مراحل، من البيانات الداخلة إلى البيانات الخارجة",
  "data out": "البيانات الخارجة",
  "Follow one request through the engine: what it may read, how it weighs what it finds, and the checks that run before anything reaches a person.":
    "تابع طلباً واحداً عبر المحرّك: ما يحق له قراءته، وكيف يوازن ما يجده، والفحوص التي تجري قبل أن يصل أي شيء إلى شخص.",
  "Engine phases": "مراحل المحرّك",
  Phase: "المرحلة",
  Specification: "المواصفات",
  "Data in": "البيانات الداخلة",
  "Data out": "البيانات الخارجة",
  "Diagram of the Academorix Engine: a stack of layers, from the signals it reads at the top to the checked output at the bottom. The layer for the current phase is highlighted.":
    "مخطط لمحرّك Academorix: طبقات متراصّة، من الإشارات التي يقرؤها في الأعلى إلى المخرجات المُراجَعة في الأسفل. الطبقة الخاصة بالمرحلة الحالية مُبرَزة.",

  "Collect the signals": "جمع الإشارات",
  "Start from records your academy already keeps": "البداية من سجلات تحتفظ بها أكاديميتك أصلاً",
  "The engine has no data of its own. Every answer starts from what coaches and staff have already entered in Academorix, and only from what the person asking may see.":
    "ليس للمحرّك بيانات خاصة به. كل إجابة تبدأ مما أدخله المدرّبون والطاقم في Academorix أصلاً، ومما يحق للسائل رؤيته فقط.",
  "Only data your academy already holds: attendance, assessments, sessions, match events and Footbar":
    "فقط البيانات الموجودة لدى أكاديميتك: الحضور، والتقييمات، والحصص، وأحداث المباريات، وFootbar",
  "Consent checked for every athlete": "التحقق من الموافقة لكل رياضي",
  "Safeguarding and medical records are never read": "سجلات الحماية والسجلات الطبية لا تُقرأ أبداً",
  "Scoped to the asker's permissions": "محدود بصلاحيات السائل",

  "Understand the context": "فهم السياق",
  "Know who's asking, and about what": "معرفة من يسأل، وعن ماذا",
  "The same question means different things to a coach, an owner, a guardian and an athlete. Before it reads a single record, the engine settles who is asking and what they are asking about.":
    "السؤال نفسه يعني أشياء مختلفة للمدرّب والمالك ووليّ الأمر والرياضي. قبل أن يقرأ أي سجل، يحدّد المحرّك من يسأل وعمّ يسأل.",
  "Who is asking: a coach, an owner, a guardian or an athlete":
    "من يسأل: مدرّب أو مالك أو وليّ أمر أو رياضي",
  "Which team the question is about": "الفريق الذي يدور حوله السؤال",
  "The season and the age group": "الموسم والفئة العمرية",
  "The sport's own rules, positions and attributes": "قواعد الرياضة نفسها ومراكزها وسماتها",

  "Weigh what matters": "موازنة ما يهم",
  "Weigh the evidence like a good coach would": "موازنة الأدلة كما يفعل المدرّب الجيد",
  "Not every record counts the same. A few plain rules make sure one bad session or a noisy sensor never outweighs what a coach has seen with their own eyes.":
    "ليست كل السجلات بالوزن نفسه. قواعد بسيطة تضمن ألّا ترجح حصة سيئة واحدة أو مستشعر مشوّش على ما رآه المدرّب بعينه.",
  "Recent records count more than old ones": "السجلات الحديثة أثقل وزناً من القديمة",
  "A coach's judgement counts more than sensor data": "تقدير المدرّب أثقل وزناً من بيانات المستشعرات",
  "Trends count more than single sessions": "الاتجاهات أثقل وزناً من الحصص المنفردة",
  "Gaps in the data are flagged, never guessed": "الفجوات في البيانات تُبرَز، ولا تُخمَّن أبداً",

  "Draft the output": "صياغة المخرجات",
  "Draft something useful, sources attached": "صياغة ما يفيد، مع المصادر",
  "What comes out is a draft: a brief before a session, a summary for a family or a suggestion for a coach. Every statement in it links back to the record it came from.":
    "ما يخرج مسوّدة: موجز قبل الحصة، أو ملخّص لعائلة، أو اقتراح لمدرّب. وكل عبارة فيها ترتبط بالسجل الذي جاءت منه.",
  "A brief, a summary or a suggestion, never a verdict": "موجز أو ملخّص أو اقتراح، وليس حكماً أبداً",
  "Written in English or Arabic": "مكتوبة بالعربية أو الإنجليزية",
  "Every claim linked to its source record": "كل معلومة مرتبطة بسجلها المصدر",

  "Check before it's shown": "الفحص قبل العرض",
  "Check it before anyone sees it": "الفحص قبل أن يراه أحد",
  "Every draft passes a set of checks before it reaches a screen. A draft that fails is held back, not softened.":
    "تمر كل مسوّدة بمجموعة فحوص قبل أن تصل إلى أي شاشة. والمسوّدة التي لا تجتازها تُحجب، ولا تُلطَّف.",
  "Facts validated against the records they cite": "التحقق من الحقائق مقابل السجلات التي تستشهد بها",
  "The engine never writes ratings: it pre-fills, and a coach decides":
    "المحرّك لا يكتب التقييمات أبداً: يملأ مسبقاً، والمدرّب يقرّر",
  "Tone adjusted for children and their families": "نبرة تناسب الأطفال وعائلاتهم",
  "A person approves anything that is saved": "شخص يعتمد كل ما يُحفظ",

  "Learn from your coaches": "التعلّم من مدرّبيك",
  "Get better at your academy, and only yours": "يتحسّن في أكاديميتك، وأكاديميتك وحدها",
  "When a coach edits or rejects a suggestion, the engine takes note. Those lessons shape future suggestions for the same academy and go nowhere else.":
    "عندما يعدّل المدرّب اقتراحاً أو يرفضه، يأخذ المحرّك ذلك في الحسبان. وتشكّل هذه الدروس الاقتراحات القادمة للأكاديمية نفسها، ولا تذهب إلى أي مكان آخر.",
  "Edits and rejections tune future suggestions": "التعديلات والرفض تضبط الاقتراحات القادمة",
  "Tuning stays inside your academy": "الضبط يبقى داخل أكاديميتك",

  "Safety & privacy": "الأمان والخصوصية",
  "Safety and privacy, all the way through": "الأمان والخصوصية في كل خطوة",
  "These hold in every phase and on every plan. An academy can also switch the engine off entirely, and everything else keeps working.":
    "تسري هذه في كل مرحلة وعلى كل خطة. ويمكن للأكاديمية أيضاً إيقاف المحرّك بالكامل، ويبقى كل شيء آخر يعمل.",
  "Child data minimised: only what a request needs":
    "بيانات الأطفال في حدّها الأدنى: فقط ما يحتاجه الطلب",
  "Hosted in the EU; AI providers listed as sub-processors first":
    "مستضافة في الاتحاد الأوروبي؛ ومزوّدو الذكاء الاصطناعي يُدرجون كمعالِجين فرعيين أولاً",
  "Never used to train third-party models": "لا تُستخدم أبداً لتدريب نماذج جهات خارجية",
  "Every use recorded in the audit log": "كل استخدام يُسجَّل في سجل التدقيق",

  FAQs: "الأسئلة الشائعة",
  "Questions, answered": "أسئلة وأجوبة",
  "What owners, coaches and families ask us most about the engine.":
    "أكثر ما يسألنا عنه المالكون والمدرّبون والعائلات بشأن المحرّك.",
  "Is the Academorix Engine live?": "هل محرّك Academorix متاح الآن؟",
  "No. It's coming soon, and nothing on this page is live yet. Join the waitlist to hear first and to try early previews.":
    "لا. سيأتي قريباً، ولا شيء في هذه الصفحة متاح بعد. انضم إلى قائمة الانتظار لتسمع أولاً وتجرّب المعاينات المبكرة.",
  "Will it make decisions about my athletes?": "هل سيتخذ قرارات بشأن رياضييّ؟",
  "No. It never selects, rates or grades a child on its own. It pre-fills and suggests, shows its sources, and a coach or owner decides.":
    "لا. لا يختار طفلاً ولا يقيّمه ولا يصنّفه من تلقاء نفسه أبداً. يملأ مسبقاً ويقترح، ويعرض مصادره، والمدرّب أو المالك يقرّر.",
  "What data does it read?": "ما البيانات التي يقرؤها؟",
  "Only what your academy already records in Academorix: attendance, assessments, sessions, match events and Footbar data, for athletes whose consent is on file. It never reads safeguarding or medical records.":
    "فقط ما تسجّله أكاديميتك أصلاً في Academorix: الحضور، والتقييمات، والحصص، وأحداث المباريات، وبيانات Footbar، للرياضيين الذين لديهم موافقة مسجّلة. ولا يقرأ سجلات الحماية أو السجلات الطبية أبداً.",
  "Who can see what it produces?": "من يستطيع رؤية ما ينتجه؟",
  "Only people who could already see the records behind it. The engine uses the same permissions as the rest of Academorix, so a coach's brief covers their own teams.":
    "فقط من يستطيع أصلاً رؤية السجلات التي بُني عليها. يستخدم المحرّك الصلاحيات نفسها المطبّقة في بقية Academorix، فموجز المدرّب يغطي فرقه هو.",
  "Is our data used to train AI models?": "هل تُستخدم بياناتنا لتدريب نماذج الذكاء الاصطناعي؟",
  "Child data is never used to train third-party models. Lessons from your coaches' edits tune suggestions for your academy only.":
    "لا تُستخدم بيانات الأطفال أبداً لتدريب نماذج جهات خارجية. والدروس المستفادة من تعديلات مدرّبيك تضبط الاقتراحات لأكاديميتك وحدها.",
  "Does it work in Arabic?": "هل يعمل بالعربية؟",
  "Yes. Every output can be written in English or Arabic, and families read their summary in the language they chose.":
    "نعم. يمكن كتابة كل المخرجات بالعربية أو الإنجليزية، وتقرأ العائلات ملخّصها باللغة التي اختارتها.",
  "Can my academy switch it off?": "هل تستطيع أكاديميتي إيقافه؟",
  "Yes. An academy can turn the engine off entirely, and every other part of Academorix keeps working as before.":
    "نعم. يمكن للأكاديمية إيقاف المحرّك بالكامل، ويستمر كل جزء آخر من Academorix في العمل كما كان.",
  "How much will it cost?": "كم ستكون التكلفة؟",
  "AI assistants will be included in the Pro, Business and Enterprise plans when they launch. Waitlist members hear first.":
    "ستكون المساعدات الذكية مشمولة في خطط الاحترافية والأعمال والمؤسسات عند إطلاقها. وأعضاء قائمة الانتظار يعلمون أولاً.",

  // Data out
  "What comes out the other end": "ما يخرج من الطرف الآخر",
  "other end": "الطرف الآخر",
  "Four outputs, each a draft a person checks. All of them are coming soon.":
    "أربعة مخرجات، كلٌّ منها مسوّدة يراجعها شخص. وجميعها قادمة قريباً.",
  "Coach brief": "موجز المدرّب",
  "Before each session: who's missing, who's improving and one thing to watch, with the records behind every line.":
    "قبل كل حصة: من الغائب، ومن يتحسّن، وأمر واحد يستحق المتابعة، مع السجلات وراء كل سطر.",
  "Academy insights": "رؤى الأكاديمية",
  "Attendance, retention and arrears trends across teams and branches, in plain words, for owners and directors.":
    "اتجاهات الحضور والاحتفاظ والمتأخرات عبر الفرق والفروع، بكلمات بسيطة، للمالكين والمديرين.",
  "Athlete progress": "تقدّم الرياضي",
  "Progress notes pre-filled against the athlete's own history, for the coach to confirm or change.":
    "ملاحظات تقدّم مملوءة مسبقاً مقارنةً بسجلّ الرياضي نفسه، ليؤكدها المدرّب أو يغيّرها.",
  "Family weekly summary": "الملخّص الأسبوعي للعائلة",
  "One short summary per child each week, in English or Arabic, approved by the coach before it's sent.":
    "ملخّص قصير لكل طفل كل أسبوع، بالعربية أو الإنجليزية، يعتمده المدرّب قبل إرساله.",
  "Illustrative. Nothing on this page is live yet.": "توضيحي. لا شيء في هذه الصفحة متاح بعد.",

  // Waitlist
  Waitlist: "قائمة الانتظار",
  "Help us build it": "ساعدنا في بنائه",
  "Join the waitlist and tell us which output you'd use first. Early members get previews, and a say in what we build next.":
    "انضم إلى قائمة الانتظار وأخبرنا بأي المخرجات ستستخدم أولاً. يحصل الأعضاء الأوائل على معاينات، ورأي فيما نبنيه لاحقاً.",
  "Early previews before general release": "معاينات مبكرة قبل الإطلاق العام",
  "A short call with the team, if you'd like one": "مكالمة قصيرة مع الفريق، إن رغبت",
  "No newsletters unless you ask": "لا نشرات بريدية إلا إذا طلبت",
  "Guardian or family member": "وليّ أمر أو فرد من العائلة",
  "Academorix may email me about the Academorix Engine. I can leave the waitlist at any time.":
    "أوافق على أن تراسلني Academorix بخصوص محرّك Academorix. ويمكنني مغادرة قائمة الانتظار في أي وقت.",

  // Home page teaser (AI_HOME_SECTION)
  "Academorix Intelligence": "ذكاء Academorix",
  "✦ Soon": "✦ قريباً",
  "An assistant for everyone at the academy": "مساعد للجميع في الأكاديمية",
  "Your records in, explainable suggestions out, and a person makes every call.":
    "سجلاتك دخلاً، واقتراحات مُفسَّرة خروجاً، والقرار للشخص دائماً.",
  Coaches: "المدرّبون",
  "Plans and a pre-session heads-up": "خطط وتنبيهات قبل الحصص",
  Owners: "المالكون",
  "Answers in plain language": "إجابات بلغة بسيطة",
  Athletes: "الرياضيون",
  "One thing to work on next": "أمر واحد للعمل عليه لاحقاً",
  Families: "العائلات",
  "A weekly digest, EN or AR": "ملخّص أسبوعي، بالعربية أو الإنجليزية",
  "Explore Academorix AI": "استكشف ذكاء Academorix",
};

/** English title → Arabic `titleMark` (a substring of the Arabic title). */
export const MARKS: Record<string, string> = {
  "AI built for the people who coach kids": "يدرّبون الأطفال",
  "An assistant for everyone at the academy": "للجميع",
};
