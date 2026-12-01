/**
 * Templates (`template`): the template itself as rich text. A downloadable file can be added in
 * the Studio later (the `file` field); until then the page says the file is on its way.
 */
import type { TemplateDoc } from "../schema";
import { entry } from "./rich.constant";

const FORMAT = { en: "Word or Google Docs", ar: "Word أو Google Docs", ru: "Word или Google Docs" };

function template(
  slug: string,
  category: { en: string; ar: string; ru: string },
  en: { title: string; summary: string; seoTitle?: string; body: string },
  ar: { title: string; summary: string; seoTitle?: string; body: string },
  ru: { title: string; summary: string; seoTitle?: string; body: string },
) {
  return entry<TemplateDoc>(
    "template",
    slug,
    { updated: "2026-09-29" },
    {
      en: { ...en, extra: { category: category.en, format: FORMAT.en } },
      ar: { ...ar, extra: { category: category.ar, format: FORMAT.ar } },
      ru: { ...ru, extra: { category: category.ru, format: FORMAT.ru } },
    },
  );
}

export const TEMPLATES = [
  template(
    "term-plan",
    { en: "Planning", ar: "التخطيط", ru: "Планирование" },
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
    {
      title: "План учебного периода",
      seoTitle: "Шаблон плана учебного периода для спортивных академий",
      summary:
        "Одна страница на учебный период: ключевые даты, группы, площадки, тренеры и проверки, которые нужно завершить до первого занятия.",
      body: `
Копируйте этот план в начале каждого учебного периода. Заполняйте его сверху вниз: каждый раздел опирается на предыдущий.
## 1. Даты учебного периода
- Первое занятие: [дата]
- Последнее занятие: [дата]
- Каникулы и праздничные дни: [даты]
- Закрытие площадок: [даты и площадки]
## 2. Группы
Для каждой группы — одна строка: вид спорта, возрастная группа, уровень, максимальный размер, главный тренер, второй тренер (если нужен).
- [Футбол, U9, начинающие, 16, тренер А, тренер Б]
## 3. Недельное расписание
Для каждого дня: время, группа, площадка, поле или дорожка, тренер.
- [Вторник, 17:00–18:00, U9 начинающие, Северное поле, поле 2, тренер А]
## 4. Оплата
- Стоимость учебного периода для группы: [сумма]
- Скидка для братьев и сестёр: [сумма или %]
- Даты оплаты: [даты]
## 5. Регистрация
- Открытие для продолжающих семей: [дата]
- Открытие для новых семей: [дата]
- Закрытие регистрации или начало листа ожидания: [дата]
## 6. Проверки до первого занятия
- Проверка биографии и сертификат первой помощи каждого тренера действительны до: [дата]
- Списки забирающих заполнены для каждого ребёнка
- Согласия и медицинские данные собраны для каждого ребёнка
- Приветственное сообщение отправлено каждой семье
## 7. Заметки по итогам учебного периода
Что заполнилось, а что нет, какие группы оказались слишком большими, с какими площадками были проблемы и что изменить в следующем учебном периоде.
`,
    },
  ),
  template(
    "registration-form",
    { en: "Registration", ar: "التسجيل", ru: "Регистрация" },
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
## Guardians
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
    {
      title: "Регистрационная форма",
      seoTitle: "Шаблон регистрационной формы для спортивных академий",
      summary:
        "Какие данные собрать при регистрации семьи: спортсмен, родители, кто забирает ребёнка, медицинская информация и согласия.",
      body: `
Соберите всё это при регистрации, а не в первый день. Спрашивайте только то, что нужно, и объясняйте зачем.
## Спортсмен
- Полное имя
- Дата рождения
- Группа или программа
- Школа и класс (необязательно)
## Родители
Для каждого родителя: полное имя, степень родства, номер мобильного телефона, e-mail и может ли он принимать решения за спортсмена.
## Кто забирает ребёнка
- Кто может забирать спортсмена (имена и степень родства)
- Может ли спортсмен уходить самостоятельно? Да / Нет (и с какого возраста)
## Медицинская информация
- Состояния, о которых должен знать тренер (например, астма, аллергии, диабет)
- Лекарства, которые спортсмен носит с собой
- Контакт для экстренной связи, если это не родители
Медицинские данные передаются только тем тренерам, которым они нужны.
## Согласия
Каждое — отдельный выбор. Семьи могут передумать в любой момент.
- Фото и видео для внутреннего использования: Да / Нет
- Фото и видео в публичных каналах академии: Да / Нет
- Экстренная медицинская помощь, если с родителем не удаётся связаться: Да / Нет
- Поездки на выездные матчи и мероприятия: Да / Нет
## Подтверждение
Подтверждаю, что указанные выше данные верны, и сообщу академии об их изменении.
Имя родителя, подпись и дата.
`,
    },
  ),
  template(
    "safeguarding-policy",
    { en: "Safeguarding", ar: "الحماية", ru: "Защита детей" },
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
    {
      title: "Политика защиты детей",
      seoTitle: "Шаблон политики защиты детей для спортивных академий",
      summary:
        "Короткая и понятная политика защиты детей для адаптации: кто отвечает, как сообщать о тревожных ситуациях и фиксировать их, и правила для каждого взрослого.",
      body: `
Адаптируйте эту политику под свою академию и законодательство своей страны и перед публикацией отдайте её на проверку квалифицированному специалисту. Пересматривайте её каждый год.
## Наши обязательства
Для [название академии] безопасность и благополучие каждого ребёнка — на первом месте. Каждый, кто работает с нами, за плату или как волонтёр, разделяет эту ответственность.
## Кто отвечает
- Ответственный за защиту детей: [имя, телефон, e-mail]
- Заместитель: [имя, телефон, e-mail]
Любой, кто обеспокоен положением ребёнка, может в любое время обратиться к любому из них.
## На кого распространяется политика
На каждого тренера, волонтёра, сотрудника и подрядчика, который работает с детьми в [название академии], на каждой площадке и в каждой поездке.
## Безопасный подбор персонала
Каждый, кто работает с детьми, до начала работы проходит проверку биографии, действительную в [страна], и обучение по защите детей; и то и другое продлевается до истечения срока.
## Правила для каждого взрослого
- Никогда не оставайтесь с ребёнком наедине вне поля зрения других.
- Связывайтесь с семьями только через каналы академии; никогда не пишите ребёнку в личные сообщения.
- Никогда не фотографируйте детей на личный телефон.
- Ограничивайте физический контакт тем, что требует техника упражнения, и заранее объясняйте его.
- Передавайте ребёнка только тому, кто есть в его списке забирающих.
## Как сообщить о тревожной ситуации
1. Выслушайте, сохраняйте спокойствие и не обещайте хранить секрет.
2. Запишите простыми словами, что было сказано или замечено, с датой и временем.
3. В тот же день сообщите ответственному за защиту детей. Если ребёнку угрожает непосредственная опасность, сначала позвоните по номеру [номер экстренной службы].
## Что происходит дальше
Ответственный за защиту детей фиксирует обращение, решает, что делать дальше, и при необходимости связывается с компетентными органами. Информация передаётся только тем, кому она нужна.
## Пересмотр
Последний пересмотр: [дата]. Следующий пересмотр: [дата].
`,
    },
  ),
  template(
    "fee-schedule",
    { en: "Finance", ar: "المالية", ru: "Финансы" },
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
    {
      title: "Тарифная сетка",
      seoTitle: "Шаблон тарифной сетки для спортивных академий",
      summary:
        "Понятная тарифная сетка, которую семьи прочтут за минуту: стоимость учебного периода, скидки, даты оплаты, возвраты и что происходит при просрочке платежа.",
      body: `
Публикуйте одну тарифную сетку на учебный период до открытия регистрации. Семьи должны понимать, сколько заплатят, не задавая вопросов.
## Стоимость учебного периода
Для каждой программы: занятий в неделю, стоимость учебного периода и что в неё входит.
- [Футбол U6–U9, 1 занятие в неделю, сумма за учебный период, форма включена]
- [Футбол U10–U14, 2 занятия в неделю, сумма за учебный период, форма оплачивается отдельно]
## Регистрация и форма
- Регистрационный взнос (только для новых спортсменов): [сумма]
- Форма: [что входит и цена]
## Скидки
- Братья и сёстры: скидка [сумма или %] на каждого следующего ребёнка
- Оплата всего учебного периода вперёд: [сумма или %]
- Финансовая поддержка: [как обратиться, конфиденциально]
## Даты оплаты
- Весь учебный период: оплатить до [дата]
- Ежемесячно: оплата [число] числа каждого месяца
- Способы оплаты: [карта, банковский перевод, …]
## Пропущенные занятия и возвраты
- Занятия, отменённые академией, переносятся или компенсируются зачислением средств.
- Занятия, пропущенные спортсменом, не возвращаются, кроме [медицинских причин или других случаев].
- Уход в середине учебного периода: [срок уведомления и что возвращается].
## Просроченные платежи
1. Напоминание отправляется за [число] дней до срока оплаты.
2. Второе напоминание — через [число] дней после него.
3. Если платёж просрочен на [число] дней, мы позвоним и договоримся о плане, прежде чем предпринимать что-либо ещё.
## Вопросы
По вопросам оплаты обращайтесь к [имя, e-mail]. Мы всегда поговорим с вами, прежде чем отстранить ребёнка от тренировок.
`,
    },
  ),
];
