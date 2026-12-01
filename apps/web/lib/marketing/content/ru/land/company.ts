/**
 * Russian for the "company" area of the 2026-11 redesign. See `../index.ts` for the voice and the
 * rules. Only strings no other part of the dictionary has: the same English text never gets two
 * translations.
 */
import { REGISTRY_SPORT_COUNT } from "../../sport-counts";
import { DATA_LOCATION } from "@academorix/domain/company-facts";

const DL_EN = DATA_LOCATION.en;
const DL_RU = DATA_LOCATION.ru;

/** The title of the About facts' sport count: "10 видов спорта" (the registry's count, Russian plural). */
function ruSports(n: number): string {
  const d10 = n % 10;
  const d100 = n % 100;
  const noun =
    d10 === 1 && d100 !== 11
      ? "вид"
      : d10 >= 2 && d10 <= 4 && (d100 < 12 || d100 > 14)
        ? "вида"
        : "видов";
  return `${n} ${noun} спорта`;
}

export const STRINGS: Record<string, string> = {
  "Hosted in Doha, Qatar": "Размещены в Дохе (Катар)",
  "Our mission, and the Academorix team by role": "Наша миссия и команда Academorix по ролям",
  "Our mission": "Наша миссия",
  Founder: "Основатель",
  "Product and design": "Продукт и дизайн",
  Engineering: "Разработка",
  "Academy onboarding": "Подключение академий",
  "Based in the UAE": "Работаем из ОАЭ",
  "English, Arabic, Russian": "Английский, арабский, русский",
  "Academies run on a patchwork of spreadsheets, group chats and payment links. It works until it doesn't: a missed pickup, a lost medical note, a term of unpaid invoices. We think the people responsible for children's sport deserve software made for exactly that.":
    "Академии держатся на россыпи таблиц, чатов и ссылок на оплату. Это работает, пока не случится сбой: ребёнка не забрали вовремя, потерялась медицинская заметка, за целый семестр не оплачены счета. Мы считаем, что те, кто отвечает за детский спорт, заслуживают программу, созданную именно для этого.",
  "Building with our first academies in the Gulf":
    "Создаём продукт вместе с первыми академиями в Заливе",
  "In English, Arabic and Russian from day one, with prices in UAE dirhams, Saudi riyals or US dollars.":
    "На английском, арабском и русском с первого дня, с ценами в дирхамах ОАЭ, саудовских риялах или долларах США.",
  "United Arab Emirates, Saudi Arabia, across the Gulf":
    "ОАЭ, Саудовская Аравия, весь регион Залива",
  "Where our first academies train.": "Там, где тренируются наши первые академии.",
  "The app, the console and this site, right to left in Arabic.":
    "Приложение, панель управления и этот сайт, с письмом справа налево на арабском.",
  "AED, SAR or USD": "AED, SAR или USD",
  "Family invoices follow each academy's own VAT status.":
    "Счета для семей следуют статусу НДС каждой академии.",
  "Records, files and backups. AI processing in the EU or US is the one exception.":
    "Записи, файлы и резервные копии. Единственное исключение: обработка ИИ в ЕС или США.",
  "The platform speaks each sport's language, its sessions, squads, scores and cards, without special-case code.":
    "Платформа говорит на языке каждого вида спорта: занятия, группы, результаты и карточки, без особого кода для отдельных случаев.",
  "Academies subscribe. Guardians and athletes use the app free of charge, in English, Arabic or Russian.":
    "Подписку оформляют академии. Родители и спортсмены пользуются приложением бесплатно, на английском, арабском или русском.",
  "The team": "Команда",
  "The people behind it": "Люди, которые его делают",
  "A small team building the product, onboarding academies and answering families' questions.":
    "Небольшая команда: делает продукт, подключает академии и отвечает на вопросы семей.",
  "Sets the direction and still runs demos with academy owners.":
    "Задаёт направление и по-прежнему сам проводит демонстрации для владельцев академий.",
  "Turns a job at the touchline into a screen that takes seconds.":
    "Превращает задачу у кромки поля в экран, где всё делается за секунды.",
  "Builds the console, the apps and the safety checks behind them.":
    "Создаёт панель управления, приложения и проверки безопасности, которые за ними стоят.",
  "Imports your families and sets up your first branch with you.":
    "Переносит ваши семьи и вместе с вами настраивает первый филиал.",
  "Academies in the United Arab Emirates, Saudi Arabia and across the Gulf. Personal data is hosted on Google Cloud in Doha, Qatar.":
    "Академии в ОАЭ, Саудовской Аравии и по всему Заливу. Персональные данные размещены в Google Cloud в Дохе (Катар).",
  Russian: "Русский",
  Places: "Регионы",
  "Questions about Academorix, a partnership or your data: write to us and a person replies.":
    "Вопросы об Academorix, партнёрстве или ваших данных: напишите нам, и вам ответит человек.",
  General: "Общие вопросы",
  "Legal and data": "Юридические вопросы и данные",
  "All the ways to reach us": "Все способы связаться с нами",
  "We care about craft, accessibility and getting the details right for families. Every role we open is posted here with its description, location and salary range.":
    "Нам важны мастерство, доступность и точность в деталях для семей. Каждая открытая вакансия публикуется здесь с описанием, местом работы и вилкой зарплаты.",
  "No open roles right now": "Сейчас открытых вакансий нет",
  "Tell us about yourself": "Расскажите о себе",
  "We read every message.": "Мы читаем каждое сообщение.",
  "See open roles": "Смотреть вакансии",
  "Our first academies shape what we build next. See it with your own squads in a demo, or start a 15-day free trial.":
    "Наши первые академии определяют, что мы будем делать дальше. Посмотрите продукт на ваших группах в демонстрации или начните бесплатный пробный период на 15 дней.",
  "Choose the route that fits. We'll get you to the right person, and a person replies.":
    "Выберите подходящий путь. Мы направим вас к нужному человеку, и вам ответит человек.",
  "Write to us": "Напишите нам",
  "We reply within one working day": "Отвечаем в течение одного рабочего дня",
  "Khalid Al Mansoori": "Халид Аль-Мансури",
  "khalid@elitesports.example": "khalid@elitesports.example",
  "I am asking about": "Мой вопрос о",
  "Help for academies": "Помощь для академий",
  "Press and partners": "Пресса и партнёры",
  "We run football and swimming across two branches. Can we see the family billing?":
    "У нас футбол и плавание в двух филиалах. Можно посмотреть, как устроена оплата для семей?",
  "Send message": "Отправить сообщение",
  "Or write to {email}": "Или напишите на {email}",
  "Message sent": "Сообщение отправлено",
  "Thank you. A person replies to {email} within one working day.":
    "Спасибо. Человек ответит на {email} в течение одного рабочего дня.",
  "Choose what you are asking about.": "Выберите, о чём ваш вопрос.",
  "Write a few words so we know how to help.":
    "Напишите несколько слов, чтобы мы поняли, чем помочь.",
  "Ways to reach us": "Как с нами связаться",
  "Single academies, multi-branch groups, schools and Enterprise plans. We show you the product with your own sports.":
    "Отдельные академии, группы с несколькими филиалами, школы и тарифы Enterprise. Покажем продукт на ваших видах спорта.",
  "Already on Academorix? Search the help centre, or ask from the console's Help menu and we reply there.":
    "Уже пользуетесь Academorix? Поищите в справочном центре или спросите в меню «Помощь» панели управления, и мы ответим там.",
  "Your academy is your first stop for sessions, payments and pickups. The help centre covers the app itself.":
    "По занятиям, платежам и передаче детей сначала обращайтесь в свою академию. Справочный центр отвечает на вопросы о самом приложении.",
  "DPA requests, sub-processors, data residency and requests about your own data.":
    "Запросы по соглашению об обработке данных, субобработчики, место хранения данных и запросы о ваших собственных данных.",
  "A concern about a child goes to their academy's designated safeguarding lead. We explain how it reaches them.":
    "Обращение о ребёнке попадает к ответственному за защиту детей в его академии. Мы объясняем, как оно до него доходит.",
  "If a child is in danger now, call your local emergency number first.":
    "Если ребёнок в опасности сейчас, сначала позвоните в местную службу экстренной помощи.",
  "How concerns are handled": "Как рассматриваются обращения",
  "Interviews, partnerships and pictures of the product for articles.":
    "Интервью, партнёрства и изображения продукта для статей.",
  "Quick questions": "Быстрые вопросы",
  "Questions about the product, plans or how something works, answered from our public pages, with links to where each answer comes from. It never sees your academy's data.":
    "Вопросы о продукте, тарифах или о том, как что-то работает: ответы берутся из наших открытых страниц, со ссылками на источники. Ассистент никогда не видит данные вашей академии.",
  "Ask a question": "Задать вопрос",
  "Health or safeguarding questions get a fixed answer that points you to the right person.":
    "На вопросы о здоровье или защите детей даётся стандартный ответ, который направляет вас к нужному человеку.",
  'The help chat, "Questions about Academorix", answering "Do families pay for the app?": no, academies subscribe and guardians and athletes use the app free of charge, in English, Arabic or Russian. The answer is marked as written by Academorix AI from our public pages.':
    "Чат помощи «Вопросы об Academorix» отвечает на вопрос «Платят ли семьи за приложение?»: нет, подписку оформляют академии, а родители и спортсмены пользуются приложением бесплатно, на английском, арабском или русском. Ответ помечен как написанный ИИ Academorix по нашим открытым страницам.",
  "Where we work": "Где мы работаем",
  "Academies in the United Arab Emirates, Saudi Arabia and across the Gulf, in English, Arabic and Russian.":
    "Академии в ОАЭ, Саудовской Аравии и по всему Заливу, на английском, арабском и русском.",
  [`${DL_EN.long} ${DL_EN.processing}`]: `${DL_RU.long} ${DL_RU.processing}`,
  "Academorix is a brand of Figentra Technologies FZ-LLC, United Arab Emirates.":
    "Academorix — бренд компании Figentra Technologies FZ-LLC, ОАЭ.",
  "About us": "О нас",
  "We care about craft, accessibility and getting the details right for families. Small team, one product, in English, Arabic and Russian.":
    "Нам важны мастерство, доступность и точность в деталях для семей. Небольшая команда, один продукт, на английском, арабском и русском.",
  "What we value at Academorix: children's safety, three languages, craft and accessibility":
    "Что мы ценим в Academorix: безопасность детей, три языка, мастерство и доступность",
  "What we value": "Что мы ценим",
  "Children's safety first": "Безопасность детей прежде всего",
  "Every role works under our safeguarding and privacy rules from week one.":
    "Каждый сотрудник работает по нашим правилам защиты детей и конфиденциальности с первой недели.",
  "Three languages": "Три языка",
  "Everything we ship works in English, Arabic and Russian, right to left included.":
    "Всё, что мы выпускаем, работает на английском, арабском и русском, включая письмо справа налево.",
  Craft: "Мастерство",
  "We get the details right, from the register at the poolside to the receipt.":
    "Мы выверяем детали: от журнала посещаемости у бассейна до квитанции.",
  "Accessible by default": "Доступность по умолчанию",
  "Labels, contrast and focus order are checked on every screen.":
    "Подписи, контрастность и порядок фокуса проверяются на каждом экране.",
  "Open roles": "Открытые вакансии",
  "{count} roles open now": "Открыто вакансий: {count}",
  "Every role shows its location and salary range. Apply on the role's page; you hear from a person within five working days.":
    "У каждой вакансии указаны место работы и вилка зарплаты. Откликайтесь на странице вакансии: человек ответит вам в течение пяти рабочих дней.",
  "All teams": "Все команды",
  "Show roles for": "Показать вакансии для",
  "{min} to {max} a month": "от {min} до {max} в месяц",
  "Updated 14 Nov 2026. Salaries are before tax, paid monthly in UAE dirhams, with UAE visa and health cover for the role holder and family.":
    "Обновлено 14 нояб. 2026. Зарплата указана до налогов и выплачивается ежемесячно в дирхамах ОАЭ, с визой ОАЭ и медицинской страховкой для сотрудника и его семьи.",
  "No roles open right now": "Сейчас нет открытых вакансий",
  "Every role we open is posted here with its description, location and salary range. Until one fits, tell us about yourself through the contact page. We read every message.":
    "Каждая открытая вакансия публикуется здесь с описанием, местом работы и вилкой зарплаты. Пока ничего не подошло, расскажите о себе через страницу контактов. Мы читаем каждое сообщение.",
  "Checked 14 Nov 2026.": "Проверено 14 нояб. 2026.",
  "How we hire": "Как мы нанимаем",
  "Three conversations and a paid task": "Три разговора и оплачиваемое задание",
  "The same steps for every role, so you know what comes next.":
    "Одни и те же шаги для каждой вакансии, чтобы вы знали, что будет дальше.",
  "A first call, 30 minutes.": "Первый звонок, 30 минут.",
  "What you want to work on, and what the role really is.":
    "Над чем вы хотите работать и чем на самом деле является эта роль.",
  "A paid task, half a day.": "Оплачиваемое задание, полдня.",
  "Real work on a fictional academy, paid at the role's day rate.":
    "Настоящая работа на вымышленной академии, оплата по дневной ставке этой роли.",
  "Meet the team.": "Знакомство с командой.",
  "Talk through your task with the people you would work with.":
    "Обсудите своё задание с теми, с кем вам предстоит работать.",
  "An answer within a week.": "Ответ в течение недели.",
  "Yes or no, with the reasons either way.": "Да или нет, и в обоих случаях с объяснением.",
  "What you get": "Что вы получаете",
  "Work that families notice": "Работа, которую замечают семьи",
  "Health and visa": "Здоровье и виза",
  "UAE visa and health cover for you and your family.":
    "Виза ОАЭ и медицинская страховка для вас и вашей семьи.",
  "30 days off": "30 дней отпуска",
  "Plus UAE public holidays, and time to watch your own children play.":
    "Плюс государственные праздники ОАЭ и время, чтобы посмотреть, как играют ваши собственные дети.",
  "Logos, colours, type, drawings, product pictures, the facts and a paragraph about Academorix, free to use in articles.":
    "Логотипы, цвета, шрифты, рисунки, изображения продукта, факты и абзац об Academorix: можно свободно использовать в статьях.",
  "Everything you need to write about Academorix": "Всё, что нужно, чтобы написать об Academorix",
  "The logo, colours, type, drawings, product pictures, the facts and a paragraph about us, free to use in articles about Academorix. For an interview or a question, write to us and a person answers within one working day.":
    "Логотип, цвета, шрифты, рисунки, изображения продукта, факты и абзац о нас: можно свободно использовать в статьях об Academorix. Для интервью или вопроса напишите нам, и человек ответит в течение одного рабочего дня.",
  "Download the full kit": "Скачать весь комплект",
  "Contact the press team": "Связаться с пресс-службой",
  "ZIP · {mb} MB · updated {date}": "ZIP · {mb} МБ · обновлено {date}",
  "Logo pack": "Набор логотипов",
  "ZIP · {mb} MB": "ZIP · {mb} МБ",
  "Brand guide": "Руководство по бренду",
  PDF: "PDF",
  "Fact sheet": "Справка о компании",
  Page: "Страница",
  Downloads: "Загрузки",
  "Take only what you need": "Берите только то, что нужно",
  "Wordmark and mark in SVG and PNG, for light and dark grounds, in English and Arabic.":
    "Словесный знак и символ в SVG и PNG, для светлого и тёмного фона, на английском и арабском.",
  "Product pictures": "Изображения продукта",
  "{files} screens as PNG: the console, the family app in Arabic, an academy website, Coach Studio, the front desk and a register.":
    "Экраны в PNG ({files}): панель управления, семейное приложение на арабском, сайт академии, Coach Studio, стойка регистрации и журнал посещений.",
  "Colours, type, the slash and how to place the logo, on this page.":
    "Цвета, шрифты, косая черта и правила размещения логотипа, на этой странице.",
  "Open the guide": "Открыть руководство",
  "One page: what Academorix does, where data is kept and who it is for.":
    "Одна страница: что делает Academorix, где хранятся данные и для кого продукт.",
  "Open the page": "Открыть страницу",
  "The logo": "Логотип",
  "One wordmark, two grounds": "Один словесный знак, два фона",
  Do: "Делайте",
  "Write Academorix with one capital letter": "Пишите Academorix с одной заглавной буквы",
  "Use the product pictures as they are, with their caption":
    "Используйте изображения продукта как есть, вместе с подписью",
  "Say that sample academies and people in pictures are fictional":
    "Указывайте, что академии и люди на изображениях вымышленные",
  "Don't": "Не делайте",
  "Show the logo beside another company's logo as if we were partners":
    "Не ставьте логотип рядом с логотипом другой компании, будто мы партнёры",
  "Crop a picture so a child's name or medical detail shows":
    "Не обрезайте изображение так, чтобы стало видно имя ребёнка или медицинские сведения",
  "Use the lime for text on a white ground":
    "Не используйте лаймовый цвет для текста на белом фоне",
  "The product as academies see it": "Продукт глазами академий",
  "Fictional academy and people: every name and figure in these pictures is sample data.":
    "Вымышленная академия и люди: каждое имя и каждая цифра на этих изображениях — тестовые данные.",
  "The console's schedule for Thursday 7 January, three registers taken: Squad swim at 4:30 pm in lane 3 and Orange belts at 5:00 pm in the dojo taken, U12 Volleyball at 5:30 pm in hall A still open":
    "Расписание в панели управления на четверг, 7 января, отмечены три журнала: плавание группы в 16:30 на дорожке 3 и оранжевые пояса в 17:00 в додзё отмечены, волейбол U12 в 17:30 в зале A ещё открыт",
  "Console overview, light": "Обзор панели управления, светлая тема",
  "The family app in Arabic, right to left: this week's swimming, karate and volleyball sessions with their day, time and place":
    "Приложение для семей на арабском, справа налево: занятия этой недели по плаванию, карате и волейболу с днём, временем и местом",
  "Family app, week view, Arabic": "Приложение для семей, неделя, арабский",
  "Elite Sports Academy's own website: term 2 registration is open for swimming, karate, volleyball and football, ages 5 to 16, with a Register button":
    "Собственный сайт Elite Sports Academy: открыта регистрация на второй семестр по плаванию, карате, волейболу и футболу, возраст от 5 до 16 лет, с кнопкой «Зарегистрироваться»",
  "An academy website": "Сайт академии",
  "Coach Studio's Tuesday swim set, 1,200 m: a 200 m mixed warm-up, a main set of 4 by 100 m freestyle on 2:00 and a kick set, each with its lane":
    "Плавательная серия на вторник в Coach Studio, 1 200 м: разминка комплексом 200 м, основная серия 4 по 100 м вольным стилем с отправлением каждые 2:00 и серия на ногах, у каждой своя дорожка",
  "Coach Studio on iPad, a swim set": "Coach Studio на iPad, плавательная серия",
  "Front desk check-in at 5:40 pm, six arrived: Hana from gymnastics level 4 and Zayd from orange belts are in, Maya from squad swim is due":
    "Отметка прихода на стойке администратора в 17:40, пришли шестеро: Хана из гимнастики 4 уровня и Зайд из оранжевых поясов уже здесь, Майя из плавания группы ожидается",
  "Front desk check-in": "Отметка прихода на стойке администратора",
  "The U12 Volleyball register at 5:30 pm in hall A: Layla and Lina present, Hana late":
    "Журнал волейбола U12 в 17:30 в зале A: Лейла и Лина присутствуют, Хана опаздывает",
  "Register in the sports hall": "Журнал посещаемости в спортивном зале",
  Facts: "Факты",
  "Academorix in short": "Academorix коротко",
  "Academorix, software that runs sports academies":
    "Academorix — программа для управления спортивными академиями",
  "Figentra Technologies FZ-LLC, United Arab Emirates": "Figentra Technologies FZ-LLC, ОАЭ",
  "Sports built in": "Встроенные виды спорта",
  // Keyed from the registry's count, as the English line is, so it never falls back to English.
  [`${REGISTRY_SPORT_COUNT}, from football and swimming to karate and padel`]: `${REGISTRY_SPORT_COUNT}, от футбола и плавания до карате и падела`,
  "Web console, Mac and Windows, iPhone and Android":
    "Веб-панель управления, Mac и Windows, iPhone и Android",
  "Where data is hosted": "Где размещены данные",
  "About Academorix, {count} words": "Об Academorix, слов: {count}",
  "Academorix is the operating system for sports academies. Owners, coaches, front desks and families share one place for schedules, attendance, player progress, guardian safety and payments, in English, Arabic and Russian. Built in the United Arab Emirates, it hosts every academy's personal data on Google Cloud in Doha, Qatar, with AI processing in the EU or US as the one exception, and works for any sport, from football and swimming to karate and padel.":
    "Academorix — операционная система для спортивных академий. Владельцы, тренеры, администраторы и семьи работают в одном месте: расписание, посещаемость, прогресс игроков, безопасность детей и платежи, на английском, арабском и русском. Продукт создан в ОАЭ, размещает персональные данные каждой академии в Google Cloud в Дохе (Катар) (единственное исключение: обработка ИИ в ЕС или США) и подходит для любого вида спорта, от футбола и плавания до карате и падела.",
  "Copy text": "Скопировать текст",
  "For articles in another language": "Для статей на другом языке",
  "Colour and type sheet": "Лист цветов и шрифтов",
  "Every brand colour with its HEX, RGB and OKLCH values, the lime scale, and each face with its weights and licence, on one page.":
    "Все цвета бренда со значениями HEX, RGB и OKLCH, шкала лайма и каждый шрифт с начертаниями и лицензией, на одной странице.",
  "SVG · one page": "SVG · одна страница",
  Copied: "Скопировано",
  "Press contact": "Контакт для прессы",
  "Interviews, product questions and pictures for articles. A person answers within one working day, Monday to Friday.":
    "Интервью, вопросы о продукте и изображения для статей. Человек ответит в течение одного рабочего дня, с понедельника по пятницу.",
  "Thanks, {name}. Your message is with us.": "Спасибо, {name}. Ваше сообщение у нас.",
  "A person on our team replies within one working day, to {email}.":
    "Сотрудник нашей команды ответит в течение одного рабочего дня на {email}.",
  "Reference {ref}": "Номер обращения {ref}",
  "We couldn't send that just now.": "Сейчас не удалось отправить.",
  "Your message is still here. Try again in a moment.":
    "Ваш текст сохранён. Попробуйте ещё раз через минуту.",
  "Still stuck? Write to {email}.": "Не получается? Напишите на {email}.",
  "Too many tries.": "Слишком много попыток.",
  "Please wait a minute, then try again. Your message is kept.":
    "Подождите минуту и повторите. Ваш текст сохранён.",
  "Try again in {time}": "Повторить через {time}",
  "Sending your message": "Отправляем сообщение",
  // About as a story (ACA-2336). DRAFT for a native read; the parents' wording waits for the owner.
  "As parents, we felt it first": "Как родители, мы почувствовали это первыми",
  "Before Academorix was software, it was something every academy family knows: the message you missed, the pickup you weren't sure about, the payment you couldn't trace. We built the place we wanted as parents, and then for everyone who runs the session.":
    "До того как Academorix стал программой, он был тем, что знакомо каждой семье в спортивной академии: пропущенное сообщение, неясность, кто заберёт ребёнка, платёж, который не удаётся найти. Мы построили то место, которого нам не хватало как родителям, а затем и для всех, кто проводит занятия.",
  "Read the story": "Читать историю",
  "Our mission, in six chapters": "Наша миссия в шести главах",
  "Front desk and finance": "Ресепшен и финансы",
  "The problem": "Проблема",
  "One academy, five tools and a group chat": "Одна академия, пять инструментов и групповой чат",
  "Academies run on a patchwork of spreadsheets, group chats and payment links. It works until it doesn't: a missed pickup, a lost medical note, a term of unpaid invoices.":
    "Академии работают на лоскутном одеяле из таблиц, групповых чатов и платёжных ссылок. Это работает, пока не ломается: ребёнка не забрали вовремя, медицинская справка потерялась, счета за целый семестр не оплачены.",
  "Before: five places to look": "До: пять мест, где искать",
  "Group chat": "Групповой чат",
  "Is training still on today?": "Тренировка сегодня в силе?",
  "Spreadsheet · Term fees": "Таблица · Оплата за семестр",
  "Row 48: paid?": "Строка 48: оплачено?",
  "Who is collecting the U10s?": "Кто забирает U10?",
  "Payment link": "Платёжная ссылка",
  "Did it go through?": "Платёж прошёл?",
  "No receipt": "Нет чека",
  "Paper form": "Бумажная анкета",
  "Medical note, filed somewhere": "Медицинская справка, где-то в папке",
  "With Academorix: one place": "С Academorix: одно место",
  "Today · Thursday": "Сегодня · четверг",
  "U12 Volleyball, 5:30 pm": "Волейбол U12, 17:30",
  "Hall A": "Зал A",
  Confirmed: "Состоится",
  "Approved people only": "Только одобренные люди",
  "Term fees": "Оплата за семестр",
  "Card payment": "Оплата картой",
  "Coach on duty only": "Только дежурный тренер",
  Protected: "Под защитой",
  "Sample academy and data.": "Пример академии и данных.",
  "Why we started": "Почему мы начали",
  "The worry was never the sport": "Дело никогда не было в спорте",
  "It was everything around it. We knew that side as parents. And behind every worried parent there is a coach, a desk and an owner holding the other end of the same problem.":
    "А во всём, что вокруг него. Мы знали эту сторону как родители. А за каждым встревоженным родителем стоят тренер, ресепшен и владелец, которые держат другой конец той же проблемы.",
  "It was everything around it. And behind every worried parent there is a coach, a desk and an owner holding the other end of the same problem.":
    "А во всём, что вокруг него. А за каждым встревоженным родителем стоят тренер, ресепшен и владелец, которые держат другой конец той же проблемы.",
  "So we wrote down the pain of each person at the academy, one seat at a time, and built for it. The six chapters below are that list: the pain, what we built, and where you can see it in the product today.":
    "Поэтому мы записали, что болит у каждого в академии, роль за ролью, и построили решение для каждого. Шесть глав ниже и есть этот список: проблема, что мы построили и где это видно в продукте уже сегодня.",
  "As parents, we felt this ourselves.": "Как родители, мы прожили это сами.",
  "Six seats, six pains": "Шесть ролей, шесть проблем",
  "Each person at the academy carries a different load": "У каждого в академии своя ноша",
  "The pain of each seat, what we built for it, and where it shows in the product.":
    "Что болит у каждой роли, что мы для неё построили и где это видно в продукте.",
  "What we built": "Что мы построили",
  "Families and guardians": "Семьи и опекуны",
  "Where is the session, who is collecting, and did the payment go through?":
    "Где занятие, кто забирает ребёнка и прошёл ли платёж?",
  "The answers live in a group chat, a payment link and a paper form, and a parent at work can't check any of them quickly.":
    "Ответы разбросаны по групповому чату, платёжной ссылке и бумажной анкете, и родитель на работе не может быстро проверить ни одно из них.",
  "One free account for all your children: the week, one-tap replies and payments":
    "Один бесплатный аккаунт для всех ваших детей: неделя, ответы одним касанием и платежи",
  "A one-time pickup code for whoever collects, checked at the gate":
    "Одноразовый код для того, кто забирает ребёнка, с проверкой на входе",
  "A log of every staff member who opened your child's data":
    "Журнал всех сотрудников, открывавших данные вашего ребёнка",
  "The family app on a phone: a notification that Zayd was collected by an approved person, and a one-time pickup code, 731 594, that works once and expires in 3 hours 12 minutes. Sample data.":
    "Семейное приложение на телефоне: уведомление о том, что Зайда забрал одобренный человек, и одноразовый код 731 594, который работает один раз и истекает через 3 часа 12 минут. Пример данных.",
  "The family app, with a one-time pickup code. Sample academy and people.":
    "Семейное приложение с одноразовым кодом. Пример академии и людей.",
  "Collected by an approved person": "Забрал одобренный человек",
  "Zayd · Orange belts · 6:05 pm": "Зайд · Оранжевые пояса · 18:05",
  "Pickup code for today": "Код на сегодня",
  "Pickup code 7 3 1 5 9 4": "Код выдачи 7 3 1 5 9 4",
  "Works once": "Действует один раз",
  "Expires in 3 h 12 min": "Истекает через 3 ч 12 мин",
  "The register is on paper, the plan is in your head, and the questions arrive during the warm-up":
    "Журнал на бумаге, план в голове, а вопросы приходят во время разминки",
  "Coaching time leaks into admin: chasing replies, copying lists, answering the same message twice.":
    "Тренерское время утекает в администрирование: ждать ответов, переписывать списки, отвечать на одно и то же сообщение дважды.",
  "A register that works offline and sends once the phone is back online":
    "Журнал, который работает без сети и отправляется, когда телефон снова онлайн",
  "Session plans drawn once in Coach Studio": "Планы занятий, нарисованные один раз в Coach Studio",
  "A player card shaped by each sport": "Карточка игрока, устроенная под каждый вид спорта",
  "The U12 Volleyball register at 5:30 pm in hall A: Layla and Lina present, Hana late, 12 of 14 marked, saved on the phone and waiting to send. Sample data.":
    "Журнал волейбола U12 в 17:30 в зале A: Лейла и Лина присутствуют, Хана опаздывает, отмечено 12 из 14, сохранено на телефоне и ждёт отправки. Пример данных.",
  "A coach's register, working offline. Sample academy and people.":
    "Журнал тренера, работающий без сети. Пример академии и людей.",
  "U12 Volleyball · Hall A": "Волейбол U12 · Зал A",
  "5:30 pm": "17:30",
  Present: "Присутствует",
  Late: "Опаздывает",
  "12 of 14 marked": "Отмечено 12 из 14",
  "Saved on the phone": "Сохранено на телефоне",
  "You find out on Friday what went wrong on Monday":
    "В пятницу узнаёшь, что пошло не так в понедельник",
  "An empty slot, a register nobody took, a term of unpaid fees: by the time the spreadsheet shows it, the week has gone.":
    "Пустое окно в расписании, журнал, который никто не отметил, неоплаченный семестр: пока это видно в таблице, неделя уже прошла.",
  "One screen, live from the registers, the front desk and the family app":
    "Один экран, в реальном времени из журналов, с ресепшена и из семейного приложения",
  "Every sport and every venue run the same way":
    "Все виды спорта и все площадки работают одинаково",
  "Branches, and an organization above them, when you grow":
    "Филиалы и организация над ними, когда вы растёте",
  "The console's schedule for Thursday 7 January: Squad swim at 4:30 pm in lane 3 and Orange belts at 5:00 pm in the dojo, registers taken; U12 Volleyball at 5:30 pm in hall A still open. Sample data.":
    "Расписание в панели управления на четверг, 7 января: плавание группы в 16:30 на дорожке 3 и оранжевые пояса в 17:00 в додзё, журналы отмечены; волейбол U12 в 17:30 в зале A ещё открыт. Пример данных.",
  "The console's day, live from the registers. Sample academy.":
    "День в панели управления, в реальном времени из журналов. Пример академии.",
  "console.academorix.com": "console.academorix.com",
  "Thursday 7 January": "Четверг, 7 января",
  "3 registers": "3 журнала",
  "4:30 pm · Lane 3": "16:30 · Дорожка 3",
  Taken: "Отмечен",
  "5:00 pm · Dojo": "17:00 · Додзё",
  "U12 Volleyball": "Волейбол U12",
  "5:30 pm · Hall A": "17:30 · Зал A",
  "Still open": "Ещё открыт",
  "Month end means chasing fees one message at a time":
    "Конец месяца — это сбор оплат по одному сообщению",
  "Payments arrive by link, by transfer and in cash, and payroll lives in yet another spreadsheet.":
    "Платежи приходят по ссылке, переводом и наличными, а зарплаты живут в ещё одной таблице.",
  "Family invoices in AED, SAR or USD, following each academy's own VAT status":
    "Счета для семей в AED, SAR или USD с учётом статуса НДС каждой академии",
  "Payroll, with bank and WPS files, from the same records":
    "Зарплаты с банковскими файлами и файлами WPS из тех же записей",
  "For the front desk": "Для ресепшена",
  "Closing time on Thursday: AED 3,375.00 overdue across 11 invoices, with a button to send polite reminders. Below, one invoice of AED 450.00 goes from due, to reminded, to paid. Sample data.":
    "Конец рабочего дня в четверг: AED 3,375.00 просрочено по 11 счетам, и кнопка, чтобы отправить вежливые напоминания. Ниже один счёт на AED 450.00 проходит путь от «к оплате» через «напомнили» до «оплачен». Пример данных.",
  "Overdue fees with one reminder button. Sample academy and amounts.":
    "Просроченные оплаты и одна кнопка напоминания. Пример академии и сумм.",
  "Closing time, Thursday": "Конец дня, четверг",
  "{amount} overdue across 11 invoices": "{amount} просрочено по 11 счетам",
  "Send polite reminders": "Отправить вежливые напоминания",
  "Invoice 0142 · Term 2": "Счёт 0142 · Семестр 2",
  Due: "К оплате",
  Reminded: "Напомнили",
  "You train all term, and nobody can show you what changed":
    "Тренируешься весь семестр, и никто не может показать, что изменилось",
  "Progress lives in a coach's memory, so a good term feels the same as a great one.":
    "Прогресс хранится в памяти тренера, поэтому хороший семестр ощущается так же, как отличный.",
  "A player card laid out for each sport, with assessments and goals":
    "Карточка игрока, построенная под каждый вид спорта, с оценками и целями",
  "Coach notes, shared when the coach chooses":
    "Заметки тренера, которыми он делится, когда сам решит",
  "Free to use, in English, Arabic or Russian": "Бесплатно, на английском, арабском или русском",
  "Noura's basketball player card, laid out by the sport, with her ratings on the front and her personal bests on the back. Sample data.":
    "Баскетбольная карточка Нуры, построенная по правилам вида спорта: оценки на лицевой стороне и личные рекорды на обороте. Пример данных.",
  "A player card, shaped by the sport. Sample athlete.":
    "Карточка игрока, устроенная под вид спорта. Пример спортсменки.",
  "A concern arrives as a word in the corridor, and nobody is sure who has seen it":
    "Тревожный сигнал приходит словом в коридоре, и никто не знает, кто его видел",
  "In a chat or an inbox, it can be forwarded, lost or read by the wrong person.":
    "В чате или почте его могут переслать, потерять или прочитать не те люди.",
  "Staff, guardians and older athletes raise a concern in two taps":
    "Сотрудники, опекуны и старшие спортсмены сообщают о проблеме в два касания",
  "It goes straight to the Designated Safeguarding Lead and the people they add":
    "Сообщение идёт прямо к ответственному за защиту детей и к тем, кого он добавит",
  "Every read is logged, and notifications never carry a child's name or detail":
    "Каждый просмотр записывается, а в уведомлениях никогда нет имени ребёнка или подробностей",
  "Safety and safeguarding": "Безопасность и защита детей",
  "How a concern travels: raised in two taps, sent only to the safeguarding lead rota, and the notification says a new concern needs attention with no name or detail. The person who raised it can't read it back, and every read is logged.":
    "Путь сообщения: оно создаётся в два касания, уходит только дежурным ответственным за защиту детей, а уведомление говорит лишь, что новое сообщение требует внимания, без имени и подробностей. Автор не может прочитать его снова, и каждый просмотр записывается.",
  "How a concern reaches the right person. No real case shown.":
    "Как сообщение доходит до нужного человека. Реальные случаи не показаны.",
  "Concern raised": "Сообщение создано",
  "Two taps, from the app": "Два касания в приложении",
  "Sent to the safeguarding lead rota": "Отправлено дежурным ответственным за защиту детей",
  "And the people they add, nobody else": "И тем, кого они добавят, больше никому",
  "“A new concern needs your attention”": "«Новое сообщение требует вашего внимания»",
  "No child's name, no detail": "Без имени ребёнка и подробностей",
  "The person who raised it can't read it back · every read is logged":
    "Автор не может прочитать его снова · каждый просмотр записывается",
  "What we have built so far": "Что мы уже построили",
  "Where Academorix stands today": "Где Academorix сегодня",
  "Building with our first academies in the Gulf.":
    "Создаём вместе с первыми академиями в регионе Залива.",
  // The sport count is the registry's (../../sport-counts.ts), so the title follows it.
  [`${REGISTRY_SPORT_COUNT} sports`]: ruSports(REGISTRY_SPORT_COUNT),
  "Coded in the sport registry, each with its own words. Any other sport runs on the universal profile.":
    "Заложены в реестр видов спорта, у каждого своя терминология. Любой другой спорт работает на универсальном профиле.",
  "English · العربية · Русский": "English · العربية · Русский",
  "Web, desktop, phone": "Веб, компьютер, телефон",
  QA: "QA",
  "Four promises shape every screen": "Четыре обещания определяют каждый экран",
  // Contact page revamp (ACA-2339).
  "Tell us who you are and we'll show you who to talk to. A person on our team reads every message.":
    "Расскажите, кто вы, и мы покажем, к кому обратиться. Каждое сообщение читает человек из нашей команды.",
  "We reply within one working day, Monday to Friday":
    "Отвечаем в течение одного рабочего дня, с понедельника по пятницу",
  "I am…": "Я…",
  "Your choice sets the topic of the form below. You can change it any time.":
    "Ваш выбор задаёт тему формы ниже. Его можно изменить в любой момент.",
  "Running an academy": "Руковожу академией",
  "See it with your own sports, then talk plans with a person, not a script.":
    "Посмотрите платформу на своих видах спорта, а затем обсудите тарифы с человеком, а не по скрипту.",
  "A coach or staff at an academy": "Тренер или сотрудник академии",
  "Most answers are in the help centre. Ask from the console and the reply comes back there.":
    "Большинство ответов есть в справочном центре. Спросите из консоли, и ответ придёт туда же.",
  "A parent or guardian": "Родитель или опекун",
  "Your academy answers questions about sessions, payments and pickups. For help with the app, we're here.":
    "На вопросы о занятиях, оплате и том, кто забирает ребёнка, отвечает ваша академия. С приложением поможем мы.",
  "Press or a partner": "Пресса или партнёр",
  "Pictures, logos and facts are ready in the press kit. Write for interviews and partnerships.":
    "Изображения, логотипы и факты есть в пресс-ките. Пишите нам насчёт интервью и партнёрства.",
  "Asking about data or privacy": "Вопрос о данных или конфиденциальности",
  "Write to legal@ for anything about data. The Trust centre answers most questions first.":
    "По любым вопросам о данных пишите на legal@. Большинство ответов уже есть в Центре доверия.",
  "Worried about a child": "Беспокоюсь о ребёнке",
  "Your route and the contact form": "Ваш маршрут и форма связи",
  "Your route": "Ваш маршрут",
  "Every route": "Все маршруты",
  "Choose who you are above and we'll show the route that fits. Or pick from here:":
    "Выберите выше, кто вы, и мы покажем подходящий маршрут. Или выберите здесь:",
  "Safeguarding and Data and privacy are always below.":
    "Защита детей, а также данные и конфиденциальность всегда ниже.",
  "Your full name": "Ваше полное имя",
  "What would you like to ask?": "О чём вы хотите спросить?",
  "Set from your choice above.": "Выбрано по вашему ответу выше.",
  "Always here": "Всегда здесь",
  "Safety and privacy, whatever you asked":
    "Безопасность и конфиденциальность, о чём бы вы ни спросили",
  "From the Emirates to the Gulf's academies": "Из Эмиратов к академиям Залива",
  "Figentra Technologies FZ-LLC. Visits by appointment.":
    "Figentra Technologies FZ-LLC. Визиты по предварительной записи.",
  "GMT+4": "GMT+4",
  "When we reply": "Когда мы отвечаем",
  "Within one working day. Our working week is Monday to Friday.":
    "В течение одного рабочего дня. Наша рабочая неделя — с понедельника по пятницу.",
  "Working days: Monday to Friday": "Рабочие дни: с понедельника по пятницу",
  // ACA-2941: the night-flight map on the Contact page (board ContactMap B).
  "From the Emirates to academies everywhere": "Из Эмиратов к академиям по всему миру",
  "Academies anywhere in the world, with the apps and this site in 15 languages.":
    "Академии в любой точке мира, а приложения и этот сайт — на 15 языках.",
  "Local options for the UAE and Saudi Arabia: billed in AED or SAR; VAT added where the law requires it.":
    "Местные варианты для ОАЭ и Саудовской Аравии: оплата в AED или SAR; НДС добавляется там, где этого требует закон.",
  "Where we are: a flight map to our office in Dubai":
    "Где мы: карта полёта до нашего офиса в Дубае",
  "Map of the Gulf: our office in Dubai and academy data stored in Doha, Qatar.":
    "Карта Залива: наш офис в Дубае и данные академий, которые хранятся в Дохе, Катар.",
  "Flight map from {origin}, your time zone, to our office in Dubai, {distance} km away.":
    "Карта полёта от вашего часового пояса ({origin}) до нашего офиса в Дубае, {distance} км.",
  "Our office": "Наш офис",
  Doha: "Доха",
  "Academy data stored": "Здесь хранятся данные академий",
  "Your time zone": "Ваш часовой пояс",
  "Gulf time, GMT+4": "Время Залива, GMT+4",
  "Working day in Dubai": "Рабочий день в Дубае",
  "Weekend in Dubai: we reply on Monday": "Выходные в Дубае: ответим в понедельник",
  Destination: "Пункт назначения",
  "Dubai, United Arab Emirates": "Дубай, Объединённые Арабские Эмираты",
  "Time in Dubai": "Время в Дубае",
  "Your time": "Ваше время",
  "Ahead of you": "Опережает вас на",
  "Behind you": "Отстаёт от вас на",
  "Same time as you": "Как у вас",
  "{n} h": "{n} ч",
  "{n} km": "{n} км",
  "Our reply": "Наш ответ",
  "Within one working day": "В течение одного рабочего дня",
  "The route starts from your device's time zone. It stays on your device.":
    "Маршрут начинается с часового пояса вашего устройства и не покидает его.",
  "The Academorix wordmark on paper and on night, the two grounds the brand allows":
    "Словесный знак Academorix на фоне «бумага» и на фоне «ночь», двух фонах, которые допускает бренд",
  Night: "Ночь",
  "The wordmark sits on paper with graphite text and a grass-green mark, or on night with chalk text and a lime mark. Use the symbol alone where the wordmark does not fit.":
    "Словесный знак стоит на фоне «бумага» с графитовым текстом и травяно-зелёным символом или на фоне «ночь» с меловым текстом и лаймовым символом. Где словесный знак не помещается, используйте один символ.",
  Wordmark: "Словесный знак",
  "Arabic wordmark": "Арабский словесный знак",
  Symbol: "Символ",
  "SVG, paper": "SVG, бумага",
  "SVG, night": "SVG, ночь",
  "Clear space": "Свободное поле",
  "Leave one slash width clear on every side of the wordmark. Around the symbol alone, leave one x: {x} of the symbol's height.":
    "Оставляйте вокруг словесного знака свободное поле шириной в одну косую черту с каждой стороны. Вокруг одного символа — одну единицу x: {x} высоты символа.",
  "1 slash": "1 черта",
  x: "x",
  "Minimum size": "Минимальный размер",
  "{px} px · {mm} mm": "{px} пкс · {mm} мм",
  "The wordmark is never narrower than {px} px on screen or {mm} mm in print. Smaller than that, use the symbol.":
    "Словесный знак никогда не бывает уже {px} пкс на экране или {mm} мм в печати. Если меньше, используйте символ.",
  "Stretch, recolour or put the logo on a busy photo":
    "Не растягивайте и не перекрашивайте логотип, не помещайте его на пёструю фотографию",
  // Press kit brand guide: colours and type (ACA-2340). Type samples stay in their own script.
  "Register taken, Hall A": "Register taken, Hall A",
  "Squad swim at **4:30 pm** in lane 3. Orange belts at 5:00 pm in the dojo. Reading text in Barlow, upright, 16 to 18 px.":
    "Squad swim at **4:30 pm** in lane 3. Orange belts at 5:00 pm in the dojo. Reading text in Barlow, upright, 16 to 18 px.",
  "Coach Studio by Academorix": "Coach Studio by Academorix",
  "4 × 100 m · lane 3 · 2:00": "4 × 100 m · lane 3 · 2:00",
  "سُجّل الحضور في القاعة A": "سُجّل الحضور في القاعة A",
  Colours: "Цвета",
  "Lime on night, ink on paper": "Лайм на ночи, графит на бумаге",
  "Lime is our signature. Use it for marks and fills, never for text on white.":
    "Лайм — наш фирменный цвет. Он для знаков и заливок, но никогда не для текста на белом.",
  Volt: "Вольт",
  "Signature lime: marks, fills, the highlighted word":
    "Фирменный лайм: знаки, заливки, выделенное слово",
  "Grass volt": "Травяной вольт",
  "The mark and links on light grounds": "Знак и ссылки на светлом фоне",
  "The dark ground": "Тёмный фон",
  Graphite: "Графит",
  "Text on light grounds": "Текст на светлом фоне",
  Chalk: "Мел",
  "Text on dark grounds": "Текст на тёмном фоне",
  "The light ground": "Светлый фон",
  "The lime scale, light to dark": "Шкала лайма, от светлого к тёмному",
  "500 volt": "500 вольт",
  "700 grass": "700 травяной",
  "Graphite on volt": "Графит на вольте",
  "Volt on night": "Вольт на ночи",
  "Grass volt on paper": "Травяной вольт на бумаге",
  "Volt on paper": "Вольт на бумаге",
  "fine for text": "подходит для текста",
  "never for text": "никогда для текста",
  "Copy HEX": "Скопировать HEX",
  Type: "Шрифты",
  "Type for Latin, Arabic and Cyrillic": "Шрифты для латиницы, арабского и кириллицы",
  "Headings lean forward; reading text stands straight. Every face is open source.":
    "Заголовки наклонены вперёд, основной текст стоит прямо. Все шрифты открытые.",
  "Display and titles, italic capitals": "Крупные заголовки, курсивные прописные",
  "Reading text, labels and data": "Основной текст, подписи и данные",
  "The endorsement line and captions; numbers and code in the mono":
    "Строка «by Academorix» и подписи; цифры и код моноширинным",
  "Arabic titles stand upright, never leaning; reading text; the endorsement line":
    "Арабские заголовки стоят прямо, без наклона; основной текст; строка «by Academorix»",
  "Cyrillic only: Barlow has no Cyrillic, so Russian falls through to these":
    "Только кириллица: в Barlow нет кириллицы, поэтому русский текст набирается этими шрифтами",
  "{family} on Google Fonts": "{family} в Google Fonts",
  // Press kit brand guide: the guide's head, the slash and the drawings (ACA-2340).
  "The brand guide, on this page": "Брендбук — на этой странице",
  "The logo, colours, type, the slash and the drawings, with the rules for each. Every colour and size below is read from the product's own brand files.":
    "Логотип, цвета, шрифты, косая черта и иллюстрации с правилами для каждого. Все цвета и размеры ниже взяты из файлов бренда самого продукта.",
  Logo: "Логотип",
  "The slash": "Косая черта",
  Drawings: "Иллюстрации",
  Pictures: "Снимки",
  "The slash means speed": "Косая черта — это скорость",
  "It leans 12 degrees, and only titles, the current-page tick, the speed bar and the slash itself lean. The slash field belongs to stages: sign-in, the kiosk, empty dashboards.":
    "Наклон — 12 градусов, и наклонены только заголовки, отметка текущей страницы, полоса скорости и сама черта. Поле из черт — только для сцен: вход, киоск, пустые панели.",
  "The slash in lime on a night stage, leaning 12 degrees":
    "Косая черта цвета лайм на ночной сцене, наклон 12 градусов",
  "Slash field": "Поле черт",
  "Stages only: sign-in, the kiosk, empty dashboards": "Только сцены: вход, киоск, пустые панели",
  Lanes: "Дорожки",
  "Behind bands and tables, faded": "За полосами и таблицами, приглушённо",
  "Tick rows": "Ряды отметок",
  "The edge of a section, faded": "Край раздела, приглушённо",
  "Programme field": "Поле программ",
  "Programme pictograms, faded": "Пиктограммы программ, приглушённо",
  "Drawings and pictograms": "Иллюстрации и пиктограммы",
  "{count} drawings in light and dark that lean 10 degrees, and pictograms on a 24 px grid. Free to use beside an article about Academorix.":
    "Иллюстрации ({count}) в светлом и тёмном вариантах с наклоном 10 градусов и пиктограммы на сетке 24 px. Их можно бесплатно использовать в статье об Academorix.",
  "An academy": "Академия",
  "A payment": "Платёж",
  "A win": "Победа",
  "A goal": "Цель",
  "A venue": "Площадка",
  Pictograms: "Пиктограммы",
  "The AI mark": "Знак ИИ",
  "One mark, in brand lime. Never a sparkle, purple or a glow.":
    "Один знак, цвета лайм. Никаких звёздочек, фиолетового и свечения.",
  // Press kit pictures, downloads and closing band (ACA-2340).
  "The full kit": "Весь пресс-кит",
  "The logo pack and the product pictures in one file, {files} files in all.":
    "Логотипы и снимки продукта одним файлом, всего файлов: {files}.",
  "Writing a story?": "Пишете материал?",
  "For an interview, a picture or a fact, write to us and a person answers within one working day.":
    "Для интервью, снимка или справки напишите нам, и человек ответит в течение одного рабочего дня.",
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {
  "From the Emirates to academies everywhere": "Эмиратов",
  "Safety and privacy, whatever you asked": "о чём бы",
  "From the Emirates to the Gulf's academies": "Эмиратов",
  "Building with our first academies in the Gulf": "Заливе",
  "As parents, we felt it first": "родители",
  "One academy, five tools and a group chat": "групповой чат",
  "The worry was never the sport": "спорте",
  "Each person at the academy carries a different load": "своя ноша",
  "Where Academorix stands today": "сегодня",
  "Four promises shape every screen": "каждый экран",
  "Lime on night, ink on paper": "Лайм",
  "The slash means speed": "Косая черта",
};
