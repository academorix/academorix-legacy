/**
 * Arabic for the "ai" area of the 2026-11 redesign. See `../index.ts` for the voice and the
 * rules. Only strings no other part of the dictionary has: the same English text never gets two
 * translations.
 *
 * `/ai` is the Academorix AI page (`../../docs/land/ai.ts`). The AI is "المساعد" (the Assistant),
 * credits are نقاط, an access log is سجل الوصول, an audit log is سجل التدقيق. Plan names follow
 * `../pricing.ts`; the cast keeps its names: لينا، مايا، ليلى.
 */
import {
  ACADEMY_PLANS,
  ACADEMY_PLAN_CURRENCY,
  ACADEMY_PLAN_IDS,
  AI_TOKEN_CREDITS_PER_MONTH,
  SIDEKICK_PACKS,
  SIDEKICK_PACK_IDS,
  currencyExponent,
  type AcademyPlanId,
} from "@academorix/domain";

import { AI_PLANS_ANSWER } from "../../docs/land/ai";

const en = (v: number) => v.toLocaleString("en-US");
const n = (v: number) => v.toLocaleString("en-US");
const credits = (p: AcademyPlanId) => n(AI_TOKEN_CREDITS_PER_MONTH[p] ?? 0);
/** "AED 249.00": the code and every decimal the currency is charged in, from minor units. */
const price = (minor: number) => {
  const exp = currencyExponent(ACADEMY_PLAN_CURRENCY);
  const amount = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: exp,
    maximumFractionDigits: exp,
  }).format(minor / 10 ** exp);
  return `${ACADEMY_PLAN_CURRENCY} ${amount}`;
};
const packPrice = (id: (typeof SIDEKICK_PACK_IDS)[number]) =>
  price(SIDEKICK_PACKS[id].prices[ACADEMY_PLAN_CURRENCY] ?? 0);
/** The English plan price the document prints ("AED 249.00", "from AED 3,299.00"). */
const enPlanPrice = (p: AcademyPlanId) =>
  `${ACADEMY_PLANS[p].priceFrom ? "from " : ""}${price(ACADEMY_PLANS[p].monthlyPriceMinor)}`;

/** "500 credits for AED 49.00, 2,000 for AED 169.00, …" (English, as the document builds it). */
const enPacks = SIDEKICK_PACK_IDS.map((id, i) =>
  i === 0
    ? `${en(SIDEKICK_PACKS[id].credits)} credits for ${packPrice(id)}`
    : `${en(SIDEKICK_PACKS[id].credits)} for ${packPrice(id)}`,
).join(", ");

export const STRINGS: Record<string, string> = {
  "Academorix AI: built for the people who coach kids":
    "Academorix AI: ذكاء اصطناعي لمن يدرّبون الأطفال",
  "Academorix AI reads what your academy already records and turns it into briefs, summaries and suggestions. Every answer is an editable draft, and a person decides what happens next.":
    "يقرأ Academorix AI ما تسجّله أكاديميتك أصلاً ويحوّله إلى موجزات وملخصات واقتراحات. كل إجابة مسودة قابلة للتعديل، ويقرر شخص ما يحدث بعدها.",
  "Academorix AI · On every plan": "Academorix AI · في كل الخطط",
  "What comes out": "ما الذي يخرج منه",
  "The Assistant answering which U12 Girls families have not paid for November: three families, AED 1,125.00 in total, with the records it read listed as sources and a draft reminder that waits for approval":
    "المساعد يجيب عن العائلات في فريق بنات تحت 12 سنة التي لم تدفع رسوم نوفمبر: ثلاث عائلات بإجمالي AED 1,125.00، مع السجلات التي قرأها مدرجة كمصادر ومسودة تذكير تنتظر الموافقة",
  "Used 5 sources: the U12 Girls roster, three invoices and the registers for 30 days":
    "استند إلى 5 مصادر: قائمة بنات تحت 12 سنة، وثلاث فواتير، وسجلات الحضور لمدة 30 يوماً",
  "The engine as a stack of seven layers, from the records it reads at the top to the checked draft at the bottom. Layer 3, removing contact details, is lit.":
    "المحرّك على شكل سبع طبقات متراصّة، من السجلات التي يقرؤها في الأعلى إلى المسودة المفحوصة في الأسفل. الطبقة 3، إزالة بيانات التواصل، مضاءة.",
  "The engine has no data of its own. Every answer starts from what coaches and staff have entered in Academorix, and only from a short, fixed list of facts for each kind of request.":
    "لا يملك المحرّك بيانات خاصة به. تبدأ كل إجابة مما أدخله المدرّبون والموظفون في Academorix، ومن قائمة قصيرة وثابتة من المعلومات لكل نوع طلب فقط.",
  "Only children whose family allowed AI are included":
    "يُضمَّن فقط الأطفال الذين سمحت أسرهم بالذكاء الاصطناعي",
  "The same question means different things to a coach, an owner, a guardian and an athlete. The engine reads as the person asking, so it only uses records they could already open.":
    "السؤال نفسه يعني أشياء مختلفة للمدرّب والمالك وولي الأمر والرياضي. يقرأ المحرّك بصفة من يسأل، فلا يستخدم إلا سجلات كان بإمكانه فتحها أصلاً.",
  "Before anything leaves Academorix, email addresses and long numbers are replaced with placeholders. Children appear by first name. Only a count of what was removed is kept.":
    "قبل أن يغادر أي شيء Academorix، تُستبدل عناوين البريد الإلكتروني والأرقام الطويلة برموز بديلة. ويظهر الأطفال بأسمائهم الأولى فقط. ولا يُحفظ إلا عدد ما أُزيل.",
  "Bank account numbers removed": "أرقام الحسابات البنكية أُزيلت",
  "Before a draft reaches a screen it is checked for health or safeguarding terms that weren't in the request, for grading or ranking a child, and for the right language. A draft that fails is held back.":
    "قبل أن تصل المسودة إلى الشاشة تُفحص بحثاً عن مصطلحات صحية أو متعلقة بحماية الأطفال لم ترد في الطلب، وعن أي تقييم لطفل أو ترتيب له بين غيره، وللتأكد من سلامة اللغة. والمسودة التي لا تجتاز الفحص تُحجب.",
  "Academorix AI stays off until an owner or admin turns it on, and they can set a monthly allowance. Limits per person and per academy keep use predictable.":
    "يبقى Academorix AI متوقفاً حتى يفعّله مالك أو مدير، ويمكنهما تحديد رصيد شهري. وتُبقي الحدود لكل شخص ولكل أكاديمية الاستخدام تحت السيطرة.",
  "Monthly AI credits by plan, and an optional lower cap":
    "نقاط ذكاء اصطناعي شهرية حسب الخطة، وسقف أقل اختياري",
  "Stored in the UAE. Requests are processed outside the UAE by a listed sub-processor, in the United States or the European Union":
    "تُخزَّن في الإمارات. وتُعالَج الطلبات خارجها لدى معالِج فرعي مدرج، في الولايات المتحدة أو الاتحاد الأوروبي",
  "Each output is an editable draft, labelled as AI-generated, that a person checks. Here they are by the people who use them.":
    "كل مخرَج مسودة قابلة للتعديل، موسومة بأنها من إنتاج الذكاء الاصطناعي، ويراجعها شخص. وهذه المخرجات موزّعة حسب من يستخدمها.",
  "One answer: three athletes owe AED 1,125.00, a table of Lina, Maya and Layla with their fees and days late, a reminder draft that has not been sent, and the five sources it used":
    "إجابة واحدة: ثلاث رياضيات عليهن AED 1,125.00، وجدول بأسماء لينا ومايا وليلى مع رسومهن وأيام التأخر، ومسودة تذكير لم تُرسل بعد، والمصادر الخمسة التي استخدمها",
  "The words, the figures, the draft and the five records it used.":
    "الصياغة والأرقام والمسودة والسجلات الخمسة التي استخدمها.",
  "Before the day's sessions: what's on, where, which replies are pending and one thing to plan for this week.":
    "قبل حصص اليوم: ما الجدول وأين، وأي ردود بانتظار الإجابة، وأمر واحد يستحق التخطيط له هذا الأسبوع.",
  "A player at a glance, and session notes drafted from the register for the coach to finish.":
    "لاعب في لمحة، وملاحظات حصة مسودتها من سجل الحضور ليُكملها المدرّب.",
  "Ratings suggested from a coach's observation, checked against the sport's attributes. The coach applies them, or doesn't.":
    "تقييمات مقترحة من ملاحظة المدرّب، ومطابقة لسمات الرياضة. والمدرّب يعتمدها أو لا يعتمدها.",
  "Owners and staff": "المالكون والموظفون",
  "A question about the record on screen, answered from that record with its sources, or a pointer to where to look.":
    "سؤال عن السجل المعروض على الشاشة، يُجاب عنه من هذا السجل مع مصادره، أو إرشاد إلى مكان البحث.",
  "Drafts you confirm": "مسودات تؤكدها أنت",
  "Reminders and messages written for you, waiting for your yes before anything is sent.":
    "تذكيرات ورسائل تُكتب لك، وتنتظر موافقتك قبل إرسال أي شيء.",
  "Progress and drills": "التقدم والتمارين",
  "An encouraging progress note and three simple drills aimed at what they're working on. Never for athletes under 18.":
    "ملاحظة تقدم مشجّعة وثلاثة تمارين بسيطة تستهدف ما يعمل عليه الرياضي. ولا تُقدَّم أبداً للرياضيين دون 18 سنة.",
  "A brief before the session, notes after it": "موجز قبل الحصة، وملاحظات بعدها",
  "The Assistant reads the register, the plan and the replies waiting, and drafts a one-page brief for the coach. After the session it drafts the notes from who was there. The coach edits and keeps them.":
    "يقرأ المساعد سجل الحضور والخطة والردود المنتظرة، ويصوغ موجزاً من صفحة واحدة للمدرّب. وبعد الحصة يصوغ الملاحظات بحسب من حضر. ويعدّلها المدرّب ويحتفظ بها.",
  "A coach brief before the day's sessions": "موجز المدرّب قبل حصص اليوم",
  "A player at a glance, drafted from the register": "لاعب في لمحة، مسودته من سجل الحضور",
  "Assessment suggestions for the coach to approve": "اقتراحات تقييم يعتمدها المدرّب",
  "Drafts stay apart until the coach keeps them": "المسودات تبقى منفصلة حتى يحتفظ بها المدرّب",
  "The follow-ups nobody has time to write": "المتابعات التي لا يجد أحد وقتاً لكتابتها",
  "Ask a question about fees, attendance or enrolments and get the answer with the records behind it. Reminders and messages are drafted for you and wait for your yes before they send.":
    "اسأل عن الرسوم أو الحضور أو التسجيلات واحصل على الإجابة مع السجلات التي تقف خلفها. وتُصاغ التذكيرات والرسائل لك وتنتظر موافقتك قبل أن تُرسل.",
  "Who owes what, and how late": "من عليه ماذا، وكم تأخر",
  "Reminders drafted in English, Arabic or Russian":
    "تذكيرات مصوغة بالعربية أو الإنجليزية أو الروسية",
  "Every answer lists the records it used": "كل إجابة تسرد السجلات التي استخدمتها",
  "Nothing is sent without a person approving it": "لا يُرسل شيء دون موافقة شخص",
  "On every plan, with a monthly allowance": "في كل الخطط، برصيد شهري",
  "Every plan includes AI credits each month. A typical answer uses 2 or 3 credits, and the 15-day trial includes credits too.":
    "تشمل كل خطة نقاط ذكاء اصطناعي كل شهر. تستهلك الإجابة المعتادة 2 أو 3 نقاط، وتشمل التجربة المجانية لمدة 15 يوماً نقاطاً أيضاً.",
  "Unused credits don't roll over": "النقاط غير المستخدمة لا تُرحَّل",
  "An owner can set a lower monthly cap": "يمكن للمالك تحديد سقف شهري أقل",
  "Running out pauses the Assistant, and nothing else": "نفاد النقاط يوقف المساعد فقط، ولا شيء غيره",
  "Video hours a month": "ساعات الفيديو شهرياً",
  "Plan price a month": "سعر الخطة شهرياً",
  "Consent and data use": "الموافقة واستخدام البيانات",
  "A yes for every child it reads": "موافقة لكل طفل يقرأ سجلاته",
  "Academorix AI only works with a child's records when their guardian has said yes, or the athlete has from 18. An athlete under 18 never gets an Assistant of their own.":
    "لا يعمل Academorix AI مع سجلات طفل إلا إذا وافق ولي أمره، أو وافق الرياضي نفسه من سن 18. ولا يحصل الرياضي دون 18 سنة على مساعد خاص به أبداً.",
  "Consent per child": "موافقة لكل طفل",
  "A child's data reaches Academorix AI only with a current yes in the Consent Centre. No decision means no.":
    "لا تصل بيانات الطفل إلى Academorix AI إلا بموافقة سارية في مركز الموافقات. وغياب القرار يعني الرفض.",
  "Not for athletes under 18": "ليس للرياضيين دون 18 سنة",
  "An athlete under 18 gets no Assistant of their own. Coaches and guardians may still use it, with the family's yes.":
    "لا يحصل الرياضي دون 18 سنة على مساعد خاص به. ويمكن للمدرّبين وأولياء الأمور استخدامه مع موافقة الأسرة.",
  "Never a verdict on a child": "لا حكم على الطفل أبداً",
  "It never selects, rates or ranks a child on its own. It suggests, and a person decides.":
    "لا يختار طفلاً ولا يقيّمه ولا يرتّبه من تلقاء نفسه. هو يقترح، والقرار لشخص.",
  "Where each part runs": "أين يعمل كل جزء",
  "Your records, the answers and the drafts are stored here": "سجلاتك والإجابات والمسودات تُخزَّن هنا",
  Stored: "تخزين",
  "Requests processed by Anthropic's Claude API, not used to train models":
    "الطلبات تعالجها واجهة Claude البرمجية من Anthropic، ولا تُستخدم لتدريب النماذج",
  Processed: "معالجة",
  "Amazon Bedrock in Sweden, if Academorix switches to it":
    "Amazon Bedrock في السويد، إذا انتقل إليه Academorix",
  "Processing outside the UAE is the one stated exception to UAE storage. Nothing sent is used to train AI models, and every use is in the audit log with counts, never the text.":
    "المعالجة خارج الإمارات هي الاستثناء الوحيد المعلن من التخزين في الإمارات. ولا يُستخدم أي شيء يُرسل لتدريب نماذج الذكاء الاصطناعي، وكل استخدام مسجّل في سجل التدقيق بالأعداد لا بالنص.",
  "What it never reads": "ما لا يقرؤه أبداً",
  "Medical records and the medical card": "السجلات الطبية والبطاقة الطبية",
  "Safeguarding cases and concerns": "قضايا حماية الأطفال والبلاغات",
  "Incident reports": "تقارير الحوادث",
  "Pickup people and their pictures": "الأشخاص المخوّلون بالاستلام وصورهم",
  "A child whose family hasn't allowed it": "طفل لم تسمح أسرته بذلك",
  "Bank details and card numbers": "البيانات البنكية وأرقام البطاقات",
  "Anything outside the asker's role": "أي شيء خارج دور من يسأل",
  "Only what your academy already records, and only a fixed list of facts for each kind of request: sessions, attendance, assessments and, for billing questions, balances and invoices. Message text, safeguarding and medical records are never read.":
    "فقط ما تسجّله أكاديميتك أصلاً، ومن قائمة ثابتة من المعلومات لكل نوع طلب: الحصص والحضور والتقييمات، وفي أسئلة الفواتير الأرصدة والفواتير. ولا يقرأ نص الرسائل ولا سجلات حماية الأطفال ولا السجلات الطبية أبداً.",
  "Only the person who asked. It uses the same permissions as the rest of Academorix, so a coach's brief covers their own teams.":
    "من سأل فقط. يعمل بالصلاحيات نفسها في بقية Academorix، فموجز المدرّب يغطي فرقه وحدها.",
  "No. Your data is stored in the UAE. Requests are processed outside the UAE by Anthropic's Claude API in the United States, or by Amazon Bedrock in the EU if Academorix switches to it. Contact details and ID numbers are removed first.":
    "لا. بياناتك مخزَّنة في الإمارات. وتُعالَج الطلبات خارج الإمارات عبر واجهة Claude البرمجية من Anthropic في الولايات المتحدة، أو عبر Amazon Bedrock في الاتحاد الأوروبي إذا انتقل إليه Academorix. وتُزال بيانات التواصل وأرقام الهوية أولاً.",
  "English, Arabic and Russian. Each person gets drafts in the language they use Academorix in.":
    "العربية والإنجليزية والروسية. يحصل كل شخص على المسودات باللغة التي يستخدم بها Academorix.",
  "We show you the Assistant on a practice academy set up with your sports, then answer your questions.":
    "نعرض لك المساعد على أكاديمية تجريبية مجهّزة برياضاتك، ثم نجيب عن أسئلتك.",
  "Safety and privacy": "الأمان والخصوصية",
  Credits: "النقاط",
  "Message text": "نص الرسائل",
  // Computed from the price book, like the document.
  [AI_PLANS_ANSWER]: `كل الخطط. في خطة البداية ${credits("starter")} نقطة شهرياً، وفي الاحترافية ${credits("pro")}، وفي الأعمال ${credits("business")}، وفي المؤسسات ${credits("enterprise")}. والنقاط غير المستخدمة لا تُرحَّل، ويمكن شراء باقات إضافية.`,
  [`Extra packs: ${enPacks}`]: `باقات إضافية: ${SIDEKICK_PACK_IDS.map((id, i) => (i === 0 ? `${en(SIDEKICK_PACKS[id].credits)} نقطة مقابل ${packPrice(id)}` : `${en(SIDEKICK_PACKS[id].credits)} مقابل ${packPrice(id)}`)).join("، ")}`,
  ...Object.fromEntries(
    ACADEMY_PLAN_IDS.map((p) => [
      enPlanPrice(p),
      `${ACADEMY_PLANS[p].priceFrom ? "من " : ""}${price(ACADEMY_PLANS[p].monthlyPriceMinor)}`,
    ]),
  ),
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {
  "Eight phases, from data in to data out": "الخارجة",
  "What comes out the other end": "الطرف الآخر",
  "A yes for every child it reads": "موافقة",
};
