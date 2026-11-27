/**
 * Russian: core pages (home, about, contact, demo, legal hub). See `./index.ts` for the voice and the rules.
 */
import { REGISTRY_SPORT_COUNT, SPORT_PAGE_COUNT, SPORTS_FAQ_ANSWER } from "../sport-counts";

/** "{n} видов спорта" with the Russian plural (1 вид, 2–4 вида, 5–20 видов). */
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
  Home: "Главная",
  "Schedules, squads, attendance, progress, safeguarding and payments for every sport. One app for coaches, families and athletes, and a console for academy owners.":
    "Расписание, составы, посещаемость, прогресс, защита детей и платежи для любого вида спорта. Одно приложение для тренеров, семей и спортсменов и панель управления для владельцев академий.",
  "The operating system for sports academies": "Операционная система для спортивных академий",
  "Every sport. One academy.": "Любой спорт. Одна академия.",
  "Schedules, squads, attendance, progress, safe pickup and payments — for football pitches and swimming pools, dojos and courts, across every branch.":
    "Расписание, составы, посещаемость, прогресс, безопасная передача ребёнка и платежи — для футбольных полей и бассейнов, додзё и кортов, во всех филиалах.",
  Owner: "Владелец",
  "The whole academy on one screen": "Вся академия на одном экране",
  "Every branch's sessions, athletes and capacity":
    "Занятия, спортсмены и загрузка каждого филиала",
  "Collected, due and overdue in one ledger": "Собрано, к оплате и просрочено — в одном реестре",
  "Ratio and credential alerts before they bite":
    "Оповещения о соотношении и квалификации до того, как возникнут проблемы",
  "Today's sessions and who's actually coming": "Занятия на сегодня и кто действительно придёт",
  "The register in a few taps, even offline": "Журнал посещаемости в пару касаний, даже офлайн",
  "Assess players on their sport's own card": "Оценивайте игроков по карточке их вида спорта",
  "All your children's weeks together": "Недели всех ваших детей вместе",
  "Reply going or not going in one tap": "Отвечайте «приду» или «не приду» одним касанием",
  "Pay invoices and see every receipt": "Оплачивайте счета и смотрите все чеки",
  "Your card, your progress": "Ваша карточка, ваш прогресс",
  "A card shaped by your sport": "Карточка, созданная под ваш спорт",
  "Attendance streaks and gradings": "Серии посещений и аттестации",
  "What to work on next, from your coach": "Над чем работать дальше — от вашего тренера",
  "Academorix at a glance": "Academorix в цифрах",
  "sports coded in the registry, plus a universal profile for any other":
    "видов спорта в реестре, плюс универсальный профиль для любого другого",
  "personas: owner, coach, family and athlete": "роли: владелец, тренер, семья и спортсмен",
  "access layers: academy, branch, team, person":
    "уровня доступа: академия, филиал, команда, человек",
  "languages written first-hand, with right-to-left":
    "языка, написанных с нуля, включая письмо справа налево",
  "A day at the academy": "Один день в академии",
  "From sign-up to receipt, one thread": "От регистрации до чека — одна цепочка",
  "Follow one child through one day. Every step is recorded once and shown to the right people — nobody re-types anything.":
    "Проследите за одним ребёнком в течение одного дня. Каждый шаг записывается один раз и показывается нужным людям — никто ничего не вводит заново.",
  Registration: "Регистрация",
  "Guardian · app": "Родитель · приложение",
  "Mariam registers Lina for U10 Swim. Photo and medical consent are recorded with the registration, not in a separate form.":
    "Мариам записывает Лину в группу U10 по плаванию. Согласия на фото и медицинские данные фиксируются вместе с регистрацией, а не в отдельной форме.",
  "Session reminder": "Напоминание о занятии",
  "Coach · app": "Тренер · приложение",
  "Families get one reminder and reply going or not going. The coach sees the count before picking the squad.":
    "Семьи получают одно напоминание и отвечают «придём» или «не придём». Тренер видит число ответов ещё до того, как собирает состав.",
  Attendance: "Посещаемость",
  "Coach · offline": "Тренер · офлайн",
  "The register is taken at the poolside with no signal and syncs later. Late and excused are recorded, not guessed.":
    "Журнал заполняется у бортика бассейна без связи и синхронизируется позже. Опоздания и уважительные пропуски фиксируются, а не угадываются.",
  "Head coach · console": "Главный тренер · панель управления",
  "The assessment lands on the sport's own card. The head coach reviews it before the family sees the change.":
    "Оценка попадает в карточку конкретного вида спорта. Главный тренер проверяет её, прежде чем изменения увидит семья.",
  Payment: "Платёж",
  "Payer · app": "Плательщик · приложение",
  "The term invoice is paid by card. Both guardians see the receipt; only the payer is charged.":
    "Счёт за учебный период оплачивается картой. Чек видят оба родителя, а списание проходит только у плательщика.",
  "Switch sport, watch the card change": "Смените спорт — и карточка изменится",
  "One player card, driven by the sport registry. Football gets a rating card, swimming a lane card with PBs, karate a belt card — the brand stays, the sport changes the pattern, pictogram and words.":
    "Одна карточка игрока, управляемая реестром видов спорта. У футбола — карточка с рейтингом, у плавания — карточка дорожки с личными рекордами, у карате — карточка пояса. Бренд остаётся, а спорт меняет узор, пиктограмму и термины.",
  "Explore every sport": "Все виды спорта",
  "Families know the moment training ends":
    "Семьи узнают в ту же минуту, как закончилась тренировка",
  "Academorix tells guardians who collected their child, and when. Safety that runs on its own, without adding a single job for your coaches.":
    "Academorix сообщает родителям, кто и когда забрал ребёнка. Безопасность работает сама по себе и не добавляет тренерам ни одной новой задачи.",
  Lina: "Лина",
  Dad: "Папа",
  "QR scanned by Coach Dana": "QR отсканирован тренером Даной",
  Arrived: "Пришла",
  Training: "Тренировка",
  "Pickup by code": "Передача по коду",
  "Nobody leaves with a child unless a guardian named them.":
    "Никто не уйдёт с ребёнком, если родитель его не указал.",
  "An access log for guardians": "Журнал доступа для родителей",
  "Families see which staff opened their child's record.":
    "Семьи видят, кто из сотрудников открывал данные их ребёнка.",
  "Ratios checked before kick-off": "Соотношение проверяется до начала",
  "Short-staffed sessions are stopped before they start.":
    "Занятия с нехваткой персонала останавливаются ещё до старта.",
  "Explore guardian safety": "Безопасность для родителей",
  "See the academy": "Посмотреть академию",
  "Know which days fill and who owes what": "Знайте, какие дни заполнены и кто сколько должен",
  "Attendance by day and week, and collections against overdue — the console turns the week's records into two charts an owner reads in seconds.":
    "Посещаемость по дням и неделям, собранные и просроченные платежи — панель управления превращает записи недели в два графика, которые владелец прочитает за секунды.",
  "Demo data in the shape of a real academy's records. Your console shows your own.":
    "Демонстрационные данные в формате записей реальной академии. В вашей панели — ваши собственные.",
  "An assistant for everyone at the academy": "Ассистент для всех в академии",
  "Your records in, explainable suggestions out, and a person makes every call.":
    "Ваши данные на входе, объяснимые рекомендации на выходе, и каждый раз решает человек.",
  "Plans and a pre-session heads-up": "Планы и напоминания перед занятиями",
  Owners: "Владельцы",
  "Answers in plain language": "Ответы простым языком",
  "One thing to work on next": "Одно, над чем работать дальше",
  "A weekly digest, EN or AR": "Еженедельная сводка, EN или AR",
  "Explore Academorix AI": "Узнать об ИИ Academorix",
  AED: "AED",
  "Why switch": "Почему стоит перейти",
  "Academorix vs the usual toolkit": "Academorix против привычных инструментов",
  "Most academies run on spreadsheets and group chats, or on gym software built for memberships rather than athletes.":
    "Большинство академий работают в таблицах и групповых чатах или в софте для фитнес-клубов, созданном для абонементов, а не для спортсменов.",
  "Spreadsheets + WhatsApp": "Таблицы + WhatsApp",
  "Generic gym software": "Типовой софт для фитнес-клубов",
  "Sport-specific progress cards": "Карточки прогресса под конкретный спорт",
  "Squads, fixtures and RSVP together": "Составы, матчи и ответы на приглашения в одном месте",
  "Attendance register that works offline": "Журнал посещаемости, работающий офлайн",
  Paper: "Бумага",
  "Safe pickup with one-time codes": "Безопасная передача ребёнка с одноразовыми кодами",
  "Families see who viewed their child's data": "Семьи видят, кто просматривал данные их ребёнка",
  "Guardian copied on every coach message": "Родитель в копии каждого сообщения тренера",
  "One account for several children": "Один аккаунт для нескольких детей",
  "Card payments with automatic reminders": "Оплата картой с автоматическими напоминаниями",
  "Branches with scoped staff access": "Филиалы с ограниченным доступом для персонала",
  "Arabic, right to left": "Арабский, справа налево",
  "Based on typical setups. Individual products vary — ask us to compare against yours in a demo.":
    "На основе типичных конфигураций. Отдельные продукты отличаются — попросите нас сравнить с вашим на демонстрации.",
  "English and العربية": "Английский и арабский",
  "Right to left, done properly": "Письмо справа налево — как следует",
  "Arabic isn't a translation layer bolted on. Layout, navigation and numbers mirror correctly, and every string is written first-hand.":
    "Арабский — это не надстройка-перевод. Макет, навигация и числа корректно отзеркаливаются, а каждая строка написана с нуля.",
  "The whole layout mirrors — tabs, cards, progress bars and arrows":
    "Весь макет отзеркаливается — вкладки, карточки, индикаторы прогресса и стрелки",
  "Each family chooses their language; the academy doesn't have to":
    "Каждая семья выбирает свой язык — академии не нужно делать это за неё",
  "Times and amounts stay readable in both directions":
    "Время и суммы читаются в обоих направлениях",
  "One app, three personas": "Одно приложение, три роли",
  "The academy in their pocket": "Академия у них в кармане",
  "Coaches, families and athletes share one app. It opens on what matters to each of them, and anyone who is both a coach and a guardian switches in one tap.":
    "Тренеры, семьи и спортсмены пользуются одним приложением. Каждый видит при открытии то, что важно именно ему, а тот, кто одновременно тренер и родитель, переключается одним касанием.",
  "Next session, replies, attendance due.": "Следующее занятие, ответы, посещаемость к отметке.",
  "Coach's Today screen": "Экран «Сегодня» у тренера",
  Family: "Семья",
  "Every child's week, RSVP and invoices.": "Неделя каждого ребёнка, ответы и счета.",
  "Family home screen with two children and an invoice":
    "Главный экран семьи с двумя детьми и счётом",
  "Progress card and attendance this term.": "Карточка прогресса и посещаемость за учебный период.",
  "Athlete progress screen with a rating card": "Экран прогресса спортсмена с карточкой рейтинга",
  Questions: "Вопросы",
  "Before you book a demo": "Прежде чем записаться на демонстрацию",
  "What is Academorix?": "Что такое Academorix?",
  "The operating system for sports academies: scheduling, attendance, player development, safeguarding and payments in one platform — a mobile app for coaches, families and athletes, and a web console for owners and admins.":
    "Операционная система для спортивных академий: расписание, посещаемость, развитие игроков, защита детей и платежи на одной платформе — мобильное приложение для тренеров, семей и спортсменов и веб-панель управления для владельцев и администраторов.",
  "Which sports does it support?": "Какие виды спорта поддерживаются?",
  // 2026-11-14: counted from the registry and the sport pages (../sport-counts.ts). DRAFT for a native read.
  [SPORTS_FAQ_ANSWER]: `В реестре Academorix ${ruSports(REGISTRY_SPORT_COUNT)}, у каждого своя терминология, и для ${SPORT_PAGE_COUNT} из них на этом сайте есть отдельные страницы. Любой другой спорт уже сегодня работает на универсальном профиле.`,
  "How is children's data protected?": "Как защищены данные детей?",
  "Access is scoped to each person's role, medical details are shown only to the right coaches, families can see who viewed their child's data, and child data stays out of product analytics. The Trust center has the detail.":
    "Доступ ограничен ролью каждого человека, медицинские данные видят только нужные тренеры, семьи видят, кто просматривал данные их ребёнка, а данные детей не попадают в продуктовую аналитику. Подробности — в Центре доверия.",
  "Can we move over from spreadsheets?": "Можно ли перейти с таблиц?",
  "Yes. We help you import squads, athletes and guardians, and families are invited to the app by email or phone.":
    "Да. Мы поможем импортировать составы, спортсменов и родителей, а семьи получат приглашение в приложение по электронной почте или телефону.",
  "Does it work for several branches?": "Подходит ли это для нескольких филиалов?",
  "Yes. Branches, divisions and teams form one tree; each person sees the part of it their role allows.":
    "Да. Филиалы, подразделения и команды образуют единое дерево; каждый видит ту его часть, которую позволяет его роль.",
  "Bring your whole academy with you": "Переносите всю академию целиком",
  "See Academorix with your own sports, branches and squads in a 30-minute demo.":
    "Посмотрите Academorix с вашими видами спорта, филиалами и составами на 30-минутной демонстрации.",
  "Football, swimming, tennis, basketball and martial arts — each with its own words, assessments and player card. Any other sport runs on the universal profile.":
    "Футбол, плавание, теннис, баскетбол и единоборства — у каждого своя терминология, оценки и карточка игрока. Любой другой спорт работает на универсальном профиле.",
  "Speaks your sport": "Говорит на языке вашего спорта",
  "A football coach runs a Match on a Pitch; a karate sensei runs a Grading in a Dojo. Each sport brings its own words, its own assessments and its own card — from one registry, with no forks.":
    "Футбольный тренер проводит матч на поле, сенсей карате — аттестацию в додзё. Каждый спорт приносит свою терминологию, свои оценки и свою карточку — из одного реестра, без ответвлений.",
  "See the cards": "Посмотреть карточки",
  "Pick a sport": "Выберите спорт",
  "Sports in Academorix": "Виды спорта в Academorix",
  "Squads, positions, matches and a rating card every player wants to level up.":
    "Составы, позиции, матчи и карточка с рейтингом, который хочет повысить каждый игрок.",
  "Lanes, sets, personal bests and meets — progress measured in hundredths.":
    "Дорожки, серии, личные рекорды и соревнования — прогресс в сотых долях секунды.",
  "Courts, groups, a club ladder and a stroke-by-stroke rating.":
    "Корты, группы, клубная лестница и рейтинг по каждому удару.",
  "Rosters, games, a stat line per player and skill ratings.":
    "Составы, игры, статистика каждого игрока и оценка навыков.",
  "Classes, belts and stripes, gradings and technique ratings — karate first.":
    "Занятия, пояса и полоски, аттестации и оценка техники — начинаем с карате.",
  "Levels and apparatus skills — runs on the universal profile today.":
    "Уровни и навыки на снарядах — пока на универсальном профиле.",
  "Events, PBs and season bests — runs on the universal profile today.":
    "Дисциплины, личные и лучшие результаты сезона — пока на универсальном профиле.",
  "Card gallery": "Галерея карточек",
  "Seven layouts, one component": "Семь макетов, один компонент",
  "Swipe through every card layout. Registry sports are live today; planned cards are previews. All athletes are illustrative, first names only.":
    "Пролистайте все варианты карточек. Виды спорта из реестра уже работают, запланированные карточки — превью. Все спортсмены вымышлены, указаны только имена.",
  "How it works": "Как это работает",
  "One registry, no forks": "Один реестр, без ответвлений",
  "Behaviour lives in code, words can be relabelled":
    "Поведение задано в коде, термины можно переименовать",
  "Each sport's terminology, capabilities, scoring and attributes are versioned code, identical for every academy. An academy switches sports on and may rename a term — Squad to Team, say — but never changes how the sport behaves.":
    "Терминология, возможности, система оценок и атрибуты каждого спорта — это версионируемый код, одинаковый для всех академий. Академия включает нужные виды спорта и может переименовать термин — скажем, «Состав» в «Команду», — но никогда не меняет поведение спорта.",
  "Not coded yet? The universal profile runs sessions, attendance and progress from day one":
    "Вашего спорта ещё нет в коде? Универсальный профиль с первого дня ведёт занятия, посещаемость и прогресс",
  "Attribute sets are versioned, so last season's records keep the version they were recorded under":
    "Наборы атрибутов версионируются, поэтому записи прошлого сезона сохраняют версию, в которой были сделаны",
  "A sport with active enrolments can't be switched off by accident":
    "Вид спорта с активными записями нельзя отключить случайно",
  "Running more than one sport?": "У вас больше одного вида спорта?",
  "Multi-sport academies run every programme in one place — one family account, one invoice, every card.":
    "Многопрофильные академии ведут все программы в одном месте — один семейный аккаунт, один счёт, все карточки.",
  "Guides, templates, help and the changelog for academies running on Academorix.":
    "Руководства, шаблоны, справка и журнал изменений для академий, работающих на Academorix.",
  "Learn, plan, get help": "Учитесь, планируйте, получайте помощь",
  "Playbooks and templates for running an academy, help for every persona, and a public record of what shipped.":
    "Практические руководства и шаблоны для управления академией, справка для каждой роли и открытый журнал всех выпущенных изменений.",
  "Notes on running a sports academy: scheduling, retention, safeguarding and money.":
    "Заметки об управлении спортивной академией: расписание, удержание, защита детей и деньги.",
  "Step-by-step playbooks for owners and coaches.":
    "Пошаговые руководства для владельцев и тренеров.",
  "Session plans, waivers and consent forms you can adapt.":
    "Планы занятий, отказы от претензий и формы согласия, которые можно адаптировать.",
  "How academies run on Academorix — published with their permission.":
    "Как академии работают на Academorix — публикуется с их разрешения.",
  "Live walkthroughs and Q&A with the team.": "Живые обзоры и ответы на вопросы с командой.",
  "Answers for owners, coaches, families and athletes.":
    "Ответы для владельцев, тренеров, семей и спортсменов.",
  "What shipped, and when.": "Что и когда выпущено.",
  "Uptime and incidents for the app and the console.":
    "Доступность и инциденты приложения и панели управления.",
  "Terms, privacy, data processing and cookies.":
    "Условия, конфиденциальность, обработка данных и файлы cookie.",
  "Terms, privacy, data processing and cookies from Figentra Technologies LLC, which operates Academorix. The terms, privacy policy and data processing agreement are version 1.0, effective 1 December 2026; a document marked Draft is still awaiting legal review. If a translation differs from the English version, the English version prevails.":
    "Условия, конфиденциальность, обработка данных и файлы cookie от Figentra Technologies LLC — компании, которая управляет Academorix. Условия, политика конфиденциальности и соглашение об обработке данных — версия 1.0, действуют с 1 декабря 2026 года; документ с пометкой «Черновик» ещё ожидает юридической проверки. Если перевод расходится с английской версией, приоритет имеет английская версия.",
  // ACA-2326: the /legal intro once no document is a draft.
  "Terms, privacy, data processing and cookies from Figentra Technologies LLC, which operates Academorix. The terms, privacy policy and data processing agreement are version 1.0, effective 1 December 2026. If a translation differs from the English version, the English version prevails.":
    "Условия, конфиденциальность, обработка данных и файлы cookie от Figentra Technologies LLC — компании, которая управляет Academorix. Условия, политика конфиденциальности и соглашение об обработке данных — версия 1.0, действуют с 1 декабря 2026 года. Если перевод расходится с английской версией, приоритет имеет английская версия.",
  "Terms of service": "Условия обслуживания",
  "The agreement between Academorix and the academies that use it.":
    "Соглашение между Academorix и академиями, которые им пользуются.",
  Draft: "Черновик",
  "Privacy policy": "Политика конфиденциальности",
  "How personal data — including children's data — is collected, used and protected.":
    "Как собираются, используются и защищаются персональные данные, включая данные детей.",
  "Data processing agreement": "Соглашение об обработке данных",
  "The data processing terms between Academorix (processor) and your academy (controller).":
    "Условия обработки данных между Academorix (обработчик) и вашей академией (контролёр).",
  "Cookie policy": "Политика в отношении файлов cookie",
  "Which cookies this site and the console use, and why.":
    "Какие файлы cookie используют этот сайт и панель управления и зачем.",
  "Security practices, data residency, sub-processors and the certification roadmap.":
    "Практики безопасности, место хранения данных, субобработчики и план сертификации.",
  "About Academorix": "Об Academorix",
  "Why we're building the operating system for sports academies.":
    "Почему мы создаём операционную систему для спортивных академий.",
  "Built for the people who run the session": "Создано для тех, кто проводит занятия",
  "Academorix exists so coaches coach, families know what's happening, athletes see their progress, and owners run a calm, safe, solvent academy.":
    "Academorix существует для того, чтобы тренеры тренировали, семьи знали, что происходит, спортсмены видели свой прогресс, а владельцы управляли спокойной, безопасной и финансово устойчивой академией.",
  "Why sports academies": "Почему спортивные академии",
  "Academies run on a patchwork of spreadsheets, group chats and payment links. It works until it doesn't — a missed pickup, a lost medical note, a term of unpaid invoices. We think the people responsible for children's sport deserve software made for exactly that.":
    "Академии держатся на лоскутном одеяле из таблиц, групповых чатов и платёжных ссылок. Это работает — пока не перестаёт: пропущенная передача ребёнка, потерянная медицинская записка, целый учебный период неоплаченных счетов. Мы считаем, что люди, отвечающие за детский спорт, заслуживают программного обеспечения, созданного именно для этого.",
  "What we believe": "Во что мы верим",
  "Three commitments shape every screen.": "Каждый экран определяют три принципа.",
  "Every sport, no forks: the platform speaks each sport's language without special-case code":
    "Любой спорт, без ответвлений: платформа говорит на языке каждого спорта без кода для частных случаев",
  "Safety is enforced by the product, not written in a policy nobody reads":
    "Безопасность обеспечивает сам продукт, а не политика, которую никто не читает",
  "Families never pay to use the app": "Семьи никогда не платят за пользование приложением",
  "Where we are": "Где мы сейчас",
  "We're building with our first academies in the Gulf, in English and Arabic from day one. If you'd like to be one of them, book a demo.":
    "Мы развиваем продукт вместе с первыми академиями в странах Залива — на английском и арабском с первого дня. Если хотите стать одной из них, запишитесь на демонстрацию.",
  "Help shape Academorix": "Помогите развивать Academorix",
  "Our first academies shape what we build next.":
    "Наши первые академии определяют, что мы создадим дальше.",
  "Work on software that keeps children's sport safe and well run.":
    "Работайте над ПО, которое делает детский спорт безопасным и хорошо организованным.",
  "We care about craft, accessibility and getting the details right for families.":
    "Нам важны мастерство, доступность и внимание к деталям, которые важны семьям.",
  "Want to work with us?": "Хотите работать с нами?",
  "Every role we open is posted here with its description, location and salary range. Until one fits, tell us about yourself through the contact page — we read every message.":
    "Каждую открытую вакансию мы публикуем здесь с описанием, местом работы и вилкой зарплаты. Пока подходящей нет, расскажите о себе через страницу контактов — мы читаем каждое сообщение.",
  "Get the app": "Скачать приложение",
  "Get the Academorix app": "Скачайте приложение Academorix",
  "The Academorix app for families, athletes and coaches on iPhone and Android. Join the beta through TestFlight or Google Play testing.":
    "Приложение Academorix для семей, спортсменов и тренеров на iPhone и Android. Присоединяйтесь к бета-тесту через TestFlight или тестирование в Google Play.",
  "Your academy in your pocket": "Ваша академия в кармане",
  pocket: "кармане",
  "Schedules, attendance, progress and messages from your academy, on iPhone and Android. The app is free for families and athletes; your academy invites you.":
    "Расписание, посещаемость, прогресс и сообщения от вашей академии — на iPhone и Android. Приложение бесплатно для семей и спортсменов; приглашение присылает ваша академия.",
  Beta: "Бета",
  "Join the app beta": "Присоединяйтесь к бета-тесту приложения",
  beta: "бета-тесту",
  "We're testing the app with our first academies. Join the beta and we'll email you an invitation: TestFlight on iPhone, Google Play testing on Android.":
    "Мы тестируем приложение с первыми академиями. Присоединяйтесь к бета-тесту, и мы пришлём приглашение по почте: TestFlight на iPhone, тестирование Google Play на Android.",
  "Free for families and athletes": "Бесплатно для семей и спортсменов",
  "Sign in with the account your academy invited you with":
    "Входите с аккаунтом, на который вас пригласила академия",
  "Tell us what works and what doesn't — we read every report":
    "Расскажите, что работает, а что нет, — мы читаем каждый отзыв",
  Desktop: "Компьютер",
  "The console on your desktop": "Панель управления на вашем компьютере",
  "SHA-256": "SHA-256",
  "For academy staff: the same console as the web, in its own window, with automatic updates. One macOS download runs on Apple silicon and Intel Macs. Check a download against its SHA-256 checksum before you install it.":
    "Для сотрудников академии: та же панель управления, что и в браузере, в отдельном окне, с автоматическими обновлениями. Один установщик для macOS работает на Mac с Apple silicon и Intel. Перед установкой сверьте загруженный файл с его контрольной суммой SHA-256.",
  "Install from the browser": "Установка из браузера",
  "Install the console": "Установите панель управления",
  Install: "Установите",
  "No download needed: install the console from your browser and it opens in its own window, like an app. Sign in first, then:":
    "Скачивать ничего не нужно: установите панель управления из браузера, и она откроется в отдельном окне, как приложение. Сначала войдите, затем:",
  "Chrome or Edge": "Chrome или Edge",
  "On a computer or Android phone, choose Install in the address bar (or the menu → Install Academorix), then Install.":
    "На компьютере или телефоне Android нажмите «Установить» в адресной строке (или меню → «Установить Academorix»), затем «Установить».",
  "Safari on a Mac": "Safari на Mac",
  "Choose File → Add to Dock (macOS Sonoma or later), then Add.":
    "Выберите «Файл» → «Добавить в Dock» (macOS Sonoma или новее), затем «Добавить».",
  "Safari on iPhone or iPad": "Safari на iPhone или iPad",
  "Tap Share, then Add to Home Screen, then Add.":
    "Нажмите «Поделиться», затем «На экран „Домой“», затем «Добавить».",
  Firefox: "Firefox",
  "If Firefox offers no install option on your computer, use Chrome, Edge or Safari, or keep the console in a pinned tab.":
    "Если Firefox на вашем компьютере не предлагает установку, используйте Chrome, Edge или Safari либо закрепите вкладку с панелью управления.",
  "The desktop app for macOS, Windows and Linux is coming soon. Until then, the console works in any modern browser.":
    "Приложение для macOS, Windows и Linux скоро появится. А пока панель управления работает в любом современном браузере.",
  "Talk to sales, get help, or find out how safeguarding concerns are handled.":
    "Свяжитесь с отделом продаж, получите помощь или узнайте, как рассматриваются вопросы защиты детей.",
  "Talk to us": "Свяжитесь с нами",
  "Choose the route that fits — we'll get you to the right person.":
    "Выберите подходящий вариант — мы направим вас к нужному человеку.",
  "Sales and demos": "Продажи и демонстрации",
  "Schools, multi-branch academies and enterprise pricing.":
    "Школы, академии с несколькими филиалами и корпоративные тарифы.",
  "Help for families": "Помощь для семей",
  "Your academy is your first stop — the help center covers the app.":
    "В первую очередь обращайтесь в свою академию, а справочный центр поможет с приложением.",
  "Data and privacy": "Данные и конфиденциальность",
  "DPA requests, sub-processors and data questions.":
    "Запросы DPA, субобработчики и вопросы о данных.",
  "How concerns reach the academy's designated safeguarding lead.":
    "Как обращения доходят до ответственного за защиту детей в академии.",
  "Solutions by role and organisation": "Решения по ролям и типам организаций",
  "Academorix for academy owners, coaches, families and athletes, and for sports academies, clubs, schools, swim schools, multi-sport centres and gyms.":
    "Academorix для владельцев академий, тренеров, семей и спортсменов, а также для спортивных академий, клубов, школ, школ плавания, многопрофильных центров и спортзалов.",
  "Built for everyone on the team": "Создано для каждого в команде",
  "Start with who you are, or with the kind of organisation you run. Each page shows the jobs Academorix takes off your plate, with the screens you'll use.":
    "Начните с того, кто вы, или с типа вашей организации. На каждой странице — задачи, которые Academorix снимает с ваших плеч, и экраны, которыми вы будете пользоваться.",
  "Browse by organisation": "Обзор по типам организаций",
  "Find your role": "Найдите свою роль",
  "Owners run the console; coaches, families and athletes use the app.":
    "Владельцы работают в панели управления, тренеры, семьи и спортсмены — в приложении.",
  "Find your organisation": "Найдите свою организацию",
  "Schools, swim schools and clubs work differently. These pages cover terms, billing, procurement and integrations for each.":
    "Школы, школы плавания и клубы работают по-разному. На этих страницах — учебные периоды, выставление счетов, закупки и интеграции для каждого типа.",
  "Live uptime and incident history for the app and the console.":
    "Доступность в реальном времени и история инцидентов приложения и панели управления.",
  "Try it free, then grow into it": "Попробуйте бесплатно, а затем растите вместе с нами",
  "Four plans, sized by athletes, branches and staff, and a 15-day free trial with every Pro feature. Guardian safety and the coach, family and athlete apps are in every plan.":
    "Четыре тарифа в зависимости от числа спортсменов, филиалов и сотрудников и 15-дневный бесплатный пробный период со всеми функциями Pro. Безопасность для родителей и приложения для тренеров, семей и спортсменов входят в каждый тариф.",
  "See pricing and compare plans": "Посмотреть цены и сравнить тарифы",
  "Who we are": "Кто мы",
  "Academorix is a brand of Figentra Technologies LLC, a software company in the United Arab Emirates.":
    "Academorix — бренд компании Figentra Technologies LLC, разработчика программного обеспечения в Объединённых Арабских Эмиратах.",
  "The agreement between Figentra Technologies LLC, which operates Academorix, and the academies that use it.":
    "Соглашение между Figentra Technologies LLC, которая управляет Academorix, и академиями, которые им пользуются.",
  "How Figentra Technologies LLC, which operates Academorix, collects, uses and protects personal data, including children's data.":
    "Как Figentra Technologies LLC, которая управляет Academorix, собирает, использует и защищает персональные данные, включая данные детей.",
  "The data processing terms between Figentra Technologies LLC (processor), which operates Academorix, and your academy (controller).":
    "Условия обработки данных между Figentra Technologies LLC (обработчик), которая управляет Academorix, и вашей академией (контролёр).",
  "Which cookies and similar storage the Academorix website and console use, why, and how to change your choices.":
    "Какие файлы cookie и аналогичные хранилища используют сайт и панель управления Academorix, зачем и как изменить свой выбор.",
  Download: "Скачать",
  "Download Academorix for Mac, Windows, iPhone and Android":
    "Скачать Academorix для Mac, Windows, iPhone и Android",
  "Get the Academorix apps: the console for academy staff on Mac and Windows, and the app for coaches, families and athletes on iPhone, iPad and Android.":
    "Приложения Academorix: панель управления для сотрудников академии на Mac и Windows и приложение для тренеров, семей и спортсменов на iPhone, iPad и Android.",
  "Academorix on every device": "Academorix на любом устройстве",
  "The console for academy staff on Mac and Windows. The app for coaches, families and athletes on iPhone, iPad and Android. Free to download; you sign in with the account your academy invited.":
    "Панель управления для сотрудников академии — на Mac и Windows. Приложение для тренеров, семей и спортсменов — на iPhone, iPad и Android. Скачивание бесплатное; входите с аккаунтом, на который вас пригласила академия.",
  "All downloads": "Все загрузки",
  "Choose your device": "Выберите устройство",
  "Get Academorix for {platform}": "Academorix для {platform}",
  "Get the Academorix apps": "Скачайте приложения Academorix",
  "Choose your device below. Each app signs in with the same account.":
    "Выберите устройство ниже. Во все приложения вы входите с одним аккаунтом.",
  Mac: "Mac",
  Windows: "Windows",
  Android: "Android",
  "iPhone and iPad": "iPhone и iPad",
  "The console for academy staff": "Панель управления для сотрудников академии",
  "For coaches, families and athletes": "Для тренеров, семей и спортсменов",
  "macOS 10.13 or later, on Apple silicon or Intel.":
    "macOS 10.13 или новее, Apple silicon или Intel.",
  "Windows 10 or 11, 64-bit (x64 or Arm).": "Windows 10 или 11, 64-разрядная (x64 или Arm).",
  "iOS or iPadOS 16.4 or later.": "iOS или iPadOS 16.4 или новее.",
  "Android 7.0 or later.": "Android 7.0 или новее.",
  "Download for {platform}": "Скачать для {platform}",
  "Email me when it's ready": "Сообщите мне по почте о выходе",
  Requires: "Требования",
  "What you get in the app": "Что даёт приложение",
  "Notifications the moment a session moves, a payment lands or a message arrives.":
    "Уведомления в ту же минуту, когда переносится занятие, приходит оплата или сообщение.",
  "One tap from your dock, taskbar or home screen, and you stay signed in.":
    "Одно нажатие в Dock, на панели задач или на домашнем экране — и вы остаётесь в аккаунте.",
  "Updates install themselves, so every device runs the latest version.":
    "Обновления устанавливаются сами, поэтому на каждом устройстве последняя версия.",
  "Your first launch": "Первый запуск",
  "On a Mac, open the download and drag Academorix to Applications. The Mac app is signed with our Apple Developer ID and notarised by Apple, so it opens like any other app. On Windows, run the installer; it is not code signed yet, so Windows may warn about an unknown publisher: choose More info, then Run anyway.":
    "На Mac откройте загруженный файл и перетащите Academorix в папку «Программы». Приложение для Mac подписано нашим Apple Developer ID и нотаризовано Apple, поэтому открывается как любое другое приложение. На Windows запустите установщик; он пока не подписан, поэтому Windows может предупредить о неизвестном издателе: выберите «Подробнее», затем «Выполнить в любом случае».",
  "Then sign in with the email or phone your academy invited. On a computer, the app opens your browser to confirm it is you, once.":
    "Затем войдите по почте или телефону, на которые вас пригласила академия. На компьютере приложение один раз откроет браузер, чтобы убедиться, что это вы.",
  "We're testing the apps with our first academies. Join the beta and we'll email you an invitation: TestFlight on iPhone and iPad, Google Play testing on Android. Choose Mac or Windows and we'll email you the day the desktop app is ready.":
    "Мы тестируем приложения с первыми академиями. Присоединяйтесь к бета-тесту, и мы пришлём приглашение по почте: TestFlight на iPhone и iPad, тестирование Google Play на Android. Выберите Mac или Windows, и мы напишем вам в день выхода приложения для компьютера.",
  "For academy staff: the same console as the web, in its own window, with automatic updates. One Mac download runs on Apple silicon and Intel, signed with our Apple Developer ID and notarised by Apple. Check a download against its SHA-256 checksum before you install it.":
    "Для сотрудников академии: та же панель управления, что и в браузере, в отдельном окне, с автоматическими обновлениями. Один установщик для Mac работает на Apple silicon и Intel, подписан нашим Apple Developer ID и нотаризован Apple. Перед установкой сверьте загруженный файл с его контрольной суммой SHA-256.",
  "The desktop app for Mac and Windows is coming soon as a direct download from this page. Until then, the console works in any modern browser.":
    "Приложение для Mac и Windows скоро появится — его можно будет скачать прямо с этой страницы. А пока панель управления работает в любом современном браузере.",
};

/** English title → Russian `titleMark` (a substring of the Russian title). */
export const MARKS: Record<string, string> = {
  "The console on your desktop": "на вашем компьютере",
  "Try it free, then grow into it": "растите вместе с нами",
  "Every sport. One academy.": "Одна академия.",
  "From sign-up to receipt, one thread": "одна цепочка",
  "Families know the moment training ends": "в ту же минуту",
  "An assistant for everyone at the academy": "для всех",
  "Speaks your sport": "вашего спорта",
  "Learn, plan, get help": "получайте помощь",
  "Built for the people who run the session": "проводит занятия",
  "Build for the touchline": "кромки поля",
  "Talk to us": "с нами",
  "Built for everyone on the team": "для каждого",
  "Academorix on every device": "любом устройстве",
  "Choose your device": "устройство",
};
