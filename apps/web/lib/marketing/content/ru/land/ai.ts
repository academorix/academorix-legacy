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
const n = (v: number) => v.toLocaleString("ru-RU");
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
const plan = (p: AcademyPlanId) => ACADEMY_PLANS[p].name;
void plan;

/** "500 credits for AED 49.00, 2,000 for AED 169.00, …" (English, as the document builds it). */
const enPacks = SIDEKICK_PACK_IDS.map((id, i) =>
  i === 0
    ? `${en(SIDEKICK_PACKS[id].credits)} credits for ${packPrice(id)}`
    : `${en(SIDEKICK_PACKS[id].credits)} for ${packPrice(id)}`,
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
  "Stored in the UAE. Requests are processed outside the UAE by a listed sub-processor, in the United States or the European Union":
    "Хранится в ОАЭ. Запросы обрабатываются за пределами ОАЭ указанным субпроцессором — в США или Европейском союзе",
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
  "Every plan includes AI credits each month. A typical answer uses 2 or 3 credits, and the 15-day trial includes credits too.":
    "Каждый тариф включает ИИ-кредиты на месяц. Обычный ответ расходует 2–3 кредита, и 15-дневный пробный период тоже включает кредиты.",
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
  "Your records, the answers and the drafts are stored here":
    "Здесь хранятся ваши записи, ответы и черновики",
  Stored: "Хранение",
  "Requests processed by Anthropic's Claude API, not used to train models":
    "Запросы обрабатывает API Claude от Anthropic; они не используются для обучения моделей",
  Processed: "Обработка",
  "Amazon Bedrock in Sweden, if Academorix switches to it":
    "Amazon Bedrock в Швеции, если Academorix перейдёт на него",
  "Processing outside the UAE is the one stated exception to UAE storage. Nothing sent is used to train AI models, and every use is in the audit log with counts, never the text.":
    "Обработка за пределами ОАЭ — единственное заявленное исключение из хранения в ОАЭ. Ничего из отправленного не используется для обучения моделей ИИ, а каждое использование записано в журнале аудита — в виде счётчиков, без текста.",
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
  "No. Your data is stored in the UAE. Requests are processed outside the UAE by Anthropic's Claude API in the United States, or by Amazon Bedrock in the EU if Academorix switches to it. Contact details and ID numbers are removed first.":
    "Нет. Ваши данные хранятся в ОАЭ. Запросы обрабатываются за пределами ОАЭ через API Claude от Anthropic в США или через Amazon Bedrock в ЕС, если Academorix перейдёт на него. Контактные данные и номера документов предварительно удаляются.",
  "English, Arabic and Russian. Each person gets drafts in the language they use Academorix in.":
    "Английский, арабский и русский. Каждый получает черновики на том языке, на котором пользуется Academorix.",
  "We show you the Assistant on a practice academy set up with your sports, then answer your questions.":
    "Мы покажем вам Ассистента на учебной академии, настроенной под ваши виды спорта, и ответим на ваши вопросы.",
  "Safety and privacy": "Безопасность и конфиденциальность",
  Credits: "Кредиты",
  "Message text": "Текст сообщений",
  // Computed from the price book, like the document.
  [AI_PLANS_ANSWER]: `Все тарифы. В ${plan("starter")} — ${credits("starter")} кредитов в месяц, в ${plan("pro")} — ${credits("pro")}, в ${plan("business")} — ${credits("business")}, в ${plan("enterprise")} — ${credits("enterprise")}. Неиспользованные кредиты не переносятся, а дополнительные пакеты можно докупить.`,
  [`Extra packs: ${enPacks}`]: `Дополнительные пакеты: ${SIDEKICK_PACK_IDS.map((id, i) => (i === 0 ? `${n(SIDEKICK_PACKS[id].credits)} кредитов за ${packPrice(id)}` : `${n(SIDEKICK_PACKS[id].credits)} за ${packPrice(id)}`)).join(", ")}`,
  ...Object.fromEntries(
    ACADEMY_PLAN_IDS.map((p) => [
      enPlanPrice(p),
      `${ACADEMY_PLANS[p].priceFrom ? "от " : ""}${price(ACADEMY_PLANS[p].monthlyPriceMinor)}`,
    ]),
  ),
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {
  "Eight phases, from data in to data out": "на выходе",
  "What comes out the other end": "на выходе",
  "A yes for every child it reads": "Согласие",
};
