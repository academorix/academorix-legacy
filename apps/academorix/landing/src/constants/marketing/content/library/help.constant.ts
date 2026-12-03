/**
 * Help-center articles (`helpArticle`): getting started, staff, fees and payments, the guardian
 * app and safe pickup.
 */
import type { HelpArticleDoc, HelpCategory } from "../schema";
import { entry } from "./rich.constant";

function help(
  slug: string,
  category: HelpCategory,
  en: { title: string; summary: string; body: string },
  ar: { title: string; summary: string; body: string },
  ru: { title: string; summary: string; body: string },
) {
  return entry<HelpArticleDoc>(
    "helpArticle",
    slug,
    { category, updated: "2026-09-29" },
    { en, ar, ru },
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
    {
      title: "Настройка академии",
      summary: "С чего начать в панели управления: данные академии, валюта, языки и виды спорта.",
      body: `
После создания академии вы входите в панель управления как её владелец. Пройдите эти шаги, прежде чем приглашать кого-то ещё.
## 1. Данные академии
Откройте **Настройки** и укажите название академии, логотип, контактный e-mail и номер телефона. Они отображаются в счетах и в приложении для семей.
## 2. Регион, валюта и языки
Выберите валюту, в которой выставляете оплату, и языки, на которых читают ваши семьи. Семьи могут в любой момент переключаться в приложении между английским и арабским.
## 3. Виды спорта и программы
Выберите виды спорта, которые вы ведёте. У каждого вида спорта своя карточка прогресса, свои позиции и характеристики, поэтому оценки соответствуют именно этому спорту.
## 4. Первый филиал
У каждой академии есть хотя бы один филиал — место со своими площадками. Добавьте его сейчас, остальные можно добавить позже.
## Что дальше
- [Добавьте филиалы, программы и команды](/resources/help/add-branches-programmes-and-teams)
- [Пригласите сотрудников и назначьте им роли](/resources/help/invite-staff-and-set-roles)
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
ينظّم أكاديموريكس أكاديميتك على شكل شجرة: الأكاديمية، ثم فروعها، ثم البرامج التي يقدّمها كل فرع، ثم الفرق أو المجموعات داخل كل برنامج.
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
    {
      title: "Добавление филиалов, программ и команд",
      summary: "Как связаны филиалы, программы и команды и как добавить в них спортсменов.",
      body: `
Academorix выстраивает вашу академию в виде дерева: академия, её филиалы, программы каждого филиала и команды или группы внутри каждой программы.
## Филиалы
Филиал — это место проведения занятий. Укажите его адрес и площадки: поля, бассейны, корты или залы. Занятия бронируются на площадки, поэтому накладки видны заранее.
## Программы
Программа — это то, что вы продаёте, например «Футбол, 6–9 лет, будние вечера». Задайте для неё возрастную группу, вид спорта и цену.
## Команды и группы
Внутри программы создайте команды или группы, в которых тренируются спортсмены. У каждой есть главный тренер, максимальный размер и соотношение тренеров и детей для её возраста.
## Добавление спортсменов
Добавляйте спортсменов по одному, импортируйте их из таблицы или дайте семьям зарегистрироваться самостоятельно по вашей ссылке для регистрации. Каждый спортсмен привязан хотя бы к одному родителю.
Сотрудники видят только те филиалы, программы и команды, к которым они назначены.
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
    {
      title: "Приглашение сотрудников и назначение ролей",
      summary:
        "Приглашайте тренеров и администраторов, определяйте, что может видеть и делать каждая роль, и следите за актуальностью их документов.",
      body: `
Каждый в вашей академии входит под своей учётной записью. Что человек видит и может делать, зависит от его роли и от филиалов и команд, к которым он назначен.
## Пригласите сотрудника
1. В панели управления откройте **Сотрудники** и выберите **Пригласить**.
2. Введите имя и e-mail или номер мобильного телефона.
3. Выберите роль и филиалы или команды, с которыми человек работает.
4. Отправьте приглашение. Учётную запись он создаст по ссылке.
## Роли
- **Владелец**: всё, включая оплату сервиса и настройки.
- **Администратор**: повседневная работа, семьи и счета в своих филиалах.
- **Тренер**: занятия, посещаемость, оценки и заметки своих команд.
Тренер никогда не видит счета и не видит медицинские заметки ребёнка, если не тренирует его.
## Документы
Внесите для каждого тренера проверку биографии и сертификат первой помощи со сроками действия. Вы получите напоминание до того, как срок истечёт.
## Когда сотрудник уходит
Отключите его доступ в разделе **Сотрудники**. Его прошлые записи сохранятся с его именем, и история останется полной.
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
    {
      title: "Установка стоимости и отправка счетов",
      summary:
        "Назначайте цены программам, добавляйте скидки — а счета будут уходить и напоминать о себе сами.",
      body: `
Стоимость привязана к программам. Когда спортсмен присоединяется к программе, его семье выставляются счета по выбранному вами графику.
## Установите цену
Откройте программу и задайте стоимость: за учебный период, за месяц или за занятие. Добавьте регистрационный взнос или стоимость формы, если вы их берёте.
## Скидки
Добавьте скидки для братьев и сестёр, за предоплату или разовую скидку для семьи. Скидки видны в счёте, поэтому семьи понимают, как получилась итоговая сумма.
## Счета
Счета создаются по заданному вами графику и отправляются в приложение для семей и на e-mail. Семьи платят картой, через Apple Pay или Google Pay.
## Напоминания
Выберите, когда отправлять напоминания до и после срока оплаты. На одном экране вы увидите, что собрано, что к оплате и что просрочено, по каждому филиалу.
## Зачисления и возвраты
Если академия отменяет занятие, вы можете зачислить средства на кошелёк семьи. Они автоматически учитываются в следующем счёте.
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
This article is for guardians.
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
إذا بدا لك مبلغ غير صحيح، فتواصل مع أكاديميتك من الفاتورة نفسها. تحدّد أكاديميتك الرسوم وتتولى الاسترداد، ولا يتقاضى أكاديموريكس من العائلات أي مبلغ مقابل استخدام التطبيق.
`,
    },
    {
      title: "Как платят семьи: карты, кошелёк и чеки",
      summary: "Что видят семьи, когда приходит счёт, как они платят и где найти чеки.",
      body: `
Эта статья для родителей.
## Когда приходит счёт
Вы получите уведомление в приложении и письмо на e-mail. Откройте **Платежи**, чтобы увидеть, что нужно оплатить, за какого ребёнка и до какого срока.
## Оплата
Платите картой, через Apple Pay или Google Pay. Если на кошельке семьи есть средства, например за занятие, которое отменила академия, они списываются первыми, автоматически.
## Чеки
У каждого платежа есть чек в разделе **Платежи**, копия приходит вам на e-mail. Скачать их можно в любое время.
## Абонементы
В зависимости от настроек академии вы можете сами приостановить или отменить абонемент в приложении.
## Проблема с платежом
Если сумма кажется неверной, свяжитесь с академией прямо из счёта. Стоимость устанавливает и возвраты оформляет ваша академия; Academorix никогда не берёт с семей плату за пользование приложением.
`,
    },
  ),
  help(
    "guardian-app-first-steps",
    "guardianApp",
    {
      title: "The family app: first steps",
      summary:
        "Accept your academy's invite, add your children, and see every session in one week view.",
      body: `
The family app is how guardians follow their children's training. It's free for families; your academy invites you.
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
      title: "تطبيق العائلة: الخطوات الأولى",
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
    {
      title: "Приложение для семей: первые шаги",
      summary:
        "Примите приглашение академии, добавьте детей и смотрите все занятия в одном недельном расписании.",
      body: `
Приложение для семей — это то, как родители следят за тренировками своих детей. Для семей оно бесплатно, а пригласит вас академия.
## 1. Примите приглашение
Академия добавляет вас как родителя и отправляет приглашение на e-mail или телефон. Откройте его на телефоне и создайте учётную запись.
## 2. Проверьте детей
В приложении появится каждый ребёнок, которого академия к вам привязала. Если кого-то не хватает, попросите академию его привязать.
## 3. Ваша неделя
В недельном представлении занятия всех детей собраны вместе, каким бы спортом они ни занимались и где бы ни тренировались. Для каждого занятия ответьте «приду» или «не смогу» — тренер сразу это увидит.
## 4. Уведомления
Выберите, о чём вам сообщать: напоминания перед занятиями, изменения планов, счета и объявления.
## 5. Язык
Переключайтесь между английским и арабским в **Настройках**. На арабском приложение отображается справа налево.
Далее: настройте [безопасную передачу ребёнка и коды передачи](/resources/help/pickup-codes).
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
## For guardians: your pickup list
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
اقرأ المزيد عن [الاستلام الآمن والحماية في أكاديموريكس](/safety).
`,
    },
    {
      title: "Коды передачи: как работает безопасная передача ребёнка",
      summary:
        "Выберите, кто может забирать каждого ребёнка, покажите код занятия на входе и получите уведомление в момент, когда ребёнка передали.",
      body: `
Безопасная передача гарантирует, что ребёнок уйдёт домой только с тем, кого одобрил его родитель.
## Для родителей: список забирающих
В приложении для семей откройте страницу ребёнка и выберите **Передача**. Добавьте людей, которые могут его забирать. У каждого есть фото, которое тренер сверяет на входе.
- Добавьте человека, который заберёт ребёнка только сегодня.
- Укажите дату окончания для того, кто забирает ребёнка несколько недель.
- Удаляйте любого в любой момент — изменение действует сразу.
## На входе
Покажите в приложении код или QR-код занятия. Код срабатывает один раз, только для этого занятия, и после передачи становится недействительным. Скриншот с прошлой недели никому не поможет.
## Для тренеров
Приложение для тренеров показывает, кому разрешено забирать каждого ребёнка, и больше ничего о них. Введите или отсканируйте код, сверьте фото и передайте ребёнка.
## Если что-то не совпадает
Если код неверный или человека нет в списке, ребёнок остаётся с тренером, а родитель и академия получают оповещение. Ребёнок ждёт с сотрудниками, пока ситуация не разрешится.
## Уведомления
Родители получают уведомление в момент передачи ребёнка: кто его забрал и когда.
Подробнее о [безопасной передаче и защите детей в Academorix](/safety).
`,
    },
  ),
  help(
    "take-attendance",
    "staff",
    {
      title: "Take attendance for a session",
      summary:
        "Open today's session, mark who is present, and save the register. Families see the result straight away.",
      body: `
Coaches take attendance from the coach app or the console, in under a minute per session.
## Mark the register
1. Open **Today** and choose the session.
2. Mark each athlete **Present**, **Late** or **Absent**.
3. Add a short note where it helps, for example a reason for absence.
4. Save. You can save a draft and finish later.
## What happens next
- Guardians see their child's attendance in the family app.
- Absences count against the programme's attendance rate in reports.
- If a child is marked absent without notice, the academy can be alerted.
## Corrections
A saved register can be corrected by the coach or an admin. Each change records who made it and when.
`,
    },
    {
      title: "تسجيل الحضور لحصة",
      summary: "افتح حصة اليوم، وسجّل من حضر، واحفظ السجل. ترى العائلات النتيجة فوراً.",
      body: `
يسجّل المدرّبون الحضور من تطبيق المدرّب أو لوحة التحكم، في أقل من دقيقة لكل حصة.
## سجّل الحضور
1. افتح **اليوم** واختر الحصة.
2. حدّد كل رياضي: **حاضر** أو **متأخر** أو **غائب**.
3. أضف ملاحظة قصيرة عند الحاجة، مثل سبب الغياب.
4. احفظ. ويمكنك حفظ مسودة وإكمالها لاحقاً.
## ماذا يحدث بعد ذلك
- يرى أولياء الأمور حضور طفلهم في تطبيق العائلات.
- يُحتسب الغياب ضمن نسبة حضور البرنامج في التقارير.
- إذا غاب طفل دون إشعار، يمكن تنبيه الأكاديمية.
## التصحيحات
يمكن للمدرّب أو المسؤول تصحيح سجل محفوظ. ويسجّل كل تعديل من أجراه ومتى.
`,
    },
    {
      title: "Отметка посещаемости занятия",
      summary:
        "Откройте занятие, отметьте присутствующих и сохраните журнал. Семьи видят результат сразу.",
      body: `
Тренеры отмечают посещаемость в приложении для тренеров или в панели управления — меньше минуты на занятие.
## Заполните журнал
1. Откройте **Сегодня** и выберите занятие.
2. Отметьте каждого спортсмена: **Присутствует**, **Опоздал** или **Отсутствует**.
3. При необходимости добавьте короткую заметку, например причину отсутствия.
4. Сохраните. Можно сохранить черновик и закончить позже.
## Что дальше
- Родители видят посещаемость ребёнка в приложении для семей.
- Пропуски учитываются в показателе посещаемости программы в отчётах.
- Если ребёнок отсутствует без предупреждения, можно оповестить академию.
## Исправления
Сохранённый журнал может исправить тренер или администратор. Каждое изменение фиксирует, кто его внёс и когда.
`,
    },
  ),
  help(
    "message-families",
    "guardianApp",
    {
      title: "Message your academy",
      summary:
        "Send and read messages in the family app. Guardians are copied on every conversation with a child under 18.",
      body: `
Messages keep communication with your academy in one place, in the app.
## Send a message
1. Open **Messages** and choose **New message**.
2. Pick the coach or the academy team.
3. Write your message and send. You can attach a photo or document.
## Who can see a conversation
- Only the people in it.
- A guardian is copied on every conversation between staff and a child under 18.
- Staff cannot delete messages. You can hide a conversation for yourself.
## Notifications
You get a notification for a new message. Previews are short and never include attachment names.
## Report a concern
Use **Report** on a message if something is not right. The academy's safeguarding lead reviews it.
`,
    },
    {
      title: "راسل أكاديميتك",
      summary:
        "أرسل الرسائل واقرأها في تطبيق العائلات. يُنسخ وليّ الأمر في كل محادثة مع طفل دون 18 عاماً.",
      body: `
تجمع الرسائل التواصل مع أكاديميتك في مكان واحد داخل التطبيق.
## أرسل رسالة
1. افتح **الرسائل** واختر **رسالة جديدة**.
2. اختر المدرّب أو فريق الأكاديمية.
3. اكتب رسالتك وأرسلها. ويمكنك إرفاق صورة أو مستند.
## من يرى المحادثة
- الأشخاص المشاركون فيها فقط.
- يُنسخ وليّ الأمر في كل محادثة بين الطاقم وطفل دون 18 عاماً.
- لا يستطيع الطاقم حذف الرسائل. ويمكنك إخفاء المحادثة من جهتك.
## الإشعارات
تصلك إشعارات بالرسائل الجديدة. المعاينة قصيرة ولا تتضمن أسماء المرفقات.
## الإبلاغ عن مشكلة
استخدم **إبلاغ** على أي رسالة إن بدا فيها ما يقلق. ويراجعها مسؤول الحماية في الأكاديمية.
`,
    },
    {
      title: "Сообщения академии",
      summary:
        "Отправляйте и читайте сообщения в приложении для семей. Родитель получает копию каждой переписки с ребёнком до 18 лет.",
      body: `
Сообщения собирают общение с академией в одном месте, в приложении.
## Отправить сообщение
1. Откройте **Сообщения** и выберите **Новое сообщение**.
2. Выберите тренера или команду академии.
3. Напишите и отправьте. Можно прикрепить фото или документ.
## Кто видит переписку
- Только её участники.
- Родитель получает копию каждой переписки сотрудников с ребёнком до 18 лет.
- Сотрудники не могут удалять сообщения. Вы можете скрыть переписку у себя.
## Уведомления
О новом сообщении приходит уведомление. Превью короткое и не содержит названий вложений.
## Сообщить о проблеме
Используйте **Пожаловаться** у сообщения, если что-то не так. Его рассмотрит ответственный за защиту детей в академии.
`,
    },
  ),
];
