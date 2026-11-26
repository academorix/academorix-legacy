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
  "We use these details only to arrange your demo, and store them on Google Cloud in Doha, Qatar. Read the {link}.":
    "Мы используем эти данные только для организации демо и храним их в Google Cloud в Дохе (Катар). Прочитайте {link}.",
  "privacy notice": "уведомление о конфиденциальности",
  Reference: "Номер заявки",
  "We'll email {email} to find a time that suits {academy}. Bring your questions, and your trickiest timetable.":
    "Мы напишем на {email}, чтобы выбрать время, удобное для {academy}. Приходите с вопросами и с самым сложным расписанием.",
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
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {
  "See it with your academy": "вашей академии",
};
