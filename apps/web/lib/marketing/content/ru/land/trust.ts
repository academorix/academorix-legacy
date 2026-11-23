/**
 * Russian for the "trust" area of the 2026-11 redesign. See `../index.ts` for the voice and the
 * rules. Only strings no other part of the dictionary has: the same English text never gets two
 * translations.
 */
export const STRINGS: Record<string, string> = {
  "Expo and Google Analytics 4 in the United States; Footbar, Better Stack and Sanity in the European Union; Unifonic in Saudi Arabia":
    "Expo и Google Analytics 4 в США; Footbar, Better Stack и Sanity в Европейском союзе; Unifonic в Саудовской Аравии",
  "Trust centre: security, residency and privacy":
    "Центр доверия: безопасность, размещение и конфиденциальность",
  "How Academorix protects academy and family data: security, hosting, sub-processors, DPAs, SOC 2 status and responsible disclosure.":
    "Как Academorix защищает данные академий и семей: безопасность, размещение данных, субобработчики, соглашения об обработке данных, статус SOC 2 и ответственное раскрытие уязвимостей.",
  "Know who sees your data": "Знайте, кто видит ваши данные",
  "Academies trust us with children's records. This page sets out how we protect them, where they live, who helps us run the service, and what we are working towards. Academorix is a brand of Figentra Technologies LLC.":
    "Академии доверяют нам записи о детях. Здесь описано, как мы их защищаем, где они хранятся, кто помогает нам вести сервис и к чему мы идём. Academorix — бренд Figentra Technologies LLC.",
  "Isolated per academy": "Своя изоляция у каждой академии",
  "A map of where data lives and who touches it: the academy's records are hosted on Google Cloud in Doha, Qatar; families, coaches, medical staff, academy staff and Academorix support read them within their role; Resend, Twilio and PostHog help run the service; Anthropic and Amazon Bedrock process Assistant questions only when it is on":
    "Карта того, где живут данные и кто к ним прикасается: записи академии размещены в Google Cloud в Дохе (Катар); семьи, тренеры, медики, сотрудники академии и поддержка Academorix читают их в рамках своей роли; Resend, Twilio и PostHog помогают вести сервис; Anthropic и Amazon Bedrock обрабатывают вопросы Ассистента только когда он включён",
  "Who reads it": "Кто их читает",
  "Who helps run it": "Кто помогает вести сервис",
  "Their own child's records, and who opened them":
    "Только записи своего ребёнка и сведения о том, кто их открывал",
  "Their athletes; the medical card only while on duty":
    "Свои спортсмены; медкарту только во время дежурства",
  "Clearances and clinical notes, by medical role":
    "Допуски и клинические заметки, по медицинской роли",
  "By role, branch or team, never more": "По роли, филиалу или команде, и не больше",
  "Only after the academy allows it, for a set time":
    "Только после разрешения академии и на заданное время",
  "Your academy's data": "Данные вашей академии",
  "Records, files, photos, video and backups. Google Cloud, Doha, Qatar (me-central1).":
    "Записи, файлы, фото, видео и резервные копии. Google Cloud, Доха, Катар (me-central1).",
  Encrypted: "Зашифровано",
  US: "США",
  "United States": "Соединённые Штаты",
  "Email and texts": "Почта и SMS",
  Twilio: "Twilio",
  "European Union": "Европейский союз",
  "Product analytics, with consent": "Аналитика продукта, с согласия",
  "AI processing, only when the Assistant is on": "Обработка ИИ, только когда Ассистент включён",
  "Processed, not used to train models. Never medical or safeguarding records.":
    "Обрабатывается, но не используется для обучения моделей. Никогда не касается медицинских записей и записей о защите детей.",
  Anthropic: "Anthropic",
  "Amazon Bedrock": "Amazon Bedrock",
  "Data is backed up automatically in the same hosting region, with point-in-time recovery, and restores are rehearsed rather than assumed.":
    "Резервные копии создаются автоматически в том же регионе размещения, с восстановлением на любой момент; восстановление мы репетируем, а не предполагаем.",
  "Accounts support two-step sign-in and passkeys, and academies can require two-step sign-in for every admin.":
    "Аккаунты поддерживают двухэтапный вход и ключи доступа, а академия может сделать двухэтапный вход обязательным для каждого администратора.",
  "Academy data, including backups, is hosted on Google Cloud in Doha, Qatar (region me-central1). We intend to move it to Amazon Web Services in the United Arab Emirates (region me-central-1) when that environment is ready, and we give academies at least 14 days' written notice before we move their data to another hosting region. If an academy turns the Assistant on, its questions are processed in the United States or the EU. They are not used to train models.":
    "Данные академий, включая резервные копии, размещены в Google Cloud в Дохе (Катар), регион me-central1. Мы планируем перенести их в Amazon Web Services в ОАЭ (регион me-central-1), когда эта среда будет готова, и письменно уведомляем академии не менее чем за 14 дней до переноса их данных в другой регион размещения. Если академия включает Ассистента, его вопросы обрабатываются в США или ЕС и не используются для обучения моделей.",
  "Athlete, family and staff records, files, photos and media, video and video analysis, backups, activity logs":
    "Записи спортсменов, семей и сотрудников, файлы, фото и медиа, видео и видеоанализ, резервные копии, журналы активности",
  "No silent moves.": "Никаких тихих переносов.",
  "Analytics without children.": "Аналитика без данных детей.",
  "One region per academy.": "Один регион на академию.",
  "Each region has its own databases, files and backups. Only a list of web addresses and their region is shared, with no names and no people.":
    "У каждого региона свои базы данных, файлы и резервные копии. Общий только список веб-адресов с их регионами, без имён и без людей.",
  "Yours to take.": "Данные можно забрать.",
  "Export all academy data, or download the data report, at any time.":
    "Выгрузите все данные академии или скачайте отчёт о данных в любой момент.",
  "Map: where academy data is stored and processed":
    "Карта: где хранятся и обрабатываются данные академии",
  "Processed, not used to train models": "Обрабатывается, но не используется для обучения моделей",
  "The console, the apps and your academy website.": "Консоль, приложения и сайт вашей академии.",
  "What you enter is hosted on Google Cloud in Doha, Qatar":
    "То, что вы вводите, размещается в Google Cloud в Дохе (Катар)",
  "Assistant questions leave the hosting region only if your academy turns the Assistant on":
    "Вопросы Ассистента покидают регион размещения только если ваша академия включила Ассистента",
  "Switch the Assistant off at any time: all AI processing outside the hosting region stops and everything else keeps working":
    "Выключите Ассистента в любой момент: вся обработка ИИ за пределами региона размещения прекращается, а всё остальное продолжает работать",
  "Stored here": "Хранится здесь",
  UAE: "ОАЭ",
  "Encrypted in transit and at rest": "Шифрование при передаче и при хранении",
  "Each academy isolated in the app, and again by the database":
    "Каждая академия изолирована в приложении и ещё раз в базе данных",
  "Backed up automatically in the same hosting region, with point-in-time recovery":
    "Автоматические резервные копии в том же регионе размещения с восстановлением на любой момент",
  "Athlete, family and staff records, files, photos, video and video analysis, backups, activity logs":
    "Записи спортсменов, семей и сотрудников, файлы, фото, видео и видеоанализ, резервные копии, журналы активности",
  "Each academy isolated, and again by the database":
    "Каждая академия изолирована, и ещё раз в базе данных",
  "Encore deploys into Figentra's own Google Cloud project":
    "Encore разворачивается в собственном проекте Google Cloud компании Figentra",
  "AI processing: Anthropic, through its API": "Обработка ИИ: Anthropic, через её API",
  "Only when an academy turns AI on. Off until an owner or admin switches it on":
    "Только когда академия включает ИИ. Выключено, пока владелец или администратор его не включит",
  "Email addresses and ID numbers removed before sending; never medical or safeguarding records":
    "Адреса почты и номера документов удаляются перед отправкой; медицинские записи и записи о защите детей не отправляются никогда",
  "A child's data only with their family's AI consent":
    "Данные ребёнка только с согласия его семьи на ИИ",
  "Not used to train models by the provider": "Поставщик не использует их для обучения моделей",
  "The answer comes back. Your academy's records stay in the hosting region. Turning the Assistant off stops all AI processing outside it.":
    "Ответ возвращается. Записи вашей академии остаются в регионе размещения. Если выключить Ассистента, вся обработка ИИ за его пределами прекращается.",
  "Only when an academy turns the Assistant on": "Только когда академия включает Ассистента",
  "Contact details removed; never medical or safeguarding records":
    "Контактные данные удаляются; медицинские записи и записи о защите детей не отправляются никогда",
  "Sweden, EU": "Швеция, ЕС",
  Sweden: "Швеция",
  "AI processing: Amazon Bedrock in Stockholm, used for the Z.ai GLM-5 model":
    "Обработка ИИ: Amazon Bedrock в Стокгольме, для модели Z.ai GLM-5",
  "Same rules as the US: contact details removed, never medical or safeguarding records":
    "Те же правила, что и в США: контактные данные удаляются, медицинские записи и записи о защите детей не отправляются никогда",
  "AI processing: Amazon Bedrock in Stockholm, for the Z.ai GLM-5 model":
    "Обработка ИИ: Amazon Bedrock в Стокгольме, для модели Z.ai GLM-5",
  "Resend and Twilio": "Resend и Twilio",
  "Resend: email delivery. Recipient email address and message":
    "Resend: доставка почты. Адрес получателя и сообщение",
  "Twilio: text messages, when an academy turns them on. Recipient phone number and message":
    "Twilio: SMS, когда академия их включает. Номер телефона получателя и сообщение",
  "Resend: email delivery": "Resend: доставка почты",
  "Twilio: text messages, when an academy turns them on": "Twilio: SMS, когда академия их включает",
  "PostHog: product analytics, with consent. Opaque ids and usage events, never children's personal data":
    "PostHog: аналитика продукта, с согласия. Обезличенные идентификаторы и события использования, личных данных детей никогда",
  "PostHog: product analytics with consent, opaque ids only":
    "PostHog: аналитика продукта с согласия, только обезличенные идентификаторы",
  "A region of its own: an academy there keeps its records, files and backups in that region. It opens after its storage, its outside services and a privacy assessment are signed off. Academies can ask to be told.":
    "Свой отдельный регион: академия там хранит записи, файлы и резервные копии в этом регионе. Он откроется после утверждения хранилища, внешних сервисов и оценки конфиденциальности. Академии могут попросить сообщить им об открытии.",
  "A region of its own": "Свой отдельный регион",
  "An academy there keeps its records, files and backups in that region":
    "Академия там хранит записи, файлы и резервные копии в этом регионе",
  "Opens after its storage, its outside services and a privacy assessment are signed off. Academies can ask to be told":
    "Откроется после утверждения хранилища, внешних сервисов и оценки конфиденциальности. Академии могут попросить сообщить им об открытии",
  "EU region": "Регион ЕС",
  "A region of its own: an academy there keeps its records, files and backups in that region.":
    "Свой отдельный регион: академия там хранит записи, файлы и резервные копии в этом регионе.",
  Demo: "Демо",
  "Fake data only": "Только вымышленные данные",
  "Sales demos and screenshots": "Демонстрации для продаж и скриншоты",
  "A real academy can never be created there": "Настоящую академию там создать нельзя",
  "Hosted in Doha, Qatar: records, files, backups":
    "Размещены в Дохе (Катар): записи, файлы, резервные копии",
  "AI processing: processed, not used to train models":
    "Обработка ИИ: обрабатывается, но не используется для обучения моделей",
  "Sub-processor location": "Расположение субобработчика",
  "Future region": "Будущий регион",
  "Use Tab to move between places": "Клавишей Tab переходите между местами",
  "Pause animation": "Остановить анимацию",
  "Play animation": "Запустить анимацию",
  "Every place on the map, as a list": "Все места на карте списком",
  "Global network:": "Глобальная сеть:",
  "Cloudflare, website delivery, no academy data":
    "Cloudflare, доставка сайта, без данных академий",
  "Deployment platform:": "Платформа развёртывания:",
  "Encore Cloud, deploying into Figentra's own Google Cloud project":
    "Encore Cloud, развёртывание в собственном проекте Google Cloud компании Figentra",
  "Also outside the hosting region:": "Также за пределами региона размещения:",
  "Stripe, Expo and Google Analytics 4 in the United States; Footbar, Better Stack and Sanity in the European Union; Unifonic in Saudi Arabia":
    "Stripe, Expo и Google Analytics 4 в США; Footbar, Better Stack и Sanity в Европейском союзе; Unifonic в Саудовской Аравии",
  "Off for now:": "Пока отключено:",
  "reading scanned documents (Amazon Textract) and Google Wallet passes":
    "распознавание отсканированных документов (Amazon Textract) и карты Google Wallet",
  "All sub-processors": "Все субобработчики",
  "Who can see what": "Кто что видит",
  "Every look is limited, and logged": "Каждый просмотр ограничен и записывается",
  Roles: "Роли",
  "People see what their role allows": "Каждый видит то, что разрешает его роль",
  "Owners choose each person's role and the branches or teams it covers. A coach sees the athletes they coach; a medical record needs a medical role, which an owner or admin does not get by default.":
    "Владелец выбирает роль каждого человека и филиалы или команды, которые она охватывает. Тренер видит спортсменов, которых тренирует; для медицинской записи нужна медицинская роль, которой по умолчанию нет ни у владельца, ни у администратора.",
  "Roles scoped to the academy, a branch, a team or a person":
    "Роли на уровне академии, филиала, команды или человека",
  "Medical and safeguarding records only for the roles that need them":
    "Медицинские записи и записи о защите детей только для ролей, которым они нужны",
  "Academorix support can see an academy only after the academy allows it, for a set time":
    "Поддержка Academorix видит академию только после её разрешения и на заданное время",
  "Confirm it's you before a sensitive action: exporting November pay with full bank details asks for a passkey or an authenticator code, and is recorded in the audit log.":
    "Подтвердите, что это вы, перед важным действием: выгрузка ноябрьской зарплаты с полными банковскими реквизитами запрашивает ключ доступа или код из приложения-аутентификатора и записывается в журнал аудита.",
  "Before an export with bank details, staff confirm it's them.":
    "Перед выгрузкой с банковскими реквизитами сотрудник подтверждает, что это он.",
  "Changes recorded, values masked": "Изменения записываются, значения скрыты",
  "Every change is written to the audit log with who made it and when. Personal and special-category values stay hidden in the list; revealing them needs the right permission and a reason, and the reveal is logged too.":
    "Каждое изменение записывается в журнал аудита с указанием, кто и когда его сделал. Персональные и особо чувствительные значения в списке скрыты; чтобы их показать, нужны соответствующее право и причина, и сам показ тоже записывается.",
  "Owners and admins read the audit log": "Журнал аудита читают владельцы и администраторы",
  "Families read who opened their own child's medical card, photos and reports":
    "Семьи видят, кто открывал медкарту, фото и отчёты их ребёнка",
  "Log lines can't be edited or deleted": "Строки журнала нельзя изменить или удалить",
  "An audit log entry for a safeguarding case update: status, assigned to and readers are hidden as special category, with a Reveal values button.":
    "Запись в журнале аудита об обновлении дела по защите ребёнка: статус, ответственный и читатели скрыты как особо чувствительные данные, есть кнопка «Показать значения».",
  "Special-category values stay hidden until someone gives a reason.":
    "Особо чувствительные значения скрыты, пока кто-то не укажет причину.",
  "Every provider that touches personal data, grouped by purpose, with the data each one sees and where it is processed. It matches Annex C of our DPA.":
    "Каждый поставщик, который имеет дело с персональными данными, сгруппирован по назначению, с указанием данных, которые он видит, и места обработки. Список совпадает с приложением C к нашему соглашению об обработке данных.",
  Data: "Данные",
  Location: "Расположение",
  Provider: "Поставщик",
  "Core infrastructure": "Основная инфраструктура",
  "Amazon Web Services": "Amazon Web Services",
  "Service logs and traces": "Журналы и трассировки сервисов",
  "Set out in our DPA": "Указано в нашем DPA",
  Encore: "Encore",
  "Website traffic; forms pass through to our hosting region":
    "Трафик сайта; формы передаются в наш регион размещения",
  "Contact details removed. Not used to train models":
    "Контактные данные удаляются. Не используется для обучения моделей",
  "Same rules. Not used to train models": "Те же правила. Не используется для обучения моделей",
  "Card payments": "Платежи картой",
  "Payer billing details, payout details": "Платёжные данные плательщика, реквизиты для выплат",
  "Email, SMS and push": "Почта, SMS и push-уведомления",
  "Recipient address and message": "Адрес получателя и сообщение",
  "Recipient phone number and message": "Номер телефона получателя и сообщение",
  Unifonic: "Unifonic",
  "Device token and notification text": "Токен устройства и текст уведомления",
  Reliability: "Надёжность",
  "Email address, if you subscribe": "Адрес электронной почты, если вы подписаны",
  "Product and website": "Продукт и сайт",
  "Opaque ids and usage events, no personal data":
    "Обезличенные идентификаторы и события использования, без персональных данных",
  Wearables: "Носимые устройства",
  "Independent certification is next. We are preparing for SOC 2 Type I, starting with an independent review of how our controls are designed. Until then, our security questionnaire and DPA are available on request.":
    "Независимая сертификация — следующий шаг. Мы готовимся к SOC 2 Type I, начиная с независимой проверки того, как устроены наши меры контроля. До тех пор наш опросник по безопасности и DPA доступны по запросу.",
  "An independent auditor reviews how our controls are designed. This page shows the report date once it is issued.":
    "Независимый аудитор проверяет, как устроены наши меры контроля. Эта страница покажет дату отчёта, как только он будет выпущен.",
  Preparing: "Готовимся",
  "Academies are the data controller; we process data on their behalf. Our DPA sets out how, including the UAE and Saudi personal data protection laws and GDPR-style terms.":
    "Академии — операторы данных, а мы обрабатываем их от имени академий. DPA описывает, как именно, включая законы о защите персональных данных ОАЭ и Саудовской Аравии и условия в духе GDPR.",
  "Takes a minute. We send the DPA to your work email.":
    "Займёт минуту. Мы отправим DPA на вашу рабочую почту.",
  "Security: how one academy is kept apart from another":
    "Безопасность: как одна академия отделена от другой",
  "Tenant isolation, encryption, roles, sign-in, staff checks, the audit log and support access at Academorix, and what comes next for certification.":
    "Изоляция клиентов, шифрование, роли, вход, проверки сотрудников, журнал аудита и доступ поддержки в Academorix, а также следующие шаги по сертификации.",
  "For IT, procurement and data protection officers":
    "Для ИТ, закупок и ответственных за защиту данных",
  "One bug must never open another academy's records":
    "Одна ошибка не должна открывать записи другой академии",
  "Academies trust us with children's records. This is how they are protected, who can open them, and how you can check. We say what is built, and what comes next.":
    "Академии доверяют нам записи о детях. Вот как они защищены, кто может их открыть и как это проверить. Мы говорим, что уже построено, а что ещё впереди.",
  "Request our security pack": "Запросить наш пакет по безопасности",
  "The layers a request passes through: sign-in, session, roles, database, encryption and log":
    "Слои, через которые проходит запрос: вход, сессия, роли, база данных, шифрование и журнал",
  "Sign-in": "Вход",
  "Your own sign-in, or UAE PASS. Admins also need a second step.":
    "Ваш собственный вход или UAE PASS. Администраторам нужен ещё и второй шаг.",
  "Second step required": "Второй шаг обязателен",
  Session: "Сессия",
  "The academy comes from your signed-in session, never from a request.":
    "Академия определяется по вашей сессии входа, а не по запросу.",
  "Each person sees only what their role opens. Owners and admins cannot read safeguarding cases.":
    "Каждый видит только то, что открывает его роль. Владельцы и администраторы не могут читать дела по защите детей.",
  "Rota only": "Только дежурные",
  Database: "База данных",
  "Row-level security on every academy table. A forgotten filter returns nothing.":
    "Защита на уровне строк в каждой таблице академии. Забытый фильтр ничего не вернёт.",
  "Checked on every row": "Проверяется в каждой строке",
  "Encryption and log": "Шифрование и журнal",
  "TLS in transit, encrypted at rest. Every read of a child's sensitive record is logged.":
    "TLS при передаче, шифрование при хранении. Каждое чтение чувствительной записи ребёнка записывается в журнал.",
  "Logged with a reason": "Записывается с причиной",
  "The access log: every staff read of a child's sensitive records, with who, what and when. Dr Leila Farouk opened a medical card, Sara Nasser a safeguarding record and Omar Haddad a medical card; the reason given for the first is a pre-session check before U14 Basketball at 16:30.":
    "Журнал доступа: каждый просмотр сотрудником чувствительных записей ребёнка, с указанием, кто, что и когда. Др Лейла Фарук открыла медкарту, Сара Нассер — запись о защите ребёнка, Омар Хаддад — медкарту; причина у первой — проверка перед тренировкой U14 по баскетболу в 16:30.",
  "Sample data: the access log of an invented academy.":
    "Демонстрационные данные: журнал доступа вымышленной академии.",
  "Walled twice": "Защита в два слоя",
  "The application and the database each keep academies apart.":
    "Приложение и база данных по отдельности разделяют академии.",
  "Opened on the record": "Открытие остаётся в записи",
  "Every read of a child's sensitive records is logged, with a reason.":
    "Каждое чтение чувствительных записей ребёнка записывается с причиной.",
  "Kept in one hosting region": "Хранятся в одном регионе размещения",
  "Records, files, video and backups.": "Записи, файлы, видео и резервные копии.",
  "Where, exactly": "Где именно",
  "One academy never sees another": "Одна академия никогда не видит другую",
  "Children's records are the point of the product, so the wall between academies is built twice. A mistake in one layer is caught by the other.":
    "Записи о детях — суть продукта, поэтому стена между академиями построена дважды. Ошибка в одном слое ловится другим.",
  "Academy comes from the session, never from a request":
    "Академия определяется по сессии, а не по запросу",
  "Row-level security on every academy table": "Защита на уровне строк в каждой таблице академии",
  "A forgotten filter returns nothing": "Забытый фильтр ничего не вернёт",
  "Tested on every service before it ships": "Проверяется в каждом сервисе до выпуска",
  "A request": "Запрос",
  "Open the U12 Girls register": "Открыть журнал посещаемости девочек U12",
  "The application asks who you are": "Приложение спрашивает, кто вы",
  "The academy comes from your signed-in session. A request can name an academy, but it is never believed.":
    "Академия определяется по вашей сессии входа. Запрос может назвать академию, но ему никогда не верят.",
  "The database checks every row again": "База данных ещё раз проверяет каждую строку",
  "Row-level security is on for every academy table. A filter that someone forgets returns nothing, not someone else's rows.":
    "Защита на уровне строк включена в каждой таблице академии. Фильтр, который кто-то забыл, ничего не вернёт, а не чужие строки.",
  "Its own rows": "Свои строки",
  "Another academy": "Другая академия",
  "No rows. Not even a count.": "Строк нет. Даже счётчика.",
  "Two checks.": "Две проверки.",
  "The second one is in the database, so it holds even when application code is wrong.":
    "Вторая находится в базе данных, поэтому работает, даже если код приложения ошибается.",
  Encryption: "Шифрование",
  "Encrypted on the way and at rest": "Шифрование при передаче и при хранении",
  "Everything that moves is wrapped in TLS, and everything stored is encrypted: databases, backups and the files families upload.":
    "Всё, что передаётся, защищено TLS, а всё, что хранится, зашифровано: базы данных, резервные копии и файлы, которые загружают семьи.",
  "TLS for every connection to the console, apps and website":
    "TLS для каждого соединения с консолью, приложениями и сайтом",
  "Databases, backups and file storage encrypted at rest":
    "Базы данных, резервные копии и хранилище файлов зашифрованы при хранении",
  "Files kept in a private store, opened by short-lived signed links, never public addresses":
    "Файлы лежат в закрытом хранилище и открываются по недолговечным подписанным ссылкам, никогда по публичным адресам",
  "Uploads scanned before anyone can open them":
    "Загруженные файлы проверяются, прежде чем кто-либо сможет их открыть",
  "Bank details masked everywhere; a full value leaves only in an audited export":
    "Банковские реквизиты везде скрыты; полное значение уходит только в выгрузке с записью в журнал",
  "Backups in the console's data settings: automatic backups of databases and files in the UAE, point-in-time recovery on, restore rehearsal scheduled, and encryption in transit and at rest.":
    "Резервные копии в настройках данных консоли: автоматические копии баз данных и файлов в ОАЭ, восстановление на любой момент включено, репетиция восстановления запланирована, шифрование при передаче и при хранении.",
  "sit in the same hosting region as the records, with point-in-time recovery.":
    "находятся в том же регионе размещения, что и записи, с восстановлением на любой момент.",
  "Access control and roles": "Контроль доступа и роли",
  "Each person sees what their job needs": "Каждый видит то, что нужно для его работы",
  "Roles say what a person can do, and a team or branch says where. Medical notes and safeguarding cases sit behind their own restricted permissions that no role inherits by default.":
    "Роль определяет, что человек может делать, а команда или филиал — где. Медицинские заметки и дела по защите детей защищены отдельными ограниченными правами, которые по умолчанию не наследует ни одна роль.",
  "Owner, admin, coach, front desk, finance and medical, or a custom role":
    "Владелец, администратор, тренер, ресепшен, финансы, медик или своя роль",
  "Reach by academy, branch or team": "Охват по академии, филиалу или команде",
  "Preview the app as any role before you grant it":
    "Посмотрите приложение глазами любой роли, прежде чем её назначить",
  "Changes to a role are written to the audit log": "Изменения ролей записываются в журнал аудита",
  "Roles and permissions: admin, coach, front desk and finance against seeing athletes, editing after the day, refunding a payment, and reading clinical notes or safeguarding cases, which no role has. Coaches see their own teams.":
    "Роли и права: администратор, тренер, ресепшен и финансы в сопоставлении с просмотром спортсменов, правкой после окончания дня, возвратом платежа и чтением клинических заметок или дел по защите детей, чего нет ни у одной роли. Тренеры видят только свои команды.",
  "The app hides what you cannot do, and the server answers anyway.":
    "Приложение скрывает то, чего вы не можете, а сервер всё равно отвечает сам.",
  "Permissions are decided by the server.": "Права определяет сервер.",
  "Strong sign-in without a wall of rules": "Надёжный вход без стены правил",
  "Email first, then a passkey or an authenticator code. Academies can require a second step for every admin, and sensitive actions ask again.":
    "Сначала почта, затем ключ доступа или код из приложения-аутентификатора. Академия может потребовать второй шаг от каждого администратора, а важные действия запрашивают подтверждение ещё раз.",
  "Passkeys, email, Google, Apple and UAE PASS": "Ключи доступа, почта, Google, Apple и UAE PASS",
  "Second step required for admins when you choose":
    "Второй шаг обязателен для администраторов, если вы так решите",
  "Step-up before sensitive actions": "Дополнительное подтверждение перед важными действиями",
  "Sessions end on sign-out, and the device key is cleared":
    "Сессии заканчиваются при выходе, ключ устройства стирается",
  "Sign in to Elite Sports Academy: an email field, continue with email, use a passkey, Google, Apple and UAE PASS, and a second step required for admins.":
    "Вход в Elite Sports Academy: поле электронной почты, продолжить по почте, использовать ключ доступа, Google, Apple и UAE PASS и обязательный второй шаг для администраторов.",
  "Sample sign-in.": "Пример входа.",
  "Know who is working with children": "Знайте, кто работает с детьми",
  "Every staff member has one approved official photo and credentials with dates. Families and athletes keep drawn avatars, so a child's face is never the face of the product.":
    "У каждого сотрудника одно утверждённое официальное фото и документы с датами. Семьи и спортсмены остаются с нарисованными аватарами, поэтому лицо ребёнка никогда не становится лицом продукта.",
  "One approved official photo shown with a verified mark":
    "Одно утверждённое официальное фото с отметкой о проверке",
  "Background check, coaching licence and first aid with expiry dates":
    "Проверка биографии, тренерская лицензия и первая помощь со сроками действия",
  "Assignment warns or blocks when a credential lapses":
    "Назначение предупреждает или блокирует, когда срок документа истёк",
  "Identity checks for adults are coming as an add-on, {{price:meter.checks.identity}} a check":
    "Проверки личности взрослых появятся как дополнение, {{price:meter.checks.identity}} за проверку",
  "UAE background checks follow as an add-on, {{price:meter.checks.background}} a check":
    "Проверки биографии в ОАЭ появятся позже как дополнение, {{price:meter.checks.background}} за проверку",
  "Staff record of Omar Haddad, head coach at Downtown Sports Park, with his official photo approved, a valid background check and coaching licence, and first aid expiring on 22 November.":
    "Карточка сотрудника Омара Хаддада, старшего тренера в Downtown Sports Park: официальное фото утверждено, проверка биографии и тренерская лицензия действительны, первая помощь истекает 22 ноября.",
  "Identity and background checks are Coming.": "Проверки личности и биографии скоро появятся.",
  "Sample staff record.": "Пример карточки сотрудника.",
  "Every opening is on the record": "Каждое открытие записано",
  "The audit log is tamper-evident and written by the server. Personal and special-category values stay masked until someone with permission gives a reason, and that reveal is logged too.":
    "Журнал аудита защищён от подделки и пишется сервером. Персональные и особо чувствительные значения скрыты, пока сотрудник с нужным правом не укажет причину, и этот показ тоже записывается.",
  "Who, what, when and the reason, with before and after for changes":
    "Кто, что, когда и почему, с значением до и после изменения",
  "Masked values, revealed only with a reason":
    "Скрытые значения, которые показываются только по причине",
  "Families read every staff view of their own child's records":
    "Семьи видят каждый просмотр сотрудниками записей их ребёнка",
  "Safeguarding reads are logged and hidden from the family's view":
    "Чтения записей о защите ребёнка записываются и скрыты от семьи",
  "Kept for seven years": "Хранится семь лет",
  "Read the access log": "Читать журнал доступа",
  "The access log: Dr Leila Farouk opened a medical card for a pre-session check, Sara Nasser a safeguarding record for case evidence (rota only), Omar Haddad a medical card while on duty, and Mariam Saleh updated a pay profile with the values hidden.":
    "Журнал доступа: др Лейла Фарук открыла медкарту для проверки перед тренировкой, Сара Нассер — запись о защите ребёнка для материалов дела (только дежурные), Омар Хаддад — медкарту во время дежурства, а Мариам Салех обновила платёжный профиль со скрытыми значениями.",
  "a family reads for its own child, and an admin reads for the academy.":
    "семья читает его для своего ребёнка, а администратор — для академии.",
  "The access log": "Журнал доступа",
  "Support access": "Доступ поддержки",
  "We see your academy only when you say so":
    "Мы видим вашу академию только когда вы это разрешите",
  "Academorix staff have no standing access to an academy's records. You allow it, for a set time and a stated reason, and every request made in the session is recorded.":
    "У сотрудников Academorix нет постоянного доступа к записям академии. Вы разрешаете его на заданное время и по названной причине, и каждый запрос в ходе сессии записывается.",
  "Time-boxed grants you can withdraw at any moment":
    "Ограниченный по времени доступ, который можно отозвать в любой момент",
  "Each request logged with method, page and outcome":
    "Каждый запрос записан: метод, страница и результат",
  "Special-category pages redacted in the activity view":
    "Страницы с особо чувствительными данными скрыты в просмотре активности",
  "Our support chat runs on our own servers and receives only a user id, role, academy name, plan and language":
    "Наш чат поддержки работает на наших серверах и получает только идентификатор пользователя, роль, название академии, тариф и язык",
  "Support access settings: a grant for a support ticket that ends in 2 hours, allowed by Mariam Saleh with a reason, with buttons to withdraw it now or see what was opened, and the support session lines.":
    "Настройки доступа поддержки: доступ для обращения в поддержку, который заканчивается через 2 часа, разрешён Мариам Салех с указанием причины, с кнопками «Отозвать сейчас» и «Посмотреть, что открывалось» и строками сессии поддержки.",
  "The session lines are shown to your owners and admins.":
    "Строки сессии видят владельцы и администраторы вашей академии.",
  "Sample grant.": "Пример выданного доступа.",
  "Incident response": "Реагирование на инциденты",
  "If something goes wrong, you hear it from us first":
    "Если что-то пойдёт не так, вы узнаете об этом от нас первыми",
  "A written plan, practised, with one rule: the academy is told directly, and told the truth.":
    "Письменный план, который мы отрабатываем, с одним правилом: академию уведомляют напрямую и говорят ей правду.",
  "Detect and contain": "Обнаружить и сдержать",
  "Alerts reach the engineers on call, and the affected service is isolated first.":
    "Оповещения приходят дежурным инженерам, и затронутый сервис сначала изолируется.",
  "Tell the academy": "Сообщить академии",
  "Affected academies hear from us directly, with what happened and what it touched.":
    "Затронутые академии узнают об этом от нас напрямую: что произошло и чего это коснулось.",
  "Fix and verify": "Исправить и проверить",
  "We repair the cause, restore from backup if needed and check the result.":
    "Мы устраняем причину, при необходимости восстанавливаем из резервной копии и проверяем результат.",
  "Learn in the open": "Учиться открыто",
  "A written review follows, and the fix goes into the tests so it stays fixed.":
    "Затем следует письменный разбор, а исправление попадает в тесты, чтобы оно так и осталось исправленным.",
  "Found something? Tell us": "Нашли что-то? Сообщите нам",
  "We welcome good-faith research and answer every report. Our security contact is published in a security.txt file on the site, with the details of how to reach us and how we reply.":
    "Мы приветствуем добросовестные исследования и отвечаем на каждое сообщение. Наши контакты по безопасности опубликованы в файле security.txt на сайте вместе с тем, как нас найти и как мы отвечаем.",
  "Read security.txt": "Читать security.txt",
  "Report it privately": "Сообщите о находке конфиденциально",
  "Send what you found and how to repeat it. Please do not read or change other people's data.":
    "Пришлите, что вы нашли и как это воспроизвести. Пожалуйста, не читайте и не меняйте чужие данные.",
  "We reply and fix": "Мы отвечаем и исправляем",
  "You get an acknowledgement, updates while we work, and credit when the fix ships if you want it.":
    "Вы получите подтверждение, обновления по ходу работы и упоминание, когда выйдет исправление, если захотите.",
  "Certification roadmap": "План сертификации",
  "Independent certification is next": "Независимая сертификация — следующий шаг",
  "We are preparing for SOC 2 Type I, followed by an independent penetration test. We will claim each one on the day it exists, and not before.":
    "Мы готовимся к SOC 2 Type I, а затем к независимому тесту на проникновение. О каждом из них мы объявим в день, когда он состоится, и не раньше.",
  "Working practices": "Рабочие практики",
  "Data processing agreement signed on request":
    "Соглашение об обработке данных подписывается по запросу",
  "Security questionnaires answered during onboarding":
    "Мы отвечаем на опросники по безопасности при подключении",
  "Isolation, audit log and backups tested":
    "Изоляция, журнал аудита и резервные копии проверены тестами",
  "Child safety commitments written down": "Обязательства по безопасности детей записаны",
  "We are preparing for SOC 2 Type I, the first independent report on how we run security":
    "Мы готовимся к SOC 2 Type I, первому независимому отчёту о том, как мы управляем безопасностью",
  "Policies and evidence are being collected now": "Политики и доказательства собираются сейчас",
  "The trust centre will say the day the report exists":
    "Центр доверия сообщит день, когда отчёт будет выпущен",
  Then: "Затем",
  "Independent penetration test": "Независимый тест на проникновение",
  "A test by an independent firm, with findings summarised for customers":
    "Тест от независимой компании, с кратким изложением результатов для клиентов",
  "A sub-processor list you can subscribe to":
    "Список субобработчиков, на который можно подписаться",
  "A public status page with incident history": "Публичная страница статуса с историей инцидентов",
  "Who helps us run it": "Кто помогает нам вести сервис",
  "Our providers, by name": "Наши поставщики по именам",
  "Each provider does one job and receives only what that job needs. A full, subscribable list is coming, and the data residency page shows where each one sits.":
    "Каждый поставщик выполняет одну задачу и получает только то, что для неё нужно. Полный список с подпиской появится позже, а страница о размещении данных показывает, где находится каждый из них.",
  "Send us your security questionnaire": "Пришлите нам свой опросник по безопасности",
  "Data residency: where your children's data lives":
    "Размещение данных: где живут данные ваших детей",
  "Academy records, files, video and backups are hosted on Google Cloud in Doha, Qatar, with a planned move to AWS in the UAE. What leaves the hosting region, and why.":
    "Записи академии, файлы, видео и резервные копии размещены в Google Cloud в Дохе (Катар), перенос в AWS в ОАЭ запланирован. Что покидает регион размещения и почему.",
  "For procurement and data protection officers": "Для закупок и ответственных за защиту данных",
  "Records, files, video and backups are hosted on Google Cloud in Doha, Qatar (region me-central1). We intend to move them to Amazon Web Services in the UAE (region me-central-1), with at least 14 days' written notice. A few things leave the hosting region for a stated reason, and this page names every one.":
    "Записи, файлы, видео и резервные копии размещены в Google Cloud в Дохе (Катар), регион me-central1. Мы планируем перенести их в Amazon Web Services в ОАЭ (регион me-central-1) с письменным уведомлением не менее чем за 14 дней. Немногое покидает регион размещения по названной причине, и эта страница называет каждый такой случай.",
  "Read the security page": "Читать страницу о безопасности",
  "A map of where data lives: Doha, Qatar is live, Saudi Arabia is coming, and the Assistant processes in the United States or the EU only when an academy turns it on":
    "Карта того, где живут данные: Доха (Катар) работает, Саудовская Аравия скоро, а Ассистент обрабатывает данные в США или ЕС только когда академия его включает",
  "Google Cloud me-central1. Records, files, video and backups.":
    "Google Cloud me-central1. Записи, файлы, видео и резервные копии.",
  "Its own cell. Target: December 2026.": "Своя отдельная ячейка. Целевой срок: декабрь 2026.",
  "EU, Stockholm": "ЕС, Стокгольм",
  "The Assistant only, when it is on.": "Только для Ассистента, когда он включён.",
  "The Assistant only, when it is on. Not used to train models.":
    "Только для Ассистента, когда он включён. Не используется для обучения моделей.",
  "US and EU": "США и ЕС",
  "The Assistant only, when on": "Только для Ассистента, когда он включён",
  "Product analytics receive opaque ids. Names, photos and medical notes never leave the product.":
    "Аналитика продукта получает обезличенные идентификаторы. Имена, фото и медицинские заметки никогда не покидают продукт.",
  "Yours to take": "Данные можно забрать",
  "Where each kind is kept": "Где хранится каждый вид данных",
  "Shown in your own settings, checked daily": "Показано в ваших настройках, проверяется ежедневно",
  "You do not have to take this page's word for it. The console lists each kind of data, where it is stored and where it is processed.":
    "Вам не нужно верить этой странице на слово. Консоль показывает каждый вид данных, где он хранится и где обрабатывается.",
  "Hosted in Doha, Qatar: records, files, video, backups and logs":
    "Размещены в Дохе (Катар): записи, файлы, видео, резервные копии и журналы",
  "One exception, switched off by one toggle":
    "Одно исключение, которое выключается одним переключателем",
  "Where each kind of data is kept, checked today: athlete, family and staff records, attendance, schedule and money, documents, photos and files, video and video analysis, and backups and activity logs are stored and processed in the UAE; Assistant questions are processed in the United States or European Union as the one exception, with a switch to turn the Assistant off.":
    "Где хранится каждый вид данных, проверено сегодня: записи спортсменов, семей и сотрудников, посещаемость, расписание и деньги, документы, фото и файлы, видео и видеоанализ, резервные копии и журналы активности хранятся и обрабатываются в ОАЭ; вопросы Ассистента обрабатываются в США или ЕС как единственное исключение, с переключателем, который отключает Ассистента.",
  "Every academy sees where each kind of its data is kept, checked every day. Sample data.":
    "Каждая академия видит, где хранится каждый вид её данных; это проверяется каждый день. Демонстрационные данные.",
  "In your settings.": "В ваших настройках.",
  "Your region: United Arab Emirates, covering all 3 branches, chosen at sign-up by the owner and changed only by migration with us; links to export all academy data, download the data report and see who viewed what.":
    "Ваш регион: Объединённые Арабские Эмираты, охватывает все 3 филиала, выбран владельцем при регистрации и меняется только переносом вместе с нами; со ссылками, чтобы выгрузить все данные академии, скачать отчёт о данных и увидеть, кто что просматривал.",
  "Regional cells": "Региональные ячейки",
  "One region per academy, a cell of its own": "Один регион на академию, у каждого своя ячейка",
  "Each region has its own databases, files and backups. Between regions we share only a list of web addresses and the region each belongs to, with no names and no people.":
    "У каждого региона свои базы данных, файлы и резервные копии. Между регионами мы делимся только списком веб-адресов и регионом каждого из них, без имён и без людей.",
  "Google Cloud me-central1. Records, files, video, backups and the audit log for every academy, with its own databases.":
    "Google Cloud me-central1. Записи, файлы, видео, резервные копии и журнал аудита каждой академии, со своими базами данных.",
  "Where new academies are created": "Где создаются новые академии",
  "A cell of its own, so an academy there keeps its records, files and backups in the Kingdom.":
    "Своя отдельная ячейка: академия там хранит записи, файлы и резервные копии внутри Королевства.",
  "Target: December 2026": "Целевой срок: декабрь 2026",
  "Opens when its storage, outside services and privacy assessment are signed off":
    "Откроется после утверждения хранилища, внешних сервисов и оценки конфиденциальности",
  "ZATCA e-invoices follow with it": "Электронные счета ZATCA появятся вместе с ним",
  "A cell of its own for academies that need to be kept in the EU.":
    "Своя отдельная ячейка для академий, которым нужно оставаться в Европейском союзе.",
  "Same design as the Doha cell": "Тот же дизайн, что и у ячейки в Дохе",
  "Academies can ask to be told when it opens": "Академии могут попросить сообщить им об открытии",
  "What leaves the hosting region, and why": "Что покидает регион размещения и почему",
  "A short list, each with a reason": "Короткий список, у каждого пункта своя причина",
  "Everything else stays in the cell. These are the services that need a piece of data to do their job, and what each one receives.":
    "Всё остальное остаётся в ячейке. Это сервисы, которым для работы нужен фрагмент данных, и то, что получает каждый из них.",
  "A question with contact details and ID numbers removed. Never medical or safeguarding records, and a child's data only with the family's AI consent. The answer comes back and nothing is stored there.":
    "Вопрос, из которого удалены контактные данные и номера документов. Никогда не медицинские записи и не записи о защите детей, а данные ребёнка только с согласия семьи на ИИ. Ответ возвращается, и там ничего не сохраняется.",
  "United States or EU (Stockholm)": "США или ЕС (Стокгольм)",
  "Payments are made through Stripe, to the academy's own account.":
    "Платежи проходят через Stripe, на собственный счёт академии.",
  "Payment details, never stored by us": "Платёжные данные, которые мы никогда не храним",
  "Email and text messages": "Почта и SMS",
  "The recipient's address or number and the message, to deliver it. Academies can connect their own provider.":
    "Адрес или номер получателя и сообщение, чтобы его доставить. Академии могут подключить своего поставщика.",
  "Own provider free to connect": "Подключить своего поставщика бесплатно",
  "Opaque ids and usage events with consent; children's personal data never.":
    "Обезличенные идентификаторы и события использования с согласия; личных данных детей никогда.",
  "Consent first": "Сначала согласие",
  "Wearables, football only": "Носимые устройства, только футбол",
  "Measured session data from Footbar, only after a guardian's recorded consent.":
    "Измеренные данные тренировок от Footbar, только после зафиксированного согласия опекуна.",
  "Guardian consent": "Согласие опекуна",
  "Only people with a role in your academy": "Только те, у кого есть роль в вашей академии",
  "Each person opens only what their role allows, and every read of a child's sensitive record is logged with a reason. Academorix staff open an academy only through a support session that the academy grants.":
    "Каждый открывает только то, что разрешает его роль, и каждое чтение чувствительной записи ребёнка записывается с причиной. Сотрудники Academorix открывают академию только через сессию поддержки, которую выдаёт академия.",
  "Access by role, inside your academy and your branches":
    "Доступ по роли, внутри вашей академии и ваших филиалов",
  "Support access only when your owner or admin grants it, and what was opened is listed":
    "Доступ поддержки только когда его выдаёт владелец или администратор, а то, что открывалось, показано в списке",
  "Owners and admins cannot read safeguarding cases or clinical notes":
    "Владельцы и администраторы не могут читать дела по защите детей и клинические заметки",
  "Families can read who viewed their child's data":
    "Семьи могут прочитать, кто просматривал данные их ребёнка",
  "The Assistant thinks elsewhere. Your records stay put.":
    "Ассистент думает в другом месте. Ваши записи остаются на месте.",
  "AI is on from day one for every academy, and one switch turns it off. Processing runs in the US or EU, and is not used to train models.":
    "ИИ включён с первого дня для каждой академии, и один переключатель его выключает. Обработка идёт в США или ЕС и не используется для обучения моделей.",
  "A question": "Вопрос",
  "Someone asks the Assistant something in the app, in one of nine places.":
    "Кто-то задаёт Ассистенту вопрос в приложении, в одном из девяти мест.",
  "Contact details removed": "Контактные данные удалены",
  "Email addresses and ID numbers are stripped before anything leaves the hosting region.":
    "Адреса почты и номера документов удаляются, прежде чем что-либо покинет регион размещения.",
  "Processed, not stored": "Обрабатывается, но не хранится",
  "The model reads the facts it needs in the US or EU, and keeps nothing.":
    "Модель читает нужные ей факты в США или ЕС и ничего не сохраняет.",
  "The answer comes back": "Ответ возвращается",
  "It appears in the app with its sources. Your records never moved.":
    "Он появляется в приложении вместе с источниками. Ваши записи никуда не уходили.",
  "The rules": "Правила",
  "Contact details and ID numbers removed before sending":
    "Контактные данные и номера документов удаляются перед отправкой",
  "Never medical or safeguarding records":
    "Никогда не медицинские записи и не записи о защите детей",
  "A child's data only with the family's AI consent":
    "Данные ребёнка только с согласия семьи на ИИ",
  "Under-18 athletes never use the Assistant":
    "Спортсмены младше 18 лет никогда не пользуются Ассистентом",
  "Not used to train models, by us or by the provider":
    "Не используется для обучения моделей, ни нами, ни поставщиком",
  "Switch it off and all processing outside the hosting region stops":
    "Выключите его, и вся обработка за пределами региона размещения прекратится",
  "Your data, your tools": "Ваши данные, ваши инструменты",
  "Take it, check it, or close it": "Заберите, проверьте или закройте",
  "After an academy closes, records are kept only for the periods the law and good practice ask: money records five years, safeguarding seven years, the audit log seven years.":
    "После закрытия академии записи хранятся только в течение сроков, которых требуют закон и добросовестная практика: финансовые записи пять лет, записи о защите детей семь лет, журнал аудита семь лет.",
  "Export all academy data": "Выгрузить все данные академии",
  "Everything an academy holds, in files you can keep, whenever you ask.":
    "Всё, что хранит академия, в файлах, которые останутся у вас, когда бы вы ни попросили.",
  "Download the data report": "Скачать отчёт о данных",
  "A report of where each kind of data is kept, checked every day.":
    "Отчёт о том, где хранится каждый вид данных, проверяется каждый день.",
  "Who viewed what": "Кто что просматривал",
  "The access log for the academy, and the family's view of its own child.":
    "Журнал доступа академии и вид семьи на записи её ребёнка.",
  "Close the academy": "Закрыть академию",
  "Close it and receive an erasure certificate once the retention periods end.":
    "Закройте её и получите сертификат об удалении данных, когда закончатся сроки хранения.",
  "Messages are kept seven years for a child and two years for an adult, then purged.":
    "Сообщения хранятся семь лет для ребёнка и два года для взрослого, затем удаляются.",
  "What procurement teams ask first": "О чём сначала спрашивают отделы закупок",
  "Can we choose the region?": "Можно ли выбрать регион?",
  "The region is chosen at sign-up by the owner. Moving later is a migration we do with you, and we tell you before any data moves.":
    "Регион выбирает владелец при регистрации. Переезд позже — это перенос, который мы делаем вместе с вами, и мы предупреждаем вас, прежде чем какие-либо данные переедут.",
  "What if we switch the Assistant off?": "Что, если мы выключим Ассистента?",
  "Nothing is processed outside the hosting region. One switch in your settings turns it off, and it is not used to train models.":
    "За пределами региона размещения ничего не обрабатывается. Один переключатель в ваших настройках выключает его, и данные не используются для обучения моделей.",
  "Do you sign a data processing agreement?": "Вы подписываете соглашение об обработке данных?",
  "Yes, on request during onboarding. We also answer residency questionnaires, and if your authority has its own rules we show how we meet them.":
    "Да, по запросу при подключении. Мы также отвечаем на опросники о размещении данных, а если у вашего регулятора свои правила, показываем, как мы их соблюдаем.",
  "Ask us for the details": "Запросите у нас подробности",
  "What happens here": "Что происходит здесь",
  "Provider and region": "Поставщик и регион",
  "Providers on the Trust page": "Поставщики на странице доверия",
  "Read the Trust page": "Читать страницу доверия",
  "Stored here: records, files, video, backups and activity logs.":
    "Хранится здесь: записи, файлы, видео, резервные копии и журналы действий.",
  "Amazon Web Services, me-central-1": "Amazon Web Services, me-central-1",
  "Processed only, not kept: the question is answered and the records stay in the hosting region.":
    "Только обработка, без хранения: на вопрос дан ответ, а записи остаются в регионе размещения.",
  "Anthropic, through its API, United States": "Anthropic, через её API, США",
  "Amazon Bedrock, Stockholm": "Amazon Bedrock, Стокгольм",
  "Processed only for this one job: delivering the message. Records stay in the hosting region.":
    "Обработка только для одной задачи: доставки сообщения. Записи остаются в регионе размещения.",
  "Resend and Twilio, United States": "Resend и Twilio, США",
  "Processed only for this one job: product analytics, with consent and opaque ids.":
    "Обработка только для одной задачи: аналитика продукта, с согласия и по обезличенным идентификаторам.",
  "PostHog, European Union": "PostHog, Европейский союз",
  "Nothing is stored here yet. It opens after its sign-off.":
    "Здесь пока ничего не хранится. Регион откроется после утверждения.",
  "Athlete, family and staff records, files, photos and media, video and video analysis, backups, activity logs.":
    "Записи спортсменов, семей и сотрудников, файлы, фото и медиа, видео и видеоанализ, резервные копии, журналы действий.",
  "AI processing: Amazon Bedrock in Stockholm, used for the Z.ai GLM-5 model.":
    "Обработка ИИ: Amazon Bedrock в Стокгольме, для модели Z.ai GLM-5.",
  "AI processing: Anthropic, through its API.": "Обработка ИИ: Anthropic, через её API.",
  "Error reports": "Отчёты об ошибках",
  "What went wrong, with no personal data attached.": "Что пошло не так, без персональных данных.",
  Sentry: "Sentry",
  "No personal data": "Без персональных данных",
  "Data centre: Google Cloud in Doha, Qatar (region me-central1).":
    "Центр обработки данных: Google Cloud в Дохе (Катар), регион me-central1.",
  // ACA-2108: hosting on Google Cloud in Doha, Qatar; sub-processors as DPA v1.0 Annex C
  "Your data is hosted in Doha, Qatar": "Ваши данные размещены в Дохе (Катар)",
  "A customer's data moves to another region only after at least 14 days' written notice.":
    "Данные клиента переносятся в другой регион только после письменного уведомления не менее чем за 14 дней.",
  Qatar: "Катар",
  "Hosted here": "Размещены здесь",
  "Hosted here: records, files, photos, video, backups and activity logs. Nothing else keeps a copy.":
    "Размещены здесь: записи, файлы, фото, видео, резервные копии и журналы активности. Больше нигде копий нет.",
  "Google Cloud, Doha (me-central1)": "Google Cloud, Доха (me-central1)",
  "Data centre: Google Cloud in Doha, Qatar (region me-central1). Encore deploys into Figentra's own Google Cloud project.":
    "Дата-центр: Google Cloud в Дохе (Катар), регион me-central1. Encore разворачивается в собственном проекте Google Cloud компании Figentra.",
  "We give every academy at least 14 days' written notice before its data moves to another region.":
    "Мы письменно уведомляем каждую академию не менее чем за 14 дней до переноса её данных в другой регион.",
  "Hosted here: Google Cloud, Doha (me-central1)":
    "Размещены здесь: Google Cloud, Доха (me-central1)",
  Planned: "Запланировано",
  "Nothing is stored here yet. Our planned home for academy data, when that environment is ready.":
    "Здесь пока ничего не хранится. Это запланированное место для данных академий, когда эта среда будет готова.",
  "Planned: Amazon Web Services in the UAE (region me-central-1). We move academy data here only after at least 14 days' written notice, and delete the copies in the old region, backups included, within 90 days.":
    "Запланировано: Amazon Web Services в ОАЭ (регион me-central-1). Мы переносим сюда данные академий только после письменного уведомления не менее чем за 14 дней и удаляем копии в прежнем регионе, включая резервные, в течение 90 дней.",
  "Planned: Amazon Web Services, me-central-1": "Запланировано: Amazon Web Services, me-central-1",
  "At least 14 days' written notice before any move":
    "Письменное уведомление не менее чем за 14 дней до любого переноса",
  "Copies in the old region, backups included, deleted within 90 days of a move":
    "Копии в прежнем регионе, включая резервные, удаляются в течение 90 дней после переноса",
  "Doha, Qatar · me-central1": "Доха, Катар · me-central1",
  "Google Cloud": "Google Cloud",
  "Provisions and deploys the application into our Google Cloud project and receives tracing metadata. It stores no academy data":
    "Подготавливает и разворачивает приложение в нашем проекте Google Cloud и получает метаданные трассировки. Данных академий не хранит",
  "Our planned hosting in its UAE region. It receives academy data only after we move, with the notice our DPA sets out":
    "Запланированное размещение в его регионе в ОАЭ. Данные академий он получит только после переноса, с уведомлением, предусмотренным нашим соглашением об обработке данных",
  "No academy data until the move": "Данных академий нет до переноса",
  "UAE · me-central-1 (planned)": "ОАЭ · me-central-1 (запланировано)",
  "Card and other online payments: plan fees, and, for academies that switch on online payments, family payments and payouts (Stripe Connect)":
    "Оплата картами и другие онлайн-платежи: оплата тарифов, а для академий, включивших онлайн-платежи, платежи семей и выплаты (Stripe Connect)",
  "Delivery of transactional email": "Доставка транзакционных писем",
  "Delivery of SMS messages and sign-in verification codes":
    "Доставка SMS и кодов подтверждения входа",
  "Delivery of SMS messages": "Доставка SMS",
  "Delivery of push notifications to the mobile apps":
    "Доставка push-уведомлений в мобильные приложения",
  "Hosting and delivery of our websites, protection against attacks, and routing of traffic to the Service, including academies' own web addresses":
    "Размещение и доставка наших сайтов, защита от атак и маршрутизация трафика к Сервису, включая собственные веб-адреса академий",
  "Content management for our website": "Управление содержимым нашего сайта",
  "Product analytics and masked session replay, only with consent":
    "Продуктовая аналитика и замаскированные записи сеансов, только с согласия",
  "Website analytics on academorix.com only, only with consent":
    "Аналитика сайта только на academorix.com, только с согласия",
  "Optional wearables integration, only when a guardian consents":
    "Необязательная интеграция с носимыми устройствами, только с согласия опекуна",
  "Our status page (status.academorix.com)": "Наша страница статуса (status.academorix.com)",
  "Academorix AI (the Claude API), only when an academy turns it on. Not used to train AI models":
    "Academorix AI (Claude API), только когда академия его включает. Не используется для обучения моделей ИИ",
  "Academorix AI, only when an academy turns it on and only if Academorix switches to it from the Claude API":
    "Academorix AI, только когда академия его включает и только если Academorix перейдёт на него с Claude API",
  "Before we add or replace a sub-processor, we update this list and give the notice our DPA sets out.":
    "Прежде чем добавить или заменить субобработчика, мы обновляем этот список и направляем уведомление, предусмотренное нашим соглашением об обработке данных.",
  "Where is your children's data? In Doha, Qatar, for now.":
    "Где данные ваших детей? Пока в Дохе (Катар).",
  "Hosting region": "Регион размещения",
  "Doha, Qatar": "Доха (Катар)",
  "Google Cloud today; AWS in the UAE is the planned move":
    "Сейчас Google Cloud; запланирован перенос в AWS в ОАЭ",
  "We give an academy at least 14 days' written notice before its data moves to another region.":
    "Мы письменно уведомляем академию не менее чем за 14 дней до переноса её данных в другой регион.",
  "Amazon Web Services, me-central-1: our planned home for academy data, when that environment is ready.":
    "Amazon Web Services, me-central-1: запланированное место для данных академий, когда эта среда будет готова.",
  // ACA-2108: hosting on Google Cloud in Doha, Qatar; sub-processors as DPA v1.0 Annex C
  "Data is backed up automatically in the same hosting region.":
    "Резервные копии создаются автоматически в том же регионе размещения.",
  "Academy records, files and backups are hosted on Google Cloud in Doha, Qatar (region me-central1). We intend to move them to Amazon Web Services in the UAE (region me-central-1), with at least 14 days' written notice. If an academy turns AI on, AI requests are processed outside the hosting region: by Anthropic's Claude API in the United States, or by Amazon Bedrock in the EU (Sweden) if Academorix switches to it. Enterprise customers can discuss other data locations with us.":
    "Записи, файлы и резервные копии академии размещены в Google Cloud в Дохе (Катар), регион me-central1. Мы планируем перенести их в Amazon Web Services в ОАЭ (регион me-central-1) с письменным уведомлением не менее чем за 14 дней. Если академия включает ИИ, запросы к ИИ обрабатываются за пределами региона размещения: в Claude API компании Anthropic в США или в Amazon Bedrock в ЕС (Швеция), если Academorix перейдёт на него. Клиенты Enterprise могут обсудить с нами другие места хранения данных.",
  "Doha, Qatar (me-central1)": "Доха, Катар (me-central1)",
  "Planned hosting, after at least 14 days' written notice":
    "Запланированное размещение, после письменного уведомления не менее чем за 14 дней",
  "UAE (me-central-1), planned": "ОАЭ (me-central-1), запланировано",
  "Doha, Qatar (Google Cloud)": "Доха, Катар (Google Cloud)",
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {
  "Know who sees your data": "ваши данные",
  "One bug must never open another academy's records": "записи другой академии",
  "Your data is hosted in Doha, Qatar": "в Дохе (Катар)",
  "Where is your children's data? In Doha, Qatar, for now.": "в Дохе (Катар)",
};
