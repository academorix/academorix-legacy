/**
 * Help-center articles (`helpArticle`): getting started, staff, fees and payments, the guardian
 * app and safe pickup.
 */
import type { HelpArticleDoc, HelpCategory } from "../schema";
import { entry } from "./rich";

function help(
  slug: string,
  category: HelpCategory,
  en: { title: string; summary: string; body: string },
  ar: { title: string; summary: string; body: string },
) {
  return entry<HelpArticleDoc>(
    "helpArticle",
    slug,
    { category, updated: "2026-09-29" },
    { en, ar },
  );
}

export const HELP_ARTICLES = [
  help(
    "set-up-your-academy",
    "gettingStarted",
    {
      title: "Set up your academy",
      summary:
        "The first things to do in the console: your academy's details, currency, languages and sports.",
      body: `
When your academy is created, you sign in to the console as its owner. Work through these steps before you invite anyone else.
## 1. Academy details
Open **Settings** and add your academy's name, logo, contact email and phone number. These appear on invoices and in the family app.
## 2. Region, currency and languages
Choose the currency you charge in and the languages your families read. Families can switch between English and Arabic in the app at any time.
## 3. Sports and programmes
Pick the sports you run. Each sport brings its own progress card, positions and attributes, so assessments make sense for that sport.
## 4. Your first branch
Every academy has at least one branch: a site with its own venues. Add it now; you can add more later.
## What's next
- [Add branches, programmes and teams](/resources/help/add-branches-programmes-and-teams)
- [Invite staff and set their roles](/resources/help/invite-staff-and-set-roles)
`,
    },
    {
      title: "إعداد أكاديميتك",
      summary: "أول ما تفعله في لوحة التحكم: بيانات أكاديميتك، والعملة، واللغات، والرياضات.",
      body: `
عند إنشاء أكاديميتك، تسجّل الدخول إلى لوحة التحكم بصفتك مالكها. أنجز هذه الخطوات قبل دعوة أي شخص آخر.
## 1. بيانات الأكاديمية
افتح **الإعدادات** وأضف اسم أكاديميتك وشعارها وبريد التواصل ورقم الهاتف. تظهر هذه البيانات على الفواتير وفي تطبيق العائلات.
## 2. المنطقة والعملة واللغات
اختر العملة التي تتقاضى بها الرسوم، واللغات التي تقرؤها عائلاتك. ويمكن للعائلات التبديل بين العربية والإنجليزية في التطبيق في أي وقت.
## 3. الرياضات والبرامج
اختر الرياضات التي تقدّمها. لكل رياضة بطاقة تقدّم ومراكز وسمات خاصة بها، لتكون التقييمات منطقية لتلك الرياضة.
## 4. فرعك الأول
لكل أكاديمية فرع واحد على الأقل: موقع له ملاعبه. أضفه الآن، ويمكنك إضافة المزيد لاحقاً.
## الخطوات التالية
- [أضف الفروع والبرامج والفرق](/resources/help/add-branches-programmes-and-teams)
- [ادعُ الطاقم وحدّد أدوارهم](/resources/help/invite-staff-and-set-roles)
`,
    },
  ),
  help(
    "add-branches-programmes-and-teams",
    "gettingStarted",
    {
      title: "Add branches, programmes and teams",
      summary: "How branches, programmes and teams fit together, and how to add athletes to them.",
      body: `
Academorix organises your academy as a tree: the academy, its branches, the programmes each branch runs, and the teams or groups inside each programme.
## Branches
A branch is a site. Add its address and its venues: pitches, pools, courts or halls. Sessions are booked against venues, so clashes show up before they happen.
## Programmes
A programme is what you sell: for example "Football, U6 to U9, weekday evenings". Give it an age band, a sport and a price.
## Teams and groups
Inside a programme, create the teams or groups athletes train in. Each has a lead coach, a maximum size and a ratio for its age group.
## Adding athletes
Add athletes one by one, import them from a spreadsheet, or let families register themselves through your registration link. Each athlete is linked to at least one guardian.
Staff only see the branches, programmes and teams they're assigned to.
`,
    },
    {
      title: "إضافة الفروع والبرامج والفرق",
      summary: "كيف ترتبط الفروع والبرامج والفرق ببعضها، وكيف تضيف الرياضيين إليها.",
      body: `
ينظّم Academorix أكاديميتك على شكل شجرة: الأكاديمية، ثم فروعها، ثم البرامج التي يقدّمها كل فرع، ثم الفرق أو المجموعات داخل كل برنامج.
## الفروع
الفرع موقع. أضف عنوانه وملاعبه: ملاعب أو مسابح أو صالات. تُحجز الحصص على الملاعب، فتظهر التعارضات قبل وقوعها.
## البرامج
البرنامج هو ما تبيعه: مثل "كرة القدم، من 6 إلى 9 سنوات، مساء أيام الأسبوع". حدّد له فئة عمرية ورياضة وسعراً.
## الفرق والمجموعات
داخل البرنامج، أنشئ الفرق أو المجموعات التي يتدرّب فيها الرياضيون. لكل منها مدرّب رئيسي وحد أقصى ونسبة تناسب فئتها العمرية.
## إضافة الرياضيين
أضف الرياضيين واحداً واحداً، أو استوردهم من جدول بيانات، أو دع العائلات تسجّل بنفسها عبر رابط التسجيل. ويرتبط كل رياضي بوليّ أمر واحد على الأقل.
لا يرى الطاقم إلا الفروع والبرامج والفرق المكلّفين بها.
`,
    },
  ),
  help(
    "invite-staff-and-set-roles",
    "staff",
    {
      title: "Invite staff and set their roles",
      summary:
        "Invite coaches and admins, choose what each role can see and do, and keep their credentials current.",
      body: `
Everyone at your academy signs in with their own account. What they can see and do depends on their role and on the branches and teams they're assigned to.
## Invite someone
1. In the console, open **Staff** and choose **Invite**.
2. Enter their name and email or mobile number.
3. Choose a role and the branches or teams they work with.
4. Send the invite. They set up their account from the link.
## Roles
- **Owner**: everything, including billing and settings.
- **Admin**: day-to-day operations, families and invoices for their branches.
- **Coach**: their own teams' sessions, attendance, assessments and notes.
A coach never sees invoices, and never sees a child's medical notes unless they coach that child.
## Credentials
Record each coach's background check and first-aid certificate with their expiry dates. You'll be reminded before one expires.
## When someone leaves
Remove their access from **Staff**. Their past records stay, with their name on them, so the history is complete.
`,
    },
    {
      title: "دعوة الطاقم وتحديد أدوارهم",
      summary: "ادعُ المدرّبين والإداريين، واختر ما يراه كل دور وما يفعله، وحافظ على سريان شهاداتهم.",
      body: `
يسجّل كل فرد في أكاديميتك الدخول بحسابه الخاص. وما يراه ويفعله يعتمد على دوره وعلى الفروع والفرق المكلّف بها.
## ادعُ شخصاً
1. في لوحة التحكم، افتح **الطاقم** واختر **دعوة**.
2. أدخل اسمه وبريده الإلكتروني أو رقم جواله.
3. اختر دوراً والفروع أو الفرق التي يعمل معها.
4. أرسل الدعوة. سيُعدّ حسابه من الرابط.
## الأدوار
- **المالك**: كل شيء، بما في ذلك الفوترة والإعدادات.
- **الإداري**: العمليات اليومية والعائلات والفواتير في فروعه.
- **المدرّب**: حصص فرقه وحضورها وتقييماتها وملاحظاتها.
لا يرى المدرّب الفواتير أبداً، ولا يرى الملاحظات الطبية لطفل إلا إذا كان يدرّبه.
## الشهادات
سجّل الفحص الأمني وشهادة الإسعافات الأولية لكل مدرّب مع تواريخ انتهائها. وستصلك تذكيرات قبل انتهاء أيٍّ منها.
## عند مغادرة أحدهم
أزل صلاحياته من **الطاقم**. تبقى سجلاته السابقة باسمه، فيكتمل التاريخ.
`,
    },
  ),
  help(
    "set-fees-and-send-invoices",
    "payments",
    {
      title: "Set fees and send invoices",
      summary:
        "Price your programmes, add discounts, and let invoices go out and follow up on their own.",
      body: `
Fees belong to programmes. When an athlete joins a programme, their family is invoiced on the schedule you choose.
## Set a price
Open a programme and set its fee: per term, per month or per session. Add a registration fee or kit cost if you charge one.
## Discounts
Add sibling discounts, upfront-payment discounts or a one-off reduction for a family. Discounts show on the invoice, so families can see how the total was worked out.
## Invoices
Invoices are created on the schedule you set and sent to the family app and by email. Families pay by card, Apple Pay or Google Pay.
## Reminders
Choose when reminders go out before and after the due date. You'll see what's collected, due and overdue on one screen, for every branch.
## Credit and refunds
When the academy cancels a session, you can credit the family's wallet. Credit is used automatically on their next invoice.
`,
    },
    {
      title: "تحديد الرسوم وإرسال الفواتير",
      summary: "سعّر برامجك، وأضف الخصومات، ودع الفواتير تُرسل وتُتابع من تلقاء نفسها.",
      body: `
الرسوم مرتبطة بالبرامج. وعندما ينضم رياضي إلى برنامج، تُصدر الفواتير لعائلته وفق الجدول الذي تختاره.
## حدّد السعر
افتح البرنامج وحدّد رسومه: لكل فصل أو لكل شهر أو لكل حصة. وأضف رسوم تسجيل أو تكلفة الزي إن كنت تتقاضاها.
## الخصومات
أضف خصومات الإخوة أو الدفع المقدّم أو تخفيضاً لمرة واحدة لعائلة ما. تظهر الخصومات على الفاتورة، فترى العائلات كيف حُسب المجموع.
## الفواتير
تُنشأ الفواتير وفق الجدول الذي حدّدته، وتُرسل إلى تطبيق العائلات وبالبريد الإلكتروني. وتدفع العائلات بالبطاقة أو Apple Pay أو Google Pay.
## التذكيرات
اختر متى تُرسل التذكيرات قبل موعد الاستحقاق وبعده. وسترى المُحصَّل والمستحق والمتأخر في شاشة واحدة، لكل فرع.
## الرصيد والاسترداد
عندما تلغي الأكاديمية حصة، يمكنك إضافة رصيد إلى محفظة العائلة. ويُستخدم الرصيد تلقائياً في فاتورتها التالية.
`,
    },
  ),
  help(
    "how-families-pay",
    "payments",
    {
      title: "How families pay: cards, wallet and receipts",
      summary:
        "What families see when an invoice arrives, how they pay, and where their receipts are.",
      body: `
This article is for parents and guardians.
## When an invoice arrives
You'll get a notification in the app and an email. Open **Payments** to see what's due, for which child, and by when.
## Paying
Pay by card, Apple Pay or Google Pay. If your family wallet has credit, for example from a session the academy cancelled, it's used first, automatically.
## Receipts
Every payment has a receipt in **Payments**, and one is emailed to you. You can download them at any time.
## Memberships
Depending on your academy's settings, you can pause or cancel a membership yourself from the app.
## A problem with a payment
If an amount looks wrong, contact your academy from the invoice. Your academy sets fees and handles refunds; Academorix never charges families to use the app.
`,
    },
    {
      title: "كيف تدفع العائلات: البطاقات والمحفظة والإيصالات",
      summary: "ما تراه العائلات عند وصول فاتورة، وكيف تدفع، وأين تجد إيصالاتها.",
      body: `
هذه المقالة لأولياء الأمور.
## عند وصول فاتورة
يصلك إشعار في التطبيق وبريد إلكتروني. افتح **المدفوعات** لترى المستحق، ولأي طفل، وموعده.
## الدفع
ادفع بالبطاقة أو Apple Pay أو Google Pay. وإذا كان في محفظة عائلتك رصيد، مثلاً من حصة ألغتها الأكاديمية، فإنه يُستخدم أولاً وتلقائياً.
## الإيصالات
لكل دفعة إيصال في **المدفوعات**، ويُرسل إليك نسخة بالبريد الإلكتروني. ويمكنك تنزيلها في أي وقت.
## الاشتراكات
بحسب إعدادات أكاديميتك، يمكنك إيقاف الاشتراك مؤقتاً أو إلغاؤه بنفسك من التطبيق.
## مشكلة في دفعة
إذا بدا لك مبلغ غير صحيح، فتواصل مع أكاديميتك من الفاتورة نفسها. تحدّد أكاديميتك الرسوم وتتولى الاسترداد، ولا يتقاضى Academorix من العائلات أي مبلغ مقابل استخدام التطبيق.
`,
    },
  ),
  help(
    "guardian-app-first-steps",
    "guardianApp",
    {
      title: "The guardian app: first steps for parents",
      summary:
        "Accept your academy's invite, add your children, and see every session in one week view.",
      body: `
The family app is how parents and guardians follow their children's training. It's free for families; your academy invites you.
## 1. Accept the invite
Your academy adds you as a guardian and sends an invite to your email or phone. Open it on your phone and set up your account.
## 2. Check your children
Each child your academy linked to you appears in the app. If one is missing, ask your academy to link them.
## 3. Your week
The week view shows every child's sessions together, whatever sport they play and wherever they train. Reply going or can't make it for each session; the coach sees it straight away.
## 4. Notifications
Choose what you're told about: reminders before sessions, changes to plans, invoices and announcements.
## 5. Language
Switch between English and Arabic in **Settings**. The app lays itself out right to left in Arabic.
Next: set up [safe pickup and pickup codes](/resources/help/pickup-codes).
`,
    },
    {
      title: "تطبيق أولياء الأمور: الخطوات الأولى",
      summary: "اقبل دعوة أكاديميتك، وأضف أطفالك، وشاهد كل الحصص في عرض أسبوعي واحد.",
      body: `
تطبيق العائلات هو طريقة أولياء الأمور لمتابعة تدريب أطفالهم. وهو مجاني للعائلات، وتدعوك إليه أكاديميتك.
## 1. اقبل الدعوة
تضيفك أكاديميتك بصفتك وليّ أمر وترسل دعوة إلى بريدك الإلكتروني أو هاتفك. افتحها على هاتفك وأعدّ حسابك.
## 2. تحقّق من أطفالك
يظهر في التطبيق كل طفل ربطته أكاديميتك بك. وإن غاب أحدهم، فاطلب من أكاديميتك ربطه.
## 3. أسبوعك
يعرض العرض الأسبوعي حصص كل أطفالك معاً، أياً كانت رياضتهم وأينما تدرّبوا. ردّ بالحضور أو الاعتذار لكل حصة، ويرى المدرّب ردّك فوراً.
## 4. الإشعارات
اختر ما تريد أن تُبلَّغ به: التذكير قبل الحصص، وتغيير الخطط، والفواتير، والإعلانات.
## 5. اللغة
بدّل بين العربية والإنجليزية من **الإعدادات**. ويعرض التطبيق نفسه من اليمين إلى اليسار بالعربية.
التالي: إعداد [الاستلام الآمن ورموز الاستلام](/resources/help/pickup-codes).
`,
    },
  ),
  help(
    "pickup-codes",
    "safety",
    {
      title: "Pickup codes: how safe pickup works",
      summary:
        "Choose who may collect each child, show the session's code at the gate, and get told the moment your child is handed over.",
      body: `
Safe pickup makes sure a child only goes home with someone their guardian approved.
## For parents: your pickup list
In the family app, open a child and choose **Pickup**. Add the people who may collect them. Each person carries a photo the coach checks at the gate.
- Add a one-off collector for today only.
- Set an end date for someone who collects for a few weeks.
- Remove anyone at any time; it takes effect straight away.
## At the gate
Show the session's code or QR from the app. The code works once, for that session only, and expires after pickup. A screenshot from last week gets nobody through.
## For coaches
The coach app shows who is approved to collect each child, and nothing else about them. Enter or scan the code, check the photo, and hand the child over.
## If something doesn't match
If the code is wrong or the person isn't on the list, the child stays with the coach, and the guardian and the academy are alerted. The child waits with staff until it's resolved.
## Notifications
Guardians get a notification the moment their child is handed over, with who collected them and when.
Read more about [safe pickup and safeguarding in Academorix](/safety).
`,
    },
    {
      title: "رموز الاستلام: كيف يعمل الاستلام الآمن",
      summary:
        "اختر من يحق له استلام كل طفل، وأظهر رمز الحصة عند البوابة، وتلقَّ إشعاراً لحظة تسليم طفلك.",
      body: `
يضمن الاستلام الآمن ألّا يعود الطفل إلى منزله إلا مع شخص وافق عليه وليّ أمره.
## لأولياء الأمور: قائمة الاستلام
في تطبيق العائلات، افتح صفحة الطفل واختر **الاستلام**. أضف الأشخاص الذين يحق لهم استلامه. ولكل شخص صورة يتحقق منها المدرّب عند البوابة.
- أضف مستلماً لمرة واحدة لهذا اليوم فقط.
- حدّد تاريخ انتهاء لمن يستلم لبضعة أسابيع.
- أزل أي شخص في أي وقت، ويسري ذلك فوراً.
## عند البوابة
أظهر رمز الحصة أو رمز QR من التطبيق. يعمل الرمز مرة واحدة، لتلك الحصة فقط، وتنتهي صلاحيته بعد الاستلام. ولقطة شاشة من الأسبوع الماضي لا تُدخل أحداً.
## للمدرّبين
يعرض تطبيق المدرّب من يحق له استلام كل طفل، ولا شيء غير ذلك عنهم. أدخل الرمز أو امسحه، وتحقّق من الصورة، ثم سلّم الطفل.
## إن لم يتطابق شيء
إذا كان الرمز خاطئاً أو لم يكن الشخص في القائمة، يبقى الطفل مع المدرّب، ويُنبَّه وليّ الأمر والأكاديمية. وينتظر الطفل مع الطاقم حتى تُحل المسألة.
## الإشعارات
يتلقى أولياء الأمور إشعاراً لحظة تسليم طفلهم، مع اسم من استلمه ووقت الاستلام.
اقرأ المزيد عن [الاستلام الآمن والحماية في Academorix](/safety).
`,
    },
  ),
];
