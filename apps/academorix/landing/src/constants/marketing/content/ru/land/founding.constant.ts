/**
 * Russian for the "founding" area of the 2026-11 redesign. See `../index.ts` for the voice and the
 * rules. Only strings no other part of the dictionary has: the same English text never gets two
 * translations.
 */
export const STRINGS: Record<string, string> = {
  // Meta
  "Be one of our first {{plan:founding.founding_2026.max_grants}} academies: {{plan:founding.founding_2026.lock_months}} months free on Pro, no card needed. Then the Pro list price; we ask for a card {{plan:founding.founding_2026.notice_days}} days before the first charge.":
    "Станьте одной из первых {{plan:founding.founding_2026.max_grants}} академий: {{plan:founding.founding_2026.lock_months}} месяцев Pro бесплатно, без карты. Затем Pro по прайсу; карту мы попросим за {{plan:founding.founding_2026.notice_days}} дней до первого списания.",

  // Hero
  "Be one of our first {places} academies": "Станьте одной из первых {places} академий",
  "Run your academy on Academorix from the start, with {months} months of the {plan} plan free.":
    "Управляйте академией в Academorix с самого начала: {months} месяцев тарифа {plan} бесплатно.",
  "{places} places": "{places} мест",
  "{months} months of {plan} free, with nothing charged until then":
    "{months} месяцев {plan} бесплатно, до этого ничего не списывается",
  "Then the {plan} list price, with {noticeDays} days' notice before the first charge":
    "Затем {plan} по прайсу, с уведомлением за {noticeDays} дней до первого списания",
  "At most {places} academies: the first to sign up":
    "Не больше {places} академий: первые, кто зарегистрируется",
  "Compare the plans": "Сравнить тарифы",
  "months free on {plan}": "месяцев бесплатно на {plan}",
  "Then {list} a month, excluding VAT": "Затем {list} в месяц, без НДС",
  "Free for": "Бесплатно",
  "{months} months from the day you create your academy":
    "{months} месяцев со дня создания академии",
  "{list} a month, monthly or yearly": "{list} в месяц, с оплатой помесячно или за год",
  Notice: "Уведомление",
  "{noticeDays} days before the first charge": "За {noticeDays} дней до первого списания",
  "Sign up, no card needed": "Регистрация, без карты",
  "{left} of {places} places left": "Осталось {left} из {places} мест",
  "Counted by our system": "Считает наша система",
  "No card needed. We ask for one {noticeDays} days before the first charge.":
    "Карта не нужна. Мы попросим её за {noticeDays} дней до первого списания.",
  "Evening session": "Вечернее занятие",
  "Swim school lanes": "Дорожки школы плавания",
  "Indoor court": "Крытая площадка",
  "Academies like yours": "Академии, похожие на вашу",

  // Closed states
  Closed: "Закрыто",
  "All {places} founding places are taken": "Все {places} мест для основателей заняты",
  "Thank you to the academies that joined. New academies start with the free trial, and {plan} is at its list price of {list} a month.":
    "Спасибо академиям, которые присоединились. Новые академии начинают с бесплатного пробного периода, а {plan} теперь по прайсу {list} в месяц.",
  "Already invited?": "Уже получили приглашение?",
  "An invitation you received before the places ran out still works. Create your academy from it as usual.":
    "Приглашение, полученное до того, как места закончились, по-прежнему действует. Создайте по нему академию как обычно.",
  "Founding academies keep their {months} free months in full.":
    "Академии-основатели сохраняют все свои {months} бесплатных месяцев.",

  // Announcement bar and pricing callout
  Founding: "Основатели",
  "Founding academies: {months} months free on {plan}, no card needed.":
    "Академии-основатели: {months} месяцев {plan} бесплатно, без карты.",
  "{left} places left.": "Осталось мест: {left}.",
  "See the offer": "Посмотреть предложение",
  Announcement: "Объявление",
  "Dismiss the founding academies announcement": "Скрыть объявление об академиях-основателях",
  "{months} months free on {plan}": "{months} месяцев {plan} бесплатно",
  "No card needed, then the list price with {noticeDays} days' notice.":
    "Без карты, затем цена по прайсу с уведомлением за {noticeDays} дней.",

  // What you get
  "What you get": "Что вы получаете",
  "What founding academies get": "Что получают академии-основатели",
  "Only what we can promise today. Nothing here depends on features still to come.":
    "Только то, что мы можем обещать сегодня. Ничто здесь не зависит от функций, которых ещё нет.",
  "{months} months of {plan} free": "{plan} бесплатно {months} месяцев",
  "Nothing is charged during the free months. Then {plan} is at its list price of {list} a month. Prices exclude VAT.":
    "В бесплатные месяцы ничего не списывается. Затем {plan} стоит по прайсу: {list} в месяц. Цены указаны без НДС.",
  "The whole {plan} plan": "Весь тариф {plan}",
  "{athletes} athletes, {branches} branches, {staff} staff logins, {credits} AI credits a month, {storage} GB of storage and chat support.":
    "{athletes} спортсменов, {branches} филиалов, {staff} учётных записей сотрудников, {credits} ИИ-кредитов в месяц, {storage} ГБ хранилища и поддержка в чате.",
  "No card to start": "Без карты для старта",
  "Create your academy and, while places remain, it is a founding academy at once. No invitation, no code to type.":
    "Создайте академию, и пока есть места, она сразу становится академией-основателем. Без приглашения и без кода.",
  "A card only before the first charge": "Карта — только перед первым списанием",
  "We ask for a card {noticeDays} days before your free months end. Without one, nothing is charged: the academy turns read-only until you choose a plan.":
    "Мы попросим карту за {noticeDays} дней до конца бесплатных месяцев. Без неё ничего не списывается: академия переходит в режим только для чтения, пока вы не выберете тариф.",
  "Then monthly or yearly": "Затем помесячно или за год",
  "After the free months, {plan} is billed at its list price in your currency, monthly or yearly. Yearly billing keeps its {freeMonths} months free.":
    "После бесплатных месяцев {plan} оплачивается по прайсу в вашей валюте, помесячно или за год. Годовая оплата по-прежнему даёт {freeMonths} мес. бесплатно.",
  "Your data in Milan, Italy": "Ваши данные в Милане (Италия)",
  "The plan step in set-up: Pro with your founding offer, {{plan:founding.founding_2026.lock_months}} months free before the first charge":
    "Шаг выбора тарифа при настройке: Pro с вашим предложением для основателей, {{plan:founding.founding_2026.lock_months}} месяцев бесплатно до первого списания",
  "The plan step shows your free months as soon as you create your academy, before you pay anything.":
    "Шаг выбора тарифа показывает ваши бесплатные месяцы сразу после создания академии, до любой оплаты.",

  // Terms
  "The plain terms": "Условия простыми словами",
  "No small print": "Без мелкого шрифта",
  "Everything that applies to the founding offer, in one list. It is the same list our system enforces.":
    "Всё, что относится к предложению для основателей, в одном списке. Это тот же список, который применяет наша система.",
  "Free.": "Бесплатно.",
  "Nothing is charged for the {plan} plan during the free months.":
    "За тариф {plan} в бесплатные месяцы ничего не списывается.",
  "How long": "Срок",
  "{months} months": "{months} месяцев",
  "from the day you create your academy.": "со дня создания академии.",
  "After {months} months": "Через {months} месяцев",
  "{plan} moves to its list price of {list} a month.": "{plan} переходит на прайс: {list} в месяц.",
  "Prices exclude VAT. We ask for a card {noticeDays} days before the first charge. Without one, nothing is charged and the academy turns read-only.":
    "Цены указаны без НДС. Мы попросим карту за {noticeDays} дней до первого списания. Без неё ничего не списывается, и академия переходит в режим только для чтения.",
  "Monthly or yearly.": "Помесячно или за год.",
  "You choose after the free months. Yearly billing keeps its {freeMonths} months free.":
    "Вы выбираете после бесплатных месяцев. Годовая оплата по-прежнему даёт {freeMonths} мес. бесплатно.",
  Plan: "Тариф",
  "The offer covers {plan} only.": "Предложение действует только на {plan}.",
  "Starter, Business and Enterprise stay at their list prices.":
    "Starter, Business и Enterprise остаются по прайсу.",
  "At most {places} academies.": "Не больше {places} академий.",
  "The first academies to sign up take them. Open invitations from our team count as places too.":
    "Их получают первые зарегистрировавшиеся академии. Открытые приглашения от нашей команды тоже считаются местами.",
  "Closing date": "Дата закрытия",
  "None.": "Нет.",
  "New academies are founding academies while places remain.":
    "Новые академии становятся академиями-основателями, пока есть места.",
  "How to join": "Как присоединиться",
  "Sign up.": "Зарегистрируйтесь.",
  "Create your academy with no card. While places remain, it is a founding academy at once.":
    "Создайте академию без карты. Пока есть места, она сразу становится академией-основателем.",

  // Apply
  Apply: "Заявка",
  "Tell us about your academy. It takes two minutes, and applying commits you to nothing.":
    "Расскажите о своей академии. Это займёт две минуты, и заявка ни к чему вас не обязывает.",
  "Someone from the team reads your application.": "Сотрудник команды читает вашу заявку.",
  "If there is a place, we email you an invitation with the founding offer on it.":
    "Если есть место, мы присылаем приглашение с предложением для основателей.",
  "You create your academy from the invitation, with no card.":
    "Вы создаёте академию по приглашению, без карты.",
  "Your {months} free months start the day you create your academy.":
    "Ваши {months} бесплатных месяцев начинаются со дня создания академии.",
  "If the places run out before we reply, we tell you by email.":
    "Если места закончатся раньше, чем мы ответим, мы сообщим вам по электронной почте.",
  "{left} of {places} places left.": "Осталось {left} из {places} мест.",
  "Not ready to apply?": "Пока не готовы подать заявку?",
  "Athletes today": "Спортсменов сейчас",
  "What do you use today?": "Чем вы пользуетесь сейчас?",
  "Spreadsheets and messaging apps": "Таблицы и мессенджеры",
  "Another academy system": "Другая система для академий",
  "Nothing yet, we are opening": "Пока ничем, мы только открываемся",
  "Why now?": "Почему сейчас?",
  "For example: opening a second branch in January": "Например: в январе открываем второй филиал",
  "Up to {max} characters.": "До {max} символов.",
  "(optional)": "(необязательно)",
  "Academorix may contact me about the founding offer. No newsletters unless I ask.":
    "Academorix может связаться со мной по поводу предложения для основателей. Без рассылок, если я сам не попрошу.",
  "We need your permission to contact you about the founding offer.":
    "Нам нужно ваше согласие, чтобы связаться с вами по поводу предложения для основателей.",
  "Send application": "Отправить заявку",
  "You will get an email with your reference.": "Вы получите письмо с номером заявки.",
  "Your application reaches our team as a request in our own system, hosted on Amazon Web Services in Milan, Italy. We use it only to reply about the founding offer. Read the {link}.":
    "Ваша заявка попадает к нашей команде как обращение в нашей собственной системе, размещённой в Amazon Web Services в Милане (Италия). Мы используем её только для ответа по предложению для основателей. Прочитайте {link}.",
  "Application received": "Заявка получена",
  "Reference {ref}": "Номер обращения {ref}",
  "Thanks, we have your application": "Спасибо, мы получили вашу заявку",
  "We sent a copy to {email}. If there is a place, your invitation comes from the same address.":
    "Копию мы отправили на {email}. Если есть место, приглашение придёт с того же адреса.",

  // Questions
  "Before you apply": "Прежде чем подать заявку",
  "Something else?": "Остались вопросы?",
  "What happens after the {months} months?": "Что будет после {months} месяцев?",
  "Your academy moves to {plan} at its list price of {list} a month. We ask you for a card {noticeDays} days before the first charge. Without one, nothing is charged and the academy turns read-only until you choose a plan.":
    "Академия переходит на {plan} по прайсу {list} в месяц. Мы попросим карту за {noticeDays} дней до первого списания. Без неё ничего не списывается, и академия переходит в режим только для чтения, пока вы не выберете тариф.",
  "Can I pay yearly?": "Можно ли платить за год?",
  "Yes, after the free months. You choose monthly or yearly billing at the list price, and yearly billing keeps its {freeMonths} months free.":
    "Да, после бесплатных месяцев. Вы выбираете оплату помесячно или за год по прайсу, и годовая оплата по-прежнему даёт {freeMonths} мес. бесплатно.",
  "Does the offer cover another plan?": "Действует ли предложение на другой тариф?",
  "No. The free months are for {plan} only. Starter, Business and Enterprise stay at their list prices, and the offer applies only while you are on {plan} within your {months} months.":
    "Нет. Бесплатные месяцы действуют только на {plan}. Starter, Business и Enterprise остаются по прайсу, а предложение работает, только пока вы на {plan} в течение ваших {months} месяцев.",
  "We bill in another currency. Does the offer apply?":
    "Мы платим в другой валюте. Предложение действует?",
  "Yes. The free months are the same in every currency we bill. After them, {plan} is charged at its list price in your currency.":
    "Да. Бесплатные месяцы одинаковы в каждой валюте, в которой мы выставляем счета. После них {plan} оплачивается по прайсу в вашей валюте.",
  "What if all {places} places are taken?": "Что, если все {places} мест заняты?",
  "Then this page says so, and new academies start with the {trialDays}-day free trial at the list price. Founding academies keep their free months in full.":
    "Тогда эта страница сообщит об этом, а новые академии начнут с бесплатных {trialDays} дней и цены по прайсу. Академии-основатели сохраняют свои бесплатные месяцы полностью.",
  "Do I need a card to start?": "Нужна ли карта, чтобы начать?",
  "No. Your academy is a founding academy from the day you create it, with no card. We ask for one {noticeDays} days before the first charge.":
    "Нет. Академия становится академией-основателем в день создания, без карты. Карту мы попросим за {noticeDays} дней до первого списания.",

  "Start as a founding academy": "Начать как академия-основатель",

  // Demo band
  "Rather see it first?": "Хотите сначала посмотреть?",
  "Book a 30-minute demo with our team, or create your academy now: while places remain, it is a founding academy.":
    "Запишитесь на 30-минутное демо с нашей командой или создайте академию сейчас: пока есть места, она станет академией-основателем.",
  "Your academy's records, files and backups are hosted on Amazon Web Services in Milan, Italy, like every academy's. We give academies at least 14 days' written notice before a planned move to another location, naming the location and the date. If an outage or the impairment of a region forces a move, we tell them in writing within 72 hours after the move starts, naming the location and the reason.":
    "Записи, файлы и резервные копии вашей академии размещаются в Amazon Web Services в Милане (Италия), как и у всех академий. Мы письменно уведомляем академии не менее чем за 14 дней до планового переноса данных в другое место, указывая место и дату. Если перенос вызван сбоем или нарушением работы региона, мы письменно сообщаем об этом в течение 72 часов после начала переноса, указывая место и причину.",
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {
  "Be one of our first {places} academies": "академий",
  "All {places} founding places are taken": "заняты",
  "Apply to be a founding academy": "академий",
  "Thanks, we have your application": "заявку",
};
