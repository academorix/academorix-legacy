/**
 * Arabic (ai): English text → Arabic draft for `/ai`, "The Academorix Engine". Edit freely —
 * the seed (`pnpm --filter @academorix/studio seed`) checks every English string has an entry
 * and no entry conflicts with another part. See `./index.ts` for the voice and the rules.
 */
export const STRINGS: Record<string, string> = {
  // DPIA C5 (2026-11-11): corrected English claims. The owner's native read of 2026-11-11 approved
  // the entries in this block except the four marked "Re-reviewed 2026-11-12" (spec 1.1 and the FAQ
  // answers on decisions, data and training): their English changed after that read. Those four,
  // the hero lede, spec 1.4 and the R5 step 5 body below were re-reviewed by model on 2026-11-12
  // (NATIVE-READ-AI-AR-RU-2026-11-12) and are DRAFT: they still need Qossai's native read.
  // The old entries below are no longer used by the page.
  "AI in the Academorix console and apps that turns what your academy already records into briefs, summaries and suggestions a person checks. Editable drafts that name the record they used; people decide.":
    "ذكاء اصطناعي في لوحة التحكم وتطبيقات Academorix يحوّل ما تسجّله أكاديميتك أصلاً إلى موجزات وملخّصات واقتراحات يراجعها شخص. مسوّدات قابلة للتعديل تذكر السجل الذي استُخدم، والقرار للبشر.",
  // Re-reviewed 2026-11-12 by model. DRAFT for Qossai's native read.
  "Only data your academy already holds: sessions, attendance, assessments and, for billing questions, balances and invoices, plus what you type":
    "البيانات التي تملكها أكاديميتك فقط: الحصص والحضور والتقييمات، والأرصدة والفواتير عند الأسئلة المتعلقة بالفوترة، إضافةً إلى ما تكتبه",
  "The record on screen, named beside the answer": "السجل المعروض على الشاشة، مذكور بجانب الإجابة",
  "Remove contact details": "إزالة بيانات التواصل",
  "Strip contact details and ID numbers": "حذف بيانات التواصل وأرقام الهوية",
  "Before anything leaves Academorix, email addresses and long numbers (phone, card, ID, IBAN) are replaced with placeholders. Children appear by first name; their age, teams, attendance and assessment values are sent. Only a count of what was removed is kept.":
    "قبل أن يغادر أي شيء Academorix، تُستبدل عناوين البريد الإلكتروني والأرقام الطويلة (الهاتف والبطاقة والهوية والآيبان) برموز بديلة. يظهر الأطفال بأسمائهم الأولى، وتُرسَل أعمارهم وفرقهم وحضورهم وقيم تقييماتهم. لا يُحفظ إلا عدد ما أُزيل.",
  "Draft something useful": "صياغة شيء مفيد",
  "The record it is about named beside it": "السجل الذي يتناوله مذكور بجانبه",
  // A9 (2026-11-13): stored in the UAE; processed by the Claude API (US) or Amazon Bedrock (EU,
  // Sweden). DRAFT for Qossai's native read.
  "Stored in the UAE. AI requests are processed outside the UAE by a listed sub-processor: Anthropic (the Claude API) in the United States, or Amazon Bedrock in the EU (Sweden) if Academorix switches to it":
    "تُخزَّن البيانات في الإمارات. وتُعالَج طلبات الذكاء الاصطناعي خارج الإمارات لدى معالج فرعي مُدرج: Anthropic (واجهة Claude البرمجية) في الولايات المتحدة، أو Amazon Bedrock في الاتحاد الأوروبي (السويد) إذا انتقلت Academorix إليه",
  // Re-reviewed 2026-11-12 by model. DRAFT for Qossai's native read.
  "No. It never selects, rates or grades a child on its own. It drafts and suggests, says which screen it was asked about, and a coach or owner decides.":
    "لا. لا يختار طفلاً أو يقيّمه أو يمنحه درجة من تلقاء نفسه أبداً. يصوغ ويقترح ويذكر الشاشة التي سُئل عنها، والقرار للمدرّب أو المالك.",
  // Re-reviewed 2026-11-12 by model. DRAFT for Qossai's native read.
  "Only what your academy already records in Academorix, and only a fixed list of facts for each kind of request: sessions, attendance, assessments and, for billing questions, session balances and invoices. Whatever you type is sent too. Message text is never sent. It never reads safeguarding or medical records.":
    "فقط ما تسجّله أكاديميتك في Academorix، وفقط قائمة ثابتة من الحقائق لكل نوع من الطلبات: الحصص والحضور والتقييمات، وأرصدة الحصص والفواتير عند الأسئلة المتعلقة بالفوترة. ويُرسَل أيضاً كل ما تكتبه. لا يُرسَل نص الرسائل أبداً، ولا يقرأ سجلات الحماية أو السجلات الطبية أبداً.",
  // A9 (2026-11-13): stored in the UAE; processed by the Claude API (US) or Amazon Bedrock (EU,
  // Sweden). DRAFT for Qossai's native read.
  "No. Your data is stored in the UAE. Requests are processed outside the UAE by Anthropic's Claude API in the United States, or by Amazon Bedrock in the EU (Sweden) if Academorix switches to it. Email addresses and ID numbers are removed before they are sent, a child's data is included only with their family's AI consent, and nothing is used to train AI models.":
    "لا. تُخزَّن بياناتك في الإمارات. وتُعالَج الطلبات خارج الإمارات لدى واجهة Claude البرمجية من Anthropic في الولايات المتحدة، أو لدى Amazon Bedrock في الاتحاد الأوروبي (السويد) إذا انتقلت Academorix إليه. وتُزال عناوين البريد الإلكتروني وأرقام الهوية قبل إرسالها، ولا تُضمَّن بيانات الطفل إلا بموافقة أسرته على استخدام الذكاء الاصطناعي، ولا يُستخدم أي شيء لتدريب نماذج الذكاء الاصطناعي.",
  "Six kinds of output, each an editable draft, labelled as AI-generated, that a person checks.":
    "ستة أنواع من المخرجات، كلٌّ منها مسوّدة قابلة للتعديل، موسومة بأنها من إنتاج الذكاء الاصطناعي، يراجعها شخص.",
  "For athletes aged 18 and over: an encouraging progress note, and three simple drills aimed at what they're working on.":
    "للرياضيين في سن ١٨ عاماً فما فوق: ملاحظة تقدّم مشجّعة، وثلاثة تمارين بسيطة تستهدف ما يعملون على تحسينه.",
  // A9 (2026-11-13): stored in the UAE; processed by the Claude API (US) or Amazon Bedrock (EU,
  // Sweden). DRAFT for Qossai's native read.
  "Academorix AI is in beta. Every output is a draft labelled as AI-generated. Data is stored in the UAE; requests are processed by Anthropic's Claude API in the United States, or by Amazon Bedrock in the EU (Sweden) if Academorix switches to it.":
    "Academorix AI في مرحلة تجريبية. كل مخرَج مسوّدة موسومة بأنها من إنتاج الذكاء الاصطناعي. تُخزَّن البيانات في الإمارات، وتعالج الطلباتِ واجهةُ Claude البرمجية من Anthropic في الولايات المتحدة، أو Amazon Bedrock في الاتحاد الأوروبي (السويد) إذا انتقلت Academorix إليه.",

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

  // Live AI page content
  "Academorix AI: assistants for sports academies": "Academorix AI: مساعدات للأكاديميات الرياضية",
  "AI in the Academorix console and apps that turns what your academy already records into briefs, summaries and suggestions a person checks. Editable drafts, sources shown, people decide.":
    "ذكاء اصطناعي في لوحة التحكم وتطبيقات Academorix يحوّل ما تسجّله أكاديميتك أصلاً إلى موجزات وملخّصات واقتراحات يراجعها شخص. مسوّدات قابلة للتعديل، المصادر ظاهرة، والقرار للبشر.",
  // Re-reviewed 2026-11-12 by model. DRAFT for Qossai's native read.
  "Academorix AI reads what your academy already records and turns it into briefs, summaries and suggestions. Every answer is an editable draft, labelled as AI-generated, and a person decides what happens next.":
    "يقرأ Academorix AI ما تسجّله أكاديميتك أصلاً ويحوّله إلى موجزات وملخّصات واقتراحات. كل إجابة مسوّدة قابلة للتعديل وموسومة بأنها من إنتاج الذكاء الاصطناعي، ويقرّر شخصٌ ما يحدث بعد ذلك.",
  "Academorix AI · Beta · On every plan": "Academorix AI · نسخة تجريبية · على كل خطة",
  "Follow one request through the engine: what it may read, what is removed before anything leaves Academorix, and the checks that run before a draft reaches a person.":
    "تابع طلباً واحداً عبر المحرّك: ما يحق له قراءته، وما يُزال قبل أن يغادر Academorix، والفحوص التي تجري قبل أن تصل مسوّدة إلى شخص.",
  "Diagram of the Academorix AI engine: a stack of layers, from the records it reads at the top to the checked draft at the bottom. The layer for the current phase is highlighted.":
    "مخطط لمحرّك Academorix AI: طبقات متراصّة، من السجلات التي يقرؤها في الأعلى إلى المسوّدة المُراجَعة في الأسفل. الطبقة الخاصة بالمرحلة الحالية مُبرَزة.",
  "Collect the records": "جمع السجلات",
  "The engine has no data of its own. Every answer starts from what coaches and staff have already entered in Academorix, and only from a short, fixed list of facts for each kind of request.":
    "ليس للمحرّك بيانات خاصة به. كل إجابة تبدأ مما أدخله المدرّبون والطاقم في Academorix أصلاً، وفقط من قائمة حقائق قصيرة وثابتة لكل نوع من الطلبات.",
  "Only data your academy already holds: sessions, attendance, assessments and messages":
    "فقط البيانات الموجودة لدى أكاديميتك: الحصص، والحضور، والتقييمات، والرسائل",
  "A fixed list of facts for each kind of request": "قائمة حقائق ثابتة لكل نوع من الطلبات",
  // Re-reviewed 2026-11-12 by model. DRAFT for Qossai's native read.
  "Only children whose family allowed AI are included; what you type is sent as you typed it":
    "لا يُضمَّن إلا الأطفال الذين وافقت أسرهم على استخدام الذكاء الاصطناعي؛ وما تكتبه يُرسَل كما كتبته",
  "Know who's asking": "معرفة من يسأل",
  "Run with the asker's own permissions": "العمل بصلاحيات السائل",
  "The same question means different things to a coach, an owner, a guardian and an athlete. The engine reads as the person asking, so it can only use records they could already open.":
    "السؤال نفسه يعني أشياء مختلفة للمدرّب والمالك ووليّ الأمر والرياضي. يقرأ المحرّك بصفتك، لذا لا يستطيع استخدام إلا السجلات التي تستطيع فتحها أصلاً.",
  "Only the academy, branches and teams they can see":
    "فقط الأكاديمية والفروع والفرق التي يستطيع رؤيتها",
  "The record on screen, shown as the answer's source": "السجل على الشاشة، يظهر كمصدر للإجابة",
  "The sport's own attributes and scales": "سمات ومقاييس الرياضة نفسها",
  "Remove personal details": "إزالة التفاصيل الشخصية",
  "Strip what a model never needs": "إزالة ما لا يحتاجه النموذج أبداً",
  "Before anything leaves Academorix, contact details and numbers that identify a person are replaced with placeholders. Only a count of what was removed is kept.":
    "قبل أن يغادر أي شيء Academorix، تُستبدل تفاصيل الاتصال والأرقام التي تحدد هوية شخص بحوامل. ويُحتفظ فقط بعدد ما أُزيل.",
  "Email addresses removed": "عناوين البريد الإلكتروني أُزيلت",
  "Phone, card and ID numbers removed": "أرقام الهواتف والبطاقات والهويات أُزيلت",
  "Bank account numbers (IBANs) removed": "أرقام الحسابات البنكية (IBANs) أُزيلت",
  "Draft something useful, source attached": "صياغة شيء مفيد، مع المصدر",
  "What comes out is a draft: a brief before a session, a summary for a family or a suggestion for a coach, labelled as AI-generated and open for editing before anyone uses it.":
    "ما يخرج مسوّدة: موجز قبل الحصة، أو ملخّص لعائلة، أو اقتراح لمدرّب، موسومة كمنتج ذكاء اصطناعي ومفتوحة للتعديل قبل أن يستخدمها أحد.",
  "Written in English, Arabic or Russian": "مكتوبة بالعربية أو الإنجليزية أو الروسية",
  "The record it is about shown as its source": "السجل المعني يظهر كمصدر لها",
  "Check it before anyone uses it": "التحقق منها قبل أن يستخدمها أحد",
  // Review R5 (2026-11-12): what the checks do. Re-reviewed 2026-11-12 by model ("the right
  // language", not "correct grammar"; grading is منح درجة). DRAFT for Qossai's native read.
  "Before a draft reaches a screen, it is checked for health or safeguarding terms that weren't in the request, for grading or ranking a child, and for the right language. A draft that fails is held back.":
    "قبل أن تصل المسوّدة إلى الشاشة، تُفحص للتأكد من خلوّها من مصطلحات صحية أو تتعلق بحماية الأطفال لم ترد في الطلب، ومن أي منحٍ لدرجة أو ترتيبٍ لطفل، ومن أنها مكتوبة باللغة الصحيحة. والمسوّدة التي لا تجتاز الفحص تُحجب.",
  "Rating suggestions must name a real attribute of the sport and fit its scale":
    "اقتراحات التقييم يجب أن تسمّي سمة حقيقية للرياضة وتناسب مقياسها",
  "The engine never saves ratings: it pre-fills, and a coach decides":
    "المحرّك لا يحفظ التقييمات أبداً: يملأ مسبقاً، والمدرّب يقرّر",
  "It never ranks or compares children": "لا يرتّب الأطفال ولا يقارنهم أبداً",
  "A person approves anything that is saved or sent": "شخص يعتمد كل ما يُحفظ أو يُرسل",
  "Your academy's controls": "ضوابط أكاديميتك",
  "Your academy decides when it runs": "أكاديميتك تقرر متى يعمل",
  "Academorix AI stays off until an owner or admin turns it on, and they can set a monthly allowance. Limits per person and per academy keep usage predictable.":
    "يبقى Academorix AI متوقفاً حتى يفعّله المالك أو المدير، ويمكنهم تحديد بدل شهري. الحدود لكل شخص ولكل أكاديمية تجعل الاستخدام متوقعاً.",
  "Off until an owner or admin switches it on": "متوقف حتى يفعّله مالك أو مدير",
  "Monthly AI credits by plan, and an optional lower cap per academy":
    "رصيد شهري من نقاط الذكاء الاصطناعي حسب الخطة، وحدّ أدنى اختياري لكل أكاديمية",
  "Up to 20 requests a minute per person": "حتى 20 طلباً في الدقيقة لكل شخص",
  "These hold in every phase and on every plan. An academy can switch AI off at any time, and everything else keeps working.":
    "هذه تسري في كل مرحلة وعلى كل خطة. ويمكن للأكاديمية إيقاف الذكاء الاصطناعي في أي وقت، ويستمر كل شيء آخر في العمل.",
  "AI inference runs in the EU; AI providers listed as sub-processors":
    "معالجة الذكاء الاصطناعي تتم في الاتحاد الأوروبي؛ مزوّدو الذكاء الاصطناعي مُدرَجون كمعالِجين فرعيين",
  "Not used to train AI models": "لا تُستخدم لتدريب نماذج الذكاء الاصطناعي",
  "Every use recorded in the audit log, with counts and never the text":
    "كل استخدام يُسجَّل في سجل التدقيق، بعدد واستخدامات وليس بالنص أبداً",
  "What owners, coaches and families ask us most about Academorix AI.":
    "أكثر ما يسألنا عنه المالكون والمدرّبون والعائلات بشأن Academorix AI.",
  "Is Academorix AI available now?": "هل Academorix AI متاح الآن؟",
  "Yes, as a beta. It is in the console and the apps today, and we are still improving it. An owner or admin turns it on in the academy's settings, and it stays off until they do.":
    "نعم، كنسخة تجريبية. موجود في لوحة التحكم والتطبيقات اليوم، وما زلنا نطوّره. المالك أو المدير يفعّله في إعدادات الأكاديمية، ويبقى متوقفاً حتى يفعلوه.",
  "No. It never selects, rates or grades a child on its own. It drafts and suggests, shows its source, and a coach or owner decides.":
    "لا. لا يختار طفلاً ولا يقيّمه ولا يصنّفه من تلقاء نفسه أبداً. يصوّت مسوّدات ويقترح، ويعرض مصادره، والمدرّب أو المالك يقرّر.",
  "Only what your academy already records in Academorix, and only a fixed list of facts for each kind of request: sessions, attendance, assessments and messages. It never reads safeguarding or medical records.":
    "فقط ما تسجّله أكاديميتك أصلاً في Academorix، وفقط قائمة حقائق ثابتة لكل نوع من الطلبات: الحصص، والحضور، والتقييمات، والرسائل. ولا يقرأ سجلات الحماية أو السجلات الطبية أبداً.",
  "Only the person who asked. The engine uses the same permissions as the rest of Academorix, so a coach's brief covers their own teams.":
    "فقط الشخص الذي سأل. يستخدم المحرّك الصلاحيات نفسها المطبّقة في بقية Academorix، فموجز المدرّب يغطي فرقه هو.",
  "No. Requests are processed in the EU, personal details are removed before they are sent, and nothing is used to train AI models.":
    "لا. تُعالج الطلبات في الاتحاد الأوروبي، وتُزال التفاصيل الشخصية قبل إرسالها، ولا شيء يُستخدم لتدريب نماذج الذكاء الاصطناعي.",
  "Which languages does it write in?": "ما اللغات التي يكتب بها؟",
  "English, Arabic and Russian. Each person gets their drafts in the language they use Academorix in.":
    "العربية والإنجليزية والروسية. كل شخص يحصل على مسوّداته باللغة التي يستخدم Academorix بها.",
  "Yes. An owner or admin can turn it off at any time, and every other part of Academorix keeps working as before.":
    "نعم. يستطيع المالك أو المدير إيقافه في أي وقت، وكل جزء آخر من Academorix يستمر في العمل كما كان.",
  "Which plans include it?": "ما الخطط التي تشمله؟",
  "Every plan includes two monthly AI allowances. Sidekick credits: Starter 500, Pro 1,000, Business 2,000 and Enterprise 6,000 or more, and 300 during the free trial; a typical answer uses 2 or 3 credits. Video Analytics: Starter 2, Pro 4, Business 8 and Enterprise 24 or more hours of match footage a month, and 2 hours during the trial. Unused allowance doesn't roll over, extra AI packs can be bought (video packs are coming soon), and an academy can set a lower monthly cap.":
    "كل خطة تشمل رصيدين شهريين للذكاء الاصطناعي. نقاط Sidekick: المبتدئة 500، والاحترافية 1,000، والأعمال 2,000، والمؤسسات 6,000 أو أكثر، و300 خلال التجربة المجانية؛ وتستهلك الإجابة المعتادة نقطتين أو ثلاثًا. تحليل الفيديو: المبتدئة 2، والاحترافية 4، والأعمال 8، والمؤسسات 24 ساعة أو أكثر من تصوير المباريات شهريًا، وساعتان خلال التجربة. الرصيد غير المستخدم لا يُرحَّل إلى الشهر التالي، ويمكن شراء باقات ذكاء اصطناعي إضافية (باقات الفيديو قريباً)، ويمكن للأكاديمية تحديد سقف شهري أقل.",
  "Seven kinds of output, each an editable draft that shows its source and that a person checks.":
    "سبعة أنواع من المخرجات، كلٌّ منها مسوّدة قابلة للتعديل تظهر مصدرها ويراجعها شخص.",
  "Before the day's sessions: what's on, where, which replies are still pending and one thing to plan for this week.":
    "قبل حصص اليوم: ما الموجود، أين، أي الردود لا تزال معلّقة، وأمر واحد للتخطيط لهذا الأسبوع.",
  "Player summary and session notes": "ملخّص اللاعب وملاحظات الحصة",
  "An at-a-glance summary of a player, and session notes drafted from the register for the coach to finish.":
    "ملخّص سريع لللاعب، وملاحظات حصة صيغت من سجلّ الحضور ليُكملها المدرّب.",
  "Assessment suggestions": "اقتراحات التقييم",
  "Updated ratings suggested from a coach's observation and checked against the sport's attributes. The coach applies them, or doesn't.":
    "تقييمات محدّنة مقترحة من ملاحظة المدرّب ومُراجَعة مقابل سمات الرياضة. المدرّب يطبّقها أو لا.",
  "Athlete progress and drills": "تقدّم الرياضي وتمرينات",
  "An encouraging progress note for the athlete, and three simple drills aimed at what they're working on.":
    "ملاحظة تقدّم تشجيعية للرياضي، وثلاث تمرينات بسيطة موجهة لما يعمل عليه.",
  "One short summary per child: attendance so far and the week's sessions, in the family's language.":
    "ملخّص قصير واحد لكل طفل: الحضور حتى الآن وحصص الأسبوع، بلغة العائلة.",
  "Message summaries and translation": "ملخّصات الرسائل والترجمة",
  "A long conversation summed up in a few lines, or its latest messages translated, keeping who said what.":
    "محادثة طويلة ملخّصة في بضعة أسطر، أو آخر رسائلها مترجمة، مع الاحتفاظ بمن قال ماذا.",
  "Ask the assistant": "اسأل المساعد",
  "A question about the record on screen, answered from that record, or a pointer to where in the app to look.":
    "سؤال عن السجل على الشاشة، مجاب من ذلك السجل، أو إشارة إلى أين تنظر في التطبيق.",
  Everyone: "الجميع",
  "Academorix AI is in beta. Every output is a draft labelled as AI-generated, and AI inference runs in the EU.":
    "Academorix AI في مرحلة تجريبية. كل مخرج مسوّدة موسومة كمنتج ذكاء اصطناعي، ومعالجة الذكاء الاصطناعي تتم في الاتحاد الأوروبي.",
};

/** English title → Arabic `titleMark` (a substring of the Arabic title). */
export const MARKS: Record<string, string> = {
  "AI built for the people who coach kids": "يدرّبون الأطفال",
  "An assistant for everyone at the academy": "للجميع",
};
