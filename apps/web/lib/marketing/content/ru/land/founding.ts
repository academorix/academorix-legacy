/**
 * Russian for the "founding" area of the 2026-11 redesign. See `../index.ts` for the voice and the
 * rules. Only strings no other part of the dictionary has: the same English text never gets two
 * translations.
 */
export const STRINGS: Record<string, string> = {
  // Meta
  "Be one of our first 10 academies: Pro at a founding price for 12 months, by invitation, until 31 December 2026.":
    "Станьте одной из первых 10 академий: Pro по цене для первых академий на 12 месяцев, по приглашению, до 31 декабря 2026 года.",

  // Hero
  "Founding academies 2026": "Академии-основатели 2026",
  "Be one of our first {places} academies": "Станьте одной из первых {places} академий",
  "Run your academy on Academorix from the start, on the {plan} plan at a founding price that stays the same for {months} months.":
    "Управляйте академией в Academorix с самого начала: тариф {plan} по цене основателей, которая не меняется {months} месяцев.",
  "{places} places": "{places} мест",
  "{plan} for {price} a month instead of {list}, no VAT charged":
    "{plan} за {price} в месяц вместо {list}, НДС не взимается",
  "Price locked for {months} months, then list price with 30 days' notice":
    "Цена фиксируется на {months} месяцев, затем прайс с уведомлением за 30 дней",
  "At most {places} academies, invited until {date}":
    "Не больше {places} академий, приглашения до {date}",
  "Compare the plans": "Сравнить тарифы",
  "List price {list}": "Прайс {list}",
  Locked: "Цена зафиксирована",
  "{months} months from the day you create your academy":
    "{months} месяцев со дня создания академии",
  "By invitation only": "Только по приглашению",
  Closes: "Закрытие",
  "{date}, UAE time": "{date}, время ОАЭ",
  "{left} of {places} places left": "Осталось {left} из {places} мест",
  "Counted by our system": "Считает наша система",
  "Starts with the {trialDays}-day free trial. No card needed.":
    "Начинается с бесплатных {trialDays} дней. Карта не нужна.",
  "Evening session": "Вечернее занятие",
  "Swim school lanes": "Дорожки школы плавания",
  "Indoor court": "Крытая площадка",
  "Academies like yours": "Академии, похожие на вашу",

  // Closed states
  Closed: "Закрыто",
  "All {places} founding places are taken": "Все {places} мест для основателей заняты",
  "Thank you to the academies that joined. Applications are closed, and {plan} is at its list price of {list} a month.":
    "Спасибо академиям, которые присоединились. Приём заявок закрыт, тариф {plan} стоит по прайсу: {list} в месяц.",
  "Already invited?": "Уже получили приглашение?",
  "An invitation you received before the places ran out still works until {date}, UAE time.":
    "Приглашение, полученное до того, как места закончились, действует до {date}, время ОАЭ.",
  "Founding academies keep their price for their full {months} months.":
    "Академии-основатели сохраняют свою цену все {months} месяцев.",
  "The founding offer has closed": "Предложение для основателей закрыто",
  "It closed on {date}. {plan} is at its list price of {list} a month, and every plan still starts with a {trialDays}-day free trial.":
    "Оно закрылось {date}. Тариф {plan} стоит по прайсу: {list} в месяц, а каждый тариф по-прежнему начинается с бесплатных {trialDays} дней.",

  // Announcement bar and pricing callout
  Founding: "Основатели",
  "Founding academies: {plan} at {price} a month for {months} months, by invitation.":
    "Академии-основатели: {plan} за {price} в месяц на {months} месяцев, по приглашению.",
  "{left} places left.": "Осталось мест: {left}.",
  "See the offer": "Посмотреть предложение",
  Announcement: "Объявление",
  "Dismiss the founding academies announcement": "Скрыть объявление об академиях-основателях",
  "{price} a month for {months} months": "{price} в месяц на {months} месяцев",
  "By invitation, {plan} only.": "По приглашению, только {plan}.",

  // What you get
  "What you get": "Что вы получаете",
  "What founding academies get": "Что получают академии-основатели",
  "Only what we can promise today. Nothing here depends on features still to come.":
    "Только то, что мы можем обещать сегодня. Ничто здесь не зависит от функций, которых ещё нет.",
  "{plan} at {price} a month": "{plan} за {price} в месяц",
  "{saving} a month less than the list price of {list}, for {months} months. No VAT charged.":
    "На {saving} в месяц дешевле прайса в {list}, на {months} месяцев. НДС не взимается.",
  "The whole {plan} plan": "Весь тариф {plan}",
  "{athletes} athletes, {branches} branches, {staff} staff logins, {credits} AI credits a month, {storage} GB of storage and chat support.":
    "{athletes} спортсменов, {branches} филиалов, {staff} учётных записей сотрудников, {credits} ИИ-кредитов в месяц, {storage} ГБ хранилища и поддержка в чате.",
  "A personal invitation": "Личное приглашение",
  "Our team sends your academy its own invitation with the offer already on it. No code to type.":
    "Наша команда присылает вашей академии личное приглашение, в котором предложение уже учтено. Вводить код не нужно.",
  "{trialDays} days to try it first": "{trialDays} дней, чтобы сначала попробовать",
  "Start with the free trial and no card. The founding price applies when you subscribe.":
    "Начните с бесплатного пробного периода без карты. Цена основателей действует, когда вы оформляете подписку.",
  "The same deal in your currency": "Те же условия в вашей валюте",
  "The same discount in every currency we bill, for example {sar} or {usd} a month.":
    "Та же скидка в каждой валюте, в которой мы выставляем счета, например {sar} или {usd} в месяц.",
  "Your data in Doha, Qatar": "Ваши данные в Дохе (Катар)",
  "Your academy's records, files and backups are hosted on Google Cloud in Doha, Qatar, like every academy's, with at least 14 days' written notice before any move.":
    "Записи, файлы и резервные копии вашей академии размещены в Google Cloud в Дохе (Катар), как у любой академии, а о любом переносе мы письменно предупреждаем не менее чем за 14 дней.",
  "The plan step in set-up: Pro with your founding offer and its monthly price, locked for 12 months":
    "Шаг выбора тарифа при настройке: Pro с вашим предложением для основателей и месячной ценой, зафиксированной на 12 месяцев",
  "Your invitation carries the offer, so the plan step shows your founding price before you pay anything.":
    "Приглашение несёт в себе предложение, поэтому на шаге выбора тарифа вы видите свою цену основателя ещё до оплаты.",

  // Terms
  "The plain terms": "Условия простыми словами",
  "No small print": "Без мелкого шрифта",
  "Everything that applies to the founding offer, in one list. It is the same list our system enforces.":
    "Всё, что относится к предложению для основателей, в одном списке. Это тот же список, который применяет наша система.",
  "{price} a month": "{price} в месяц",
  "for the {plan} plan, with no VAT charged. The list price is {list}.":
    "за тариф {plan}, НДС не взимается. Прайс: {list}.",
  "How long": "Срок",
  "{months} months": "{months} месяцев",
  "from the day you create your academy with your invitation.":
    "со дня, когда вы создаёте академию по приглашению.",
  "After {months} months": "Через {months} месяцев",
  "{plan} moves to the list price.": "{plan} переходит на цену по прайсу.",
  "We email you 30 days before the price changes, so you can change plan first.":
    "Мы пишем вам за 30 дней до изменения цены, чтобы вы успели сменить тариф.",
  "Monthly only.": "Только помесячно.",
  "The offer does not combine with yearly billing and its {freeMonths} months free.":
    "Предложение не сочетается с оплатой за год и её {freeMonths} бесплатными месяцами.",
  Plan: "Тариф",
  "The offer prices {plan} only.": "Предложение действует только на {plan}.",
  "Starter, Business and Enterprise stay at their list prices.":
    "Starter, Business и Enterprise остаются по прайсу.",
  "At most {places} academies.": "Не больше {places} академий.",
  "Open invitations count as places until they are used.":
    "Неиспользованные приглашения считаются занятыми местами, пока ими не воспользуются.",
  "Closing date": "Дата закрытия",
  "{date}, UAE time.": "{date}, время ОАЭ.",
  "No invitation is sent or used after this date.":
    "После этой даты приглашения не отправляются и не принимаются.",
  "How to join": "Как присоединиться",
  "By invitation only.": "Только по приглашению.",
  "Apply below. If there is a place, we send your invitation by email.":
    "Подайте заявку ниже. Если есть место, мы пришлём приглашение по электронной почте.",

  // Apply
  Apply: "Заявка",
  "Tell us about your academy. It takes two minutes, and applying commits you to nothing.":
    "Расскажите о своей академии. Это займёт две минуты, и заявка ни к чему вас не обязывает.",
  "Someone from the team reads your application.": "Сотрудник команды читает вашу заявку.",
  "If there is a place, we email you an invitation with the founding price on it.":
    "Если есть место, мы присылаем приглашение с ценой основателя.",
  "You create your academy from the invitation and start the {trialDays}-day free trial.":
    "Вы создаёте академию по приглашению и начинаете бесплатные {trialDays} дней.",
  "Your {months} months at {price} start the day you create your academy.":
    "Ваши {months} месяцев по цене {price} начинаются со дня создания академии.",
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
  "Your application reaches our team as a request in our own system, hosted on Google Cloud in Doha, Qatar. We use it only to reply about the founding offer. Read the {link}.":
    "Ваша заявка попадает к нашей команде как обращение в нашей собственной системе, размещённой в Google Cloud в Дохе (Катар). Мы используем её только для ответа по предложению для основателей. Прочитайте {link}.",
  "Application received": "Заявка получена",
  "Reference {ref}": "Номер обращения {ref}",
  "Thanks, we have your application": "Спасибо, мы получили вашу заявку",
  "We sent a copy to {email}. If there is a place, your invitation comes from the same address.":
    "Копию мы отправили на {email}. Если есть место, приглашение придёт с того же адреса.",

  // Questions
  "Before you apply": "Прежде чем подать заявку",
  "Something else?": "Остались вопросы?",
  "What happens after the {months} months?": "Что будет после {months} месяцев?",
  "Your academy moves to {plan} at the list price. We email you 30 days before the price changes, so you can change plan before then.":
    "Ваша академия переходит на {plan} по цене прайса. Мы пишем вам за 30 дней до изменения цены, чтобы вы успели сменить тариф.",
  "Can I pay yearly?": "Можно ли платить за год?",
  "Not on the founding price. The offer is billed monthly and does not combine with yearly billing and its {freeMonths} months free. You can move to yearly billing at the list price whenever you like.":
    "По цене основателей нельзя. Предложение оплачивается помесячно и не сочетается с оплатой за год и её {freeMonths} бесплатными месяцами. Перейти на годовую оплату по прайсу можно в любое время.",
  "Can I use the founding price on another plan?":
    "Можно ли применить цену основателей к другому тарифу?",
  "No. The founding price is for {plan} only. Starter, Business and Enterprise stay at their list prices, and the offer applies again only while you are on {plan} within your {months} months.":
    "Нет. Цена основателей действует только на {plan}. Starter, Business и Enterprise остаются по прайсу, а предложение работает, только пока вы на {plan} в течение ваших {months} месяцев.",
  "We bill in another currency. Does the offer apply?":
    "Мы платим в другой валюте. Предложение действует?",
  "Yes. Every currency we bill has the same discount on {plan}, for example {sar} or {usd} a month. Your invitation carries the price for your currency.":
    "Да. В каждой валюте, в которой мы выставляем счета, та же скидка на {plan}, например {sar} или {usd} в месяц. В вашем приглашении указана цена в вашей валюте.",
  "What if all {places} places are taken?": "Что, если все {places} мест заняты?",
  "Then applications close and this page says so. If your application is still open when that happens, we tell you by email. {plan} stays at its list price, and every plan still starts with the {trialDays}-day free trial.":
    "Тогда приём заявок закрывается, и эта страница сообщает об этом. Если ваша заявка ещё открыта, мы напишем вам по электронной почте. {plan} остаётся по прайсу, а каждый тариф по-прежнему начинается с бесплатных {trialDays} дней.",
  "Do I need a card to start?": "Нужна ли карта, чтобы начать?",
  "No. You start with the {trialDays}-day free trial and no card. You add a card only when you subscribe, and the founding price applies from then.":
    "Нет. Вы начинаете с бесплатных {trialDays} дней без карты. Карту вы добавляете только при подписке, и с этого момента действует цена основателей.",

  // Demo band
  "Rather see it first?": "Хотите сначала посмотреть?",
  "Book a 30-minute demo with our team. If you would like a founding place, say so on the call.":
    "Запишитесь на 30-минутную демонстрацию с нашей командой. Если хотите место основателя, скажите об этом на звонке.",
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {
  "Be one of our first {places} academies": "академий",
  "All {places} founding places are taken": "заняты",
  "The founding offer has closed": "закрыто",
  "Apply to be a founding academy": "академий",
  "Thanks, we have your application": "заявку",
};
