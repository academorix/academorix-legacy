/**
 * Templates (`template`): the template itself as rich text. A downloadable file can be added in
 * the Studio later (the `file` field); until then the page says the file is on its way.
 */
import type { TemplateDoc } from "../schema";
import { entry } from "./rich";

const FORMAT = { en: "Word or Google Docs", ar: "Word أو Google Docs" };

function template(
  slug: string,
  category: { en: string; ar: string },
  en: { title: string; summary: string; seoTitle?: string; body: string },
  ar: { title: string; summary: string; seoTitle?: string; body: string },
) {
  return entry<TemplateDoc>(
    "template",
    slug,
    { updated: "2026-09-29" },
    {
      en: { ...en, extra: { category: category.en, format: FORMAT.en } },
      ar: { ...ar, extra: { category: category.ar, format: FORMAT.ar } },
    },
  );
}

export const TEMPLATES = [
  template(
    "term-plan",
    { en: "Planning", ar: "التخطيط" },
    {
      title: "Term plan",
      seoTitle: "Term plan template for sports academies",
      summary:
        "One page per term: key dates, groups, venues, coaches and the checks to finish before the first session.",
      body: `
Copy this plan at the start of every term. Fill it in from the top; each section depends on the one above it.
## 1. Term dates
- First session: [date]
- Last session: [date]
- Breaks and public holidays: [dates]
- Venue closures: [dates and venues]
## 2. Groups
For each group, one line: sport, age band, level, maximum size, lead coach, second coach (if needed).
- [Football, U9, beginners, 16, Coach A, Coach B]
## 3. Weekly timetable
For each day: time, group, venue, pitch or lane, coach.
- [Tuesday, 17:00–18:00, U9 beginners, North field, pitch 2, Coach A]
## 4. Fees
- Term fee per group: [amount]
- Sibling discount: [amount or %]
- Payment dates: [dates]
## 5. Registration
- Returning families open: [date]
- New families open: [date]
- Registration closes or waiting list starts: [date]
## 6. Checks before the first session
- Every coach's background check and first-aid certificate valid until: [date]
- Collection lists complete for every child
- Consent and medical details collected for every child
- Welcome message sent to every family
## 7. End-of-term notes
What filled, what didn't, which groups were too large, which venues caused problems, and what to change next term.
`,
    },
    {
      title: "خطة الفصل",
      seoTitle: "قالب خطة الفصل للأكاديميات الرياضية",
      summary:
        "صفحة واحدة لكل فصل: التواريخ الرئيسية والمجموعات والملاعب والمدرّبون، والفحوص التي تُنجز قبل أول حصة.",
      body: `
انسخ هذه الخطة في بداية كل فصل. املأها من الأعلى؛ فكل قسم يعتمد على ما قبله.
## 1. تواريخ الفصل
- أول حصة: [التاريخ]
- آخر حصة: [التاريخ]
- العطل والإجازات الرسمية: [التواريخ]
- إغلاق الملاعب: [التواريخ والملاعب]
## 2. المجموعات
سطر واحد لكل مجموعة: الرياضة، والفئة العمرية، والمستوى، والحد الأقصى، والمدرّب الرئيسي، والمدرّب الثاني (عند الحاجة).
- [كرة القدم، تحت 9 سنوات، مبتدئون، 16، المدرّب أ، المدرّب ب]
## 3. الجدول الأسبوعي
لكل يوم: الوقت، والمجموعة، والملعب، والجزء أو الحارة، والمدرّب.
- [الثلاثاء، 17:00–18:00، مبتدئو تحت 9 سنوات، الملعب الشمالي، الجزء 2، المدرّب أ]
## 4. الرسوم
- رسوم الفصل لكل مجموعة: [المبلغ]
- خصم الإخوة: [المبلغ أو النسبة]
- مواعيد الدفع: [التواريخ]
## 5. التسجيل
- فتح التسجيل للعائلات العائدة: [التاريخ]
- فتح التسجيل للعائلات الجديدة: [التاريخ]
- إغلاق التسجيل أو بدء قائمة الانتظار: [التاريخ]
## 6. فحوص قبل أول حصة
- الفحص الأمني وشهادة الإسعافات الأولية لكل مدرّب ساريان حتى: [التاريخ]
- قوائم الاستلام مكتملة لكل طفل
- الموافقات والبيانات الطبية مجموعة لكل طفل
- رسالة الترحيب أُرسلت لكل عائلة
## 7. ملاحظات نهاية الفصل
ما امتلأ وما لم يمتلئ، وأي المجموعات كانت كبيرة جداً، وأي الملاعب سبّبت مشكلات، وما الذي سيتغير في الفصل القادم.
`,
    },
  ),
  template(
    "registration-form",
    { en: "Registration", ar: "التسجيل" },
    {
      title: "Registration form",
      seoTitle: "Registration form template for sports academies",
      summary:
        "The details to collect when a family registers: athlete, guardians, collection, medical information and consent.",
      body: `
Collect all of this at registration, not on the first day. Ask only for what you need, and say why you need it.
## Athlete
- Full name
- Date of birth
- Group or programme
- School and year (optional)
## Parents or guardians
For each guardian: full name, relationship, mobile number, email, and whether they may make decisions for the athlete.
## Collection
- Who may collect the athlete (names and relationship)
- May the athlete leave on their own? Yes / No (and from what age)
## Medical information
- Conditions the coach should know about (for example asthma, allergies, diabetes)
- Medication the athlete carries
- Emergency contact, if different from the guardians
Medical details are shared only with the coaches who need them.
## Consent
Each one is a separate choice. Families can change their mind at any time.
- Photos and video for internal use: Yes / No
- Photos and video on the academy's public channels: Yes / No
- Emergency medical treatment if a guardian can't be reached: Yes / No
- Travel to away fixtures and events: Yes / No
## Declaration
I confirm the details above are correct and I will tell the academy when they change.
Guardian name, signature and date.
`,
    },
    {
      title: "نموذج التسجيل",
      seoTitle: "قالب نموذج التسجيل للأكاديميات الرياضية",
      summary:
        "البيانات التي تُجمع عند تسجيل العائلة: الرياضي، وأولياء الأمور، والاستلام، والمعلومات الطبية، والموافقات.",
      body: `
اجمع كل هذا عند التسجيل، لا في اليوم الأول. اطلب ما تحتاجه فقط، ووضّح سبب حاجتك إليه.
## الرياضي
- الاسم الكامل
- تاريخ الميلاد
- المجموعة أو البرنامج
- المدرسة والصف (اختياري)
## أولياء الأمور
لكل وليّ أمر: الاسم الكامل، وصلة القرابة، ورقم الجوال، والبريد الإلكتروني، وما إذا كان يحق له اتخاذ القرارات بشأن الرياضي.
## الاستلام
- من يحق له استلام الرياضي (الأسماء وصلة القرابة)
- هل يُسمح للرياضي بالمغادرة وحده؟ نعم / لا (ومن أي عمر)
## المعلومات الطبية
- حالات يجب أن يعرفها المدرّب (مثل الربو والحساسية والسكري)
- الأدوية التي يحملها الرياضي
- جهة اتصال للطوارئ، إن كانت غير أولياء الأمور
لا تُشارك البيانات الطبية إلا مع المدرّبين الذين يحتاجونها.
## الموافقات
كل واحدة منها خيار مستقل، ويمكن للعائلات تغيير رأيها في أي وقت.
- الصور والفيديو للاستخدام الداخلي: نعم / لا
- الصور والفيديو على القنوات العامة للأكاديمية: نعم / لا
- العلاج الطبي الطارئ إن تعذّر الوصول إلى وليّ الأمر: نعم / لا
- السفر إلى المباريات والفعاليات الخارجية: نعم / لا
## الإقرار
أؤكد صحة البيانات أعلاه، وسأُبلغ الأكاديمية عند تغيّرها.
اسم وليّ الأمر وتوقيعه والتاريخ.
`,
    },
  ),
  template(
    "safeguarding-policy",
    { en: "Safeguarding", ar: "الحماية" },
    {
      title: "Safeguarding policy",
      seoTitle: "Safeguarding policy template for sports academies",
      summary:
        "A short, readable safeguarding policy to adapt: who is responsible, how concerns are raised and recorded, and the rules every adult follows.",
      body: `
Adapt this policy to your academy and your country's law, and have it reviewed by someone qualified before you publish it. Review it every year.
## Our commitment
[Academy name] puts the safety and wellbeing of every child first. Everyone who works with us, paid or volunteer, shares that responsibility.
## Who is responsible
- Safeguarding lead: [name, phone, email]
- Deputy: [name, phone, email]
Anyone with a concern about a child can contact either of them at any time.
## Who this policy covers
Every coach, volunteer, member of staff and contractor who works with children at [academy name], at every venue and on every trip.
## Safer recruitment
Everyone who works with children has a background check valid in [country] and safeguarding training before they start, and both are renewed before they expire.
## Rules every adult follows
- Never be alone with a child out of sight of others.
- Contact families through the academy's channels only; never message a child privately.
- Never take photos of children on a personal phone.
- Keep physical contact to what a coaching technique needs, and explain it first.
- Hand a child over only to someone on their collection list.
## Raising a concern
1. Listen, stay calm and don't promise to keep a secret.
2. Write down what was said or seen, in plain words, with the date and time.
3. Tell the safeguarding lead the same day. If a child is in immediate danger, call [emergency number] first.
## What happens next
The safeguarding lead records the concern, decides on next steps and contacts the relevant authorities where required. Information is shared only with people who need it.
## Review
Last reviewed: [date]. Next review: [date].
`,
    },
    {
      title: "سياسة الحماية",
      seoTitle: "قالب سياسة الحماية للأكاديميات الرياضية",
      summary:
        "سياسة حماية قصيرة وسهلة القراءة لتعدّلها: من المسؤول، وكيف يُبلَّغ عن القلق ويُسجَّل، والقواعد التي يتبعها كل بالغ.",
      body: `
عدّل هذه السياسة بما يناسب أكاديميتك وقانون بلدك، واطلب مراجعتها من شخص مؤهّل قبل نشرها. وراجعها كل عام.
## التزامنا
تضع [اسم الأكاديمية] سلامة كل طفل ورفاهه أولاً. وكل من يعمل معنا، بأجر أو متطوعاً، يشاركنا هذه المسؤولية.
## المسؤولون
- مسؤول الحماية: [الاسم، الهاتف، البريد الإلكتروني]
- النائب: [الاسم، الهاتف، البريد الإلكتروني]
يمكن لأي شخص لديه قلق بشأن طفل التواصل مع أيٍّ منهما في أي وقت.
## نطاق هذه السياسة
كل مدرّب ومتطوّع وموظف ومتعاقد يعمل مع الأطفال في [اسم الأكاديمية]، في كل ملعب وفي كل رحلة.
## التوظيف الآمن
يحمل كل من يعمل مع الأطفال فحصاً أمنياً سارياً في [البلد] وتدريباً على الحماية قبل أن يبدأ، ويُجدَّد كلاهما قبل انتهاء صلاحيته.
## قواعد يتبعها كل بالغ
- لا تنفرد بطفل بعيداً عن أنظار الآخرين أبداً.
- تواصل مع العائلات عبر قنوات الأكاديمية فقط، ولا تراسل طفلاً على انفراد أبداً.
- لا تلتقط صوراً للأطفال بهاتفك الشخصي أبداً.
- اقصر التلامس الجسدي على ما تتطلبه تقنية التدريب، واشرحه مسبقاً.
- لا تسلّم الطفل إلا لشخص مدرج في قائمة الاستلام الخاصة به.
## الإبلاغ عن قلق
1. استمع، والزم الهدوء، ولا تعِد بالكتمان.
2. دوّن ما قيل أو ما رأيته بكلمات بسيطة، مع التاريخ والوقت.
3. أبلغ مسؤول الحماية في اليوم نفسه. وإن كان الطفل في خطر مباشر، فاتصل بـ[رقم الطوارئ] أولاً.
## ما يحدث بعد ذلك
يسجّل مسؤول الحماية القلق، ويقرر الخطوات التالية، ويتواصل مع الجهات المختصة عند الحاجة. ولا تُشارك المعلومات إلا مع من يحتاجها.
## المراجعة
آخر مراجعة: [التاريخ]. المراجعة القادمة: [التاريخ].
`,
    },
  ),
  template(
    "fee-schedule",
    { en: "Finance", ar: "المالية" },
    {
      title: "Fee schedule",
      seoTitle: "Fee schedule template for sports academies",
      summary:
        "A clear fee schedule families can read in a minute: term fees, discounts, payment dates, refunds and what happens when a payment is late.",
      body: `
Publish one fee schedule per term, before registration opens. Families should be able to work out what they'll pay without asking.
## Term fees
For each programme: sessions per week, term fee, and what's included.
- [Football U6–U9, 1 session a week, amount per term, kit included]
- [Football U10–U14, 2 sessions a week, amount per term, kit extra]
## Registration and kit
- Registration fee (new athletes only): [amount]
- Kit: [what's included and the price]
## Discounts
- Siblings: [amount or %] off each additional child
- Paying the full term upfront: [amount or %]
- Financial support: [how to ask, in confidence]
## Payment dates
- Full term: due by [date]
- Monthly: due on the [day] of each month
- Accepted methods: [card, bank transfer, …]
## Missed sessions and refunds
- Sessions cancelled by the academy are made up or credited.
- Sessions missed by the athlete are not refunded, except for [medical reasons or other cases].
- Leaving mid-term: [notice period and what is refunded].
## Late payments
1. A reminder is sent [number] days before the due date.
2. A second reminder is sent [number] days after.
3. If a payment is [number] days late, we'll call to agree a plan before anything else happens.
## Questions
Contact [name, email] about fees. We'll always talk before we stop a child from training.
`,
    },
    {
      title: "جدول الرسوم",
      seoTitle: "قالب جدول الرسوم للأكاديميات الرياضية",
      summary:
        "جدول رسوم واضح تقرؤه العائلات في دقيقة: رسوم الفصل، والخصومات، ومواعيد الدفع، والاسترداد، وما يحدث عند التأخر في الدفع.",
      body: `
انشر جدول رسوم واحداً لكل فصل قبل فتح التسجيل. يجب أن تتمكن العائلات من معرفة ما ستدفعه دون أن تسأل.
## رسوم الفصل
لكل برنامج: عدد الحصص في الأسبوع، ورسوم الفصل، وما تشمله.
- [كرة القدم من 6 إلى 9 سنوات، حصة واحدة أسبوعياً، المبلغ لكل فصل، يشمل الزي]
- [كرة القدم من 10 إلى 14 سنة، حصتان أسبوعياً، المبلغ لكل فصل، الزي منفصل]
## التسجيل والزي
- رسوم التسجيل (للرياضيين الجدد فقط): [المبلغ]
- الزي: [ما يشمله والسعر]
## الخصومات
- الإخوة: خصم [المبلغ أو النسبة] على كل طفل إضافي
- دفع الفصل كاملاً مقدماً: [المبلغ أو النسبة]
- الدعم المالي: [كيفية الطلب، بسرية تامة]
## مواعيد الدفع
- الفصل كاملاً: يُستحق بحلول [التاريخ]
- شهرياً: يُستحق في اليوم [اليوم] من كل شهر
- طرق الدفع المقبولة: [البطاقة، التحويل البنكي، …]
## الحصص الفائتة والاسترداد
- الحصص التي تلغيها الأكاديمية تُعوَّض أو تُضاف رصيداً.
- الحصص التي يفوّتها الرياضي لا تُسترد، إلا في [الأسباب الطبية أو حالات أخرى].
- المغادرة في منتصف الفصل: [مدة الإشعار وما يُسترد].
## التأخر في الدفع
1. يُرسل تذكير قبل موعد الاستحقاق بـ[عدد] أيام.
2. يُرسل تذكير ثانٍ بعده بـ[عدد] أيام.
3. إذا تأخر الدفع [عدد] يوماً، نتصل بكم للاتفاق على خطة قبل أي إجراء آخر.
## الاستفسارات
للاستفسار عن الرسوم تواصلوا مع [الاسم، البريد الإلكتروني]. وسنتحدث معكم دائماً قبل إيقاف أي طفل عن التدريب.
`,
    },
  ),
];
