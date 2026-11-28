/**
 * Russian for the "ai" area of the 2026-11 redesign. See `../index.ts` for the voice and the
 * rules. Only strings no other part of the dictionary has: the same English text never gets two
 * translations.
 *
 * `/ai` is the Academorix AI page (`../../docs/land/ai.ts`). The AI is "Ассистент", credits are
 * кредиты, an audit log is журнал аудита. Plan names stay Latin as in `../pricing.ts`.
 */
import {
  ACADEMY_PLANS,
  ACADEMY_PLAN_IDS,
  SIDEKICK_PACK_IDS,
  type AcademyPlanId,
} from "../../../plan-facts";

import { planValue } from "../../../prices/plan-tokens";
import { price as priceTok } from "../../../prices/tokens";
import { AI_PLANS_ANSWER } from "../../docs/land/ai";

/** The plan-value tokens the document prints: a plan's AI credits, a pack's size. */
const credits = (p: AcademyPlanId) => planValue(`${p}.ai_credits`);
const packSize = (id: (typeof SIDEKICK_PACK_IDS)[number]) => planValue(`pack.${id}.units`);
const packPrice = (id: (typeof SIDEKICK_PACK_IDS)[number]) => priceTok(`pack.${id}`);
/** The English plan price the document prints: a price token ("from <token>" for Enterprise). */
const planPrice = (p: AcademyPlanId) => priceTok(`plan.${p}.month`);
const enPlanPrice = (p: AcademyPlanId) =>
  `${ACADEMY_PLANS[p].priceFrom ? "from " : ""}${planPrice(p)}`;
const plan = (p: AcademyPlanId) => ACADEMY_PLANS[p].name;
void plan;

/** "500 credits for <price>, 2,000 for <price>, …" (English, as the document builds it). */
const enPacks = SIDEKICK_PACK_IDS.map((id, i) =>
  i === 0 ? `${packSize(id)} credits for ${packPrice(id)}` : `${packSize(id)} for ${packPrice(id)}`,
).join(", ");

export const STRINGS: Record<string, string> = {
  "Academorix AI: built for the people who coach kids":
    "Academorix AI: создан для тех, кто тренирует детей",
  "Academorix AI reads what your academy already records and turns it into briefs, summaries and suggestions. Every answer is an editable draft, and a person decides what happens next.":
    "Academorix AI читает то, что ваша академия уже записывает, и превращает это в сводки, резюме и рекомендации. Каждый ответ — черновик, который можно править, а что делать дальше, решает человек.",
  "Academorix AI · On every plan": "Academorix AI · На каждом тарифе",
  "What comes out": "Что на выходе",
  "The Assistant answering which U12 Girls families have not paid for November: three families, AED 1,125.00 in total, with the records it read listed as sources and a draft reminder that waits for approval":
    "Ассистент отвечает, какие семьи группы U12 (девочки) не оплатили ноябрь: три семьи, всего AED 1,125.00; прочитанные записи указаны как источники, а черновик напоминания ждёт утверждения",
  "Used 5 sources: the U12 Girls roster, three invoices and the registers for 30 days":
    "Использовано 5 источников: список группы U12 (девочки), три счёта и журналы посещаемости за 30 дней",
  "The engine as a stack of seven layers, from the records it reads at the top to the checked draft at the bottom. Layer 3, removing contact details, is lit.":
    "Движок в виде стопки из семи слоёв: от записей, которые он читает, вверху до проверенного черновика внизу. Подсвечен слой 3 — удаление контактных данных.",
  "The engine has no data of its own. Every answer starts from what coaches and staff have entered in Academorix, and only from a short, fixed list of facts for each kind of request.":
    "У движка нет собственных данных. Каждый ответ строится на том, что тренеры и сотрудники внесли в Academorix, и только на коротком фиксированном списке фактов для каждого типа запроса.",
  "Only children whose family allowed AI are included":
    "Включены только дети, чьи семьи разрешили ИИ",
  "The same question means different things to a coach, an owner, a guardian and an athlete. The engine reads as the person asking, so it only uses records they could already open.":
    "Один и тот же вопрос значит разное для тренера, владельца, родителя и спортсмена. Движок читает от имени спросившего, поэтому использует только те записи, которые тот и так мог бы открыть.",
  "Before anything leaves Academorix, email addresses and long numbers are replaced with placeholders. Children appear by first name. Only a count of what was removed is kept.":
    "Прежде чем что-либо покинет Academorix, адреса электронной почты и длинные номера заменяются заполнителями. Дети указываются только по имени. Сохраняется лишь количество удалённого.",
  "Bank account numbers removed": "Номера банковских счетов удалены",
  "Before a draft reaches a screen it is checked for health or safeguarding terms that weren't in the request, for grading or ranking a child, and for the right language. A draft that fails is held back.":
    "Прежде чем черновик попадёт на экран, его проверяют на медицинские термины и термины о защите детей, которых не было в запросе, на оценку или ранжирование ребёнка и на правильный язык. Черновик, не прошедший проверку, не показывается.",
  "Academorix AI stays off until an owner or admin turns it on, and they can set a monthly allowance. Limits per person and per academy keep use predictable.":
    "Academorix AI остаётся выключенным, пока владелец или администратор его не включит, и они могут задать месячный лимит. Лимиты на человека и на академию делают расход предсказуемым.",
  "Monthly AI credits by plan, and an optional lower cap":
    "Ежемесячные ИИ-кредиты по тарифу и необязательный сниженный лимит",
  "Each output is an editable draft, labelled as AI-generated, that a person checks. Here they are by the people who use them.":
    "Каждый результат — редактируемый черновик с пометкой «создано ИИ», который проверяет человек. Здесь они разложены по тем, кто ими пользуется.",
  "One answer: three athletes owe AED 1,125.00, a table of Lina, Maya and Layla with their fees and days late, a reminder draft that has not been sent, and the five sources it used":
    "Один ответ: три спортсменки должны AED 1,125.00, таблица с Линой, Майей и Лейлой, их взносами и днями просрочки, неотправленный черновик напоминания и пять использованных источников",
  "The words, the figures, the draft and the five records it used.":
    "Текст, цифры, черновик и пять записей, которые он использовал.",
  "Before the day's sessions: what's on, where, which replies are pending and one thing to plan for this week.":
    "Перед занятиями дня: что в расписании, где, какие ответы ожидаются и одна вещь, которую стоит запланировать на этой неделе.",
  "A player at a glance, and session notes drafted from the register for the coach to finish.":
    "Игрок с первого взгляда и заметки о занятии, составленные по журналу посещаемости, — тренер их дополняет.",
  "Ratings suggested from a coach's observation, checked against the sport's attributes. The coach applies them, or doesn't.":
    "Оценки, предложенные по наблюдению тренера и сверенные с атрибутами вида спорта. Тренер применяет их или нет.",
  "Owners and staff": "Владельцы и сотрудники",
  "A question about the record on screen, answered from that record with its sources, or a pointer to where to look.":
    "Вопрос о записи на экране: ответ берётся из неё вместе с источниками или подсказывает, где искать.",
  "Drafts you confirm": "Черновики, которые подтверждаете вы",
  "Reminders and messages written for you, waiting for your yes before anything is sent.":
    "Напоминания и сообщения, написанные за вас. Ничего не уходит, пока вы не скажете «да».",
  "Progress and drills": "Прогресс и упражнения",
  "An encouraging progress note and three simple drills aimed at what they're working on. Never for athletes under 18.":
    "Ободряющая заметка о прогрессе и три простых упражнения по тому, над чем спортсмен работает. Никогда не для спортсменов младше 18 лет.",
  "A brief before the session, notes after it": "Сводка перед занятием, заметки после него",
  "The Assistant reads the register, the plan and the replies waiting, and drafts a one-page brief for the coach. After the session it drafts the notes from who was there. The coach edits and keeps them.":
    "Ассистент читает журнал посещаемости, план и ожидающие ответы и составляет для тренера сводку на одну страницу. После занятия он составляет заметки по тем, кто был. Тренер правит и сохраняет их.",
  "A coach brief before the day's sessions": "Сводка тренера перед занятиями дня",
  "A player at a glance, drafted from the register":
    "Игрок с первого взгляда, черновик по журналу посещаемости",
  "Assessment suggestions for the coach to approve": "Предложения по оценке — тренер утверждает",
  "Drafts stay apart until the coach keeps them":
    "Черновики хранятся отдельно, пока тренер их не сохранит",
  "The follow-ups nobody has time to write": "Сообщения, на которые ни у кого нет времени",
  "Ask a question about fees, attendance or enrolments and get the answer with the records behind it. Reminders and messages are drafted for you and wait for your yes before they send.":
    "Задайте вопрос об оплате, посещаемости или записи — и получите ответ вместе с записями, на которых он основан. Напоминания и сообщения составляются за вас и ждут вашего «да» перед отправкой.",
  "Who owes what, and how late": "Кто сколько должен и насколько просрочил",
  "Reminders drafted in English, Arabic or Russian":
    "Напоминания на английском, арабском или русском",
  "Every answer lists the records it used": "Каждый ответ перечисляет использованные записи",
  "Nothing is sent without a person approving it":
    "Ничего не отправляется без утверждения человеком",
  "On every plan, with a monthly allowance": "На каждом тарифе, с месячным лимитом",
  "Every plan includes AI credits each month. A typical answer uses 2 or 3 credits, and the {{plan:trial.days}}-day trial includes credits too.":
    "Каждый тариф включает ИИ-кредиты на месяц. Обычный ответ расходует 2–3 кредита, и {{plan:trial.days}}-дневный пробный период тоже включает кредиты.",
  "Unused credits don't roll over": "Неиспользованные кредиты не переносятся",
  "An owner can set a lower monthly cap": "Владелец может задать меньший месячный лимит",
  "Running out pauses the Assistant, and nothing else":
    "Когда кредиты заканчиваются, останавливается только Ассистент",
  "Video hours a month": "Часов видео в месяц",
  "Plan price a month": "Стоимость тарифа в месяц",
  "Consent and data use": "Согласие и использование данных",
  "A yes for every child it reads": "Согласие на каждого ребёнка, чьи данные он читает",
  "Academorix AI only works with a child's records when their guardian has said yes, or the athlete has from 18. An athlete under 18 never gets an Assistant of their own.":
    "Academorix AI работает с данными ребёнка только после согласия его родителя или, с 18 лет, самого спортсмена. Спортсмен младше 18 лет никогда не получает собственного Ассистента.",
  "Consent per child": "Согласие на каждого ребёнка",
  "A child's data reaches Academorix AI only with a current yes in the Consent Centre. No decision means no.":
    "Данные ребёнка попадают в Academorix AI только при действующем «да» в Центре согласий. Нет решения — значит, нет.",
  "Not for athletes under 18": "Не для спортсменов младше 18 лет",
  "An athlete under 18 gets no Assistant of their own. Coaches and guardians may still use it, with the family's yes.":
    "У спортсмена младше 18 лет нет собственного Ассистента. Тренеры и родители по-прежнему могут им пользоваться — с согласия семьи.",
  "Never a verdict on a child": "Никаких вердиктов о ребёнке",
  "It never selects, rates or ranks a child on its own. It suggests, and a person decides.":
    "Он сам никогда не отбирает, не оценивает и не ранжирует ребёнка. Он предлагает, а решает человек.",
  "Where each part runs": "Где что выполняется",
  "Your records, the answers and the drafts are hosted here":
    "Ваши записи, ответы и черновики размещены здесь",
  Stored: "Хранение",
  "Requests processed by Anthropic's Claude API, not used to train models":
    "Запросы обрабатывает API Claude от Anthropic; они не используются для обучения моделей",
  Processed: "Обработка",
  "Processing by Anthropic in the United States is the one stated exception to keeping data in our hosting region. Nothing sent is used to train AI models, and every use is in the audit log with counts, never the text.":
    "Обработка компанией Anthropic в США — единственное заявленное исключение из хранения данных в нашем регионе размещения. Ничего из отправленного не используется для обучения моделей ИИ, а каждое использование записано в журнале аудита — в виде счётчиков, без текста.",
  "What it never reads": "Чего он никогда не читает",
  "Medical records and the medical card": "Медицинские записи и медицинская карта",
  "Safeguarding cases and concerns": "Случаи и обращения по защите детей",
  "Incident reports": "Отчёты об инцидентах",
  "Pickup people and their pictures": "Доверенные лица для забора ребёнка и их фото",
  "A child whose family hasn't allowed it": "Ребёнок, чья семья этого не разрешила",
  "Bank details and card numbers": "Банковские реквизиты и номера карт",
  "Anything outside the asker's role": "Всё, что вне роли спросившего",
  "Only what your academy already records, and only a fixed list of facts for each kind of request: sessions, attendance, assessments and, for billing questions, balances and invoices. Message text, safeguarding and medical records are never read.":
    "Только то, что ваша академия уже записывает, и только фиксированный список фактов для каждого типа запроса: занятия, посещаемость, оценки, а для вопросов об оплате — балансы и счета. Тексты сообщений, данные по защите детей и медицинские записи он не читает никогда.",
  "Only the person who asked. It uses the same permissions as the rest of Academorix, so a coach's brief covers their own teams.":
    "Только тот, кто спросил. Действуют те же права доступа, что и во всём Academorix, поэтому сводка тренера охватывает только его команды.",
  "No. Your data is hosted on Google Cloud in Doha, Qatar. If your academy turns on AI features, the questions and the records needed to answer them are processed by Anthropic's Claude API in the United States. Contact details and ID numbers are removed first.":
    "Нет. Ваши данные размещены в Google Cloud в Дохе (Катар). Если ваша академия включает функции ИИ, вопросы и записи, нужные для ответа, обрабатывает Claude API компании Anthropic в США. Контактные данные и номера документов предварительно удаляются.",
  "English, Arabic and Russian. Each person gets drafts in the language they use Academorix in.":
    "Английский, арабский и русский. Каждый получает черновики на том языке, на котором пользуется Academorix.",
  "We show you the Assistant on a practice academy set up with your sports, then answer your questions.":
    "Мы покажем вам Ассистента на учебной академии, настроенной под ваши виды спорта, и ответим на ваши вопросы.",
  "Safety and privacy": "Безопасность и конфиденциальность",
  Credits: "Кредиты",
  "Message text": "Текст сообщений",
  // Computed from the price book, like the document.
  [AI_PLANS_ANSWER]: `Все тарифы. В ${plan("starter")} — ${credits("starter")} кредитов в месяц, в ${plan("pro")} — ${credits("pro")}, в ${plan("business")} — ${credits("business")}, в ${plan("enterprise")} — ${credits("enterprise")}. Неиспользованные кредиты не переносятся, а дополнительные пакеты можно докупить.`,
  [`Extra packs: ${enPacks}`]: `Дополнительные пакеты: ${SIDEKICK_PACK_IDS.map((id, i) => (i === 0 ? `${packSize(id)} кредитов за ${packPrice(id)}` : `${packSize(id)} за ${packPrice(id)}`)).join(", ")}`,
  ...Object.fromEntries(
    ACADEMY_PLAN_IDS.map((p) => [
      enPlanPrice(p),
      `${ACADEMY_PLANS[p].priceFrom ? "от " : ""}${planPrice(p)}`,
    ]),
  ),

  // The journey (restored from the AI journey session)
  Chapters: "Главы",
  // SEO and hero
  "Academorix AI: assistant, agents and video for academies":
    "Academorix AI: ассистент, агенты и видео для академий",
  "How Academorix AI works at a sports academy: what it reads, what it removes, what it prepares and what it never does. A person approves what is saved or sent.":
    "Как Academorix AI работает в спортивной академии: что он читает, что убирает, что готовит и чего не делает никогда. Всё, что сохраняется или отправляется, утверждает человек.",
  "From the final whistle to the morning brief": "От финального свистка до утренней сводки",
  "Follow one training session through Academorix AI: what it reads, what it removes before anything leaves, what it has ready by morning and what it will never do. A person approves anything that is saved or sent.":
    "Проследите одну тренировку через Academorix AI: что он читает, что убирает до того, как данные уйдут наружу, что готовит к утру и чего не сделает никогда. Всё, что сохраняется или отправляется, утверждает человек.",
  "Personal data hosted in Doha, Qatar": "Персональные данные размещены в Дохе (Катар)",
  "Academorix AI in each sport": "Academorix AI в каждом виде спорта",
  "Pause the slides": "Остановить слайды",
  "Play the slides": "Запустить слайды",
  "Tuesday, 18:40. The under-11s finish training.":
    "Вторник, 18:40. Группа U11 заканчивает тренировку.",
  "Session notes for the under-11s": "Заметки к занятию группы U11",
  "14 of 16 attended. Zayd's first touch is much better; next, his weaker foot.":
    "Пришли 14 из 16. Первый контакт с мячом у Зайда стал намного лучше; следующий шаг: слабая нога.",
  "AI draft · check before sending": "Черновик ИИ · проверьте перед отправкой",
  "Thursday, 07:10. Lina's morning session at the pool.":
    "Четверг, 07:10. Утреннее занятие Лины в бассейне.",
  "Lina's week, for her family": "Неделя Лины: сводка для семьи",
  "3 of 3 sessions this week. Next: Saturday at 09:00, pool 1.":
    "3 из 3 занятий на этой неделе. Следующее: суббота, 09:00, бассейн 1.",
  "Weekly summary · written by Academorix AI": "Еженедельная сводка · написана Academorix AI",
  "Monday, 17:30. Kata practice in the dojo.": "Понедельник, 17:30. Отработка ката в додзё.",
  "Assessment wording for Hana": "Формулировка оценки для Ханы",
  "Suggested from Coach Yusuf's notes, on the karate scale. He decides what is saved.":
    "Предложено по заметкам тренера Юсуфа, по шкале карате. Что сохранить, решает он.",
  "AI suggestion · the coach decides": "Предложение ИИ · решает тренер",
  "Wednesday, 08:00. Before the first lesson.": "Среда, 08:00. Перед первым уроком.",
  "Coach Maya's brief for today": "Сводка тренера Майи на сегодня",
  "4 lessons on court 2. Two replies still missing for Saturday.":
    "4 урока на корте 2. На субботу ещё нет двух ответов.",
  "Ready at 08:00 · for coaches who ask for it":
    "Готова в 08:00 · для тренеров, которые её запросили",
  "Saturday, 09:00. Starts on the red track.": "Суббота, 09:00. Старты на красной дорожке.",
  "Player summary for Idris": "Сводка по Идрису",
  "11 of 12 sessions this term. 100m assessed last week.":
    "11 из 12 занятий в этом учебном периоде. Бег на 100 м оценён на прошлой неделе.",
  "Tuesday, 16:00. Beam session in the main hall.":
    "Вторник, 16:00. Занятие на бревне в главном зале.",
  "Session notes for the beam group": "Заметки к занятию группы на бревне",
  "Two new beam skills passed this week. Next: the same skills on the high beam.":
    "На этой неделе освоены два новых элемента на бревне. Дальше: те же элементы на высоком бревне.",
  "See it at work": "Посмотреть в работе",

  // The journey
  "Academorix AI at work": "Academorix AI в работе",
  "Scroll through one academy week with Academorix AI: what it reads, what it prepares, what it sees and what it never does.":
    "Пролистайте одну неделю академии вместе с Academorix AI: что он читает, что готовит, что видит и чего никогда не делает.",
  Cases: "Случаи",
  "Pause the cases": "Приостановить показ случаев",
  "Play the cases": "Запустить показ случаев",
  Step: "Шаг",
  Chapter: "Глава",
  "In detail": "Подробнее",

  // 01 The data engine
  "The data engine": "Движок данных",
  "Tuesday, 18:45": "Вторник, 18:45",
  "One request, followed through the engine": "Путь одного запроса через движок",
  "Coach Omar asks Sidekick to draft tonight's session notes from the register. This is everything that happens to that one request before he reads a word.":
    "Тренер Омар просит Sidekick подготовить по журналу заметки к сегодняшнему вечернему занятию. Вот всё, что происходит с этим одним запросом, прежде чем он прочитает хоть слово.",
  "Records in": "Записи на входе",
  "It starts from records your academy already keeps":
    "Всё начинается с записей, которые ваша академия уже ведёт",
  "The engine has no data of its own. Each kind of request has a short, fixed list of facts it may read, and it reads them through the same services the apps use.":
    "У движка нет собственных данных. Для каждого типа запроса есть короткий фиксированный список фактов, которые ему можно читать, и читает он их через те же сервисы, что и приложения.",
  "Sessions, attendance and assessments; balances and invoices only for billing questions":
    "Занятия, посещаемость и оценки; остатки и счета только для вопросов об оплате",
  "Children by first name, with age, team, squad role and shirt number":
    "Дети по имени, с возрастом, командой, ролью в составе и игровым номером",
  "Never read: safeguarding, medical, injury and incident records, or the text of any message":
    "Никогда не читаются: записи о защите детей, медицинские записи, записи о травмах и происшествиях, а также текст любых сообщений",
  "Never copied: contact details, exact dates of birth, register notes and documents":
    "Никогда не копируются: контактные данные, точные даты рождения, заметки в журнале и документы",
  "Who is asking": "Кто спрашивает",
  "It reads with the asker's own permissions": "Он читает с правами того, кто спрашивает",
  "The same question means something different from a coach, an owner or a guardian. The engine reads as the person asking, so it only sees what they could already open.":
    "Один и тот же вопрос значит разное, когда его задаёт тренер, владелец или родитель. Движок читает от имени спрашивающего, поэтому видит только то, что тот и так мог открыть.",
  "Every read goes through the same permission checks as the apps":
    "Каждое чтение проходит те же проверки прав, что и в приложениях",
  "Three layers that can only narrow: the academy's limits, the person's role, their own choices":
    "Три уровня, которые могут только сужать доступ: ограничения академии, роль человека и его собственный выбор",
  "Athletes under 18 do not use Academorix AI themselves":
    "Спортсмены младше 18 лет сами не пользуются Academorix AI",
  "Staff whose only roles are medical or safeguarding get no AI":
    "Сотрудники, у которых есть только медицинские роли или роли по защите детей, ИИ не получают",
  "Removed before it leaves": "Удаляется до отправки",
  "What is taken out before anything leaves Academorix":
    "Что убирается, прежде чем что-либо покинет Academorix",
  "Children whose family has not said yes to AI are left out. Email addresses and long numbers are replaced with placeholders in every part of the request, including what the engine looked up.":
    "Дети, чья семья не дала согласия на ИИ, исключаются. Адреса электронной почты и длинные номера заменяются заполнителями во всех частях запроса, включая то, что нашёл движок.",
  "A child is included only with their family's AI consent, checked on every request; no answer counts as no":
    "Ребёнок включается только с согласия его семьи на ИИ, и оно проверяется при каждом запросе; отсутствие ответа считается отказом",
  "Email addresses, phone, card and ID numbers and IBANs become placeholders":
    "Адреса электронной почты, номера телефонов, карт, документов и IBAN заменяются заполнителями",
  "Only a count of what was removed is kept, never the values":
    "Сохраняется только количество удалённого, а не сами значения",
  "When a family withdraws consent, the stored drafts about their child are deleted":
    "Когда семья отзывает согласие, сохранённые черновики о её ребёнке удаляются",
  "One gate": "Один шлюз",
  "Every request passes one gate": "Каждый запрос проходит через один шлюз",
  "Before a model sees anything, the gate checks that AI is switched on, that the academy has credits left and that the limits hold. Then it sends each step to a model sized for it.":
    "Прежде чем модель что-либо увидит, шлюз проверяет, что ИИ включён, что у академии остались кредиты и что лимиты соблюдены. Затем он отправляет каждый шаг модели подходящего размера.",
  "Three switches: the platform, the academy and each feature; off means no call at all":
    "Три переключателя: платформа, академия и каждая функция; если выключено, вызова нет вообще",
  "Up to 20 requests a minute per person and 600 an hour per academy":
    "До 20 запросов в минуту на человека и 600 в час на академию",
  "At most 6 steps and 60,000 tokens for one question":
    "Не больше 6 шагов и 60 000 токенов на один вопрос",
  "Short tasks, such as naming a conversation, use a smaller model; drafting uses the main one":
    "Короткие задачи, например название беседы, выполняет модель поменьше; черновики пишет основная",
  Checked: "Проверка",
  "Each draft is checked before anyone sees it":
    "Каждый черновик проверяется, прежде чем его кто-то увидит",
  "A draft that brings up health or safeguarding words the question did not contain, suggests a rating outside the sport's scale or answers in the wrong language is written again once. If it fails again, it is held back.":
    "Если в черновике появились слова о здоровье или защите детей, которых не было в вопросе, предложена оценка вне шкалы вида спорта или ответ написан не на том языке, он пишется заново один раз. Если и вторая попытка не проходит, черновик не показывается.",
  "Health and safeguarding words that were not in the question":
    "Слова о здоровье и защите детей, которых не было в вопросе",
  "Ratings must name a real attribute of the sport and fit its scale":
    "Оценка должна относиться к реальному атрибуту вида спорта и укладываться в его шкалу",
  "The language the person uses Academorix in: English, Arabic or Russian":
    "Язык, на котором человек пользуется Academorix: английский, арабский или русский",
  "A draft that is held back keeps no text":
    "От задержанного черновика не сохраняется никакого текста",
  "Draft out": "Черновик на выходе",
  "Out comes a draft, never a decision": "На выходе черновик, а не решение",
  "The session notes arrive as a draft marked as written by AI, next to the register they came from. Omar edits them, or doesn't. Nothing is saved or sent until he does.":
    "Заметки приходят черновиком с пометкой, что их написал ИИ, рядом с журналом, из которого они взяты. Омар правит их или оставляет как есть. Пока он сам этого не сделает, ничего не сохраняется и не отправляется.",
  "Marked as an AI draft to check, with the credits it used":
    "Помечен как черновик ИИ для проверки, с указанием потраченных кредитов",
  "It never rates, ranks or selects a child on its own":
    "Он никогда сам не оценивает, не ранжирует и не отбирает ребёнка",
  "Drafts are kept for 90 days, then deleted": "Черновики хранятся 90 дней, затем удаляются",
  "Each use is logged with ids and counts, never the text":
    "Каждое использование записывается с идентификаторами и количеством, без текста",

  // 02 Sidekick
  Sidekick: "Sidekick",
  "Wednesday, 08:00": "Среда, 08:00",
  "By morning, Sidekick has done the reading": "К утру Sidekick уже всё прочитал",
  "Sidekick is the assistant in the console and the apps. It does not wait for a question: it sums up, points at what needs a person and has the next step ready.":
    "Sidekick работает ассистентом в консоли и приложениях. Он не ждёт вопроса: подводит итоги, показывает, где нужен человек, и готовит следующий шаг.",
  "The brief": "Сводка",
  "A brief before the day starts": "Сводка до начала дня",
  "Omar's brief lists today's sessions and where they are, the replies still missing and one thing to plan for the week. He can ask for it any time, or have it ready every morning.":
    "В сводке Омара сегодняшние занятия и где они проходят, ответы, которых ещё нет, и одна задача, которую стоит запланировать на неделю. Он может запросить её в любой момент или получать готовой каждое утро.",
  "Today's sessions and places, and the replies still missing":
    "Сегодняшние занятия и места, а также ответы, которых ещё нет",
  "One thing to plan for the week": "Одна задача, которую стоит запланировать на неделю",
  "Ready at 08:00 UAE time for coaches who ask for it":
    "Готова в 08:00 по времени ОАЭ для тренеров, которые её запросили",
  "The notification only says the brief is ready; it never names a child":
    "Уведомление сообщает только, что сводка готова; имени ребёнка в нём нет никогда",
  "What needs you": "Что требует вашего участия",
  "It points at what needs a person": "Он показывает, где нужен человек",
  "For a coach: players who missed their last sessions and goals due a check-in. For a family: invoices due and sessions waiting for an answer.":
    "Тренеру: игроков, пропустивших последние занятия, и цели, по которым пора свериться. Семье: счета к оплате и занятия, которые ждут ответа.",
  "Only for the coach's own teams, or the family's own children":
    "Только по командам самого тренера или по детям самой семьи",
  "Counts and first names; notes and goal titles people wrote are never sent to the model":
    "Количество и имена; заметки и названия целей, написанные людьми, модели не передаются никогда",
  "Only children whose family allowed AI": "Только дети, чья семья разрешила ИИ",
  "Ready to approve": "Готово к утверждению",
  "The next step is prepared, one press away":
    "Следующий шаг уже подготовлен, осталось одно нажатие",
  "A note to the families of two players who missed sessions is drafted and waiting. Omar reads it, changes a word and sends it. Actions such as booking a session arrive as a card he approves.":
    "Черновик сообщения семьям двух игроков, пропустивших занятия, уже готов и ждёт. Омар читает его, меняет одно слово и отправляет. Действия вроде записи на занятие приходят карточкой, которую он утверждает.",
  "Actions arrive on a card Academorix builds; the model can never press it":
    "Действия приходят на карточке, которую формирует Academorix; модель нажать её не может",
  "One press approves; the approval works once and expires after 15 minutes":
    "Одно нажатие утверждает; утверждение срабатывает один раз и истекает через 15 минут",
  "A note goes out from the coach, with the academy's usual copy to guardians":
    "Сообщение уходит от имени тренера, с обычной для академии копией родителям",
  "A draft stays marked as AI until a person edits or approves it":
    "Черновик остаётся с пометкой ИИ, пока человек не отредактирует или не утвердит его",
  Answers: "Ответы",
  "Answers you can check": "Ответы, которые можно проверить",
  "Ask about a team, a player or a session, and point at it with @. Answers come back as blocks whose figures are read from your records, and when a question is unclear, Sidekick asks with a few choices.":
    "Спросите о команде, игроке или занятии и укажите их через @. Ответы приходят блоками, цифры в которых взяты из ваших записей, а если вопрос неясен, Sidekick уточняет, предлагая несколько вариантов.",
  "Figures in an answer come from your records, never from the model's own words":
    "Цифры в ответе берутся из ваших записей, а не из слов модели",
  "When a question is unclear, Sidekick offers two to six choices":
    "Если вопрос неясен, Sidekick предлагает от двух до шести вариантов",
  "Type @ to say which team, player or session you mean":
    "Введите @, чтобы указать, о какой команде, игроке или занятии речь",
  "Saved conversations are kept for 90 days": "Сохранённые беседы хранятся 90 дней",

  // 03 Agents
  Agents: "Агенты",
  Overnight: "Ночью",
  "Agents that stop where a decision starts":
    "Агенты, которые останавливаются там, где начинается решение",
  "Some work runs by itself: a few steps in a row, or on a schedule. It always runs as a person, with that person's access, and it waits for them before anything changes.":
    "Часть работы идёт сама: несколько шагов подряд или по расписанию. Она всегда выполняется от имени конкретного человека, с его доступом, и ждёт его, прежде чем что-либо изменить.",
  Steps: "Шаги",
  "It works in steps you can see": "Он работает шагами, которые видно",
  "Asked to remind the families about Saturday, Sidekick reads the fixture, the replies and the team list, one step at a time. Each step shows as it runs, and Omar can stop it.":
    "Получив просьбу напомнить семьям о субботе, Sidekick шаг за шагом читает данные о матче, ответы и состав команды. Каждый шаг виден по ходу выполнения, и Омар может его остановить.",
  "A closed list of tools: schedules, sessions, teams, children, the family week, billing and bookings":
    "Закрытый список инструментов: расписания, занятия, команды, дети, неделя семьи, оплата и записи",
  "Each tool reads as the person asking": "Каждый инструмент читает от имени спрашивающего",
  "At most 6 steps for one question, and a Stop button throughout":
    "Не больше 6 шагов на один вопрос и кнопка «Стоп» на всём протяжении",
  "Records reach the model as short handles, never as their ids":
    "Записи попадают к модели в виде коротких меток, а не своих идентификаторов",
  "On a schedule": "По расписанию",
  "Some of it runs before you wake up": "Что-то выполняется ещё до того, как вы проснётесь",
  "The coach brief is prepared at 08:00 UAE time, and the family summary every Sunday at 19:00, for the people who asked for them. Term reports are drafted for each coach to review.":
    "Сводка для тренера готовится в 08:00 по времени ОАЭ, а сводка для семьи каждое воскресенье в 19:00, для тех, кто их запросил. Черновики отчётов за учебный период готовятся для проверки каждым тренером.",
  "Each person opts in, in their own settings": "Каждый включает это сам, в своих настройках",
  "Runs with that person's access, read only":
    "Работает с доступом этого человека, только на чтение",
  "A family summary covers only children with AI consent":
    "Сводка для семьи охватывает только детей с согласием на ИИ",
  "Term report drafts go to the coach; nothing reaches a family until the coach shares it":
    "Черновики отчётов за учебный период уходят тренеру; семья ничего не получит, пока тренер не поделится",
  "Approve and record": "Утверждение и запись",
  "Nothing changes without a press, and every step is recorded":
    "Без нажатия ничего не меняется, и каждый шаг записывается",
  "Booking, sending or changing anything waits for a person. Some things AI never does at all. Every tool it runs is recorded, and families can see when AI read their child's records.":
    "Запись на занятие, отправка или любое изменение ждут человека. Некоторых вещей ИИ не делает вообще. Каждый запуск инструмента записывается, а семьи видят, когда ИИ читал записи их ребёнка.",
  "Each person chooses: AI may only read, or must ask first (the default)":
    "Каждый выбирает сам: ИИ может только читать или должен сначала спросить (по умолчанию)",
  "Never: pay, delete, send on your behalf or change permissions":
    "Никогда: платить, удалять, отправлять от вашего имени или менять права доступа",
  "Every tool run is in the audit log, with ids and never the content":
    "Каждый запуск инструмента попадает в журнал аудита, с идентификаторами и без содержимого",
  "Guardians see each time AI read their child's records: who asked, when and for what":
    "Родители видят каждый случай, когда ИИ читал записи их ребёнка: кто спросил, когда и зачем",

  // 04 Vision
  Vision: "Видеоанализ",
  "Saturday, 10:30": "Суббота, 10:30",
  "Saturday's match, read from the video": "Субботний матч, разобранный по видео",
  "The match is filmed from the side of the pitch and uploaded. The vision system follows the players and the ball, never faces, and turns the game into numbers a coach checks.":
    "Матч снимают с бровки и загружают. Система видеоанализа следит за игроками и мячом, но не за лицами, и превращает игру в цифры, которые проверяет тренер.",
  Detect: "Распознавание",
  "It follows players and the ball, never faces": "Следит за игроками и мячом, но не за лицами",
  "Each player and the ball is found and followed through the match. Who is who comes from shirt numbers and the coach's confirmation, and only players whose family allowed video are named.":
    "Каждого игрока и мяч система находит и ведёт весь матч. Кто есть кто, определяется по игровым номерам и подтверждению тренера, а по имени называются только игроки, чья семья разрешила видео.",
  "No faces, no face recognition, no stored frames or crops":
    "Никаких лиц, никакого распознавания лиц, никаких сохранённых кадров и фрагментов",
  "Players named only with their family's video consent; opponents stay anonymous":
    "Игроки называются по имени только с согласия семьи на видео; соперники остаются анонимными",
  "Video is analysed on our own servers, and no frame is sent to a language model":
    "Видео анализируется на наших серверах, и ни один кадр не передаётся языковой модели",
  "The raw video is deleted after 30 days": "Исходное видео удаляется через 30 дней",
  Measure: "Измерение",
  "From tracks to numbers a coach approves": "От траекторий к цифрам, которые утверждает тренер",
  "Distance, high-speed running, top speed, sprints, passes and shots, each with how sure the system is. The coach reviews them first; a family sees only their own child's approved numbers.":
    "Дистанция, бег на высокой скорости, максимальная скорость, рывки, передачи и удары, и у каждого показателя указано, насколько система уверена. Сначала их проверяет тренер; семья видит только утверждённые цифры своего ребёнка.",
  "Every number carries a confidence": "У каждой цифры есть уровень уверенности",
  "A family sees a number only when the coach approved it and its confidence is 0.7 or higher":
    "Семья видит цифру, только если тренер её утвердил и уверенность не ниже 0,7",
  "Minutes on the pitch and a heat map for each player, for the coach":
    "Минуты на поле и тепловая карта каждого игрока для тренера",
  "Positions and numbers only, never a picture of a player":
    "Только позиции и цифры, никогда изображение игрока",
  Highlights: "Лучшие моменты",
  "Highlight clips with everyone else blurred":
    "Нарезки лучших моментов, где все остальные размыты",
  "A reel for one player keeps only that player in view. Everyone else is blurred, and a clip that would show anyone else is not made at all.":
    "В нарезке для одного игрока виден только он. Все остальные размыты, а фрагмент, в котором был бы виден кто-то ещё, не создаётся вовсе.",
  "Only coach-confirmed players with video consent stay visible":
    "Видимыми остаются только игроки, подтверждённые тренером и с согласием на видео",
  "No sound": "Без звука",
  "A coach approves each reel before the family sees it":
    "Тренер утверждает каждую нарезку, прежде чем её увидит семья",
  "Withdrawing consent deletes the reels": "При отзыве согласия нарезки удаляются",
  Suggest: "Предложение",
  "Measured data becomes a suggestion, not a rating":
    "Измерения становятся предложением, а не оценкой",
  "After three matches, the measured top speed suggests a change on the player card. With a Footbar sensor, training data does the same. The coach approves, and nothing reaches the card until the coach saves it.":
    "После трёх матчей измеренная максимальная скорость подсказывает изменение в карточке игрока. С датчиком Footbar то же делают данные тренировок. Тренер утверждает, и в карточку ничего не попадает, пока он не сохранит изменения.",
  "A fixed rule turns measurements into suggestions; no language model decides":
    "Измерения превращает в предложения фиксированное правило; никакая языковая модель не решает",
  "Footbar data for football, with a guardian's consent":
    "Данные Footbar для футбола, с согласия родителя",
  "Approving fills in the coach's assessment; saving it updates the card":
    "Утверждение заполняет оценку тренера; её сохранение обновляет карточку",
  "Families see the saved card, never a suggestion":
    "Семьи видят сохранённую карточку, но никогда не предложение",

  // 05 Your controls
  "Your controls": "Ваши настройки",
  "Any time": "В любое время",
  "Your academy sets the limits": "Ваша академия задаёт границы",
  "An owner or admin decides how much AI the academy uses, which parts are on and who can use what. Families can see every time AI read their child's records.":
    "Владелец или администратор решает, сколько ИИ использует академия, какие части включены и кто чем может пользоваться. Семьи видят каждый случай, когда ИИ читал записи их ребёнка.",
  "Credits on every plan, and a cap you choose":
    "Кредиты на каждом тарифе и лимит, который выбираете вы",
  "Every plan includes Sidekick credits each month: {credits.starter} on Starter, {credits.pro} on Pro, {credits.business} on Business and {credits.enterprise} on Enterprise. Match video has its own allowance, in hours.":
    "В каждый тариф входят ежемесячные кредиты Sidekick: Starter {credits.starter}, Pro {credits.pro}, Business {credits.business} и Enterprise {credits.enterprise}. У видео матчей свой лимит, в часах.",
  "{credits.trial} credits during the free trial":
    "Кредитов на бесплатный пробный период: {credits.trial}",
  "Match video: {video.starter}, {video.pro}, {video.business} or {video.enterprise} hours of footage a month, by plan":
    "Видео матчей: {video.starter}, {video.pro}, {video.business} или {video.enterprise} ч записи в месяц, в зависимости от тарифа",
  "Alerts at 80% and 100%, in the app and by email":
    "Оповещения при 80% и 100%, в приложении и по электронной почте",
  "A monthly cap for the academy, and one for each member":
    "Месячный лимит для академии и для каждого участника",
  "Unused credits do not roll over": "Неиспользованные кредиты не переносятся",
  Switches: "Переключатели",
  "On and off, part by part": "Включение и выключение по частям",
  "One switch turns Academorix AI off for the whole academy. Smaller switches turn off one part, such as scheduled briefs or billing answers for families. Everything else keeps working.":
    "Один переключатель выключает Academorix AI для всей академии. Отдельные переключатели выключают одну часть, например сводки по расписанию или ответы об оплате для семей. Всё остальное продолжает работать.",
  "An owner or admin reads a short notice before switching AI on":
    "Перед включением ИИ владелец или администратор читает короткое уведомление",
  "Separate switches for chat, billing answers, Coach Studio, scheduled briefs, on-screen help and guides":
    "Отдельные переключатели для чата, ответов об оплате, Студии тренера, сводок по расписанию, подсказок на экране и руководств",
  "Switching AI off stops every call at once": "Выключение ИИ сразу останавливает все вызовы",
  People: "Люди",
  "Who can use what, and who looked": "Кто чем пользуется и кто что смотрел",
  "Each person chooses how much Sidekick may do for them. Guardians get a line in their access log every time AI read their child's records: who asked, when and for what.":
    "Каждый сам решает, сколько Sidekick может делать за него. Каждый раз, когда ИИ читает записи ребёнка, у родителей появляется строка в журнале доступа: кто спросил, когда и зачем.",
  "Read only, or ask first (the default)": "Только чтение или сначала спросить (по умолчанию)",
  "The academy can narrow what members choose, never widen it":
    "Академия может сузить выбор участников, но не расширить",
  "The access log names what was read: attendance, profile, goals, schedule, billing, progress or a term report":
    "В журнале доступа указано, что было прочитано: посещаемость, профиль, цели, расписание, оплата, прогресс или отчёт за учебный период",

  // 06 Safety and privacy
  Always: "Всегда",
  "Safety and privacy, plainly": "Безопасность и конфиденциальность простыми словами",
  "These hold on every plan, for every academy, in every step above.":
    "Это действует на каждом тарифе, для каждой академии и на каждом шаге выше.",
  "Where data lives": "Где хранятся данные",
  "Hosted in Doha, Qatar, with one exception for AI processing":
    "Данные размещены в Дохе (Катар), с одним исключением для обработки ИИ",
  "Personal data is hosted on Google Cloud in Doha, Qatar, moving to the UAE {{opensOn:uae}}. AI processing in the EU or US is the one exception: requests go to Anthropic's Claude API in the United States, and nothing is used to train AI models.":
    "Персональные данные размещены в Google Cloud в Дохе (Катар), перенос в ОАЭ {{opensOn:uae}}. Единственное исключение: обработка ИИ в ЕС или США. Запросы идут в Claude API компании Anthropic в США, и ничего не используется для обучения моделей ИИ.",
  "AI requests processed by Anthropic in the United States, the one exception":
    "Запросы к ИИ обрабатывает Anthropic в США: это единственное исключение",
  "Match video analysed on our own servers": "Видео матчей анализируется на наших серверах",
  Never: "Никогда",
  "What Academorix AI never does": "Чего Academorix AI не делает никогда",
  "It never reads safeguarding or medical records or the text of messages. It never decides anything about a child. It never looks at faces. It never acts without a press.":
    "Он никогда не читает записи о защите детей, медицинские записи и текст сообщений. Никогда ничего не решает о ребёнке. Никогда не смотрит на лица. Никогда не действует без нажатия человека.",
  "No safeguarding, medical, injury or incident records":
    "Никаких записей о защите детей, медицинских записей, записей о травмах и происшествиях",
  "No AI for athletes under 18 using it themselves":
    "Спортсмены младше 18 лет сами ИИ не пользуются",
  "No change, booking or message without a person's approval":
    "Никаких изменений, записей на занятия и сообщений без утверждения человеком",
  "What is kept": "Что хранится",
  "What is kept, and for how long": "Что хранится и как долго",
  "AI drafts and saved conversations are deleted after 90 days. Raw match video goes after 30 days. Usage counts are kept for 13 months, then without the person's name.":
    "Черновики ИИ и сохранённые беседы удаляются через 90 дней. Исходное видео матчей удаляется через 30 дней. Счётчики использования хранятся 13 месяцев, затем уже без имени человека.",
  "The audit log records ids and counts, never what was written":
    "Журнал аудита хранит идентификаторы и количество, но не то, что было написано",
  "Everything is erased with the member or the academy":
    "Всё стирается вместе с участником или академией",

  // The stage: the engine
  "Session notes · Under-11s": "Заметки к занятию · U11",
  Sessions: "Занятия",
  Assessments: "Оценки",
  "Balances and invoices": "Остатки и счета",
  "What Omar typed": "Что ввёл Омар",
  "Never read": "Не читается никогда",
  Engine: "Движок",
  "Coach Omar · Under-11s": "Тренер Омар · U11",
  "Other teams: not his to read": "Другие команды: ему недоступны",
  "Left out": "Исключены",
  "No AI consent · 2 children": "Нет согласия на ИИ · 2 ребёнка",
  "Platform on": "Платформа: вкл.",
  "Academy on": "Академия: вкл.",
  "Session notes on": "Заметки к занятию: вкл.",
  "Smaller model · short tasks": "Модель поменьше · короткие задачи",
  "Main model · drafting": "Основная модель · черновики",
  "Credits and limits checked": "Кредиты и лимиты проверены",
  "Health words": "Слова о здоровье",
  Ratings: "Оценки",
  "Written again once": "Переписан один раз",
  "Session notes": "Заметки к занятию",
  "Under-11s · Tuesday": "U11 · вторник",
  "14 of 16 players attended.": "Пришли 14 из 16 игроков.",
  "Passing under pressure improved in the second drill.":
    "Во втором упражнении стал лучше пас под давлением.",
  "Zayd: a much better first touch. Next: his weaker foot.":
    "Зайд: первый контакт с мячом намного лучше. Дальше: слабая нога.",
  "AI draft · check before sending · 3 credits":
    "Черновик ИИ · проверьте перед отправкой · 3 кредита",
  Edit: "Изменить",
  "Use the notes": "Использовать заметки",

  // The stage: Sidekick
  "Good morning, Omar": "Доброе утро, Омар",
  "17:00 · Under-11s · Pitch 2": "17:00 · U11 · поле 2",
  "18:30 · Under-9s · Pitch 1": "18:30 · U9 · поле 1",
  "3 replies still missing for Saturday": "На субботу ещё нет 3 ответов",
  "Plan this week: first touch under pressure":
    "План на неделю: первый контакт с мячом под давлением",
  "Needs you": "Нужно ваше участие",
  "2 players missed their last two sessions": "2 игрока пропустили два последних занятия",
  "4 goals due a check-in this week": "По 4 целям на этой неделе пора свериться",
  "Note to 2 families about missed sessions": "Сообщение 2 семьям о пропущенных занятиях",
  Send: "Отправить",
  "How did attendance go this month?": "Какая посещаемость в этом месяце?",
  "@Under-11s": "@U11",
  "attendance across 12 sessions": "посещаемость за 12 занятий",
  "Compare with:": "Сравнить с:",
  "Last month": "прошлым месяцем",
  "Same month last year": "тем же месяцем прошлого года",
  "Ask Sidekick": "Спросить Sidekick",

  // The stage: agents
  "Reminder for Saturday's match": "Напоминание о субботнем матче",
  "Read Saturday's fixture": "Прочитаны данные о субботнем матче",
  "Read the replies so far": "Прочитаны ответы на текущий момент",
  "Read the team list": "Прочитан состав команды",
  "Drafting the reminder": "Готовится напоминание",
  "Ask Omar to approve": "Запросить утверждение у Омара",
  Stop: "Стоп",
  "UAE time": "Время ОАЭ",
  "Coach brief, every day": "Сводка для тренера, каждый день",
  "Family summary, Sundays": "Сводка для семьи, по воскресеньям",
  "Your brief is ready": "Ваша сводка готова",
  "Waiting for you": "Ждёт вас",
  "Send the reminder to 14 families?": "Отправить напоминание 14 семьям?",
  "Not now": "Не сейчас",
  Approve: "Утвердить",
  "Never, whatever the settings": "Никогда, при любых настройках",
  "Send on your behalf": "Отправка от вашего имени",
  "Change permissions": "Изменение прав доступа",
  "08:02 Sidekick read the fixture and the replies (ids only)":
    "08:02 Sidekick прочитал данные о матче и ответы (только идентификаторы)",
  "Family access log: Academorix AI read attendance for Coach Omar":
    "Журнал доступа семьи: Academorix AI прочитал посещаемость для тренера Омара",

  // The stage: vision
  "Bibs 7": "Манишки 7",
  "Navy 4": "Синие 4",
  "Bibs 3": "Манишки 3",
  "Bibs 9": "Манишки 9",
  "Navy 11": "Синие 11",
  Ball: "Мяч",
  "No faces · no face recognition": "Без лиц · без распознавания лиц",
  "The match, event by event": "Матч по событиям",
  "Distance 1.8 km": "Дистанция 1,8 км",
  "Top speed 19.6 km/h": "Макс. скорость 19,6 км/ч",
  "Sprints 7": "Рывки 7",
  "Waiting for the coach": "Ждёт тренера",
  "Kept: video consent": "Оставлен: есть согласие на видео",
  "Everyone else blurred": "Все остальные размыты",
  "4 clips · no sound": "4 фрагмента · без звука",
  "The coach approves the reel": "Нарезку утверждает тренер",
  "Top speed, last three matches": "Максимальная скорость, последние три матча",
  "Match 1 · 18.9 km/h": "Матч 1 · 18,9 км/ч",
  "Match 2 · 19.4 km/h": "Матч 2 · 19,4 км/ч",
  "Match 3 · 19.6 km/h": "Матч 3 · 19,6 км/ч",
  "Suggested for Zayd's player card": "Предложение для карточки игрока Зайда",
  Pace: "Скорость",
  "From match video and Footbar": "По видео матчей и данным Footbar",
  "Waiting for Coach Omar": "Ждёт тренера Омара",
  "Added to the assessment": "Добавлено в оценку",

  // The stage: controls
  "Sidekick credits a month": "Кредиты Sidekick в месяц",
  "Starter · {credits.starter}": "Starter · {credits.starter}",
  "Pro · {credits.pro}": "Pro · {credits.pro}",
  "Business · {credits.business}": "Business · {credits.business}",
  "Enterprise · {credits.enterprise}": "Enterprise · {credits.enterprise}",
  "This month on Pro: 612 used": "В этом месяце на Pro: использовано 612",
  "Alert at 80%": "Оповещение при 80%",
  Chat: "Чат",
  "Billing answers for families": "Ответы об оплате для семей",
  "Scheduled briefs": "Сводки по расписанию",
  "On-screen help": "Подсказки на экране",
  Guides: "Руководства",
  On: "Вкл.",
  Off: "Выкл.",
  "What Sidekick may do for me": "Что Sidekick может делать за меня",
  "Read only": "Только чтение",
  "Ask first": "Сначала спросить",
  "Access log · Zayd": "Журнал доступа · Зайд",
  "Today 08:02 · AI read attendance · for Coach Omar":
    "Сегодня 08:02 · ИИ прочитал посещаемость · для тренера Омара",
  "Tuesday 18:45 · AI read attendance · for Coach Omar":
    "Вторник 18:45 · ИИ прочитал посещаемость · для тренера Омара",
  "Monday 16:10 · AI read goals · for Coach Omar":
    "Понедельник 16:10 · ИИ прочитал цели · для тренера Омара",
  "Sunday 19:00 · AI read the schedule · weekly summary":
    "Воскресенье 19:00 · ИИ прочитал расписание · еженедельная сводка",
  "Last week · AI read progress · term report":
    "На прошлой неделе · ИИ прочитал прогресс · отчёт за учебный период",

  // The stage: safety
  "AI processing": "Обработка ИИ",
  "EU or US: the one exception": "ЕС или США: единственное исключение",
  "Not used to train models": "Не используется для обучения моделей",
  Request: "Запрос",
  "Safeguarding records": "Записи о защите детей",
  "Medical records": "Медицинские записи",
  "Injury and incident reports": "Отчёты о травмах и происшествиях",
  "Faces in video": "Лица на видео",
  "AI drafts · 90 days": "Черновики ИИ · 90 дней",
  "Saved conversations · 90 days": "Сохранённые беседы · 90 дней",
  "Raw match video · 30 days": "Исходное видео матчей · 30 дней",
  "Usage counts · 13 months, then without names":
    "Счётчики использования · 13 месяцев, затем без имён",
  "Yes. Every AI feature on this page is part of every plan from day one. An owner or admin reads a short notice and switches it on for the academy, and can switch it off at any time.":
    "Да. Все функции ИИ на этой странице входят в каждый тариф с первого дня. Владелец или администратор читает короткое уведомление и включает ИИ для академии, а выключить его можно в любой момент.",
  "Academorix AI is the Assistant at the heart of the console: ask it about your academy, or tell it what to do. It proposes, you approve. Follow one training session to see what it reads, what it removes before anything leaves, what it has ready by morning and what it will never do.":
    "Academorix AI — ассистент в сердце консоли: спросите его о вашей академии или скажите, что сделать. Он предлагает, вы утверждаете. Проследите одну тренировку: что он читает, что убирает, прежде чем что-либо уйдёт, что готово к утру и чего он не сделает никогда.",
  "At the heart of the console": "В сердце консоли",
  "Ask it, or tell it what to do": "Спросите его или скажите, что сделать",
  "The Assistant sits at the heart of the console. Ask it about your academy, or tell it what to do: it proposes, you approve.":
    "Ассистент — в сердце консоли. Спросите его о вашей академии или скажите, что сделать: он предлагает, вы утверждаете.",
  "Ask about your own records": "Спросите о своих записях",
  "Who owes what, who missed a session, what is due this week. Every answer lists the records it used.":
    "Кто что должен, кто пропустил занятие, что нужно на этой неделе. В каждом ответе перечислены записи, на которые он опирается.",
  "Tell it what to do": "Скажите, что сделать",
  "It prepares reminders, messages and bookings, and waits for your yes before anything is saved or sent.":
    "Он готовит напоминания, сообщения и бронирования и ждёт вашего «да», прежде чем что-либо будет сохранено или отправлено.",
  "It works as you": "Работает от вашего имени",
  "It sees only what your role may see, and every change it makes is recorded.":
    "Он видит только то, что разрешено вашей роли, и каждое его изменение записывается.",
  "Never: pay, delete, send without your yes or change permissions.":
    "Никогда: платить, удалять, отправлять без вашего «да» или менять права доступа.",
  'The Assistant answering "Who in U12 Girls hasn\'t paid for November?": three of the 14 athletes owe AED 1,125.00 in total, one athlete is left out because her family has not allowed the Assistant, and a reminder draft waits for a yes':
    "Ассистент отвечает на вопрос «Кто из группы U12 (девочки) не оплатил ноябрь?»: три из 14 спортсменок должны в сумме AED 1,125.00, одна спортсменка исключена, потому что её семья не разрешила Ассистента, а черновик напоминания ждёт подтверждения",
  "An answer with its figures and records, and a draft that waits for your yes.":
    "Ответ с цифрами и записями и черновик, который ждёт вашего «да».",
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {
  "What comes out the other end": "на выходе",
  "A yes for every child it reads": "Согласие",
  "From the final whistle to the morning brief": "утренней сводки",
  "Academorix AI at work": "в работе",
  "One request, followed through the engine": "движок",
  "By morning, Sidekick has done the reading": "всё прочитал",
  "Agents that stop where a decision starts": "решение",
  "Saturday's match, read from the video": "по видео",
  "Your academy sets the limits": "границы",
  "Safety and privacy, plainly": "простыми словами",
  "Ask it, or tell it what to do": "скажите, что сделать",
};
