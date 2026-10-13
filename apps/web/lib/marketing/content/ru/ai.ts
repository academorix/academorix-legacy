/**
 * Russian: the AI page. See `./index.ts` for the voice and the rules.
 */
export const STRINGS: Record<string, string> = {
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
};

/** English title → Russian `titleMark` (a substring of the Russian title). */
export const MARKS: Record<string, string> = {
  "AI built for the people who coach kids": "тренирует детей",
  "An assistant for everyone at the academy": "для всех",
};
