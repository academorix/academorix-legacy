/**
 * Russian for the "demo" area of the 2026-11 redesign. See `../index.ts` for the voice and the
 * rules. Only strings no other part of the dictionary has: the same English text never gets two
 * translations.
 */
export const STRINGS: Record<string, string> = {
  "Your sports, branches and squads, not a generic tour":
    "Ваши виды спорта, филиалы и группы, а не общий обзор",
  Done: "Готово",
  Clear: "Очистить",
  "{count} selected": "Выбрано: {count}",
  "Remove {label}": "Убрать: {label}",
  Search: "Поиск",
  "No matches for “{query}”": "По запросу «{query}» ничего не найдено",
  "Clear search": "Очистить поиск",
  "What happens next": "Что будет дальше",
  "Someone from the team reads your request.": "Кто-то из команды прочтёт вашу заявку.",
  "We email you to find a time that suits you.": "Мы напишем вам, чтобы выбрать удобное время.",
  "On the call, we show Academorix with your own questions in mind.":
    "На звонке мы покажем Academorix, отталкиваясь от ваших вопросов.",
  "Rather try it yourself first?": "Хотите сначала попробовать сами?",
  "Rather write to us? Email {address} and mention the demo.":
    "Удобнее написать? Напишите на {address} и упомяните демо.",
  "Best time for a call, your time (optional)":
    "Удобное время для звонка, по вашему времени (необязательно)",
  "Morning, 9:00 – 12:00": "Утро, 9:00 – 12:00",
  "Afternoon, 12:00 – 16:00": "День, 12:00 – 16:00",
  "Evening, 16:00 – 19:00": "Вечер, 16:00 – 19:00",
  "Email me Academorix news and tips now and then (optional)":
    "Иногда присылать мне новости и советы Academorix (необязательно)",
  "You can unsubscribe at any time.": "Отписаться можно в любой момент.",
  "Tell us about your academy": "Расскажите о вашей академии",
  "Permission to contact you": "Согласие на связь с вами",
  "We use these details only to arrange your demo, and store them on {{storedIn}}. Read the {link}.":
    "Мы используем эти данные только для организации демо и храним их в {{storedIn}}. Прочитайте {link}.",
  "privacy notice": "уведомление о конфиденциальности",
  Reference: "Номер заявки",
  "We'll email {email} to find a time that suits {academy}, then send a calendar invite for the call. Bring your questions, and your trickiest timetable.":
    "Мы напишем на {email}, чтобы выбрать время, удобное для {academy}, а затем пришлём приглашение в календарь на звонок. Приходите с вопросами и с самым сложным расписанием.",
  "Explore the product": "Узнать о продукте",
  "Read how academies get set up": "Как академии начинают работу",
  "No email from us yet? Check your spam folder, or write to {address} with your reference.":
    "Письма от нас ещё нет? Загляните в папку «Спам» или напишите на {address}, указав номер заявки.",
  "No email from us yet? Check your spam folder, or write to {address} and mention the demo.":
    "Письма от нас ещё нет? Загляните в папку «Спам» или напишите на {address} и упомяните демо.",
  "Academorix · forms@academorix.com": "Academorix · forms@academorix.com",
  "We've got your demo request": "Мы получили вашу заявку на демо",
  "To {email} · {date}": "Кому: {email} · {date}",
  "Thanks for asking for a demo": "Спасибо за заявку на демо",
  "Your request reached the Academorix team.": "Ваша заявка дошла до команды Academorix.",
  "Questions in the meantime? Reply to this email and quote the reference.":
    "Есть вопросы до встречи? Ответьте на это письмо и укажите номер заявки.",
  "You're getting this because this address was entered on a form at academorix.com. If that wasn't you, you can ignore this email.":
    "Вы получили это письмо, потому что этот адрес ввели в форму на academorix.com. Если это были не вы, просто проигнорируйте письмо.",
  "The acknowledgement email: We've got your demo request, from Academorix to {email}, with the three next steps and the reference":
    "Письмо с подтверждением: «Мы получили вашу заявку на демо», от Academorix на {email}, с тремя следующими шагами и номером заявки",
  "The same email in the page's language. It never repeats what was typed, only the reference.":
    "То же письмо на языке страницы. Оно не повторяет введённое вами, только номер заявки.",
  "Your answers are still here.": "Ваши ответы сохранены.",
  "Change my answers": "Изменить ответы",
  "We couldn't send that just now.": "Сейчас не удалось отправить.",
  "Please try again in a moment.": "Попробуйте ещё раз чуть позже.",
  "Try again": "Повторить",
  "Nothing was sent yet.": "Пока ничего не отправлено.",
  "Your answers stay on this page, so you won't need to type them twice.":
    "Ответы остаются на этой странице, вводить их заново не придётся.",
  "You seem to be offline.": "Похоже, нет подключения к интернету.",
  "Check your connection and try again.": "Проверьте соединение и повторите.",
  "Too many requests from this connection.": "Слишком много запросов с этого подключения.",
  "Please try again in a few minutes.": "Попробуйте ещё раз через несколько минут.",
  "Try again in a few minutes": "Повторите через несколько минут",
  "In a hurry? Email {address} and mention the demo.":
    "Спешите? Напишите на {address} и упомяните демо.",
  "This form is temporarily unavailable.": "Форма временно недоступна.",
  "Please email {address} instead.": "Напишите нам на {address}.",
  "Email {address}": "Написать на {address}",
  "Mention your academy, its size and the sports you run, and we reply from there.":
    "Укажите академию, её размер и виды спорта, а мы ответим вам по этому адресу.",
  // ACA-2344: the sections under the booking band (how the call is spent, who is on it, questions,
  // what stays true after it).
  "Thirty minutes, planned around you": "Тридцать минут, спланированных под вас",
  "We read your answers before the call, so the time goes on your academy, not on a slide deck.":
    "Мы читаем ваши ответы до звонка, поэтому время уходит на вашу академию, а не на слайды.",
  "{minutes} min": "{minutes} мин",
  "{minutes} minutes: {title}": "{minutes} мин: {title}",
  "Your sports, branches and how families pay today.":
    "Ваши виды спорта, филиалы и то, как семьи платят сейчас.",
  "Academorix with your structure": "Academorix с вашей структурой",
  "The owner console, then the coach, family and athlete app.":
    "Панель управления владельца, затем приложение для тренеров, семей и спортсменов.",
  "Questions and a price": "Вопросы и цена",
  "What it would cost for your size, and how you would move over.":
    "Сколько это будет стоить для академии вашего размера и как перейти.",
  "Who is on the call": "Кто будет на звонке",
  "One person from our team": "Один человек из нашей команды",
  "They have read your answers and set up the walkthrough with your sports before the call.":
    "Он заранее читает ваши ответы и готовит показ с вашими видами спорта.",
  "Anyone from your academy": "Любой из вашей академии",
  "Bring the people who run it with you: an owner, an admin or a head coach. One link works for everyone.":
    "Позовите тех, кто управляет ею вместе с вами: владельца, администратора или главного тренера. Одна ссылка работает для всех.",
  "Before you book": "Перед записью",
  "Can I try it without a call?": "Можно попробовать без звонка?",
  "Yes. Start a 15-day free trial and set it up yourself. You can still book a demo later.":
    "Да. Начните 15-дневный бесплатный период и настройте всё сами. Записаться на демо можно и позже.",
  "Do I need to prepare anything?": "Нужно ли что-то подготовить?",
  "No. If you have one, a timetable or a fee list helps us show your own week.":
    "Нет. Если есть расписание или прайс-лист, с ними мы покажем именно вашу неделю.",
  "Can I change or cancel the time?": "Можно перенести или отменить звонок?",
  "Yes. Reply to our email or to the calendar invite, and we'll move the call or cancel it, whichever you need.":
    "Да. Ответьте на наше письмо или на приглашение в календарь, и мы перенесём или отменим звонок, как вам нужно.",
  "Where are my details kept?": "Где хранятся мои данные?",
  "We use these details only to arrange your demo, and store them on {{storedIn}}, as the privacy notice explains.":
    "Мы используем эти данные только для организации демо и храним их в {{storedIn}}, как сказано в уведомлении о конфиденциальности.",
  "We run more than one academy.": "У нас несколько академий.",
  "Say so in the form. The Enterprise page explains how groups and federations work in one organization.":
    "Укажите это в форме. На странице Enterprise рассказано, как группы и федерации работают в одной организации.",
  "What stays true after the call": "Что остаётся в силе после звонка",
  "Stored in Doha, Qatar": "Хранение в Дохе, Катар",
  "Your demo details, on Google Cloud. Read the privacy notice.":
    "Данные для демо в Google Cloud. Прочитайте уведомление о конфиденциальности.",
  "A DPA when you need one": "DPA, когда он нужен",
  "Request our data processing agreement on the Trust page.":
    "Запросите соглашение об обработке данных в Центре доверия.",
  "Guardian safety built in": "Безопасность детей встроена",
  "Pickup, medical cards and access logs, in every plan.":
    "Передача детей, медицинские карты и журналы доступа, в каждом тарифе.",
  "15-day free trial": "15-дневный бесплатный период",
  "Try it yourself, before or after the call.": "Попробуйте сами, до звонка или после.",
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {
  "See it with your academy": "вашей академии",
  "Thirty minutes, planned around you": "под вас",
};
