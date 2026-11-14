/**
 * Russian: the AI page. See `./index.ts` for the voice and the rules.
 */
export const STRINGS: Record<string, string> = {
  // DPIA C5 (2026-11-11): corrected English claims. The owner's native read of 2026-11-11 approved
  // the entries in this block except the four marked "Re-reviewed 2026-11-12" (spec 1.1 and the FAQ
  // answers on decisions, data and training): their English changed after that read. Those four,
  // the hero lede, spec 1.4 and the R5 step 5 body below were re-reviewed by model on 2026-11-12
  // (NATIVE-READ-AI-AR-RU-2026-11-12) and are DRAFT: they still need Qossai's native read.
  // The old entries below are no longer used by the page.
  "AI in the Academorix console and apps that turns what your academy already records into briefs, summaries and suggestions a person checks. Editable drafts that name the record they used; people decide.":
    "ИИ в консоли и приложениях Academorix превращает то, что ваша академия уже записывает, в сводки, резюме и рекомендации, которые проверяет человек. Редактируемые черновики, в которых указана использованная запись; решают люди.",
  // Re-reviewed 2026-11-12 by model. DRAFT for Qossai's native read.
  "Only data your academy already holds: sessions, attendance, assessments and, for billing questions, balances and invoices, plus what you type":
    "Только данные, которые уже есть у вашей академии: занятия, посещаемость, оценки, а для вопросов об оплате — остатки занятий и счета, а также то, что вы вводите",
  "The record on screen, named beside the answer": "Запись на экране, указанная рядом с ответом",
  "Remove contact details": "Удаление контактных данных",
  "Strip contact details and ID numbers": "Убрать контактные данные и номера документов",
  "Before anything leaves Academorix, email addresses and long numbers (phone, card, ID, IBAN) are replaced with placeholders. Children appear by first name; their age, teams, attendance and assessment values are sent. Only a count of what was removed is kept.":
    "Прежде чем что-либо покинет Academorix, адреса электронной почты и длинные номера (телефон, карта, документ, IBAN) заменяются заполнителями. Дети указываются только по имени; их возраст, команды, посещаемость и значения оценок передаются. Сохраняется только количество удалённого.",
  "Draft something useful": "Подготовить полезный черновик",
  "The record it is about named beside it": "Запись, о которой идёт речь, указана рядом",
  // A9 (2026-11-13): stored in the UAE; processed by the Claude API (US) or Amazon Bedrock (EU,
  // Sweden). DRAFT for Qossai's native read.
  "Stored in the UAE. AI requests are processed outside the UAE by a listed sub-processor: Anthropic (the Claude API) in the United States, or Amazon Bedrock in the EU (Sweden) if Academorix switches to it":
    "Данные хранятся в ОАЭ. Запросы к ИИ обрабатываются за пределами ОАЭ указанным субобработчиком: Anthropic (Claude API) в США или, если Academorix перейдёт на него, Amazon Bedrock в ЕС (Швеция)",
  // Re-reviewed 2026-11-12 by model. DRAFT for Qossai's native read.
  "No. It never selects, rates or grades a child on its own. It drafts and suggests, says which screen it was asked about, and a coach or owner decides.":
    "Нет. Он никогда сам не выбирает, не оценивает и не ранжирует ребёнка. Он готовит черновики и предлагает, указывает экран, о котором его спросили, а решает тренер или владелец.",
  // Re-reviewed 2026-11-12 by model. DRAFT for Qossai's native read.
  "Only what your academy already records in Academorix, and only a fixed list of facts for each kind of request: sessions, attendance, assessments and, for billing questions, session balances and invoices. Whatever you type is sent too. Message text is never sent. It never reads safeguarding or medical records.":
    "Только то, что ваша академия уже записывает в Academorix, и только фиксированный список фактов для каждого типа запроса: занятия, посещаемость, оценки, а для вопросов об оплате — остаток занятий и счета. То, что вы вводите, тоже передаётся. Текст сообщений никогда не передаётся. Записи о защите детей и медицинские записи он никогда не читает.",
  // A9 (2026-11-13): stored in the UAE; processed by the Claude API (US) or Amazon Bedrock (EU,
  // Sweden). DRAFT for Qossai's native read.
  "No. Your data is stored in the UAE. Requests are processed outside the UAE by Anthropic's Claude API in the United States, or by Amazon Bedrock in the EU (Sweden) if Academorix switches to it. Email addresses and ID numbers are removed before they are sent, a child's data is included only with their family's AI consent, and nothing is used to train AI models.":
    "Нет. Ваши данные хранятся в ОАЭ. Запросы обрабатываются за пределами ОАЭ: в Claude API компании Anthropic в США или, если Academorix перейдёт на него, в Amazon Bedrock в ЕС (Швеция). Адреса электронной почты и номера документов удаляются до отправки, данные ребёнка включаются, только если его семья дала согласие на использование ИИ, и ничего не используется для обучения моделей ИИ.",
  "Six kinds of output, each an editable draft, labelled as AI-generated, that a person checks.":
    "Шесть видов результатов: каждый — редактируемый черновик с пометкой «создано ИИ», который проверяет человек.",
  "For athletes aged 18 and over: an encouraging progress note, and three simple drills aimed at what they're working on.":
    "Для спортсменов от 18 лет: ободряющая заметка о прогрессе и три простых упражнения по тому, над чем они работают.",
  // A9 (2026-11-13): stored in the UAE; processed by the Claude API (US) or Amazon Bedrock (EU,
  // Sweden). DRAFT for Qossai's native read.
  "Academorix AI is in beta. Every output is a draft labelled as AI-generated. Data is stored in the UAE; requests are processed by Anthropic's Claude API in the United States, or by Amazon Bedrock in the EU (Sweden) if Academorix switches to it.":
    "Academorix AI в бета-версии. Каждый результат — черновик с пометкой «создано ИИ». Данные хранятся в ОАЭ, а запросы обрабатывает Claude API компании Anthropic в США или, если Academorix перейдёт на него, Amazon Bedrock в ЕС (Швеция).",

  "The Academorix Engine": "Academorix Engine",
  "The Academorix Engine: AI for sports academies (coming soon)":
    "Academorix Engine: ИИ для спортивных академий (скоро)",
  "Coming soon: AI that turns what your academy already records into briefs, summaries and suggestions a coach checks. Sources shown, people decide.":
    "Скоро: ИИ, который превращает то, что ваша академия уже записывает, в сводки, резюме и рекомендации, которые проверяет тренер. Источники видны, решают люди.",
  "Academorix Engine": "Academorix Engine",
  "AI built for the people who coach kids": "ИИ для тех, кто тренирует детей",
  "The Academorix Engine reads what your academy already records and turns it into briefs, summaries and suggestions a coach can check. It shows its sources, it never decides for you, and it isn't live yet.":
    "Academorix Engine читает то, что ваша академия уже записывает, и превращает это в сводки, резюме и рекомендации, которые тренер может проверить. Он показывает источники, никогда не решает за вас и пока ещё не запущен.",
  "Academorix Engine · Coming soon": "Academorix Engine · Скоро",
  "See how it works": "Как это работает",
  "How it works": "Как это работает",
  "Eight phases, from data in to data out":
    "Восемь этапов — от данных на входе до данных на выходе",
  "data out": "данных на выходе",
  "Follow one request through the engine: what it may read, how it weighs what it finds, and the checks that run before anything reaches a person.":
    "Проследите путь одного запроса через движок: что ему разрешено читать, как он взвешивает найденное и какие проверки проходят, прежде чем что-либо попадёт к человеку.",
  "Engine phases": "Этапы движка",
  Phase: "Этап",
  Specification: "Спецификация",
  "Data in": "Данные на входе",
  "Data out": "Данные на выходе",
  "Diagram of the Academorix Engine: a stack of layers, from the signals it reads at the top to the checked output at the bottom. The layer for the current phase is highlighted.":
    "Схема Academorix Engine: стек слоёв — от сигналов, которые он читает, вверху до проверенного результата внизу. Слой текущего этапа выделен.",
  "Collect the signals": "Сбор сигналов",
  "Start from records your academy already keeps":
    "Начинаем с записей, которые ваша академия уже ведёт",
  "The engine has no data of its own. Every answer starts from what coaches and staff have already entered in Academorix, and only from what the person asking may see.":
    "У движка нет собственных данных. Каждый ответ строится на том, что тренеры и сотрудники уже внесли в Academorix, и только на том, что доступно спрашивающему.",
  "Only data your academy already holds: attendance, assessments, sessions, match events and Footbar":
    "Только данные, которые уже есть у академии: посещаемость, оценки, занятия, события матчей и Footbar",
  "Consent checked for every athlete": "Согласие проверяется для каждого спортсмена",
  "Safeguarding and medical records are never read":
    "Данные о защите детей и медицинские записи никогда не читаются",
  "Scoped to the asker's permissions": "В пределах прав спрашивающего",
  "Understand the context": "Понимание контекста",
  "Know who's asking, and about what": "Знать, кто спрашивает и о чём",
  "The same question means different things to a coach, an owner, a guardian and an athlete. Before it reads a single record, the engine settles who is asking and what they are asking about.":
    "Один и тот же вопрос значит разное для тренера, владельца, родителя и спортсмена. Прежде чем прочитать хоть одну запись, движок определяет, кто спрашивает и о чём.",
  "Who is asking: a coach, an owner, a guardian or an athlete":
    "Кто спрашивает: тренер, владелец, родитель или спортсмен",
  "Which team the question is about": "О какой команде вопрос",
  "The season and the age group": "Сезон и возрастная группа",
  "The sport's own rules, positions and attributes":
    "Правила, позиции и атрибуты конкретного спорта",
  "Weigh what matters": "Взвешивание важного",
  "Weigh the evidence like a good coach would":
    "Взвешивать факты, как это сделал бы хороший тренер",
  "Not every record counts the same. A few plain rules make sure one bad session or a noisy sensor never outweighs what a coach has seen with their own eyes.":
    "Не все записи равноценны. Несколько простых правил гарантируют, что одно неудачное занятие или шумный датчик никогда не перевесят то, что тренер видел своими глазами.",
  "Recent records count more than old ones": "Недавние записи важнее старых",
  "A coach's judgement counts more than sensor data": "Мнение тренера важнее данных датчиков",
  "Trends count more than single sessions": "Тенденции важнее отдельных занятий",
  "Gaps in the data are flagged, never guessed": "Пробелы в данных отмечаются, а не угадываются",
  "Draft the output": "Подготовка черновика",
  "Draft something useful, sources attached": "Полезный черновик с указанием источников",
  "What comes out is a draft: a brief before a session, a summary for a family or a suggestion for a coach. Every statement in it links back to the record it came from.":
    "На выходе получается черновик: сводка перед занятием, резюме для семьи или рекомендация для тренера. Каждое утверждение в нём ссылается на запись, из которой оно взято.",
  "A brief, a summary or a suggestion, never a verdict":
    "Сводка, резюме или рекомендация — но никогда не вердикт",
  "Written in English or Arabic": "На английском или арабском",
  "Every claim linked to its source record": "Каждое утверждение связано с исходной записью",
  "Check before it's shown": "Проверка перед показом",
  "Check it before anyone sees it": "Проверить, прежде чем кто-то увидит",
  "Every draft passes a set of checks before it reaches a screen. A draft that fails is held back, not softened.":
    "Каждый черновик проходит набор проверок, прежде чем попасть на экран. Черновик, не прошедший проверку, задерживается, а не смягчается.",
  "Facts validated against the records they cite":
    "Факты сверяются с записями, на которые ссылаются",
  "The engine never writes ratings: it pre-fills, and a coach decides":
    "Движок никогда не выставляет оценки: он заполняет заранее, а решает тренер",
  "Tone adjusted for children and their families": "Тон адаптирован для детей и их семей",
  "A person approves anything that is saved": "Всё, что сохраняется, утверждает человек",
  "Learn from your coaches": "Обучение у ваших тренеров",
  "Get better at your academy, and only yours":
    "Становиться лучше для вашей академии — и только для неё",
  "When a coach edits or rejects a suggestion, the engine takes note. Those lessons shape future suggestions for the same academy and go nowhere else.":
    "Когда тренер правит или отклоняет рекомендацию, движок это учитывает. Эти уроки влияют на будущие рекомендации для той же академии и больше никуда не уходят.",
  "Edits and rejections tune future suggestions":
    "Правки и отказы настраивают будущие рекомендации",
  "Tuning stays inside your academy": "Настройка остаётся внутри вашей академии",
  "Safety & privacy": "Безопасность и конфиденциальность",
  "Safety and privacy, all the way through": "Безопасность и конфиденциальность на каждом этапе",
  "These hold in every phase and on every plan. An academy can also switch the engine off entirely, and everything else keeps working.":
    "Эти принципы действуют на каждом этапе и в каждом тарифе. Академия также может полностью отключить движок — всё остальное продолжит работать.",
  "Child data minimised: only what a request needs":
    "Минимум данных о детях: только то, что нужно для запроса",
  "Hosted in the EU; AI providers listed as sub-processors first":
    "Размещение в ЕС; поставщики ИИ заранее указываются как субобработчики",
  "Never used to train third-party models":
    "Никогда не используются для обучения сторонних моделей",
  "Every use recorded in the audit log": "Каждое использование записывается в журнал аудита",
  FAQs: "Частые вопросы",
  "Questions, answered": "Ответы на вопросы",
  "What owners, coaches and families ask us most about the engine.":
    "Что владельцы, тренеры и семьи чаще всего спрашивают о движке.",
  "Is the Academorix Engine live?": "Academorix Engine уже работает?",
  "No. It's coming soon, and nothing on this page is live yet. Join the waitlist to hear first and to try early previews.":
    "Нет. Он скоро появится, и ничего на этой странице пока не работает. Запишитесь в список ожидания, чтобы узнать первыми и опробовать ранние превью.",
  "Will it make decisions about my athletes?": "Будет ли он принимать решения о моих спортсменах?",
  "No. It never selects, rates or grades a child on its own. It pre-fills and suggests, shows its sources, and a coach or owner decides.":
    "Нет. Он никогда самостоятельно не отбирает, не оценивает и не аттестует ребёнка. Он заполняет заранее и предлагает, показывает источники, а решает тренер или владелец.",
  "What data does it read?": "Какие данные он читает?",
  "Only what your academy already records in Academorix: attendance, assessments, sessions, match events and Footbar data, for athletes whose consent is on file. It never reads safeguarding or medical records.":
    "Только то, что ваша академия уже записывает в Academorix: посещаемость, оценки, занятия, события матчей и данные Footbar — для спортсменов, чьё согласие оформлено. Он никогда не читает данные о защите детей и медицинские записи.",
  "Who can see what it produces?": "Кто видит то, что он создаёт?",
  "Only people who could already see the records behind it. The engine uses the same permissions as the rest of Academorix, so a coach's brief covers their own teams.":
    "Только те, кто уже мог видеть исходные записи. Движок использует те же права доступа, что и весь Academorix, поэтому сводка тренера охватывает только его команды.",
  "Is our data used to train AI models?": "Используются ли наши данные для обучения моделей ИИ?",
  "Child data is never used to train third-party models. Lessons from your coaches' edits tune suggestions for your academy only.":
    "Данные детей никогда не используются для обучения сторонних моделей. Уроки из правок ваших тренеров настраивают рекомендации только для вашей академии.",
  "Does it work in Arabic?": "Работает ли он на арабском?",
  "Yes. Every output can be written in English or Arabic, and families read their summary in the language they chose.":
    "Да. Любой результат можно получить на английском или арабском, а семьи читают свою сводку на выбранном языке.",
  "Can my academy switch it off?": "Можно ли отключить его в нашей академии?",
  "Yes. An academy can turn the engine off entirely, and every other part of Academorix keeps working as before.":
    "Да. Академия может полностью отключить движок, и все остальные части Academorix продолжат работать как прежде.",
  "How much will it cost?": "Сколько это будет стоить?",
  "AI assistants will be included in the Pro, Business and Enterprise plans when they launch. Waitlist members hear first.":
    "ИИ-ассистенты войдут в тарифы Pro, Business и Enterprise при запуске. Участники списка ожидания узнают первыми.",
  "What comes out the other end": "Что получается на выходе",
  "other end": "на выходе",
  "Four outputs, each a draft a person checks. All of them are coming soon.":
    "Четыре результата — каждый это черновик, который проверяет человек. Все они скоро появятся.",
  "Coach brief": "Сводка для тренера",
  "Before each session: who's missing, who's improving and one thing to watch, with the records behind every line.":
    "Перед каждым занятием: кого нет, кто прогрессирует и на что обратить внимание — с записями за каждой строкой.",
  "Academy insights": "Аналитика академии",
  "Attendance, retention and arrears trends across teams and branches, in plain words, for owners and directors.":
    "Тенденции посещаемости, удержания и задолженностей по командам и филиалам простыми словами — для владельцев и руководителей.",
  "Athlete progress": "Прогресс спортсмена",
  "Progress notes pre-filled against the athlete's own history, for the coach to confirm or change.":
    "Заметки о прогрессе, заполненные заранее с учётом собственной истории спортсмена, — тренер подтверждает или меняет их.",
  "Family weekly summary": "Еженедельная сводка для семьи",
  "One short summary per child each week, in English or Arabic, approved by the coach before it's sent.":
    "Одна короткая сводка на каждого ребёнка раз в неделю, на английском или арабском, утверждённая тренером перед отправкой.",
  "Illustrative. Nothing on this page is live yet.":
    "Для иллюстрации. Ничего на этой странице пока не работает.",
  Waitlist: "Список ожидания",
  "Help us build it": "Помогите нам его создать",
  "Join the waitlist and tell us which output you'd use first. Early members get previews, and a say in what we build next.":
    "Запишитесь в список ожидания и расскажите, каким результатом воспользуетесь первым. Первые участники получат превью и право голоса в том, что мы создадим дальше.",
  "Early previews before general release": "Ранние превью до общего релиза",
  "A short call with the team, if you'd like one": "Короткий созвон с командой, если хотите",
  "No newsletters unless you ask": "Никаких рассылок, если вы сами не попросите",
  "Guardian or family member": "Родитель или член семьи",
  "Academorix may email me about the Academorix Engine. I can leave the waitlist at any time.":
    "Academorix может отправлять мне письма об Academorix Engine. Я могу покинуть список ожидания в любой момент.",

  // Home page teaser (AI_HOME_SECTION)
  "Academorix Intelligence": "Academorix Intelligence",
  "✦ Soon": "✦ Скоро",
  "An assistant for everyone at the academy": "Ассистент для всех в академии",
  "Your records in, explainable suggestions out, and a person makes every call.":
    "Ваши данные на входе, объяснимые рекомендации на выходе, и каждый раз решает человек.",
  Coaches: "Тренеры",
  "Plans and a pre-session heads-up": "Планы и напоминания перед занятиями",
  Owners: "Владельцы",
  "Answers in plain language": "Ответы простым языком",
  Athletes: "Спортсмены",
  "One thing to work on next": "Одно, над чем работать дальше",
  Families: "Семьи",
  "A weekly digest, EN or AR": "Еженедельная сводка, EN или AR",
  "Explore Academorix AI": "Узнать об ИИ Academorix",

  // Live AI page content
  "Academorix AI: assistants for sports academies":
    "Academorix AI: ассистенты для спортивных академий",
  "AI in the Academorix console and apps that turns what your academy already records into briefs, summaries and suggestions a person checks. Editable drafts, sources shown, people decide.":
    "ИИ в консоли и приложениях Academorix, который превращает то, что ваша академия уже записывает, в сводки, резюме и рекомендации, которые проверяет человек. Редактируемые черновики, источники видны, решают люди.",
  // Re-reviewed 2026-11-12 by model (no change). DRAFT for Qossai's native read.
  "Academorix AI reads what your academy already records and turns it into briefs, summaries and suggestions. Every answer is an editable draft, labelled as AI-generated, and a person decides what happens next.":
    "Academorix AI читает то, что ваша академия уже записывает, и превращает это в сводки, резюме и рекомендации. Каждый ответ — редактируемый черновик с пометкой «создано ИИ», а человек решает, что делать дальше.",
  "Academorix AI · Beta · On every plan": "Academorix AI · Бета · на всех тарифах",
  "Follow one request through the engine: what it may read, what is removed before anything leaves Academorix, and the checks that run before a draft reaches a person.":
    "Проследите путь одного запроса через движок: что он может читать, что удаляется до того, как что-либо покинет Academorix, и какие проверки проходят, прежде чем черновик попадёт к человеку.",
  "Diagram of the Academorix AI engine: a stack of layers, from the records it reads at the top to the checked draft at the bottom. The layer for the current phase is highlighted.":
    "Схема движка Academorix AI: стек слоёв — от записей, которые он читает, вверху до проверенного черновика внизу. Слой текущего этапа выделен.",
  "Collect the records": "Сбор записей",
  "The engine has no data of its own. Every answer starts from what coaches and staff have already entered in Academorix, and only from a short, fixed list of facts for each kind of request.":
    "У движка нет собственных данных. Каждый ответ строится на том, что тренеры и сотрудники уже внесли в Academorix, и только на коротком фиксированном списке фактов для каждого типа запросов.",
  "Only data your academy already holds: sessions, attendance, assessments and messages":
    "Только данные, которые уже есть у академии: занятия, посещаемость, оценки и сообщения",
  "A fixed list of facts for each kind of request":
    "Фиксированный список фактов для каждого типа запросов",
  // Re-reviewed 2026-11-12 by model. DRAFT for Qossai's native read.
  "Only children whose family allowed AI are included; what you type is sent as you typed it":
    "Включаются только дети, чья семья разрешила ИИ; то, что вы вводите, передаётся в том виде, в каком вы это ввели",
  "Know who's asking": "Знать, кто спрашивает",
  "Run with the asker's own permissions": "Работать с правами спрашивающего",
  "The same question means different things to a coach, an owner, a guardian and an athlete. The engine reads as the person asking, so it can only use records they could already open.":
    "Один и тот же вопрос значит разное для тренера, владельца, родителя и спортсмена. Движок читает как спрашивающий, поэтому может использовать только те записи, которые тот уже мог открыть.",
  "Only the academy, branches and teams they can see":
    "Только академия, филиалы и команды, которые они видят",
  "The record on screen, shown as the answer's source":
    "Запись на экране показана как источник ответа",
  "The sport's own attributes and scales": "Собственные атрибуты и шкалы вида спорта",
  "Remove personal details": "Удаление личных данных",
  "Strip what a model never needs": "Удалить то, что модели никогда не понадобится",
  "Before anything leaves Academorix, contact details and numbers that identify a person are replaced with placeholders. Only a count of what was removed is kept.":
    "Прежде чем что-либо покинет Academorix, контактные данные и номера, идентифицирующие человека, заменяются заполнителями. Сохраняется только количество удалённых данных.",
  "Email addresses removed": "Адреса электронной почты удалены",
  "Phone, card and ID numbers removed": "Номера телефонов, карт и удостоверений удалены",
  "Bank account numbers (IBANs) removed": "Номера банковских счетов (IBAN) удалены",
  "Draft something useful, source attached": "Подготовить что-то полезное, с указанием источника",
  "What comes out is a draft: a brief before a session, a summary for a family or a suggestion for a coach, labelled as AI-generated and open for editing before anyone uses it.":
    "На выходе получается черновик: сводка перед занятием, резюме для семьи или рекомендация для тренера, помеченный как созданный ИИ и открытый для редактирования, прежде чем кто-либо его использует.",
  "Written in English, Arabic or Russian": "На английском, арабском или русском",
  "The record it is about shown as its source":
    "Запись, к которой он относится, показана как источник",
  "Check it before anyone uses it": "Проверить перед использованием",
  // Review R5 (2026-11-12): what the checks do. Re-reviewed 2026-11-12 by model («оценки» are
  // assessments, so grading is «баллы»; no calque for the language check). DRAFT for Qossai's native read.
  "Before a draft reaches a screen, it is checked for health or safeguarding terms that weren't in the request, for grading or ranking a child, and for the right language. A draft that fails is held back.":
    "Прежде чем черновик попадёт на экран, его проверяют: нет ли в нём медицинских терминов или терминов о защите детей, которых не было в запросе, не ставит ли он ребёнку баллы или место в рейтинге и написан ли он на нужном языке. Черновик, не прошедший проверку, не показывается.",
  "Rating suggestions must name a real attribute of the sport and fit its scale":
    "Предложения по оценке должны называть реальный атрибут вида спорта и соответствовать его шкале",
  "The engine never saves ratings: it pre-fills, and a coach decides":
    "Движок никогда не сохраняет оценки: он заполняет заранее, а решает тренер",
  "It never ranks or compares children": "Он никогда не ранжирует и не сравнивает детей",
  "A person approves anything that is saved or sent":
    "Человек утверждает всё, что сохраняется или отправляется",
  "Your academy's controls": "Контроли вашей академии",
  "Your academy decides when it runs": "Ваша академия решает, когда он работает",
  "Academorix AI stays off until an owner or admin turns it on, and they can set a monthly allowance. Limits per person and per academy keep usage predictable.":
    "Academorix AI остаётся выключенным, пока владелец или администратор не включит его, и они могут установить месячный лимит. Ограничения на человека и на академию делают использование предсказуемым.",
  "Off until an owner or admin switches it on":
    "Выключен, пока владелец или администратор не включит его",
  "Monthly AI credits by plan, and an optional lower cap per academy":
    "Ежемесячные ИИ-кредиты по тарифу и необязательный более низкий лимит для академии",
  "Up to 20 requests a minute per person": "До 20 запросов в минуту на человека",
  "These hold in every phase and on every plan. An academy can switch AI off at any time, and everything else keeps working.":
    "Это действует на каждом этапе и на всех тарифах. Академия может выключить ИИ в любой момент, и всё остальное продолжит работать.",
  "AI inference runs in the EU; AI providers listed as sub-processors":
    "ИИ-обработка выполняется в ЕС; поставщики ИИ указаны как субобработчики",
  "Not used to train AI models": "Не используется для обучения моделей ИИ",
  "Every use recorded in the audit log, with counts and never the text":
    "Каждое использование записывается в журнал аудита, с количеством, но без текста",
  "What owners, coaches and families ask us most about Academorix AI.":
    "Что владельцы, тренеры и семьи чаще всего спрашивают о Academorix AI.",
  "Is Academorix AI available now?": "Academorix AI уже доступен?",
  "Yes, as a beta. It is in the console and the apps today, and we are still improving it. An owner or admin turns it on in the academy's settings, and it stays off until they do.":
    "Да, в бета-версии. Он уже в консоли и приложениях, и мы продолжаем его улучшать. Владелец или администратор включает его в настройках академии, и он остаётся выключенным, пока они это не сделают.",
  "No. It never selects, rates or grades a child on its own. It drafts and suggests, shows its source, and a coach or owner decides.":
    "Нет. Он никогда самостоятельно не отбирает, не оценивает и не аттестует ребёнка. Он готовит черновики и предложения, показывает источники, а решает тренер или владелец.",
  "Only what your academy already records in Academorix, and only a fixed list of facts for each kind of request: sessions, attendance, assessments and messages. It never reads safeguarding or medical records.":
    "Только то, что ваша академия уже записывает в Academorix, и только фиксированный список фактов для каждого типа запросов: занятия, посещаемость, оценки и сообщения. Он никогда не читает данные о защите детей и медицинские записи.",
  "Only the person who asked. The engine uses the same permissions as the rest of Academorix, so a coach's brief covers their own teams.":
    "Только спрашивающий. Движок использует те же права, что и весь Academorix, поэтому сводка тренера охватывает только его команды.",
  "No. Requests are processed in the EU, personal details are removed before they are sent, and nothing is used to train AI models.":
    "Нет. Запросы обрабатываются в ЕС, личные данные удаляются перед отправкой, и ничего не используется для обучения моделей ИИ.",
  "Which languages does it write in?": "На каких языках он пишет?",
  "English, Arabic and Russian. Each person gets their drafts in the language they use Academorix in.":
    "На английском, арабском и русском. Каждый получает черновики на языке, на котором использует Academorix.",
  "Yes. An owner or admin can turn it off at any time, and every other part of Academorix keeps working as before.":
    "Да. Владелец или администратор может выключить его в любой момент, и все остальные части Academorix продолжат работать как раньше.",
  "Which plans include it?": "Какие тарифы его включают?",
  "Every plan includes two monthly AI allowances. Sidekick credits: Starter 500, Pro 1,000, Business 2,000 and Enterprise 6,000 or more, and 300 during the free trial; a typical answer uses 2 or 3 credits. Video Analytics: Starter 2, Pro 4, Business 8 and Enterprise 24 or more hours of match footage a month, and 2 hours during the trial. Unused allowance doesn't roll over, extra AI packs can be bought (video packs are coming soon), and an academy can set a lower monthly cap.":
    "В каждый план входят два ежемесячных лимита ИИ. Кредиты Sidekick: Starter 500, Pro 1 000, Business 2 000 и Enterprise от 6 000, а во время бесплатного пробного периода — 300; обычный ответ стоит 2–3 кредита. Видеоаналитика: Starter 2, Pro 4, Business 8 и Enterprise от 24 часов записи матчей в месяц, и 2 часа во время пробного периода. Неиспользованный лимит не переносится, можно докупить пакеты ИИ (пакеты видео — скоро), а академия может установить более низкий месячный лимит.",
  "Seven kinds of output, each an editable draft that shows its source and that a person checks.":
    "Семь видов вывода, каждый — редактируемый черновик, который показывает источник и который проверяет человек.",
  "Before the day's sessions: what's on, where, which replies are still pending and one thing to plan for this week.":
    "Перед сегодняшними занятиями: что scheduled, где, какие ответы ещё ожидаются, и одно, что нужно запланировать на этой неделе.",
  "Player summary and session notes": "Сводка об игроке и заметки к занятию",
  "An at-a-glance summary of a player, and session notes drafted from the register for the coach to finish.":
    "Краткий обзор игрока и заметки к занятию, составленные на основе журнала, которые тренер должен завершить.",
  "Assessment suggestions": "Предложения по оценкам",
  "Updated ratings suggested from a coach's observation and checked against the sport's attributes. The coach applies them, or doesn't.":
    "Обновлённые оценки, предложенные на основе наблюдения тренера и проверенные по атрибутам вида спорта. Тренер применяет их или нет.",
  "Athlete progress and drills": "Прогресс спортсмена и упражнения",
  "An encouraging progress note for the athlete, and three simple drills aimed at what they're working on.":
    "Ободряющая заметка о прогрессе для спортсмена и три простых упражнения, направленные на то, над чем он работает.",
  "One short summary per child: attendance so far and the week's sessions, in the family's language.":
    "Одна короткая сводка на каждого ребёнка: посещаемость на данный момент и занятия недели — на языке семьи.",
  "Message summaries and translation": "Сводки сообщений и перевод",
  "A long conversation summed up in a few lines, or its latest messages translated, keeping who said what.":
    "Долгий разговор, резюмированный в нескольких строках, или последние сообщения переведены с сохранением того, кто что сказал.",
  "Ask the assistant": "Спросить ассистента",
  "A question about the record on screen, answered from that record, or a pointer to where in the app to look.":
    "Вопрос о записи на экране, на который отвечает сама запись, или указание, где в приложении посмотреть.",
  Everyone: "Все",
  "Academorix AI is in beta. Every output is a draft labelled as AI-generated, and AI inference runs in the EU.":
    "Academorix AI в бета-версии. Каждый вывод — черновик, помеченный как созданный ИИ, а ИИ-обработка выполняется в ЕС.",
};

/** English title → Russian `titleMark` (a substring of the Russian title). */
export const MARKS: Record<string, string> = {
  "AI built for the people who coach kids": "тренирует детей",
  "An assistant for everyone at the academy": "для всех",
};
