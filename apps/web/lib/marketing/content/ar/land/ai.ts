/**
 * Arabic for the "ai" area of the 2026-11 redesign. See `../index.ts` for the voice and the
 * rules. Only strings no other part of the dictionary has: the same English text never gets two
 * translations.
 *
 * `/ai` is the Academorix AI journey (`../../docs/land/ai.ts`). Plan names follow `../pricing.ts`
 * (البداية · الاحترافية · الأعمال · المؤسسات), credits are نقاط, an access log is سجل الوصول.
 * The cast keeps its names: عمر، زيد، لينا، هناء، إدريس، مايا، يوسف.
 */
import {
  AI_TOKEN_CREDITS_PER_MONTH,
  AI_TRIAL_TOKEN_CREDITS,
  VIDEO_ANALYSES_PER_MONTH,
  VIDEO_MINUTES_PER_UNIT,
  type AcademyPlanId,
} from "@academorix/domain";

import { AI_PLANS_ANSWER } from "../../docs/land/ai";

const n = (v: number) => v.toLocaleString("en-US");
const credits = (p: AcademyPlanId) => n(AI_TOKEN_CREDITS_PER_MONTH[p] ?? 0);
/** Footage hours a month: videos × the minutes one video covers (price book D5). */
const hours = (p: AcademyPlanId) => n((VIDEO_ANALYSES_PER_MONTH[p] * VIDEO_MINUTES_PER_UNIT) / 60);

export const STRINGS: Record<string, string> = {
  Chapters: "الفصول",
  // Page
  "Academorix AI: assistant, agents and video for academies":
    "Academorix AI: المساعد والوكلاء والفيديو للأكاديميات",
  "How Academorix AI works at a sports academy: what it reads, what it removes, what it prepares and what it never does. A person approves what is saved or sent.":
    "كيف يعمل Academorix AI في أكاديمية رياضية: ما يقرؤه، وما يزيله، وما يجهّزه، وما لا يفعله أبداً. ويعتمد شخصٌ ما يُحفظ أو يُرسل.",

  // Hero
  "From the final whistle to the morning brief": "من صافرة النهاية إلى موجز الصباح",
  "Follow one training session through Academorix AI: what it reads, what it removes before anything leaves, what it has ready by morning and what it will never do. A person approves anything that is saved or sent.":
    "تابع حصة تدريبية واحدة عبر Academorix AI: ما يقرؤه، وما يزيله قبل أن يغادر أي شيء، وما يجهّزه بحلول الصباح، وما لن يفعله أبداً. ويعتمد شخصٌ كل ما يُحفظ أو يُرسل.",
  "Academorix AI in each sport": "Academorix AI في كل رياضة",
  "Pause the slides": "إيقاف الشرائح مؤقتاً",
  "Play the slides": "تشغيل الشرائح",
  "Tuesday, 18:40. The under-11s finish training.": "الثلاثاء، 18:40. فريق تحت 11 سنة يُنهي تدريبه.",
  "Session notes for the under-11s": "ملاحظات حصة فريق تحت 11 سنة",
  "14 of 16 attended. Zayd's first touch is much better; next, his weaker foot.":
    "حضر 14 من 16. تحسّنت لمسة زيد الأولى كثيراً، والخطوة التالية قدمه الأضعف.",
  "AI draft · check before sending": "مسوّدة ذكاء اصطناعي · راجعها قبل الإرسال",
  "Thursday, 07:10. Lina's morning session at the pool.":
    "الخميس، 07:10. حصة لينا الصباحية في المسبح.",
  "Lina's week, for her family": "أسبوع لينا، لعائلتها",
  "3 of 3 sessions this week. Next: Saturday at 09:00, pool 1.":
    "3 من 3 حصص هذا الأسبوع. الحصة التالية: السبت الساعة 09:00، المسبح 1.",
  "Weekly summary · written by Academorix AI": "ملخّص أسبوعي · كتبه Academorix AI",
  "Monday, 17:30. Kata practice in the dojo.": "الاثنين، 17:30. تمرين الكاتا في الدوجو.",
  "Assessment wording for Hana": "صياغة تقييم هناء",
  "Suggested from Coach Yusuf's notes, on the karate scale. He decides what is saved.":
    "مقترحة من ملاحظات المدرّب يوسف، على مقياس الكاراتيه. وهو من يقرّر ما يُحفظ.",
  "AI suggestion · the coach decides": "اقتراح من الذكاء الاصطناعي · القرار للمدرّب",
  "Wednesday, 08:00. Before the first lesson.": "الأربعاء، 08:00. قبل الدرس الأول.",
  "Coach Maya's brief for today": "موجز المدرّبة مايا لليوم",
  "4 lessons on court 2. Two replies still missing for Saturday.":
    "4 دروس على الملعب 2. وما زال ردّان ناقصين لموعد السبت.",
  "Ready at 08:00 · for coaches who ask for it": "جاهز الساعة 08:00 · للمدرّبين الذين يطلبونه",
  "Saturday, 09:00. Starts on the red track.": "السبت، 09:00. تمارين الانطلاق على المضمار الأحمر.",
  "Player summary for Idris": "ملخّص اللاعب إدريس",
  "11 of 12 sessions this term. 100m assessed last week.":
    "11 من 12 حصة هذا الفصل. وقُيّم في 100 م الأسبوع الماضي.",
  "Tuesday, 16:00. Beam session in the main hall.":
    "الثلاثاء، 16:00. حصة عارضة التوازن في القاعة الرئيسية.",
  "Session notes for the beam group": "ملاحظات حصة مجموعة عارضة التوازن",
  "Two new beam skills passed this week. Next: the same skills on the high beam.":
    "اجتياز مهارتين جديدتين على العارضة هذا الأسبوع. التالي: المهارتان نفسهما على العارضة العالية.",
  "See it at work": "شاهده أثناء العمل",

  // The journey
  "Academorix AI at work": "Academorix AI أثناء العمل",
  "Scroll through one academy week with Academorix AI: what it reads, what it prepares, what it sees and what it never does.":
    "مرِّر عبر أسبوع واحد في أكاديمية مع Academorix AI: ما يقرؤه، وما يجهّزه، وما يراه، وما لا يفعله أبداً.",
  Cases: "الحالات",
  "Pause the cases": "إيقاف الحالات مؤقتاً",
  "Play the cases": "تشغيل الحالات",
  Step: "الخطوة",
  Chapter: "الفصل",
  "In detail": "بالتفصيل",

  // 01 The data engine
  "The data engine": "محرّك البيانات",
  "Tuesday, 18:45": "الثلاثاء، 18:45",
  "One request, followed through the engine": "طلب واحد نتتبّعه داخل المحرّك",
  "Coach Omar asks Sidekick to draft tonight's session notes from the register. This is everything that happens to that one request before he reads a word.":
    "يطلب المدرّب عمر من Sidekick صياغة ملاحظات حصة الليلة من سجل الحضور. وهذا كل ما يجري لذلك الطلب الواحد قبل أن يقرأ منه كلمة.",
  "Records in": "السجلات الداخلة",
  "It starts from records your academy already keeps": "يبدأ من سجلات تحتفظ بها أكاديميتك أصلاً",
  "The engine has no data of its own. Each kind of request has a short, fixed list of facts it may read, and it reads them through the same services the apps use.":
    "ليس للمحرّك بيانات خاصة به. لكل نوع من الطلبات قائمة قصيرة وثابتة من الحقائق يحق له قراءتها، ويقرؤها عبر الخدمات نفسها التي تستخدمها التطبيقات.",
  "Sessions, attendance and assessments; balances and invoices only for billing questions":
    "الحصص والحضور والتقييمات، والأرصدة والفواتير لأسئلة الفوترة فقط",
  "Children by first name, with age, team, squad role and shirt number":
    "الأطفال بأسمائهم الأولى، مع العمر والفريق والدور في الفريق ورقم القميص",
  "Never read: safeguarding, medical, injury and incident records, or the text of any message":
    "لا يُقرأ أبداً: سجلات الحماية والسجلات الطبية وسجلات الإصابات والحوادث، ولا نص أي رسالة",
  "Never copied: contact details, exact dates of birth, register notes and documents":
    "لا يُنسخ أبداً: بيانات التواصل وتواريخ الميلاد الدقيقة وملاحظات سجل الحضور والمستندات",
  "Who is asking": "من يسأل",
  "It reads with the asker's own permissions": "يقرأ بصلاحيات السائل نفسه",
  "The same question means something different from a coach, an owner or a guardian. The engine reads as the person asking, so it only sees what they could already open.":
    "السؤال نفسه يعني شيئاً مختلفاً حين يأتي من مدرّب أو مالك أو وليّ أمر. يقرأ المحرّك بصفة السائل، فلا يرى إلا ما يستطيع السائل فتحه أصلاً.",
  "Every read goes through the same permission checks as the apps":
    "كل قراءة تمر بفحوص الصلاحيات نفسها التي تمر بها التطبيقات",
  "Three layers that can only narrow: the academy's limits, the person's role, their own choices":
    "ثلاث طبقات لا يمكنها إلا التضييق: حدود الأكاديمية، ودور الشخص، واختياراته هو",
  "Athletes under 18 do not use Academorix AI themselves":
    "الرياضيون دون 18 عاماً لا يستخدمون Academorix AI بأنفسهم",
  "Staff whose only roles are medical or safeguarding get no AI":
    "الموظفون الذين تقتصر أدوارهم على الشؤون الطبية أو الحماية لا يحصلون على أي ذكاء اصطناعي",
  "Removed before it leaves": "يُزال قبل أن يغادر",
  "What is taken out before anything leaves Academorix": "ما يُحذف قبل أن يغادر أي شيء Academorix",
  "Children whose family has not said yes to AI are left out. Email addresses and long numbers are replaced with placeholders in every part of the request, including what the engine looked up.":
    "يُستبعد الأطفال الذين لم توافق أسرهم على الذكاء الاصطناعي. وتُستبدل عناوين البريد الإلكتروني والأرقام الطويلة برموز بديلة في كل جزء من الطلب، بما في ذلك ما بحث عنه المحرّك.",
  "A child is included only with their family's AI consent, checked on every request; no answer counts as no":
    "لا يُضمَّن الطفل إلا بموافقة أسرته على الذكاء الاصطناعي، ويُتحقق منها في كل طلب، وعدم الرد يُعدّ رفضاً",
  "Email addresses, phone, card and ID numbers and IBANs become placeholders":
    "عناوين البريد الإلكتروني وأرقام الهواتف والبطاقات والهويات وأرقام الآيبان تصبح رموزاً بديلة",
  "Only a count of what was removed is kept, never the values":
    "لا يُحفظ إلا عدد ما أُزيل، ولا تُحفظ القيم أبداً",
  "When a family withdraws consent, the stored drafts about their child are deleted":
    "عندما تسحب الأسرة موافقتها، تُحذف المسوّدات المحفوظة عن طفلها",
  "One gate": "بوابة واحدة",
  "Every request passes one gate": "كل طلب يمر عبر بوابة واحدة",
  "Before a model sees anything, the gate checks that AI is switched on, that the academy has credits left and that the limits hold. Then it sends each step to a model sized for it.":
    "قبل أن يرى أي نموذج شيئاً، تتحقق البوابة من أن الذكاء الاصطناعي مفعّل، وأن لدى الأكاديمية نقاطاً متبقية، وأن الحدود محترمة. ثم ترسل كل خطوة إلى نموذج بالحجم المناسب لها.",
  "Three switches: the platform, the academy and each feature; off means no call at all":
    "ثلاثة مفاتيح: المنصة والأكاديمية وكل ميزة، وإذا توقف أحدها فلا يُرسَل أي طلب على الإطلاق",
  "Up to 20 requests a minute per person and 600 an hour per academy":
    "حتى 20 طلباً في الدقيقة لكل شخص و600 في الساعة لكل أكاديمية",
  "At most 6 steps and 60,000 tokens for one question":
    "6 خطوات و60,000 توكن كحدّ أقصى للسؤال الواحد",
  "Short tasks, such as naming a conversation, use a smaller model; drafting uses the main one":
    "المهام القصيرة، مثل تسمية محادثة، تستخدم نموذجاً أصغر، والصياغة تستخدم النموذج الرئيسي",
  Checked: "الفحص",
  "Each draft is checked before anyone sees it": "كل مسوّدة تُفحص قبل أن يراها أحد",
  "A draft that brings up health or safeguarding words the question did not contain, suggests a rating outside the sport's scale or answers in the wrong language is written again once. If it fails again, it is held back.":
    "المسوّدة التي تذكر كلمات صحية أو متعلقة بالحماية لم ترد في السؤال، أو تقترح تقييماً خارج مقياس الرياضة، أو تجيب بلغة غير الصحيحة، تُكتب من جديد مرة واحدة. وإذا لم تجتز الفحص مجدداً، تُحجب.",
  "Health and safeguarding words that were not in the question":
    "الكلمات الصحية وكلمات الحماية التي لم ترد في السؤال",
  "Ratings must name a real attribute of the sport and fit its scale":
    "يجب أن تسمّي التقييمات سمة حقيقية للرياضة وأن تناسب مقياسها",
  "The language the person uses Academorix in: English, Arabic or Russian":
    "اللغة التي يستخدم بها الشخص Academorix: العربية أو الإنجليزية أو الروسية",
  "A draft that is held back keeps no text": "المسوّدة المحجوبة لا يُحفظ منها أي نص",
  "Draft out": "المسوّدة الخارجة",
  "Out comes a draft, never a decision": "ما يخرج مسوّدة، وليس قراراً أبداً",
  "The session notes arrive as a draft marked as written by AI, next to the register they came from. Omar edits them, or doesn't. Nothing is saved or sent until he does.":
    "تصل ملاحظات الحصة كمسوّدة موسومة بأنها من كتابة الذكاء الاصطناعي، بجانب سجل الحضور الذي جاءت منه. يعدّلها عمر أو يتركها كما هي، ولا يُحفظ شيء ولا يُرسل حتى يقرّر هو ذلك.",
  "Marked as an AI draft to check, with the credits it used":
    "موسومة كمسوّدة ذكاء اصطناعي للمراجعة، مع النقاط التي استهلكتها",
  "It never rates, ranks or selects a child on its own":
    "لا يقيّم طفلاً ولا يرتّبه ولا يختاره من تلقاء نفسه أبداً",
  "Drafts are kept for 90 days, then deleted": "تُحفظ المسوّدات 90 يوماً، ثم تُحذف",
  "Each use is logged with ids and counts, never the text":
    "كل استخدام يُسجَّل بالمعرّفات والأعداد، ولا يُسجَّل النص أبداً",

  // 02 Sidekick
  Sidekick: "Sidekick",
  "Wednesday, 08:00": "الأربعاء، 08:00",
  "By morning, Sidekick has done the reading": "بحلول الصباح، يكون Sidekick قد أنهى القراءة",
  "Sidekick is the assistant in the console and the apps. It does not wait for a question: it sums up, points at what needs a person and has the next step ready.":
    "Sidekick هو المساعد في لوحة التحكم والتطبيقات. لا ينتظر سؤالاً: يلخّص، ويشير إلى ما يحتاج إلى شخص، ويجهّز الخطوة التالية.",
  "The brief": "الموجز",
  "A brief before the day starts": "موجز قبل أن يبدأ اليوم",
  "Omar's brief lists today's sessions and where they are, the replies still missing and one thing to plan for the week. He can ask for it any time, or have it ready every morning.":
    "يعرض موجز عمر حصص اليوم وأماكنها، والردود التي لم تصل بعد، وأمراً واحداً يخطّط له للأسبوع. يستطيع طلبه في أي وقت، أو أن يجده جاهزاً كل صباح.",
  "Today's sessions and places, and the replies still missing":
    "حصص اليوم وأماكنها، والردود التي لم تصل بعد",
  "One thing to plan for the week": "أمر واحد للتخطيط له هذا الأسبوع",
  "Ready at 08:00 UAE time for coaches who ask for it":
    "جاهز الساعة 08:00 بتوقيت الإمارات للمدرّبين الذين يطلبونه",
  "The notification only says the brief is ready; it never names a child":
    "الإشعار يقول فقط إن الموجز جاهز، ولا يذكر اسم أي طفل أبداً",
  "What needs you": "ما يحتاج إليك",
  "It points at what needs a person": "يشير إلى ما يحتاج إلى شخص",
  "For a coach: players who missed their last sessions and goals due a check-in. For a family: invoices due and sessions waiting for an answer.":
    "للمدرّب: اللاعبون الذين غابوا عن حصصهم الأخيرة، والأهداف التي حان موعد مراجعتها. وللعائلة: الفواتير المستحقة والحصص التي تنتظر رداً.",
  "Only for the coach's own teams, or the family's own children":
    "لفرق المدرّب نفسه فقط، أو لأطفال العائلة نفسها",
  "Counts and first names; notes and goal titles people wrote are never sent to the model":
    "أعداد وأسماء أولى فقط، أما الملاحظات وعناوين الأهداف التي كتبها الناس فلا تُرسل إلى النموذج أبداً",
  "Only children whose family allowed AI": "الأطفال الذين وافقت أسرهم على الذكاء الاصطناعي فقط",
  "Ready to approve": "جاهز للاعتماد",
  "The next step is prepared, one press away": "الخطوة التالية جاهزة، على بُعد ضغطة واحدة",
  "A note to the families of two players who missed sessions is drafted and waiting. Omar reads it, changes a word and sends it. Actions such as booking a session arrive as a card he approves.":
    "رسالة قصيرة إلى عائلتي لاعبَين غابا عن الحصص مصاغة وبانتظاره. يقرؤها عمر، ويغيّر كلمة، ثم يرسلها. أما الإجراءات مثل حجز حصة فتصل على شكل بطاقة يعتمدها.",
  "Actions arrive on a card Academorix builds; the model can never press it":
    "تصل الإجراءات على بطاقة يبنيها Academorix، ولا يستطيع النموذج الضغط عليها أبداً",
  "One press approves; the approval works once and expires after 15 minutes":
    "ضغطة واحدة تعتمد الإجراء، والاعتماد يعمل مرة واحدة وتنتهي صلاحيته بعد 15 دقيقة",
  "A note goes out from the coach, with the academy's usual copy to guardians":
    "تخرج الرسالة من المدرّب، مع نسخة الأكاديمية المعتادة إلى أولياء الأمور",
  "A draft stays marked as AI until a person edits or approves it":
    "تبقى المسوّدة موسومة بأنها من الذكاء الاصطناعي حتى يعدّلها شخص أو يعتمدها",
  Answers: "الإجابات",
  "Answers you can check": "إجابات يمكنك التحقق منها",
  "Ask about a team, a player or a session, and point at it with @. Answers come back as blocks whose figures are read from your records, and when a question is unclear, Sidekick asks with a few choices.":
    "اسأل عن فريق أو لاعب أو حصة، وأشِر إليه بالرمز @. تعود الإجابات على شكل كتل تُقرأ أرقامها من سجلاتك، وإذا كان السؤال غير واضح، يسألك Sidekick ويعرض بضعة خيارات.",
  "Figures in an answer come from your records, never from the model's own words":
    "الأرقام في الإجابة تأتي من سجلاتك، ولا تأتي من كلام النموذج نفسه أبداً",
  "When a question is unclear, Sidekick offers two to six choices":
    "عندما يكون السؤال غير واضح، يعرض Sidekick من خيارين إلى ستة خيارات",
  "Type @ to say which team, player or session you mean":
    "اكتب @ لتحدّد الفريق أو اللاعب أو الحصة التي تقصدها",
  "Saved conversations are kept for 90 days": "تُحفظ المحادثات المحفوظة 90 يوماً",

  // 03 Agents
  Agents: "الوكلاء",
  Overnight: "خلال الليل",
  "Agents that stop where a decision starts": "وكلاء يتوقفون حيث يبدأ القرار",
  "Some work runs by itself: a few steps in a row, or on a schedule. It always runs as a person, with that person's access, and it waits for them before anything changes.":
    "بعض العمل يجري من تلقاء نفسه: بضع خطوات متتالية، أو وفق جدول. ويعمل دائماً بصفة شخص، وبصلاحيات ذلك الشخص، وينتظره قبل أن يتغيّر أي شيء.",
  Steps: "الخطوات",
  "It works in steps you can see": "يعمل بخطوات تراها",
  "Asked to remind the families about Saturday, Sidekick reads the fixture, the replies and the team list, one step at a time. Each step shows as it runs, and Omar can stop it.":
    "حين يُطلب منه تذكير العائلات بموعد السبت، يقرأ Sidekick بيانات المباراة والردود وقائمة الفريق، خطوة بعد خطوة. تظهر كل خطوة أثناء تنفيذها، ويستطيع عمر إيقافه.",
  "A closed list of tools: schedules, sessions, teams, children, the family week, billing and bookings":
    "قائمة مغلقة من الأدوات: الجداول والحصص والفرق والأطفال وأسبوع العائلة والفوترة والحجوزات",
  "Each tool reads as the person asking": "كل أداة تقرأ بصفة الشخص الذي يسأل",
  "At most 6 steps for one question, and a Stop button throughout":
    "6 خطوات كحدّ أقصى للسؤال الواحد، وزر إيقاف ظاهر طوال الوقت",
  "Records reach the model as short handles, never as their ids":
    "تصل السجلات إلى النموذج كمراجع قصيرة، ولا تصل بمعرّفاتها أبداً",
  "On a schedule": "وفق جدول",
  "Some of it runs before you wake up": "بعضه يجري قبل أن تستيقظ",
  "The coach brief is prepared at 08:00 UAE time, and the family summary every Sunday at 19:00, for the people who asked for them. Term reports are drafted for each coach to review.":
    "يُجهَّز موجز المدرّب الساعة 08:00 بتوقيت الإمارات، وملخّص العائلة كل أحد الساعة 19:00، لمن طلبوهما. وتُصاغ مسوّدات تقارير الفصل ليراجعها كل مدرّب.",
  "Each person opts in, in their own settings": "كل شخص يختار الاشتراك من إعداداته",
  "Runs with that person's access, read only": "يعمل بصلاحيات ذلك الشخص، للقراءة فقط",
  "A family summary covers only children with AI consent":
    "ملخّص العائلة لا يشمل إلا الأطفال الذين لديهم موافقة على الذكاء الاصطناعي",
  "Term report drafts go to the coach; nothing reaches a family until the coach shares it":
    "تذهب مسوّدات تقارير الفصل إلى المدرّب، ولا يصل شيء إلى العائلة حتى يشاركه المدرّب",
  "Approve and record": "الاعتماد والتسجيل",
  "Nothing changes without a press, and every step is recorded":
    "لا يتغيّر شيء دون ضغطة، وكل خطوة تُسجَّل",
  "Booking, sending or changing anything waits for a person. Some things AI never does at all. Every tool it runs is recorded, and families can see when AI read their child's records.":
    "الحجز أو الإرسال أو تغيير أي شيء ينتظر شخصاً. وبعض الأشياء لا يفعلها الذكاء الاصطناعي أبداً. وكل أداة يشغّلها تُسجَّل، وتستطيع العائلات أن ترى متى قرأ الذكاء الاصطناعي سجلات طفلها.",
  "Each person chooses: AI may only read, or must ask first (the default)":
    "كل شخص يختار: أن يقرأ الذكاء الاصطناعي فقط، أو أن يستأذن أولاً (الإعداد الافتراضي)",
  "Never: pay, delete, send on your behalf or change permissions":
    "أبداً: الدفع، أو الحذف، أو الإرسال نيابةً عنك، أو تغيير الصلاحيات",
  "Every tool run is in the audit log, with ids and never the content":
    "كل تشغيل لأداة مسجّل في سجل التدقيق، بالمعرّفات ودون المحتوى أبداً",
  "Guardians see each time AI read their child's records: who asked, when and for what":
    "يرى أولياء الأمور كل مرة قرأ فيها الذكاء الاصطناعي سجلات طفلهم: من طلب ذلك، ومتى، ولأي غرض",

  // 04 Vision
  Vision: "الرؤية",
  "Saturday, 10:30": "السبت، 10:30",
  "Saturday's match, read from the video": "مباراة السبت، مقروءة من الفيديو",
  "The match is filmed from the side of the pitch and uploaded. The vision system follows the players and the ball, never faces, and turns the game into numbers a coach checks.":
    "تُصوَّر المباراة من جانب الملعب وتُرفع. يتتبّع نظام الرؤية اللاعبين والكرة، ولا يتتبّع الوجوه أبداً، ويحوّل المباراة إلى أرقام يراجعها المدرّب.",
  Detect: "الرصد",
  "It follows players and the ball, never faces": "يتتبّع اللاعبين والكرة، لا الوجوه أبداً",
  "Each player and the ball is found and followed through the match. Who is who comes from shirt numbers and the coach's confirmation, and only players whose family allowed video are named.":
    "يُرصد كل لاعب والكرة ويُتتبَّعون طوال المباراة. ومعرفة هوية كل لاعب تأتي من أرقام القمصان وتأكيد المدرّب، ولا يُذكر بالاسم إلا اللاعبون الذين وافقت أسرهم على الفيديو.",
  "No faces, no face recognition, no stored frames or crops":
    "لا وجوه، ولا تعرّف على الوجوه، ولا لقطات أو صور مقتطعة محفوظة",
  "Players named only with their family's video consent; opponents stay anonymous":
    "لا يُسمّى اللاعب إلا بموافقة أسرته على الفيديو، ويبقى لاعبو الفريق المنافس دون أسماء",
  "Video is analysed on servers in the UAE, and no frame is sent to a language model":
    "يُحلَّل الفيديو على خوادم في الإمارات، ولا تُرسَل أي لقطة إلى نموذج لغوي",
  "The raw video is deleted after 30 days": "يُحذف الفيديو الخام بعد 30 يوماً",
  Measure: "القياس",
  "From tracks to numbers a coach approves": "من مسارات الحركة إلى أرقام يعتمدها المدرّب",
  "Distance, high-speed running, top speed, sprints, passes and shots, each with how sure the system is. The coach reviews them first; a family sees only their own child's approved numbers.":
    "المسافة، والجري عالي السرعة، والسرعة القصوى، والانطلاقات السريعة، والتمريرات، والتسديدات، ولكلٍّ منها مدى ثقة النظام به. يراجعها المدرّب أولاً، ولا ترى العائلة إلا الأرقام المعتمدة لطفلها.",
  "Every number carries a confidence": "كل رقم يحمل درجة ثقة",
  "A family sees a number only when the coach approved it and its confidence is 0.7 or higher":
    "لا ترى العائلة رقماً إلا إذا اعتمده المدرّب وكانت درجة ثقته 0.7 أو أعلى",
  "Minutes on the pitch and a heat map for each player, for the coach":
    "دقائق اللعب وخريطة حرارية لكل لاعب، للمدرّب",
  "Positions and numbers only, never a picture of a player":
    "مواقع وأرقام فقط، ولا صورة لأي لاعب أبداً",
  Highlights: "اللقطات المميزة",
  "Highlight clips with everyone else blurred": "مقاطع مميزة يظهر فيها الآخرون مموّهين",
  "A reel for one player keeps only that player in view. Everyone else is blurred, and a clip that would show anyone else is not made at all.":
    "مجموعة المقاطع الخاصة بلاعب واحد لا تُبقي في الصورة إلا ذلك اللاعب. يُموَّه الجميع غيره، والمقطع الذي قد يُظهر أي شخص آخر لا يُصنع أصلاً.",
  "Only coach-confirmed players with video consent stay visible":
    "لا يبقى ظاهراً إلا اللاعبون الذين أكّدهم المدرّب ولديهم موافقة على الفيديو",
  "No sound": "بلا صوت",
  "A coach approves each reel before the family sees it":
    "يعتمد المدرّب كل مجموعة مقاطع قبل أن تراها العائلة",
  "Withdrawing consent deletes the reels": "سحب الموافقة يحذف المقاطع",
  Suggest: "الاقتراح",
  "Measured data becomes a suggestion, not a rating": "البيانات المقيسة تصبح اقتراحاً، لا تقييماً",
  "After three matches, the measured top speed suggests a change on the player card. With a Footbar sensor, training data does the same. The coach approves, and nothing reaches the card until the coach saves it.":
    "بعد ثلاث مباريات، تقترح السرعة القصوى المقيسة تعديلاً على بطاقة اللاعب. ومع مستشعر Footbar، تفعل بيانات التدريب الشيء نفسه. يعتمد المدرّب الاقتراح، ولا يصل شيء إلى البطاقة حتى يحفظه المدرّب.",
  "A fixed rule turns measurements into suggestions; no language model decides":
    "قاعدة ثابتة تحوّل القياسات إلى اقتراحات، ولا يقرّر أي نموذج لغوي",
  "Footbar data for football, with a guardian's consent":
    "بيانات Footbar لكرة القدم، بموافقة وليّ الأمر",
  "Approving fills in the coach's assessment; saving it updates the card":
    "الاعتماد يملأ تقييم المدرّب، وحفظه يحدّث البطاقة",
  "Families see the saved card, never a suggestion":
    "ترى العائلات البطاقة المحفوظة، ولا ترى اقتراحاً أبداً",

  // 05 Your controls
  "Your controls": "ضوابطك",
  "Any time": "في أي وقت",
  "Your academy sets the limits": "أكاديميتك تضع الحدود",
  "An owner or admin decides how much AI the academy uses, which parts are on and who can use what. Families can see every time AI read their child's records.":
    "يقرّر المالك أو المدير مقدار ما تستخدمه الأكاديمية من الذكاء الاصطناعي، وأي أجزائه مفعّلة، ومن يستطيع استخدام ماذا. وتستطيع العائلات أن ترى كل مرة قرأ فيها الذكاء الاصطناعي سجلات طفلها.",
  Credits: "النقاط",
  "Credits on every plan, and a cap you choose": "نقاط في كل خطة، وسقف تختاره أنت",
  "Every plan includes Sidekick credits each month: {credits.starter} on Starter, {credits.pro} on Pro, {credits.business} on Business and {credits.enterprise} on Enterprise. Match video has its own allowance, in hours.":
    "تشمل كل خطة نقاط Sidekick كل شهر: {credits.starter} في خطة البداية، و{credits.pro} في الاحترافية، و{credits.business} في الأعمال، و{credits.enterprise} في المؤسسات. ولفيديو المباريات رصيد مستقل، بالساعات.",
  "{credits.trial} credits during the free trial": "{credits.trial} نقطة خلال التجربة المجانية",
  "Match video: {video.starter}, {video.pro}, {video.business} or {video.enterprise} hours of footage a month, by plan":
    "فيديو المباريات: {video.starter} أو {video.pro} أو {video.business} أو {video.enterprise} ساعة من التصوير شهرياً، حسب الخطة",
  "Alerts at 80% and 100%, in the app and by email":
    "تنبيهات عند 80% و100%، في التطبيق وبالبريد الإلكتروني",
  "A monthly cap for the academy, and one for each member": "سقف شهري للأكاديمية، وآخر لكل عضو",
  "Unused credits do not roll over": "النقاط غير المستخدمة لا تُرحَّل",
  Switches: "المفاتيح",
  "On and off, part by part": "تشغيل وإيقاف، جزءاً جزءاً",
  "One switch turns Academorix AI off for the whole academy. Smaller switches turn off one part, such as scheduled briefs or billing answers for families. Everything else keeps working.":
    "مفتاح واحد يوقف Academorix AI للأكاديمية كلها. ومفاتيح أصغر توقف جزءاً واحداً، مثل الموجزات المجدولة أو إجابات الفوترة للعائلات. ويستمر كل شيء آخر في العمل.",
  "An owner or admin reads a short notice before switching AI on":
    "يقرأ المالك أو المدير إشعاراً قصيراً قبل تفعيل الذكاء الاصطناعي",
  "Separate switches for chat, billing answers, Coach Studio, scheduled briefs, on-screen help and guides":
    "مفاتيح منفصلة للمحادثة، وإجابات الفوترة، واستوديو المدرّب، والموجزات المجدولة، والمساعدة على الشاشة، والأدلة",
  "Switching AI off stops every call at once": "إيقاف الذكاء الاصطناعي يوقف كل الطلبات فوراً",
  People: "الأشخاص",
  "Who can use what, and who looked": "من يستخدم ماذا، ومن اطّلع",
  "Each person chooses how much Sidekick may do for them. Guardians get a line in their access log every time AI read their child's records: who asked, when and for what.":
    "كل شخص يختار مقدار ما يحق لـ Sidekick فعله له. ويحصل أولياء الأمور على سطر في سجل الوصول كل مرة قرأ فيها الذكاء الاصطناعي سجلات طفلهم: من طلب ذلك، ومتى، ولأي غرض.",
  "Read only, or ask first (the default)": "قراءة فقط، أو الاستئذان أولاً (الافتراضي)",
  "The academy can narrow what members choose, never widen it":
    "تستطيع الأكاديمية تضييق ما يختاره الأعضاء، ولا تستطيع توسيعه أبداً",
  "The access log names what was read: attendance, profile, goals, schedule, billing, progress or a term report":
    "يذكر سجل الوصول ما قُرئ: الحضور، أو الملف الشخصي، أو الأهداف، أو الجدول، أو الفوترة، أو التقدّم، أو تقرير الفصل",

  // 06 Safety and privacy
  "Safety and privacy": "الأمان والخصوصية",
  Always: "دائماً",
  "Safety and privacy, plainly": "الأمان والخصوصية، بوضوح",
  "These hold on every plan, for every academy, in every step above.":
    "تسري هذه على كل خطة، ولكل أكاديمية، في كل خطوة مما سبق.",
  "Where data lives": "أين تُحفظ البيانات",
  "Stored in the UAE, with one exception for AI processing":
    "محفوظة في الإمارات، مع استثناء واحد لمعالجة الذكاء الاصطناعي",
  "Personal data is stored in the UAE. AI processing in the EU or US is the one exception: requests go to Anthropic's Claude API in the United States, and nothing is used to train AI models.":
    "تُخزَّن البيانات الشخصية في الإمارات. ومعالجة الذكاء الاصطناعي في الاتحاد الأوروبي أو الولايات المتحدة هي الاستثناء الوحيد: تذهب الطلبات إلى واجهة Claude البرمجية من Anthropic في الولايات المتحدة، ولا يُستخدم أي شيء لتدريب نماذج الذكاء الاصطناعي.",
  "AI requests processed by Anthropic in the United States, the one exception":
    "طلبات الذكاء الاصطناعي تعالجها Anthropic في الولايات المتحدة، وهي الاستثناء الوحيد",
  "Match video analysed in the UAE": "يُحلَّل فيديو المباريات في الإمارات",
  Never: "أبداً",
  "What Academorix AI never does": "ما لا يفعله Academorix AI أبداً",
  "It never reads safeguarding or medical records or the text of messages. It never decides anything about a child. It never looks at faces. It never acts without a press.":
    "لا يقرأ سجلات الحماية أو السجلات الطبية أو نص الرسائل أبداً. ولا يقرّر أي شيء بشأن طفل أبداً. ولا ينظر إلى الوجوه أبداً. ولا يتصرّف أبداً دون ضغطة.",
  "No safeguarding, medical, injury or incident records":
    "لا سجلات حماية، ولا سجلات طبية، ولا سجلات إصابات أو حوادث",
  "No AI for athletes under 18 using it themselves":
    "لا ذكاء اصطناعي للرياضيين دون 18 عاماً يستخدمونه بأنفسهم",
  "No change, booking or message without a person's approval":
    "لا تغيير ولا حجز ولا رسالة دون اعتماد شخص",
  "What is kept": "ما يُحفظ",
  "What is kept, and for how long": "ما يُحفظ، وإلى متى",
  "AI drafts and saved conversations are deleted after 90 days. Raw match video goes after 30 days. Usage counts are kept for 13 months, then without the person's name.":
    "تُحذف مسوّدات الذكاء الاصطناعي والمحادثات المحفوظة بعد 90 يوماً. ويُحذف فيديو المباريات الخام بعد 30 يوماً. وتُحفظ أعداد الاستخدام 13 شهراً، ثم تبقى دون اسم الشخص.",
  "The audit log records ids and counts, never what was written":
    "سجل التدقيق يسجّل المعرّفات والأعداد، ولا يسجّل ما كُتب أبداً",
  "Everything is erased with the member or the academy": "كل شيء يُمحى عند حذف العضو أو الأكاديمية",

  // Stage: the engine
  "Session notes · Under-11s": "ملاحظات الحصة · تحت 11 سنة",
  Sessions: "الحصص",
  Assessments: "التقييمات",
  "Balances and invoices": "الأرصدة والفواتير",
  "What Omar typed": "ما كتبه عمر",
  Medical: "الملف الطبي",
  "Never read": "لا يُقرأ أبداً",
  Engine: "المحرّك",
  "Coach Omar · Under-11s": "المدرّب عمر · تحت 11 سنة",
  "Other teams: not his to read": "الفرق الأخرى: لا يحق له قراءتها",
  "Left out": "مستبعَدون",
  "No AI consent · 2 children": "بلا موافقة على الذكاء الاصطناعي · طفلان",
  "Platform on": "المنصة مفعّلة",
  "Academy on": "الأكاديمية مفعّلة",
  "Session notes on": "ملاحظات الحصة مفعّلة",
  "Smaller model · short tasks": "نموذج أصغر · مهام قصيرة",
  "Main model · drafting": "النموذج الرئيسي · الصياغة",
  "Credits and limits checked": "تم التحقق من النقاط والحدود",
  "Health words": "كلمات صحية",
  Ratings: "درجات التقييم",
  "Written again once": "أُعيدت كتابتها مرة واحدة",
  "Session notes": "ملاحظات الحصة",
  "Under-11s · Tuesday": "تحت 11 سنة · الثلاثاء",
  "14 of 16 players attended.": "حضر 14 لاعباً من 16.",
  "Passing under pressure improved in the second drill.":
    "تحسّن التمرير تحت الضغط في التمرين الثاني.",
  "Zayd: a much better first touch. Next: his weaker foot.":
    "زيد: لمسة أولى أفضل بكثير. التالي: قدمه الأضعف.",
  "AI draft · check before sending · 3 credits": "مسوّدة ذكاء اصطناعي · راجعها قبل الإرسال · 3 نقاط",
  Edit: "تعديل",
  "Use the notes": "استخدام الملاحظات",

  // Stage: Sidekick
  "Good morning, Omar": "صباح الخير يا عمر",
  "17:00 · Under-11s · Pitch 2": "17:00 · تحت 11 سنة · الملعب 2",
  "18:30 · Under-9s · Pitch 1": "18:30 · تحت 9 سنوات · الملعب 1",
  "3 replies still missing for Saturday": "3 ردود لم تصل بعد لموعد السبت",
  "Plan this week: first touch under pressure": "خطة هذا الأسبوع: اللمسة الأولى تحت الضغط",
  "Needs you": "يحتاج إليك",
  "2 players missed their last two sessions": "لاعبان غابا عن آخر حصتين",
  "4 goals due a check-in this week": "4 أهداف حان موعد مراجعتها هذا الأسبوع",
  "Note to 2 families about missed sessions": "رسالة إلى عائلتين بشأن الحصص الفائتة",
  Send: "إرسال",
  Sent: "أُرسلت",
  "How did attendance go this month?": "كيف كان الحضور هذا الشهر؟",
  "@Under-11s": "@تحت 11 سنة",
  "attendance across 12 sessions": "نسبة الحضور في 12 حصة",
  "Compare with:": "قارن مع:",
  "Last month": "الشهر الماضي",
  "Same month last year": "الشهر نفسه من العام الماضي",
  "Ask Sidekick": "اسأل Sidekick",

  // Stage: agents
  "Reminder for Saturday's match": "تذكير بمباراة السبت",
  "Read Saturday's fixture": "قراءة بيانات مباراة السبت",
  "Read the replies so far": "قراءة الردود حتى الآن",
  "Read the team list": "قراءة قائمة الفريق",
  "Drafting the reminder": "صياغة التذكير",
  "Ask Omar to approve": "طلب اعتماد عمر",
  Stop: "إيقاف",
  "UAE time": "بتوقيت الإمارات",
  "Coach brief, every day": "موجز المدرّب، كل يوم",
  "Family summary, Sundays": "ملخّص العائلة، أيام الأحد",
  "Your brief is ready": "موجزك جاهز",
  "Waiting for you": "بانتظارك",
  "Send the reminder to 14 families?": "إرسال التذكير إلى 14 عائلة؟",
  "Not now": "ليس الآن",
  Approve: "اعتماد",
  Approved: "تم الاعتماد",
  "Never, whatever the settings": "أبداً، مهما كانت الإعدادات",
  Pay: "الدفع",
  "Send on your behalf": "الإرسال نيابةً عنك",
  "Change permissions": "تغيير الصلاحيات",
  "08:02 Sidekick read the fixture and the replies (ids only)":
    "08:02 قرأ Sidekick بيانات المباراة والردود (المعرّفات فقط)",
  "Family access log: Academorix AI read attendance for Coach Omar":
    "سجل وصول العائلة: قرأ Academorix AI الحضور للمدرّب عمر",

  // Stage: vision
  "Bibs 7": "الصدريات 7",
  "Navy 4": "الكحلي 4",
  "Bibs 3": "الصدريات 3",
  "Bibs 9": "الصدريات 9",
  "Navy 11": "الكحلي 11",
  Ball: "الكرة",
  "No faces · no face recognition": "لا وجوه · لا تعرّف على الوجوه",
  "The match, event by event": "المباراة، حدثاً بحدث",
  "Distance 1.8 km": "المسافة 1.8 كم",
  "Top speed 19.6 km/h": "السرعة القصوى 19.6 كم/س",
  "Sprints 7": "الانطلاقات السريعة 7",
  "Waiting for the coach": "بانتظار المدرّب",
  "Kept: video consent": "ظاهر: لديه موافقة على الفيديو",
  "Everyone else blurred": "الآخرون مموّهون",
  "4 clips · no sound": "4 مقاطع · بلا صوت",
  "The coach approves the reel": "المدرّب يعتمد مجموعة المقاطع",
  "Top speed, last three matches": "السرعة القصوى، آخر ثلاث مباريات",
  "Match 1 · 18.9 km/h": "المباراة 1 · 18.9 كم/س",
  "Match 2 · 19.4 km/h": "المباراة 2 · 19.4 كم/س",
  "Match 3 · 19.6 km/h": "المباراة 3 · 19.6 كم/س",
  "Suggested for Zayd's player card": "مقترح لبطاقة اللاعب زيد",
  Pace: "السرعة",
  "From match video and Footbar": "من فيديو المباراة وFootbar",
  "Waiting for Coach Omar": "بانتظار المدرّب عمر",
  "Added to the assessment": "أُضيف إلى التقييم",

  // Stage: controls
  "Sidekick credits a month": "نقاط Sidekick شهرياً",
  "Starter · {credits.starter}": "البداية · {credits.starter}",
  "Pro · {credits.pro}": "الاحترافية · {credits.pro}",
  "Business · {credits.business}": "الأعمال · {credits.business}",
  "Enterprise · {credits.enterprise}": "المؤسسات · {credits.enterprise}",
  "This month on Pro: 612 used": "هذا الشهر في خطة الاحترافية: استُخدمت 612",
  "Alert at 80%": "تنبيه عند 80%",
  Chat: "المحادثة",
  "Billing answers for families": "إجابات الفوترة للعائلات",
  "Scheduled briefs": "الموجزات المجدولة",
  "On-screen help": "المساعدة على الشاشة",
  Guides: "الأدلة",
  On: "مفعّل",
  Off: "متوقف",
  "What Sidekick may do for me": "ما يحق لـ Sidekick فعله لي",
  "Read only": "قراءة فقط",
  "Ask first": "الاستئذان أولاً",
  "Access log · Zayd": "سجل الوصول · زيد",
  "Today 08:02 · AI read attendance · for Coach Omar":
    "اليوم 08:02 · قرأ الذكاء الاصطناعي الحضور · للمدرّب عمر",
  "Tuesday 18:45 · AI read attendance · for Coach Omar":
    "الثلاثاء 18:45 · قرأ الذكاء الاصطناعي الحضور · للمدرّب عمر",
  "Monday 16:10 · AI read goals · for Coach Omar":
    "الاثنين 16:10 · قرأ الذكاء الاصطناعي الأهداف · للمدرّب عمر",
  "Sunday 19:00 · AI read the schedule · weekly summary":
    "الأحد 19:00 · قرأ الذكاء الاصطناعي الجدول · الملخّص الأسبوعي",
  "Last week · AI read progress · term report":
    "الأسبوع الماضي · قرأ الذكاء الاصطناعي التقدّم · تقرير الفصل",

  // Stage: safety
  "Stored in the UAE": "مخزّنة في الإمارات",
  "AI processing": "معالجة الذكاء الاصطناعي",
  "EU or US: the one exception": "الاتحاد الأوروبي أو الولايات المتحدة: الاستثناء الوحيد",
  "Not used to train models": "لا تُستخدم لتدريب النماذج",
  Request: "الطلب",
  "Safeguarding records": "سجلات الحماية",
  "Medical records": "السجلات الطبية",
  "Injury and incident reports": "تقارير الإصابات والحوادث",
  "Message text": "نص الرسائل",
  "Faces in video": "الوجوه في الفيديو",
  "AI drafts · 90 days": "مسوّدات الذكاء الاصطناعي · 90 يوماً",
  "Saved conversations · 90 days": "المحادثات المحفوظة · 90 يوماً",
  "Raw match video · 30 days": "فيديو المباريات الخام · 30 يوماً",
  "Usage counts · 13 months, then without names": "أعداد الاستخدام · 13 شهراً، ثم دون أسماء",

  // FAQ
  "Questions about Academorix AI": "أسئلة عن Academorix AI",
  "Is Academorix AI available from the start?": "هل Academorix AI متاح من البداية؟",
  "Yes. Every AI feature on this page is part of every plan from day one. An owner or admin reads a short notice and switches it on for the academy, and can switch it off at any time.":
    "نعم. كل ميزة ذكاء اصطناعي في هذه الصفحة جزء من كل خطة منذ اليوم الأول. يقرأ المالك أو المدير إشعاراً قصيراً ويفعّلها للأكاديمية، ويستطيع إيقافها في أي وقت.",
  "Does it make decisions about my athletes?": "هل يتخذ قرارات بشأن رياضييّ؟",
  "No. It never rates, ranks or selects a child on its own. It drafts and suggests, and a coach or an owner decides.":
    "لا. لا يقيّم طفلاً ولا يرتّبه ولا يختاره من تلقاء نفسه أبداً. يصوغ ويقترح، والقرار للمدرّب أو المالك.",
  "Only records your academy already keeps in Academorix, and only a fixed list of facts for each kind of request: sessions, attendance, assessments and, for billing questions, balances and invoices. What you type is sent too. It never reads safeguarding or medical records or the text of messages.":
    "فقط السجلات التي تحتفظ بها أكاديميتك أصلاً في Academorix، وفقط قائمة ثابتة من الحقائق لكل نوع من الطلبات: الحصص والحضور والتقييمات، والأرصدة والفواتير عند أسئلة الفوترة. ويُرسَل أيضاً ما تكتبه. ولا يقرأ سجلات الحماية أو السجلات الطبية أو نص الرسائل أبداً.",
  "Can it send messages or book sessions for me?": "هل يستطيع إرسال الرسائل أو حجز الحصص عني؟",
  "It can prepare them. A message is sent, or a session booked, only when a person presses to approve it. It never pays, deletes, sends on your behalf or changes permissions.":
    "يستطيع تجهيزها. لا تُرسَل الرسالة ولا تُحجز الحصة إلا عندما يضغط شخص لاعتمادها. ولا يدفع أبداً، ولا يحذف، ولا يرسل نيابةً عنك، ولا يغيّر الصلاحيات.",
  "Does the vision system recognise faces?": "هل يتعرّف نظام الرؤية على الوجوه؟",
  "No. It follows players and the ball, reads shirt numbers and asks the coach to confirm who is who. It stores no faces, frames or crops, and names only players whose family allowed video.":
    "لا. يتتبّع اللاعبين والكرة، ويقرأ أرقام القمصان، ويطلب من المدرّب تأكيد هوية كل لاعب. لا يحفظ وجوهاً أو لقطات أو صوراً مقتطعة، ولا يسمّي إلا اللاعبين الذين وافقت أسرهم على الفيديو.",
  "Where is our data, and is it used to train AI models?":
    "أين بياناتنا، وهل تُستخدم لتدريب نماذج الذكاء الاصطناعي؟",
  "Personal data is stored in the UAE. AI processing in the EU or US is the one exception: requests go to Anthropic's Claude API in the United States. Email addresses and long numbers are removed first, children are included only with their family's AI consent, and nothing is used to train AI models.":
    "تُخزَّن البيانات الشخصية في الإمارات. ومعالجة الذكاء الاصطناعي في الاتحاد الأوروبي أو الولايات المتحدة هي الاستثناء الوحيد: تذهب الطلبات إلى واجهة Claude البرمجية من Anthropic في الولايات المتحدة. وتُزال عناوين البريد الإلكتروني والأرقام الطويلة أولاً، ولا يُضمَّن الأطفال إلا بموافقة أسرهم على الذكاء الاصطناعي، ولا يُستخدم أي شيء لتدريب نماذج الذكاء الاصطناعي.",
  "English, Arabic and Russian, in the language each person uses Academorix in.":
    "العربية والإنجليزية والروسية، باللغة التي يستخدم بها كل شخص Academorix.",
  "Which plans include it, and how many credits?": "ما الخطط التي تشمله، وكم عدد النقاط؟",
  [AI_PLANS_ANSWER]: `كل الخطط. نقاط Sidekick شهرياً: البداية ${credits("starter")}، والاحترافية ${credits("pro")}، والأعمال ${credits("business")}، والمؤسسات ${credits("enterprise")}، و${n(AI_TRIAL_TOKEN_CREDITS)} خلال التجربة المجانية. ولفيديو المباريات رصيد مستقل: ${hours("starter")} أو ${hours("pro")} أو ${hours("business")} أو ${hours("enterprise")} ساعة من التصوير شهرياً. الرصيد غير المستخدم لا يُرحَّل، ويمكن شراء باقات إضافية، ويمكن للأكاديمية تحديد سقف أقل.`,
  "Yes, all of it with one switch, or one part at a time. Every other part of Academorix keeps working.":
    "نعم، بالكامل بمفتاح واحد، أو جزءاً بعد جزء. ويستمر كل جزء آخر من Academorix في العمل.",

  // CTA
  "See a session go from the register to the morning brief":
    "شاهد حصة تنتقل من سجل الحضور إلى موجز الصباح",
  "Book a demo and we will walk through this journey in the console with sample data. Or start a free trial and switch Academorix AI on for your own academy.":
    "احجز عرضاً توضيحياً وسنمرّ معك على هذه الرحلة في لوحة التحكم ببيانات نموذجية. أو ابدأ التجربة المجانية وفعّل Academorix AI لأكاديميتك.",
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {
  "From the final whistle to the morning brief": "موجز الصباح",
  "Academorix AI at work": "أثناء العمل",
  "One request, followed through the engine": "المحرّك",
  "By morning, Sidekick has done the reading": "أنهى القراءة",
  "Agents that stop where a decision starts": "القرار",
  "Saturday's match, read from the video": "الفيديو",
  "Your academy sets the limits": "الحدود",
  "Safety and privacy, plainly": "بوضوح",
};
