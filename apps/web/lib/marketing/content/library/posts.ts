/**
 * Blog posts and guides (`post`, `kind: "blog" | "guide"`). Starter articles on running an
 * academy: term planning, safeguarding basics and parent communication.
 */
import type { PostDoc } from "../schema";
import { entry } from "./rich";

const TEAM = { en: "The Academorix team", ar: "فريق Academorix" };

const blog = (slug: string, publishedAt: string, readingMinutes: number) => ({
  slug,
  shared: { kind: "blog" as const, publishedAt, readingMinutes },
});
const guide = (slug: string, publishedAt: string, readingMinutes: number) => ({
  slug,
  shared: { kind: "guide" as const, publishedAt, readingMinutes },
});

function post(
  meta: { slug: string; shared: Pick<PostDoc, "kind" | "publishedAt" | "readingMinutes"> },
  en: { title: string; summary: string; seoTitle?: string; body: string },
  ar: { title: string; summary: string; seoTitle?: string; body: string },
) {
  return entry<PostDoc>("post", meta.slug, meta.shared, {
    en: { ...en, extra: { author: TEAM.en } },
    ar: { ...ar, extra: { author: TEAM.ar } },
  });
}

export const POSTS = [
  post(
    blog("how-busy-academies-plan-a-term", "2026-09-29", 5),
    {
      title: "How busy academies plan a term",
      summary:
        "Six weeks out, one calendar and a plan families can read: how well-run academies get a term ready without the last-minute scramble.",
      body: `
Every academy owner knows the week before term: coaches asking which pitch they're on, parents asking what time training starts, and a spreadsheet that three people have edited. The academies that start calmly don't work harder in that week. They start earlier and keep everything in one place.
## Start six weeks out
Six weeks gives you time to book venues, confirm coaches and open registration before families make other plans. Put the first session date, the last session date and every break on one calendar before anything else.
## Plan by group, not by coach
Build the timetable from your groups: age, level and sport. Give each group a fixed slot, a venue and a lead coach, then check that no coach or pitch is in two places at once.
- Keep ratios in mind from the start. Adding a coach later is harder than splitting a group early.
- Leave one slot per week unassigned for make-up sessions and assessments.
- Put holidays and exam weeks in the calendar before you publish it.
## Publish once, then change carefully
Send families one clear timetable with dates, times, venues and what to bring. When something changes, tell only the families it affects, and say what changed.
## Close the term properly
Take an hour at the end of term to note what worked: which slots filled, which groups were too big, which venues caused problems. That hour is where next term's plan starts.
Our [term plan template](/resources/templates/term-plan) follows this structure, and the [term planning playbook](/resources/guides/term-planning-playbook) walks through it step by step.
`,
    },
    {
      title: "كيف تخطط الأكاديميات المزدحمة لفصل كامل",
      summary:
        "قبل ستة أسابيع، تقويم واحد، وخطة تفهمها العائلات: كيف تجهّز الأكاديميات المنظّمة فصلها دون ارتباك اللحظة الأخيرة.",
      body: `
يعرف كل مالك أكاديمية الأسبوع الذي يسبق الفصل: مدرّبون يسألون عن ملاعبهم، وأولياء أمور يسألون عن موعد التدريب، وجدول بيانات عدّله ثلاثة أشخاص. الأكاديميات التي تبدأ بهدوء لا تعمل أكثر في ذلك الأسبوع، بل تبدأ مبكراً وتضع كل شيء في مكان واحد.
## ابدأ قبل ستة أسابيع
تمنحك ستة أسابيع وقتاً لحجز الملاعب وتأكيد المدرّبين وفتح التسجيل قبل أن ترتبط العائلات بخطط أخرى. ضع تاريخ أول حصة وآخر حصة وكل العطل في تقويم واحد قبل أي شيء آخر.
## خطط حسب المجموعة، لا حسب المدرّب
ابنِ الجدول من مجموعاتك: العمر والمستوى والرياضة. امنح كل مجموعة موعداً ثابتاً وملعباً ومدرّباً رئيسياً، ثم تأكد أن أي مدرّب أو ملعب ليس في مكانين في الوقت نفسه.
- ضع نسب المدرّبين إلى اللاعبين في حسابك من البداية. إضافة مدرّب لاحقاً أصعب من تقسيم مجموعة مبكراً.
- اترك موعداً واحداً في الأسبوع دون تخصيص لحصص التعويض والتقييمات.
- أضف العطل وأسابيع الامتحانات إلى التقويم قبل نشره.
## انشر مرة واحدة، ثم غيّر بحذر
أرسل للعائلات جدولاً واحداً واضحاً فيه التواريخ والأوقات والملاعب وما يجب إحضاره. وعند أي تغيير، أبلغ العائلات المعنية فقط، وقل ما الذي تغيّر.
## أغلق الفصل كما ينبغي
خصّص ساعة في نهاية الفصل لتدوين ما نجح: أي المواعيد امتلأت، وأي المجموعات كانت كبيرة جداً، وأي الملاعب سبّبت مشكلات. من تلك الساعة تبدأ خطة الفصل القادم.
يتبع [قالب خطة الفصل](/resources/templates/term-plan) هذا الترتيب، ويشرحه [دليل تخطيط الفصل](/resources/guides/term-planning-playbook) خطوة بخطوة.
`,
    },
  ),
  post(
    blog("safeguarding-basics-for-new-academies", "2026-09-29", 6),
    {
      title: "Safeguarding basics every new academy needs",
      summary:
        "Five things to have in place before the first child walks through the gate, and why each one matters more than any piece of kit.",
      body: `
Parents hand you their children. Before anything else, a new academy owes them a few basics that are simple to set up and hard to fix after something goes wrong.
## 1. A named safeguarding lead
One person who everyone, staff and families, knows to go to with a concern. Write their name and contact details on your website, your registration form and your welcome email.
## 2. Checked and trained staff
Every coach and volunteer who works with children should have a background check that is valid in your country and basic safeguarding training before their first session. Record the expiry dates, and don't let them lapse.
## 3. A written policy people have read
A short policy beats a long one nobody opens. Cover how to raise a concern, how you record it, who you tell, and what staff must never do, like being alone with a child out of sight or messaging a child privately.
## 4. Safe pickup
Know who is allowed to collect each child, and check it at the gate every time. A collection code, a photo or a named list works; "they looked like his dad" does not.
## 5. Consent you can prove
Keep a record of what each family agreed to: photos, medical information, travel to away fixtures. When a parent changes their mind, the record should change the same day.
> Safeguarding is not a document. It is what your staff do at the gate on a rainy Tuesday.
Start from our [safeguarding policy template](/resources/templates/safeguarding-policy), and see how [safe pickup and consent work in Academorix](/safety).
`,
    },
    {
      title: "أساسيات الحماية التي تحتاجها كل أكاديمية جديدة",
      summary:
        "خمسة أمور يجب أن تكون جاهزة قبل أن يدخل أول طفل من البوابة، ولماذا كلٌّ منها أهم من أي معدّات.",
      body: `
يسلّمك أولياء الأمور أطفالهم. وقبل أي شيء آخر، تدين لهم الأكاديمية الجديدة ببعض الأساسيات السهلة الإعداد والصعبة الإصلاح بعد وقوع مشكلة.
## 1. مسؤول حماية معروف بالاسم
شخص واحد يعرف الجميع، من الطاقم والعائلات، أنه المرجع عند أي قلق. اكتب اسمه وبيانات التواصل معه على موقعك ونموذج التسجيل ورسالة الترحيب.
## 2. طاقم مدقّق ومدرَّب
يجب أن يحمل كل مدرّب ومتطوّع يعمل مع الأطفال فحصاً أمنياً سارياً في بلدك، وأن يتلقى تدريباً أساسياً على الحماية قبل أول حصة. سجّل تواريخ انتهاء الصلاحية، ولا تدعها تنقضي.
## 3. سياسة مكتوبة قرأها الجميع
السياسة القصيرة أفضل من طويلة لا يفتحها أحد. غطِّ فيها كيفية الإبلاغ عن قلق، وكيف تسجّله، ومن تُبلغ، وما لا يجوز للطاقم فعله أبداً، مثل الانفراد بطفل بعيداً عن الأنظار أو مراسلته على انفراد.
## 4. الاستلام الآمن
اعرف من يُسمح له باستلام كل طفل، وتحقّق من ذلك عند البوابة في كل مرة. رمز الاستلام أو الصورة أو القائمة بالأسماء تنفع؛ أما "بدا وكأنه والده" فلا.
## 5. موافقات يمكنك إثباتها
احتفظ بسجل لما وافقت عليه كل عائلة: الصور، والمعلومات الطبية، والسفر إلى المباريات الخارجية. وعندما يغيّر وليّ الأمر رأيه، يجب أن يتغيّر السجل في اليوم نفسه.
> الحماية ليست وثيقة، بل ما يفعله طاقمك عند البوابة في يوم ثلاثاء ممطر.
ابدأ من [قالب سياسة الحماية](/resources/templates/safeguarding-policy)، واطّلع على [كيف يعمل الاستلام الآمن والموافقات في Academorix](/safety).
`,
    },
  ),
  post(
    blog("parent-communication-without-the-message-storm", "2026-09-29", 5),
    {
      title: "Parent communication without the message storm",
      summary:
        "Fewer messages, sent to the right families, at predictable times: how academies keep parents informed without burying their coaches.",
      body: `
Saturday, 7:40 in the morning. It's raining, and forty parents want to know whether training is on. Your head coach is answering them one by one from the car park. Most academies have lived this morning, and it is almost always a communication problem, not a weather problem.
## Decide who says what
Families should know where each kind of message comes from. Timetable and venue changes come from the academy. Session notes and progress come from the coach. Invoices come from the office. When everyone knows the source, fewer people ask everyone.
## Send to the group it affects
A message about the under-9s' venue change should reach under-9 families and nobody else. Every irrelevant message teaches parents to ignore the next one.
## Make timing predictable
- Weekly summary on the same day, at the same time.
- Changes as soon as they're decided, with the reason in one line.
- Cancellations at least two hours before the session, with a clear rule for weather.
## Give parents one place to look
When the timetable, the latest changes and their invoices are in one app, parents stop asking because they can check. That is the goal: not more messages, fewer questions.
The [parent communication playbook](/resources/guides/parent-communication-playbook) has message templates for the moments that matter.
`,
    },
    {
      title: "التواصل مع أولياء الأمور دون سيل الرسائل",
      summary:
        "رسائل أقل، تصل إلى العائلات المعنية، في أوقات متوقعة: كيف تُبقي الأكاديميات أولياء الأمور على اطلاع دون إغراق مدرّبيها.",
      body: `
السبت، السابعة وأربعون دقيقة صباحاً. المطر يهطل، وأربعون وليّ أمر يريدون معرفة ما إذا كان التدريب قائماً. ومدرّبك الرئيسي يجيبهم واحداً تلو الآخر من موقف السيارات. عاشت معظم الأكاديميات هذا الصباح، وهو في الغالب مشكلة تواصل لا مشكلة طقس.
## حدّد من يقول ماذا
يجب أن تعرف العائلات مصدر كل نوع من الرسائل. تغييرات الجدول والملاعب تأتي من الأكاديمية، وملاحظات الحصص والتقدّم تأتي من المدرّب، والفواتير تأتي من المكتب. وحين يعرف الجميع المصدر، يقلّ من يسأل الجميع.
## أرسل إلى المجموعة المعنية
رسالة تغيير ملعب فئة تحت 9 سنوات يجب أن تصل إلى عائلات هذه الفئة فقط. فكل رسالة لا تعنيهم تعلّمهم تجاهل الرسالة التالية.
## اجعل التوقيت متوقعاً
- ملخّص أسبوعي في اليوم نفسه وفي الساعة نفسها.
- التغييرات فور إقرارها، مع السبب في سطر واحد.
- الإلغاء قبل الحصة بساعتين على الأقل، مع قاعدة واضحة بشأن الطقس.
## امنح أولياء الأمور مكاناً واحداً للاطلاع
حين يكون الجدول وآخر التغييرات والفواتير في تطبيق واحد، يتوقف أولياء الأمور عن السؤال لأنهم يستطيعون التحقق بأنفسهم. هذا هو الهدف: ليس رسائل أكثر، بل أسئلة أقل.
في [دليل التواصل مع أولياء الأمور](/resources/guides/parent-communication-playbook) قوالب رسائل للّحظات المهمة.
`,
    },
  ),
  post(
    guide("term-planning-playbook", "2026-09-29", 8),
    {
      title: "Term planning playbook: from calendar to first session",
      seoTitle: "Term planning playbook for sports academies",
      summary:
        "A step-by-step plan for the six weeks before term: dates, groups, venues, coaches, registration and the message that opens it all.",
      body: `
This playbook turns a term into a checklist you can work through week by week. It assumes a term of 10 to 14 weeks and a few hundred athletes, but the order works at any size.
## Week 6: fix the dates
1. Set the first and last session dates.
2. Add public holidays, school breaks and exam weeks.
3. Mark any venue closures you already know about.
## Week 5: shape the groups
1. List every group you'll run: sport, age band and level.
2. Set a maximum size for each from your coach-to-athlete ratio.
3. Decide which groups need a second coach.
## Week 4: venues and coaches
1. Give each group a fixed slot and venue.
2. Assign a lead coach, then check for clashes: no coach or pitch in two places at once.
3. Confirm every coach's background check and first-aid certificate are valid for the whole term.
## Week 3: prices and registration
1. Set term fees, sibling discounts and any kit costs. Our [fee schedule template](/resources/templates/fee-schedule) is a starting point.
2. Open registration for returning families first, then new ones.
3. Collect consent and medical details at registration, not on the first day. The [registration form template](/resources/templates/registration-form) covers the essentials.
## Week 2: confirm and publish
1. Close registration or open a waiting list for full groups.
2. Send each family their child's timetable: day, time, venue, coach and what to bring.
## Week 1: the gate
1. Brief coaches on the collection list and the safe pickup process.
2. Print or load registers for the first week.
3. Tell families who to contact on the day, and how.
Download the [term plan template](/resources/templates/term-plan) to work through this playbook.
`,
    },
    {
      title: "دليل تخطيط الفصل: من التقويم إلى أول حصة",
      seoTitle: "دليل تخطيط الفصل للأكاديميات الرياضية",
      summary:
        "خطة خطوة بخطوة للأسابيع الستة التي تسبق الفصل: التواريخ والمجموعات والملاعب والمدرّبون والتسجيل، والرسالة التي تفتتح كل ذلك.",
      body: `
يحوّل هذا الدليل الفصل إلى قائمة مهام تنجزها أسبوعاً بعد أسبوع. يفترض فصلاً من 10 إلى 14 أسبوعاً وبضع مئات من الرياضيين، لكن الترتيب يصلح لأي حجم.
## الأسبوع 6: ثبّت التواريخ
1. حدّد تاريخ أول حصة وآخر حصة.
2. أضف العطل الرسمية وعطل المدارس وأسابيع الامتحانات.
3. علّم أي إغلاق معروف للملاعب.
## الأسبوع 5: شكّل المجموعات
1. اكتب كل مجموعة ستديرها: الرياضة والفئة العمرية والمستوى.
2. حدّد الحد الأقصى لكل مجموعة وفق نسبة المدرّبين إلى الرياضيين.
3. قرّر أي المجموعات تحتاج مدرّباً ثانياً.
## الأسبوع 4: الملاعب والمدرّبون
1. امنح كل مجموعة موعداً وملعباً ثابتين.
2. عيّن مدرّباً رئيسياً، ثم تحقّق من التعارضات: لا مدرّب ولا ملعب في مكانين في الوقت نفسه.
3. تأكد أن الفحص الأمني وشهادة الإسعافات الأولية لكل مدرّب ساريان طوال الفصل.
## الأسبوع 3: الأسعار والتسجيل
1. حدّد رسوم الفصل وخصومات الإخوة وأي تكاليف للزي. [قالب جدول الرسوم](/resources/templates/fee-schedule) نقطة بداية جيدة.
2. افتح التسجيل للعائلات العائدة أولاً، ثم للعائلات الجديدة.
3. اجمع الموافقات والبيانات الطبية عند التسجيل، لا في اليوم الأول. يغطي [قالب نموذج التسجيل](/resources/templates/registration-form) الأساسيات.
## الأسبوع 2: أكّد وانشر
1. أغلق التسجيل أو افتح قائمة انتظار للمجموعات الممتلئة.
2. أرسل لكل عائلة جدول طفلها: اليوم والوقت والملعب والمدرّب وما يجب إحضاره.
## الأسبوع 1: البوابة
1. عرّف المدرّبين بقائمة الاستلام وإجراءات الاستلام الآمن.
2. اطبع كشوف الحضور للأسبوع الأول أو حمّلها.
3. أخبر العائلات بمن تتواصل معه يوم الحصة، وكيف.
نزّل [قالب خطة الفصل](/resources/templates/term-plan) لتعمل على هذا الدليل.
`,
    },
  ),
  post(
    guide("safeguarding-checklist-for-a-new-academy", "2026-09-29", 7),
    {
      title: "Safeguarding checklist for a new academy",
      summary:
        "A practical checklist to work through before you open: people, policy, the gate, records and what to do when someone raises a concern.",
      body: `
Use this checklist before your first session and again at the start of every term. It doesn't replace local law or your federation's rules; check both, and follow whichever is stricter.
## People
- A named safeguarding lead and a deputy, with contact details published.
- A background check for every coach and volunteer, valid in your country, with its expiry date recorded.
- Safeguarding training for every coach before their first session.
- First-aid cover at every session.
## Policy
- A written safeguarding policy, reviewed every year. Start from our [safeguarding policy template](/resources/templates/safeguarding-policy).
- A code of conduct for staff, signed by each of them.
- Clear rules on messaging: staff contact families through the academy's channels, never a child privately.
## The gate
- A collection list for every child: who may collect them, and how you check.
- A process for a late or unknown collector: the child stays with two staff members until it's resolved.
- Ratios set for every age group, and no session runs below them.
## Records
- Consent for photos, medical information and travel, recorded per child.
- Medical notes visible to the coaches who need them, and nobody else.
- A record of who viewed sensitive information, and when.
## When a concern is raised
1. Listen, and don't promise to keep it secret.
2. Write down what was said, in the person's own words, with the date and time.
3. Tell the safeguarding lead the same day.
4. The lead decides on next steps, including contacting the authorities where required.
See how [Academorix handles safe pickup, consent and access logs](/safety).
`,
    },
    {
      title: "قائمة تحقق الحماية لأكاديمية جديدة",
      summary:
        "قائمة عملية تنجزها قبل الافتتاح: الأشخاص والسياسة والبوابة والسجلات، وما تفعله حين يُبلغ أحدهم عن قلق.",
      body: `
استخدم هذه القائمة قبل أول حصة، ثم مرة أخرى في بداية كل فصل. لا تغني عن القوانين المحلية ولا عن قواعد اتحادك الرياضي؛ راجع الاثنين، واتبع الأشدّ منهما.
## الأشخاص
- مسؤول حماية معروف بالاسم ونائب له، مع نشر بيانات التواصل.
- فحص أمني لكل مدرّب ومتطوّع، ساري في بلدك، مع تسجيل تاريخ انتهائه.
- تدريب على الحماية لكل مدرّب قبل أول حصة له.
- وجود من يقدّم الإسعافات الأولية في كل حصة.
## السياسة
- سياسة حماية مكتوبة تُراجع كل عام. ابدأ من [قالب سياسة الحماية](/resources/templates/safeguarding-policy).
- مدوّنة سلوك للطاقم يوقّع عليها كل فرد.
- قواعد واضحة للمراسلة: يتواصل الطاقم مع العائلات عبر قنوات الأكاديمية، ولا يراسل طفلاً على انفراد أبداً.
## البوابة
- قائمة استلام لكل طفل: من يحق له استلامه، وكيف تتحقق.
- إجراء لحالة تأخر المستلم أو عدم معرفته: يبقى الطفل مع اثنين من الطاقم حتى تُحل المسألة.
- نسب محددة لكل فئة عمرية، ولا تُقام أي حصة دونها.
## السجلات
- موافقات على الصور والمعلومات الطبية والسفر، مسجّلة لكل طفل.
- ملاحظات طبية يراها المدرّبون الذين يحتاجونها فقط.
- سجل بمن اطّلع على المعلومات الحساسة، ومتى.
## حين يُبلغ أحدهم عن قلق
1. استمع، ولا تعِد بالكتمان.
2. دوّن ما قيل بكلمات صاحبه، مع التاريخ والوقت.
3. أبلغ مسؤول الحماية في اليوم نفسه.
4. يقرر المسؤول الخطوات التالية، بما فيها التواصل مع الجهات المختصة عند الحاجة.
اطّلع على [كيف يتعامل Academorix مع الاستلام الآمن والموافقات وسجلات الوصول](/safety).
`,
    },
  ),
  post(
    guide("parent-communication-playbook", "2026-09-29", 6),
    {
      title: "Parent communication playbook: what to send, and when",
      seoTitle: "Parent communication playbook for academies",
      summary:
        "Six moments every academy communicates, who sends each one, and a short template for every message.",
      body: `
Most of what an academy tells parents falls into six moments. Agree who sends each one and when, and most of the noise goes away.
## 1. Welcome, before the first session
Sent by the academy, one week before. What your child's group is, the day, time and venue, what to bring, who collects, and who to contact.
> Welcome to the academy. [Name] is in the [group] group: [day] at [time], [venue]. Please bring water and shin pads. Your coach is [coach]. Questions go to [contact].
## 2. The weekly summary
Sent by the academy, same day each week. Next week's sessions, any changes, and anything due.
## 3. A change to one group
Sent by the academy as soon as it's decided, to that group only.
> Change for [group] on [date]: training moves to [venue], same time. Reason: [one line].
## 4. A cancellation
Sent at least two hours before, to the affected groups. Say whether there is a make-up session.
## 5. Progress and notes
Sent by the coach, after assessments. Specific and kind: one thing going well, one thing to work on.
## 6. Money
Sent by the office. Invoices on a fixed date, one reminder before the due date, then one after.
## House rules
- Staff message families through the academy's channels, never a child privately.
- No messages late at night unless it's urgent and about safety.
- One message per moment. If you need to correct it, say so plainly.
In Academorix, families see the timetable, changes and invoices in one app, so the weekly summary answers questions before they're asked.
`,
    },
    {
      title: "دليل التواصل مع أولياء الأمور: ماذا ترسل، ومتى",
      seoTitle: "دليل التواصل مع أولياء الأمور للأكاديميات",
      summary: "ست لحظات تتواصل فيها كل أكاديمية، ومن يرسل كلاً منها، وقالب قصير لكل رسالة.",
      body: `
معظم ما تقوله الأكاديمية لأولياء الأمور يقع في ست لحظات. اتفقوا على من يرسل كلاً منها ومتى، وسيختفي معظم الضجيج.
## 1. الترحيب، قبل أول حصة
ترسله الأكاديمية قبل أسبوع: مجموعة الطفل، واليوم والوقت والملعب، وما يجب إحضاره، ومن يستلمه، وبمن يتواصلون.
> أهلاً بكم في الأكاديمية. [الاسم] في مجموعة [المجموعة]: يوم [اليوم] الساعة [الوقت]، في [الملعب]. يُرجى إحضار الماء وواقيات الساق. مدرّبكم [المدرّب]. للاستفسارات: [جهة التواصل].
## 2. الملخّص الأسبوعي
ترسله الأكاديمية في اليوم نفسه كل أسبوع: حصص الأسبوع القادم، وأي تغييرات، وأي مستحقات.
## 3. تغيير يخص مجموعة واحدة
ترسله الأكاديمية فور إقراره، إلى تلك المجموعة فقط.
> تغيير لمجموعة [المجموعة] يوم [التاريخ]: ينتقل التدريب إلى [الملعب]، في الوقت نفسه. السبب: [سطر واحد].
## 4. الإلغاء
يُرسل قبل الحصة بساعتين على الأقل، إلى المجموعات المعنية. وضّح إن كانت هناك حصة تعويضية.
## 5. التقدّم والملاحظات
يرسلها المدرّب بعد التقييمات. محددة ولطيفة: أمر يسير جيداً، وأمر يحتاج إلى عمل.
## 6. المال
يرسلها المكتب. الفواتير في تاريخ ثابت، وتذكير واحد قبل موعد الاستحقاق، ثم تذكير بعده.
## قواعد عامة
- يراسل الطاقم العائلات عبر قنوات الأكاديمية، ولا يراسل طفلاً على انفراد أبداً.
- لا رسائل في وقت متأخر من الليل إلا إذا كانت عاجلة وتخص السلامة.
- رسالة واحدة لكل لحظة. وإن احتجت إلى تصحيحها، فقل ذلك بوضوح.
في Academorix، ترى العائلات الجدول والتغييرات والفواتير في تطبيق واحد، فيجيب الملخّص الأسبوعي عن الأسئلة قبل طرحها.
`,
    },
  ),
];
