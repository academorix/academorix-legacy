import { DATA_LOCATION } from "@academorix/domain/company-facts";

const DL_EN = DATA_LOCATION.en;
const DL_RU = DATA_LOCATION.ru;

/**
 * Russian for the "orgs" area of the 2026-11 redesign. See `../index.ts` for the voice and the
 * rules. Only strings no other part of the dictionary has: the same English text never gets two
 * translations.
 */
export const STRINGS: Record<string, string> = {
  // Hero
  "Academorix for academy groups and authorities": "Academorix для групп академий и ведомств",
  [`One organization above every academy and branch you run. Figures add up across them, each academy keeps its own records, and every record is stored ${DL_EN.short}.`]: `Одна организация над каждой академией и филиалом. Цифры складываются по всем, каждая академия хранит свои записи, и каждая запись хранится ${DL_RU.short}.`,
  "Academorix for Enterprise": "Academorix для тарифа Enterprise",
  "Groups, federations and authorities": "Группы, федерации и ведомства",
  "Security and residency": "Безопасность и место хранения данных",
  "Roll-up, sample data. Elite Sports Group: 616 active athletes and AED 18,682.00 collected, with SAR 7,950.00 on its own line. Under it three academies: Elite Sports Academy, UAE, 3 branches, 412 athletes, in AED; Elite Sports Riyadh, Saudi Arabia, 180 athletes, in its own currency, SAR; Elite Sports Abu Dhabi, in set-up mode, 24 athletes, not yet counted in money.":
    "Сводка, примеры данных. Elite Sports Group: 616 активных спортсменов и AED 18,682.00 собрано, SAR 7,950.00 отдельной строкой. Под ней три академии: Elite Sports Academy, ОАЭ, 3 филиала, 412 спортсменов, в AED; Elite Sports Riyadh, Саудовская Аравия, 180 спортсменов, в своей валюте, SAR; Elite Sports Abu Dhabi, в режиме настройки, 24 спортсмена, в суммах пока не учтена.",
  "Elite Sports Group": "Elite Sports Group",
  "Organization · 3 academies · 2 countries": "Организация · 3 академии · 2 страны",
  "Organization · 3 academies": "Организация · 3 академии",
  "Active athletes": "Активные спортсмены",
  "AED 18,682.00": "AED 18,682.00",
  "SAR 7,950.00": "SAR 7,950.00",
  "collected, on its own line": "собрано, отдельной строкой",
  "on its own line": "отдельной строкой",
  AE: "AE",
  "UAE · 3 branches": "ОАЭ · 3 филиала",
  "Collected, last 30 days": "Собрано за 30 дней",
  "Elite Sports Riyadh": "Elite Sports Riyadh",
  SA: "SA",
  "Its own currency, never converted": "Своя валюта, без пересчёта",
  "own currency": "своя валюта",
  "Elite Sports Abu Dhabi": "Elite Sports Abu Dhabi",
  "Set-up mode": "Режим настройки",
  "UAE · 1 branch": "ОАЭ · 1 филиал",
  None: "Нет",
  "Test payments only": "Только тестовые платежи",
  "Not yet counted in money": "В суммах пока не учтена",
  "Sample data: an invented group, three academies in two countries":
    "Примеры данных: вымышленная группа, три академии в двух странах",
  "Sample data: an invented group, three academies":
    "Примеры данных: вымышленная группа, три академии",
  "Who this page is for": "Для кого эта страница",
  "Several academies under one organization, in one country or two.":
    "Несколько академий в одной организации, в одной или двух странах.",
  "Many branches": "Много филиалов",
  "One academy across sites, venues and timetables.":
    "Одна академия на нескольких площадках, с разными расписаниями.",
  "Federations and authorities": "Федерации и ведомства",
  "Oversight of licences, standards and counts. In beta, by invitation.":
    "Контроль лицензий, стандартов и численности. Бета, по приглашению.",

  // What changes for a group
  "What changes for a group": "Что меняется для группы",
  "One organization": "Одна организация",
  "Above every academy you run, with one switcher and one place to add the next one.":
    "Над каждой вашей академией: один переключатель и одно место, чтобы добавить следующую.",
  "Records, files, video and backups, for every academy in the group.":
    "Записи, файлы, видео и резервные копии каждой академии группы.",
  "Every opening logged": "Каждое открытие записи фиксируется",
  "Who opened a record, when and why, for the academy to read.":
    "Кто открыл запись, когда и зачем: академия может это прочитать.",
  "Sample data: the Elite Sports Group organization home, and the command centre of an invented authority. Oversight is in beta.":
    "Примеры данных: главная организации Elite Sports Group и командный центр вымышленного ведомства. Oversight в бете.",
  "Sample data: the Elite Sports Group organization home.":
    "Примеры данных: главная организации Elite Sports Group.",
  "Organization home · academies side by side": "Главная организации · академии рядом",
  "The organization home for the sample Elite Sports Group: active athletes, collected and overdue per currency, and the three academies side by side, worked out at 16:32":
    "Главная организации в примере Elite Sports Group: активные спортсмены, собранное и просроченное по каждой валюте и три академии рядом, расчёт на 16:32",
  "The command centre of an invented authority, in beta: academies, licences, and licences expiring in 30 days, worked out at 02:00":
    "Командный центр вымышленного ведомства, бета: академии, лицензии и лицензии, истекающие в течение 30 дней, расчёт на 02:00",
  "Organization home": "Главная организации",
  "The organization home for the sample Elite Sports Group: active athletes and money collected per currency, and the academies side by side, worked out at 16:32":
    "Главная организации в примере Elite Sports Group: активные спортсмены и собранные деньги по каждой валюте, академии рядом, расчёт на 16:32",

  // Set-up timeline
  "From sign-up to live": "От регистрации до запуска",
  "Set up side by side, open when it's ready":
    "Настраивайте параллельно, открывайте, когда всё готово",
  "In set-up mode your staff work as normal and nothing reaches families. Steps run alongside each other, then one readiness check opens each academy.":
    "В режиме настройки сотрудники работают как обычно, а семьи ничего не получают. Шаги идут параллельно, затем одна проверка готовности открывает каждую академию.",
  "With Academorix, in set-up mode": "С Academorix, в режиме настройки",
  "Separate tools, one after another": "Отдельные инструменты, один за другим",
  Key: "Обозначения",
  "What the product does": "Что делает продукт",
  "Sign-up": "Регистрация",
  Readiness: "Готовность",
  Organization: "Организация",
  "Made at sign-up. Name it, invite an admin, and it sits above every academy.":
    "Создаётся при регистрации. Назовите её, пригласите администратора, и она встаёт над каждой академией.",
  "No level above the academy": "Выше академии уровня нет",
  Academies: "Академии",
  "Add an academy inside the organization, or copy its structure from one you run.":
    "Добавьте академию в организацию или скопируйте структуру одной из ваших.",
  "Sites, venues and opening hours, each with its own timetable.":
    "Площадки, залы и часы работы, у каждого своё расписание.",
  "Staff invites": "Приглашения сотрудников",
  "Roles by academy, branch or team. Checks with expiry dates block assignment.":
    "Роли по академии, филиалу или команде. Проверки с истёкшим сроком блокируют назначение.",
  Imports: "Импорт",
  "Athletes, families, teams and staff from a spreadsheet. Rows to fix are flagged.":
    "Спортсмены, семьи, команды и сотрудники из таблицы. Строки, которые нужно исправить, отмечаются.",
  "Academorix Pay with {provider}, paid to each academy's own account, in its currency.":
    "Academorix Pay с {provider}: деньги идут на счёт каждой академии, в её валюте.",
  Website: "Сайт",
  "A free site from your teams and times, with trial requests into Enrolment.":
    "Бесплатный сайт из ваших команд и расписания, заявки на пробное занятие попадают в набор.",
  "The system checks payments, safety and messages first. Safety lines can't be skipped.":
    "Сначала система проверяет платежи, безопасность и сообщения. Пункты безопасности пропустить нельзя.",
  "Readiness check, then live": "Проверка готовности, затем запуск",
  "Readiness check": "Проверка готовности",
  "Typical set-up path, illustrative. With Academorix the organization comes first and academies, branches, staff invites, imports, payments and the website overlap in set-up mode before a readiness check opens the academy. With separate tools the same steps follow one another and there is no level above the academy. No time scale.":
    "Типичный путь настройки, для наглядности. С Academorix сначала появляется организация, а затем академии, филиалы, приглашения сотрудников, импорт, платежи и сайт идут параллельно в режиме настройки, пока проверка готовности не откроет академию. С отдельными инструментами те же шаги идут один за другим, а уровня выше академии нет. Без шкалы времени.",
  "Typical set-up path, illustrative": "Типичный путь настройки, для наглядности",
  "No time scale. Your path depends on your data and on the payment provider's checks.":
    "Без шкалы времени. Ваш путь зависит от данных и от проверок платёжного провайдера.",

  // The organization level
  "What groups get": "Что получают группы",
  "The organization level, and the rules under it": "Уровень организации и правила под ним",
  "The academy stays the wall. An organization reads its academies one at a time and adds the results up afterwards.":
    "Академия остаётся границей. Организация читает свои академии по одной, а затем складывает результаты.",
  "Organization level": "Уровень организации",
  "One switcher for the organization and its academies, and one place to add the next. Each academy keeps its own records, money and settings.":
    "Один переключатель для организации и её академий и одно место, чтобы добавить следующую. Каждая академия хранит свои записи, деньги и настройки.",
  "The switcher of the sample Elite Sports Group: the organization, where you are the owner, and its three academies, two in AED and SAR and one in set-up":
    "Переключатель в примере Elite Sports Group: организация, где вы владелец, и её три академии, две в AED и SAR и одна в настройке",
  "Athletes, attendance, collected against billed and overdue, side by side. Updated within 10 minutes of a change; money per currency, never converted.":
    "Спортсмены, посещаемость, собранное против выставленного и просроченное, рядом. Обновляется в течение 10 минут после изменения; деньги по каждой валюте, без пересчёта.",
  "Academies side by side for the sample group: athletes, attendance and overdue per academy, each in its own currency":
    "Академии рядом в примере группы: спортсмены, посещаемость и просрочка по каждой академии, каждая в своей валюте",
  "Roles and reach": "Роли и охват",
  "Owner, admin or viewer, reaching every academy or chosen ones. Out of reach means not there: not a row, a total or a hint.":
    "Владелец, администратор или наблюдатель, с доступом ко всем академиям или к выбранным. Что вне охвата, того нет: ни строки, ни итога, ни намёка.",
  "The organization's members: Khalid Al Mansoori, owner of every academy; Mariam Saleh, admin of every academy and new ones; Omar Haddad, viewer of the Abu Dhabi academy":
    "Участники организации: Халид Аль-Мансури, владелец всех академий; Мариам Салех, администратор всех академий, в том числе новых; Омар Хаддад, наблюдатель академии в Абу-Даби",
  "Data in Helsinki, Finland, for now": "Данные пока в Хельсинки (Финляндия)",
  "Where your data is kept, checked today: records, files and video, backups and website form entries in Finland; the Assistant, when on, in the US or EU":
    "Где хранятся ваши данные, проверено сегодня: записи, файлы, видео, резервные копии и заявки с форм сайта в Финляндии; Ассистент, если включён, в США или ЕС",
  Audit: "Аудит",
  "Every change is written with who and when. Personal and special-category values stay hidden; a reveal needs a reason and is logged too.":
    "Каждое изменение записывается с указанием, кто и когда его сделал. Персональные и особо чувствительные значения скрыты; чтобы их показать, нужна причина, и это тоже записывается.",
  "An audit line, pay profile updated by Mariam Saleh: the bank account shows its last four digits before and after, salary and routing code stay hidden":
    "Строка аудита: профиль оплаты обновила Мариам Салех. Банковский счёт показан последними четырьмя цифрами до и после, оклад и код маршрутизации скрыты",
  "Single sign-on, where offered": "Единый вход, где он доступен",
  "Officials at an authority sign in with its own identity provider, with roles for each office. For academy groups, ask us.":
    "Сотрудники ведомства входят через его собственный провайдер идентификации, с ролями для каждого офиса. Для групп академий спросите нас.",
  "Sign in to Oversight for an invented authority: continue with its own sign-in, or use a passkey; roles come from the authority, one per office":
    "Вход в Oversight для вымышленного ведомства: продолжите через его собственный вход или используйте ключ доступа; роли приходят от ведомства, по одной на офис",
  "Audit lines are recorded, and a reveal needs a reason and is logged too. Single sign-on is offered to authorities in beta.":
    "Строки аудита записываются, а раскрытие требует причины и тоже записывается. Единый вход предлагается ведомствам в бете.",

  // Security
  [`${DL_EN.label}, opened on the record`]: `${DL_RU.label}, открываются под запись`,
  "Academies trust you with children's records, and you trust us with them. Here is where they live and who can open them.":
    "Академии доверяют вам записи о детях, а вы доверяете их нам. Вот где они хранятся и кто может их открыть.",
  "Each academy isolated in the application, and again by the database":
    "Каждая академия изолирована в приложении и ещё раз в базе данных",
  "Two-step sign-in and passkeys; require two-step sign-in for every admin":
    "Двухэтапный вход и ключи доступа; двухэтапный вход можно сделать обязательным для каждого администратора",
  "Encrypted in transit and at rest; backups with point-in-time recovery":
    "Шифрование при передаче и хранении; резервные копии с восстановлением на нужный момент",
  "Families can read who opened their child's records":
    "Семьи могут прочитать, кто открывал записи их ребёнка",
  "Visit the trust centre": "Открыть Центр доверия",
  "Where each kind of data is kept": "Где хранится каждый вид данных",
  What: "Что",
  "Academy records, files, video and backups": "Записи академии, файлы, видео и резервные копии",
  "For every academy in the group, in one region with its own databases, files and backups.":
    "Для каждой академии группы, в одном регионе, со своими базами данных, файлами и резервными копиями.",
  "Hetzner, Helsinki, Finland": "Hetzner, Helsinki, Finland",
  "The Assistant, on from day one until an academy switches it off":
    "Ассистент, включён с первого дня, пока академия его не выключит",
  "The facts a request needs, with contact details removed. Switch it off and that processing stops; everything else keeps working.":
    "Только факты, нужные для запроса, без контактных данных. Выключите его, и эта обработка прекратится, а всё остальное продолжит работать.",
  "Processed in the US or EU": "Обрабатываются в США или ЕС",
  "Website forms": "Формы сайта",
  "Entries pass through the edge on the way to our own system.":
    "По пути заявки проходят через периферийную сеть в нашу собственную систему.",
  "Our own system": "Наша собственная система",
  "Passes through the edge": "Проходят через периферийную сеть",
  "Academorix support": "Поддержка Academorix",
  "Sees an academy only after the academy allows it, for a set time, and every request is recorded.":
    "Видит академию только после её разрешения, на заданное время, и каждый запрос записывается.",
  "By the academy's grant": "По разрешению академии",
  "Time-bound": "На ограниченное время",
  "What never rolls up to the organization": "Что никогда не попадает в сводку организации",
  "Set by Academorix": "Задаёт Academorix",
  "A child's, family's or staff member's name": "Имя ребёнка, семьи или сотрудника",
  "A safeguarding case, its detail or who raised it":
    "Случай по защите детей, его подробности или кто о нём сообщил",
  "Medical, injury or clearance details": "Медицинские данные, травмы или допуски",
  "Messages, notes and documents": "Сообщения, заметки и документы",
  "Money added across currencies": "Деньги, сложенные по разным валютам",
  "Any academy outside a member's reach": "Любая академия вне охвата участника",
  "SOC 2 Type I · preparing": "SOC 2 Type I · готовимся",
  "Independent certification is next. We are preparing for SOC 2 Type I, starting with a review of how our controls are designed.":
    "Следующий шаг: независимая сертификация. Мы готовимся к SOC 2 Type I и начинаем с проверки того, как устроены наши меры контроля.",
  "We answer security questionnaires and supplier forms during onboarding, and sign a data processing agreement.":
    "При подключении мы отвечаем на опросники по безопасности и анкеты поставщиков и подписываем соглашение об обработке данных.",

  // Sample stories
  "Sample stories": "Примеры историй",
  "An invented group, sample data": "Вымышленная группа, примеры данных",
  "How a group runs on Academorix": "Как группа работает на Academorix",
  "Previous story": "Предыдущая история",
  "Next story": "Следующая история",
  "Elite Sports Group · organization": "Elite Sports Group · организация",
  "Three academies, one home for the owner": "Три академии, одна главная для владельца",
  "Khalid sees each academy's athletes, attendance and money side by side, and opens any one of them from the same switcher.":
    "Халид видит спортсменов, посещаемость и деньги каждой академии рядом и открывает любую из них из того же переключателя.",
  "The sample Elite Sports Group: 616 active athletes across 3 academies, listed one by one":
    "Пример Elite Sports Group: 616 активных спортсменов в 3 академиях, по каждой отдельно",
  "Elite Sports Riyadh · Saudi Arabia": "Elite Sports Riyadh · Саудовская Аравия",
  "A second country, a second currency": "Вторая страна, вторая валюта",
  "Riyadh bills families in SAR and is paid to its own account. The group's totals keep AED and SAR on their own lines.":
    "Эр-Рияд выставляет семьям счета в SAR и получает деньги на свой счёт. В итогах группы AED и SAR идут отдельными строками.",
  "Collected of billed, per currency: one line in AED and one in SAR, never one converted figure":
    "Собрано из выставленного по каждой валюте: одна строка в AED и одна в SAR, а не одна пересчитанная цифра",
  "Elite Sports Abu Dhabi · new academy": "Elite Sports Abu Dhabi · новая академия",
  "A new academy, opened in set-up mode": "Новая академия, открытая в режиме настройки",
  "Staff build teams and import athletes while families hear nothing. One readiness check, then the held invitations go out.":
    "Сотрудники собирают команды и импортируют спортсменов, а семьи ничего не получают. Одна проверка готовности, и приглашения, которые ждали, уходят.",
  "Set-up, 2 of 6 in set-up mode: first team added, a coach invited and athletes being added with 8 rows to fix, payments needing information":
    "Настройка, 2 из 6 в режиме настройки: добавлена первая команда, приглашён тренер, спортсмены добавляются, 8 строк нужно исправить, для платежей нужны данные",
  "National Youth Sport Authority · invented":
    "Национальное управление молодёжного спорта · вымышленное",
  "A federation pilot on sample data": "Пилот федерации на примерах данных",
  "Officials see licences, staff checks and counts for every academy. Never a child's name.":
    "Сотрудники ведомства видят лицензии, проверки персонала и численность по каждой академии. Имён детей никогда.",
  "The overview of an invented authority: academies, staff fully verified and licences expiring in 30 days":
    "Обзор вымышленного ведомства: академии, полностью проверенный персонал и лицензии, истекающие в течение 30 дней",

  // Contact
  "Tell us how your academies are set up": "Расскажите, как устроены ваши академии",
  "A person from our team reads every message and replies from hello@academorix.com.":
    "Каждое сообщение читает человек из нашей команды и отвечает с адреса hello@academorix.com.",
  "A call about your academies, branches, currencies and how you report today.":
    "Звонок о ваших академиях, филиалах, валютах и о том, как вы сегодня составляете отчёты.",
  "A demo on the sample group, or on an invented authority for federations.":
    "Демо на примере группы или на вымышленном ведомстве для федераций.",
  "A set-up plan in the product's order: organization, academies, staff, imports, payments, website.":
    "План настройки в порядке продукта: организация, академии, сотрудники, импорт, платежи, сайт.",
  "The Enterprise plan in short": "Тариф Enterprise коротко",
  Capacity: "Объём",
  "{{plan:enterprise.athletes}} athletes and {{plan:enterprise.academies}} academies, more as agreed":
    "{{plan:enterprise.athletes}} спортсменов и {{plan:enterprise.academies}} академий, больше по договорённости",
  Price: "Цена",
  "From {{price:plan.enterprise.month}} a month, {{plan:enterprise.term_months}} months. Prices exclude VAT":
    "От {{price:plan.enterprise.month}} в месяц, на {{plan:enterprise.term_months}} месяцев. Цены указаны без НДС",
  "Own domain": "Собственный домен",
  "Add-on, {{price:addon.own_domain.starter}} a month, on every plan":
    "Дополнение, {{price:addon.own_domain.starter}} в месяц, на любом тарифе",
  Billing: "Оплата",
  "One invoice from us, in {{plan:plans.currency}}": "Один счёт от нас, в {{plan:plans.currency}}",
  "Group, federation or authority": "Группа, федерация или ведомство",
  "you@yourgroup.example": "you@yourgroup.example",
  "Operations or academy manager": "Операции или управляющий академией",
  "Federation or authority official": "Сотрудник федерации или ведомства",
  "IT or data protection": "ИТ или защита данных",
  "One academy, several branches": "Одна академия, несколько филиалов",
  "One, several branches": "Одна, несколько филиалов",
  "2 to 5 academies": "От 2 до 5 академий",
  "2 to 5": "От 2 до 5",
  "More than 5 academies": "Больше 5 академий",
  "More than 5": "Больше 5",
  "A federation or authority": "Федерация или ведомство",
  "An authority": "Ведомство",
  Message: "Сообщение",
  "Three academies in Dubai, Abu Dhabi and Riyadh. We want one view of attendance and fees, with each academy kept separate.":
    "Три академии в Дубае, Абу-Даби и Эр-Рияде. Нам нужен единый обзор посещаемости и оплат, при этом каждая академия должна оставаться отдельной.",
  "Academorix may contact me about this request. No newsletters unless I ask.":
    "Academorix может связаться со мной по этому запросу. Без рассылок, пока я сам не попрошу.",
  "Send to our team": "Отправить нашей команде",
  "Your message reaches our team in our own system.":
    "Ваше сообщение попадает к нашей команде в нашей собственной системе.",
  "Thank you, your message is with our team": "Спасибо, ваше сообщение у нашей команды",
  "A person from our team reads it and replies to {email}.":
    "Его читает человек из нашей команды и отвечает на {email}.",
  "Enter your organization's name.": "Введите название вашей организации.",
  "Choose how many academies.": "Выберите количество академий.",
  "We need your permission to contact you about this request.":
    "Нам нужно ваше разрешение, чтобы связаться с вами по этому запросу.",
  [`Records, files and backups are stored ${DL_EN.short}. We give academies at least 14 days' written notice before a planned move to another location, naming the location and the date. If an outage or the impairment of a region forces a move, we tell them in writing within 72 hours after the move starts, naming the location and the reason.`]: `Записи, файлы и резервные копии хранятся ${DL_RU.short}. Мы письменно уведомляем академии не менее чем за 14 дней до планового переноса данных в другое место, указывая место и дату. Если перенос вызван сбоем или нарушением работы региона, мы письменно сообщаем об этом в течение 72 часов после начала переноса, указывая место и причину.`,
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {
  "Academorix for academy groups and authorities": "и ведомств",
};
