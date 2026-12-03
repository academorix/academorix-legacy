import { DATA_LOCATION } from "@academorix/domain/company-facts";

const DL_EN = DATA_LOCATION.en;
const DL_RU = DATA_LOCATION.ru;

/**
 * Russian for the "tours-run" area of the 2026-11 redesign. See `../index.ts` for the voice and the
 * rules. Only strings no other part of the dictionary has: the same English text never gets two
 * translations.
 */
export const STRINGS: Record<string, string> = {
  "Send texts through your own Unifonic or Twilio account. Connecting is free. WhatsApp follows.":
    "Отправляйте СМС через собственный аккаунт Unifonic или Twilio. Подключение бесплатное. WhatsApp появится позже.",
  "Send texts through your own Unifonic or Twilio account. Connecting is free. Your own WhatsApp account is coming.":
    "Отправляйте СМС через собственный аккаунт Unifonic или Twilio. Подключение бесплатное. Подключение вашего аккаунта WhatsApp скоро появится.",
  "Memberships, session packs and pay as you go on one invoice per family, paid from the phone, with the money going to your own Stripe account.":
    "Абонементы, пакеты занятий и оплата за занятие в одном счёте на семью: родитель платит с телефона, а деньги идут на ваш счёт в Stripe.",
  "Fees paid, not chased": "Взносы оплачены, а не выбиты",
  "Month end used to mean WhatsApp reminders and a spreadsheet of who paid. Academorix Pay puts memberships, packs and pay as you go on one invoice per family, which parents settle from their phone, and the money goes to your own Stripe account.":
    "Конец месяца означал напоминания в WhatsApp и таблицу с тем, кто заплатил. Academorix Pay собирает абонементы, пакеты и оплату за занятие в один счёт на семью: родители оплачивают его с телефона, а деньги поступают на ваш счёт в Stripe.",
  "Membership plans": "Абонементы",
  "Session packs": "Пакеты занятий",
  "Pay as you go": "Оплата за занятие",
  "A parent pays an invoice on a phone while the money-in ledger on the console updates: the Al Zaabi family invoice turns to Paid":
    "Родитель оплачивает счёт с телефона, а журнал поступлений в консоли обновляется: счёт семьи Аль-Заби меняет статус на «Оплачено»",
  "A parent pays an invoice on a phone and the academy ledger shows Paid":
    "Родитель оплачивает счёт с телефона, и журнал академии показывает «Оплачено»",
  "Three ways to bill, one engine": "Три способа выставлять счета, один механизм",
  "Some families pay a monthly plan, some buy a pack of sessions, some pay as they go. Academorix Pay bills all three from the same engine, so a family with two children on two models still gets one invoice and one place to pay.":
    "Одни семьи платят ежемесячный абонемент, другие покупают пакет занятий, третьи платят за каждое занятие. Academorix Pay выставляет счета по всем трём моделям одним механизмом, поэтому семья с двумя детьми на двух моделях получает один счёт и одно место для оплаты.",
  "Memberships that renew themselves": "Абонементы, которые продлеваются сами",
  "Monthly or termly plans renew on their own, retry a failed card on a schedule and pause while a child is injured or frozen.":
    "Ежемесячные и семестровые планы продлеваются сами, повторяют неудавшийся платёж картой по расписанию и ставятся на паузу, пока ребёнок травмирован или заморожен.",
  "Membership plans for Football U10 Boys, Swim Level 2 and Karate Juniors with their monthly prices, and what happens when a card payment fails":
    "Абонементы для футбола U10 (мальчики), плавания уровня 2 и юных каратистов с ежемесячной стоимостью и тем, что происходит при неудачном платеже картой",
  "Packs with credits and expiry": "Пакеты с кредитами и сроком",
  "Families buy a block of sessions. Credits pay after plan sessions, and a credit comes back when they cancel in time.":
    "Семьи покупают блок занятий. Кредиты списываются после занятий по абонементу и возвращаются, если семья вовремя отменила занятие.",
  "Session packs with their credits, validity and the programmes they cover, and how credits are used":
    "Пакеты занятий с кредитами, сроком действия и программами, которые они покрывают, и как расходуются кредиты",
  "Pay as you go, with approval": "Оплата за занятие, с одобрением",
  "An extra session is billed per session once staff approve it, inside the booking policy for that athlete.":
    "Дополнительное занятие оплачивается отдельно, когда сотрудники его одобрят, в рамках правил записи для этого спортсмена.",
  "An extra session request for Adam Clarke that needs approval, with plan sessions and pack credits used and the pay as you go price":
    "Запрос на дополнительное занятие для Адама Кларка, требующий одобрения, с занятиями по абонементу, использованными кредитами пакета и ценой разового занятия",
  "Invoices and payment links": "Счета и ссылки для оплаты",
  "One invoice per family, paid from the phone": "Один счёт на семью, оплата с телефона",
  "Siblings share one invoice with the sibling rule applied, a PDF with VAT lines and a link that opens a pay page. Parents pay by card, Apple Pay or Google Pay, and reminders go out before and after the due date without anyone typing them.":
    "Братья и сёстры получают один счёт со скидкой для сиблингов, PDF со строками НДС и ссылку на страницу оплаты. Родители платят картой, через Apple Pay или Google Pay, а напоминания до и после срока уходят сами, их никто не печатает.",
  "A family invoice, not four": "Один семейный счёт, а не четыре",
  "Both children, the sibling discount and the VAT lines on one PDF, with the payment link on it.":
    "Оба ребёнка, скидка для сиблингов и строки НДС в одном PDF, со ссылкой на оплату.",
  "The family invoice for Fatima Al Zaabi with both children, the sibling rule, the VAT line, a part payment and the amount still to pay":
    "Семейный счёт Фатимы Аль-Заби с обоими детьми, скидкой для сиблингов, строкой НДС, частичной оплатой и остатком к оплате",
  "A pay page that needs no login": "Страница оплаты без входа в аккаунт",
  "Parents open the link, read what they are paying for and pay. The receipt comes back with it.":
    "Родитель открывает ссылку, видит, за что платит, и платит. Квитанция приходит сразу.",
  "The secure pay page for the invoice with Apple Pay and a card form":
    "Защищённая страница оплаты счёта с Apple Pay и формой для карты",
  "Part payments, refunds, disputes": "Частичные платежи, возвраты, споры",
  "Put it right where the invoice lives": "Исправляйте прямо там, где живёт счёт",
  "The pain.": "Знакомая боль.",
  "A parent pays half in cash. Another asks for a refund after moving away. A card payment is disputed with four days to answer.":
    "Родитель оплачивает половину наличными. Другой просит вернуть деньги после переезда. Платёж картой оспорен, на ответ четыре дня.",
  "Every fix happens on the invoice itself, with a record of who did it and why, so the books and the family always agree.":
    "Каждое исправление делается в самом счёте, с записью о том, кто и почему его сделал, поэтому бухгалтерия и семья всегда сходятся.",
  "Record a part payment and the reminders ask for the rest":
    "Запишите частичный платёж, и напоминания попросят остальное",
  "Refund to the card or to wallet credit, with a credit note":
    "Возврат на карту или на баланс кошелька, с кредит-нотой",
  "A second person approves a refund over AED 500.00":
    "Второй сотрудник одобряет возврат свыше AED 500.00",
  "Answer a dispute with the register as evidence, before the deadline":
    "Ответьте на спор журналом посещаемости как доказательством, до срока",
  "Issuing a refund of part of a paid invoice to the card or to wallet credit, sent to a second person for approval, and recording a part payment in cash":
    "Оформление возврата части оплаченного счёта на карту или на баланс кошелька с отправкой второму сотруднику на одобрение и запись частичной оплаты наличными",
  "Issuing a refund sent for approval, and recording a part payment":
    "Возврат, отправленный на одобрение, и запись частичной оплаты",
  Fees: "Комиссии",
  "What a card payment costs you": "Сколько вам стоит платёж картой",
  "A small fee on each family card payment, lower on larger plans. It appears on your payout statement line by line, next to Stripe's own processing fee. Prices exclude VAT; VAT is added where the law requires it.":
    "Небольшая комиссия с каждого платежа семьи картой, ниже на больших тарифах. Она видна в выписке по выплатам построчно, рядом с комиссией Stripe за обработку. Цены указаны без НДС; НДС добавляется там, где этого требует закон.",
  "of each family card payment": "с каждого платежа семьи картой",
  "Balance and payouts": "Баланс и выплаты",
  "See what reaches your bank, and why": "Видно, что дойдёт до вашего банка и почему",
  "Card payments go to your own Stripe account and on to your bank automatically. Every payout lists its payments, the refunds taken off and the fees, and the balance is checked against Stripe each night.":
    "Платежи картой поступают на ваш счёт в Stripe и автоматически уходят в банк. Каждая выплата перечисляет свои платежи, удержанные возвраты и комиссии, а баланс каждую ночь сверяется со Stripe.",
  "Payouts that explain themselves": "Выплаты, которые объясняют себя сами",
  "Each payout lists its payments, refunds and fees, so the bank line matches the books.":
    "Каждая выплата показывает свои платежи, возвраты и комиссии, поэтому строка в банке совпадает с учётом.",
  "Balance and payouts: the balance available today, checked against Stripe, and payouts on the way, paid and failed":
    "Баланс и выплаты: доступный сегодня баланс, сверенный со Stripe, и выплаты в пути, выплаченные и неудавшиеся",
  "Family wallet credit": "Кредит на семейном кошельке",
  "Refunds to wallet, make-up credit and promotions sit in one balance, used first on the next invoice.":
    "Возвраты на кошелёк, кредит за пропуски и акции лежат на одном балансе, который списывается первым в следующем счёте.",
  "The Al Zaabi family wallet with a refund to wallet, make-up credit and credit used on an invoice":
    "Кошелёк семьи Аль-Заби с возвратом на кошелёк, кредитом за пропущенное занятие и кредитом, использованным в счёте",
  "Built for how you work": "Создано под вашу работу",
  "Everything that touches a family's fees": "Всё, что касается семейных взносов",
  "Bill the way families pay": "Выставляйте счета так, как платят семьи",
  "Membership plans with renewals and retries": "Абонементы с продлением и повторными попытками",
  "Freeze and injury pause": "Заморозка и пауза при травме",
  "Session packs with credit lots and expiry": "Пакеты занятий с партиями кредитов и сроком",
  "Pay as you go and extra sessions with approval":
    "Оплата за занятие и дополнительные занятия с одобрением",
  "Booking policies and entitlements per athlete": "Правила записи и права на каждого спортсмена",
  "Sibling rule, promotions and promo codes": "Скидка для сиблингов, акции и промокоды",
  "Collect without chasing": "Собирайте без напоминаний",
  "One invoice per family, as a PDF with VAT lines": "Один счёт на семью, в PDF со строками НДС",
  "Payment links and a public invoice pay page":
    "Ссылки на оплату и публичная страница оплаты счёта",
  "Reminders and dunning on a schedule": "Напоминания и работа с должниками по расписанию",
  "Late fees": "Пени за просрочку",
  "Part payments recorded by staff": "Частичные платежи, которые записывают сотрудники",
  "What families read before they pay": "Что семьи читают перед оплатой",
  "Put mistakes right": "Исправляйте ошибки",
  "Refunds to the card or to wallet credit": "Возвраты на карту или на баланс кошелька",
  "A second approver over AED 500.00": "Второй согласующий свыше AED 500.00",
  "A credit note with each refund": "Кредит-нота к каждому возврату",
  "Disputes with a deadline and evidence": "Споры со сроком и доказательствами",
  "Family wallet with expiry": "Семейный кошелёк со сроком действия",
  "Registers and pickup never blocked by an unpaid invoice":
    "Журналы и выдача детей никогда не блокируются неоплаченным счётом",
  "Get paid, and stay in order": "Получайте деньги и держите порядок",
  "Your own Stripe account, set up in four steps":
    "Ваш собственный счёт в Stripe, настройка в четыре шага",
  "Automatic payouts to your bank": "Автоматические выплаты в ваш банк",
  "Balance checked against Stripe each night": "Баланс сверяется со Stripe каждую ночь",
  "Schools: purchase orders and split billing": "Школы: заказы на покупку и раздельная оплата",
  "E-invoices for Saudi Arabia (ZATCA)": "Электронные счета для Саудовской Аравии (ZATCA)",
  "Tap to Pay on iPhone at the desk": "Tap to Pay на iPhone на ресепшене",
  "An invented academy, sample data": "Вымышленная академия, примерные данные",
  "How November closes at Elite Sports Academy": "Как закрывается ноябрь в Elite Sports Academy",
  "A family of two, one invoice": "Семья с двумя детьми, один счёт",
  "Fatima Al Zaabi has two children in two programmes. Mariam, the academy admin, sees one invoice for both, part paid, with the next reminder already written.":
    "У Фатимы Аль-Заби двое детей в двух программах. Мариам, администратор академии, видит один счёт на обоих, оплаченный частично, со следующим напоминанием, которое уже написано.",
  "The family invoice goes out on the 1st": "Семейный счёт уходит первого числа",
  "with the sibling rule applied.": "со скидкой для сиблингов.",
  "Fatima pays part of it by card": "Фатима оплачивает его часть картой",
  "from the link on her phone.": "по ссылке с телефона.",
  "The reminder for the rest is ready for the 17th,": "Напоминание об остатке готово на 17-е,",
  "and nobody types it.": "и его никто не печатает.",
  "The next payout shows": "Следующая выплата показывает",
  "the payment, the fee and the bank line.": "платёж, комиссию и строку в банке.",
  "The November invoice for the Al Zaabi family, sent, opened, part paid and with a reminder ready, and the payout that carries the payment with its fees":
    "Ноябрьский счёт семьи Аль-Заби: отправлен, открыт, оплачен частично, напоминание готово, и выплата, в которой этот платёж с комиссиями",
  "Keep exploring Money and growth": "Продолжите знакомство: деньги и рост",
  "Send the invoice, skip the chasing": "Отправьте счёт, не напоминая",
  "Academorix Pay is on every plan, with card payments switched on for your academy once Stripe approves it. Book a demo and we will walk through one month of fees with you.":
    "Academorix Pay есть на каждом тарифе, а оплата картой включается для вашей академии после одобрения Stripe. Запишитесь на демо, и мы вместе разберём комиссии за один месяц.",
  "The trial needs no card. Prices exclude VAT; VAT is added where the law requires it.":
    "Для пробного периода карта не нужна. Цены указаны без НДС; НДС добавляется там, где этого требует закон.",
  "The ledger, expenses, pay runs and exports in one place, worked out from the same invoices and registers you run the academy on, with a WPS salary file for the UAE.":
    "Бухгалтерская книга, расходы, зарплатные ведомости и выгрузки в одном месте, рассчитанные по тем же счетам и журналам, на которых вы ведёте академию, и файл зарплатного проекта WPS для ОАЭ.",
  "The books, without the spreadsheet": "Учёт без таблиц",
  "Payroll in Excel and a WPS file built by hand is how a month end goes wrong. Finance keeps the ledger, expenses, pay runs and exports in one place, worked out from the same invoices and registers you already run the academy on.":
    "Зарплата в Excel и WPS-файл, собранный вручную, портят закрытие месяца. Finance держит книгу, расходы, зарплатные ведомости и выгрузки в одном месте, рассчитанные по тем же счетам и журналам, на которых вы уже ведёте академию.",
  Ledger: "Главная книга",
  "A November pay run for 14 people with its WPS salary file ready to download, a budget bar showing kit over by AED 90.00, and the ledger journal where debits equal credits":
    "Ноябрьская зарплатная ведомость на 14 человек с готовым к скачиванию WPS-файлом, полоса бюджета с превышением по экипировке на AED 90.00 и журнал проводок, где дебет равен кредиту",
  "A November pay run with its WPS salary file ready, and a budget bar showing kit over by AED 90.00":
    "Ноябрьская зарплатная ведомость с готовым WPS-файлом и полоса бюджета с превышением по экипировке на AED 90.00",
  "Know where the month stands": "Знайте, как идёт месяц",
  "Open Finance and the brief is already written: what came in, what is overdue, what is not due yet and what is left after payroll. Every figure comes from the ledger, so it matches what your accountant sees.":
    "Откройте Finance, и сводка уже написана: что поступило, что просрочено, что ещё не пора платить и что осталось после зарплат. Каждая цифра берётся из книги, поэтому совпадает с тем, что видит ваш бухгалтер.",
  "A brief before you open a report": "Сводка раньше любого отчёта",
  "The Assistant writes the month in plain words, from figures only. No family or child is named.":
    "Ассистент описывает месяц простыми словами, только по цифрам. Ни одна семья и ни один ребёнок не называются.",
  "The finance overview with the Assistant's brief of the month: collected, overdue, not yet due and left after payroll":
    "Обзор финансов со сводкой Ассистента за месяц: собрано, просрочено, ещё не пора и осталось после зарплат",
  "Money for sessions not yet used": "Деньги за пока не проведённые занятия",
  "Liability, deferred, recognised and expiring credits, so a pack paid in November is not counted as November revenue.":
    "Обязательства, отложенные, признанные и истекающие кредиты: пакет, оплаченный в ноябре, не считается выручкой ноября.",
  "Session money split into liability, deferred, recognised and expiring credits":
    "Деньги за занятия, разделённые на обязательства, отложенные, признанные и истекающие кредиты",
  "A ledger you can reconcile": "Книга, которую можно сверить",
  "Every invoice, payment, refund and payout posts to the ledger, and debits equal credits.":
    "Каждый счёт, платёж, возврат и выплата проводится в книге, и дебет равен кредиту.",
  "The ledger with invoices, payments, refunds and payouts posted, and debits equal to credits":
    "Главная книга с проведёнными счетами, платежами, возвратами и выплатами, дебет равен кредиту",
  "Expenses and budgets": "Расходы и бюджеты",
  "See the overspend while there is still time": "Увидьте перерасход, пока ещё есть время",
  "Staff submit bills and claims with a receipt. Over a set amount an owner or admin approves. Budgets by branch and category show an overspend on the 14th, not at month end.":
    "Сотрудники подают счета и заявки с чеком. Свыше установленной суммы одобряет владелец или администратор. Бюджеты по филиалам и категориям показывают перерасход 14-го числа, а не в конце месяца.",
  "Expenses with receipts and an approval rule": "Расходы с чеками и правилом одобрения",
  "A receipt is required over AED 100.00, and anything over AED 5,000.00 goes to an owner or admin.":
    "Чек нужен свыше AED 100.00, а всё свыше AED 5,000.00 идёт на одобрение владельцу или администратору.",
  "The expenses list with receipts attached and one waiting for an owner's approval":
    "Список расходов с приложенными чеками и одним, который ждёт одобрения владельца",
  "Budgets against the ledger": "Бюджеты против книги",
  "Court hire is over by AED 360.00 with 17 days left, found on the 14th.":
    "Аренда корта превышена на AED 360.00 при 17 днях до конца месяца, обнаружено 14-го.",
  "Budgets by category against the ledger, with court hire over budget with 17 days left in the month":
    "Бюджеты по категориям против книги: аренда корта превысила бюджет, до конца месяца 17 дней",
  "Payroll without the spreadsheet": "Зарплата без таблиц",
  "Payroll is a spreadsheet, the WPS file is typed by hand and a late change means starting again.":
    "Зарплата ведётся в таблице, WPS-файл набирается вручную, а позднее изменение значит начинать заново.",
  "A monthly pay run builds salary, allowances and pay for each delivered session from the pay profile and the registers. Approve it, export the WPS file or a bank sheet, and every person gets a payslip.":
    "Ежемесячная ведомость собирает оклад, надбавки и оплату за каждое проведённое занятие из профиля оплаты и журналов. Одобрите её, выгрузите WPS-файл или банковский реестр, и каждый получит расчётный листок.",
  "Pay for each session comes from the register, split by branch":
    "Оплата за занятие берётся из журнала, с разбивкой по филиалам",
  "Payslips for everyone, with their own copy in their account":
    "Расчётные листки для всех, у каждого своя копия в аккаунте",
  "UAE WPS salary file and a bank transfer sheet":
    "Зарплатный файл WPS для ОАЭ и реестр банковских переводов",
  "Bank details masked on screen, in full only inside the export":
    "Банковские реквизиты скрыты на экране и видны полностью только в выгрузке",
  "Included on Business with {{plan:addon.payroll.business.included}} employees and on Enterprise with {{plan:addon.payroll.enterprise.included}}. As an add-on on Starter and Pro:":
    "Входит в Business на {{plan:addon.payroll.business.included}} сотрудников и в Enterprise на {{plan:addon.payroll.enterprise.included}}. Как дополнение на Starter и Pro:",
  "The November pay run with salary, allowances and session pay for each person, approved, with the WPS salary file and the bank sheet to export and IBANs masked":
    "Ноябрьская ведомость с окладом, надбавками и оплатой занятий по каждому человеку, одобренная, с WPS-файлом и банковским реестром для выгрузки и скрытыми IBAN",
  "The November pay run approved, with the WPS salary file to export":
    "Одобренная ноябрьская ведомость с WPS-файлом для выгрузки",
  "Hand over the books": "Передайте учёт",
  "Give your accountant the ledger, not a screenshot": "Дайте бухгалтеру книгу, а не скриншот",
  "Export the ledger journal for any period as one row per entry, with references only and no family or child named. Connect an accounting app when you want entries to flow straight across.":
    "Выгружайте журнал проводок за любой период, по строке на запись, только со ссылками и без имён семей и детей. Подключите бухгалтерское приложение, когда захотите, чтобы проводки шли напрямую.",
  "The ledger journal, as a file": "Журнал проводок в виде файла",
  "One row per entry, debits equal credits, a reference on every row and no child's name.":
    "По строке на запись, дебет равен кредиту, ссылка в каждой строке и ни одного имени ребёнка.",
  "Exporting the ledger journal for October as a CSV, one row per entry with references only":
    "Выгрузка журнала проводок за октябрь в CSV, по строке на запись, только со ссылками",
  [`QuickBooks, Xero and Odoo are on the way. An app that processes data ${DL_EN.outside} needs an owner's yes first.`]: `QuickBooks, Xero и Odoo скоро появятся. Приложение, которое обрабатывает данные ${DL_RU.outside}, сначала требует согласия владельца.`,
  [`Accounting apps QuickBooks, Xero and Odoo, each marked coming, with the note that an app processing data ${DL_EN.outside} needs an owner's yes`]: `Бухгалтерские приложения QuickBooks, Xero и Odoo, у каждого отметка «Скоро», и примечание, что приложение, обрабатывающее данные ${DL_RU.outside}, требует согласия владельца`,
  "Everything between an invoice and the accountant": "Всё между счётом и бухгалтером",
  "See the month": "Посмотрите на месяц",
  "Finance overview with the Assistant brief": "Обзор финансов со сводкой Ассистента",
  "Ledger, reconciliation and journal": "Книга, сверка и журнал проводок",
  "Session money: liability, deferred, recognised and expiring":
    "Деньги за занятия: обязательства, отложенные, признанные и истекающие",
  "Session funding report": "Отчёт о финансировании занятий",
  "Reports in your currency, at each payment's frozen rate":
    "Отчёты в вашей валюте, по курсу, зафиксированному для каждого платежа",
  "Profit worked out after refunds, expenses and payroll":
    "Прибыль после возвратов, расходов и зарплат",
  "Spend with control": "Тратьте под контролем",
  "Expenses and claims with receipts": "Расходы и заявки с чеками",
  "Approval by an owner or admin over AED 5,000.00":
    "Одобрение владельцем или администратором свыше AED 5,000.00",
  "Recurring expenses, vendors and categories": "Регулярные расходы, поставщики и категории",
  "Budgets by branch and category": "Бюджеты по филиалам и категориям",
  "VAT to reclaim on approved expenses": "НДС к возмещению по одобренным расходам",
  "Reimbursements marked paid": "Возмещения с отметкой «выплачено»",
  "Pay your people": "Платите своим людям",
  "Monthly pay runs with approval": "Ежемесячные ведомости с одобрением",
  "Salary, allowances, session pay and match pay": "Оклад, надбавки, оплата занятий и матчей",
  "Payslips with the branch split": "Расчётные листки с разбивкой по филиалам",
  "WPS salary file for the UAE": "Зарплатный файл WPS для ОАЭ",
  "Bank transfer sheet": "Реестр банковских переводов",
  "IBAN and MOL number masked on screen": "IBAN и номер MOL скрыты на экране",
  "Close and hand over": "Закройте и передайте",
  "Ledger journal export": "Выгрузка журнала проводок",
  "Tax export": "Налоговая выгрузка",
  "Exports kept for one day, for the person who made them":
    "Выгрузки хранятся один день и доступны тому, кто их создал",
  "Every export logged with who, what and when": "Каждая выгрузка записана: кто, что и когда",
  "QuickBooks, Xero and Odoo": "QuickBooks, Xero и Odoo",
  "Accountant CSV from the invoice list": "CSV для бухгалтера из списка счетов",
  "How October closes at Elite Sports Academy": "Как закрывается октябрь в Elite Sports Academy",
  "A month closed with a file, not a chase": "Месяц, закрытый файлом, а не напоминаниями",
  "Mariam, the academy admin, closes October with the books open in front of her. The ledger balances, the exports are logged and the accountant gets one file.":
    "Мариам, администратор академии, закрывает октябрь, имея перед собой открытые книги. Книга сходится, выгрузки записаны, а бухгалтер получает один файл.",
  "The ledger journal for 1 to 31 October": "Журнал проводок с 1 по 31 октября",
  "is exported as CSV, with debits equal to credits.": "выгружается в CSV, дебет равен кредиту.",
  "Yusuf, the finance manager,": "Юсуф, финансовый менеджер,",
  "exports the WPS file for the October pay run.": "выгружает WPS-файл для октябрьской ведомости.",
  "The accountant gets the journal": "Бухгалтер получает журнал",
  "with references only, and no family or child named.":
    "только со ссылками, без имён семей и детей.",
  "The export log keeps": "Журнал выгрузок хранит",
  "who made each file and when.": "кто создал каждый файл и когда.",
  "The export log for October with the ledger journal and the WPS file, who made each one and when":
    "Журнал выгрузок за октябрь с журналом проводок и WPS-файлом: кто создал каждый и когда",
  "Run payroll, not spreadsheets": "Ведите зарплату, а не таблицы",
  "Finance comes with Academorix, and payroll with WPS is included from Business. Book a demo and we will close a sample month with you.":
    "Finance идёт вместе с Academorix, а зарплата с WPS входит начиная с тарифа Business. Запишитесь на демо, и мы вместе закроем пробный месяц.",
  "Assessments read against the child's age, goals, gradings and awards, and a player card the family opens on their phone once the coach approves it.":
    "Оценки с учётом возраста ребёнка, целей, аттестаций и наград и карточка игрока, которую семья открывает на телефоне после утверждения тренером.",
  "Show parents progress, not a feeling": "Покажите родителям прогресс, а не ощущение",
  "Parents ask how their child is doing, and the honest answer is often a feeling. Academorix gives coaches assessments read against the child's age, goals, gradings and awards, and turns what they approve into a player card the family can open on their phone.":
    "Родители спрашивают, как дела у ребёнка, и честный ответ часто звучит как ощущение. Academorix даёт тренерам оценки с учётом возраста ребёнка, целей, аттестаций и наград и превращает утверждённое в карточку игрока, которую семья открывает на телефоне.",
  "Hana's karate belt ladder with her orange belt passed, a Gold swimming card with personal bests, Layla's Gold volleyball card approved by Omar Haddad and a certificate of achievement for Maya":
    "Лестница поясов Ханы по карате с пройденным оранжевым поясом, золотая карточка по плаванию с личными рекордами, золотая карточка Лейлы по волейболу, утверждённая Омаром Хаддадом, и сертификат достижений Майи",
  "Layla's Gold volleyball card, approved by the coach":
    "Золотая карточка Лейлы по волейболу, утверждённая тренером",
  "Assess against the age, then show the family": "Оценивайте по возрасту, потом показывайте семье",
  "Test days stop being a sheet of paper. Coaches enter results for a whole team on a phone or at a desk, each result is read against what is expected at that age, and personal bests carry into the next round.":
    "Тестовые дни больше не листок бумаги. Тренеры вносят результаты всей команды с телефона или за столом, каждый результат сравнивается с ожидаемым для этого возраста, а личные рекорды переходят в следующий раунд.",
  "One round for the whole team": "Один раунд для всей команды",
  "Enter results pitch-side for every child, and see each one against what the age expects.":
    "Вносите результаты у кромки поля по каждому ребёнку и смотрите, как каждый соотносится с ожидаемым для возраста.",
  "Group assessment grid for a swim squad, autumn round: free, kick set, turns and breath control results with a bar against what U10 expects":
    "Групповая таблица оценки команды по плаванию, осенний раунд: кроль, работа ног, повороты и контроль дыхания, с полосой относительно ожиданий для U10",
  "Goals, nudges and notes": "Цели, напоминания и заметки",
  "A goal for each child, a nudge when it stalls, and notes you choose to share with the family.":
    "Цель для каждого ребёнка, напоминание, когда она буксует, и заметки, которыми вы решаете поделиться с семьёй.",
  "Lina's goals with progress bars, and a coach note with a switch to share it with the family":
    "Цели Лины с полосами прогресса и заметка тренера с переключателем, чтобы поделиться ею с семьёй",
  "Suggestions you approve": "Предложения, которые вы утверждаете",
  "Test results and wearable data pre-fill a draft. Nothing reaches a family until the coach approves.":
    "Результаты тестов и данные носимых устройств заполняют черновик. Семья не получает ничего, пока тренер не утвердит.",
  "Two suggestions waiting for approval: sprint results and Footbar top speed raise Zayd's pace, a dribble course best raises Adam's dribbling":
    "Два предложения ждут утверждения: результаты спринта и максимальная скорость Footbar повышают скорость Зайда, лучший результат на трассе с ведением повышает ведение у Адама",
  Recognition: "Признание",
  "Gradings, awards and certificates that mean something":
    "Аттестации, награды и сертификаты со смыслом",
  "Recognition is only worth having when it is earned and recorded. Gradings, awards and certificates sit on the same record as the assessments, so a family sees a child's story in one place.":
    "Признание чего-то стоит, только когда оно заслужено и записано. Аттестации, награды и сертификаты лежат в той же записи, что и оценки, поэтому семья видит историю ребёнка в одном месте.",
  "Record the grading, pass or not yet. The belt and stripes change only when it is passed.":
    "Запишите аттестацию: сдал или ещё нет. Пояс и полоски меняются, только если сдано.",
  "A grading for Karate Juniors: three candidates with their current and next belt, kihon and kata results, and a Record and promote button":
    "Аттестация юных каратистов: три кандидата с текущим и следующим поясом, результаты кихон и ката и кнопка «Записать и повысить»",
  "Issue your own award templates in two taps, with the reason attached and a certificate to print.":
    "Выдавайте награды по своим шаблонам в два касания, с указанием причины и сертификатом для печати.",
  "Issuing an award: three templates, a reason, and the certificate preview for Maya with a certificate seal":
    "Выдача награды: три шаблона, причина и предпросмотр сертификата для Майи с печатью",
  "Medals and the trophy shelf": "Медали и полка с кубками",
  "Medals and badges collect on a shelf the family keeps. They follow the first release.":
    "Медали и значки собираются на полке, которую хранит семья. Они появятся после первого релиза.",
  "Medals and badges collect on a shelf the family keeps.":
    "Медали и значки собираются на полке, которую хранит семья.",
  "The trophy shelf: medals for a coach's award, an orange belt, ten appearances and a full term, and a certificate for the Wallet":
    "Полка с кубками: медали за награду тренера, оранжевый пояс, десять выступлений и полный семестр, и сертификат для Wallet",
  "A card that moves when the child does": "Карточка, которая двигается вместе с ребёнком",
  "The old choices are a report that arrives once a term, or a leaderboard that teaches a nine-year-old where she finishes.":
    "Прежние варианты: отчёт раз в семестр или таблица лидеров, которая учит девятилетнюю девочку, какое она занимает место.",
  "One card layout for each sport, tiers instead of rankings, and numbers only from the age your academy chooses.":
    "Один макет карточки для каждого вида спорта, уровни вместо мест и цифры только с возраста, который выбирает ваша академия.",
  "Bronze, Silver, Gold and Elite, set by the child's own ratings":
    "Бронза, серебро, золото и элита по собственным рейтингам ребёнка",
  "Belt cards, lane cards and ladder cards as well as ratings":
    "Карточки поясов, карточки дорожек и карточки ступеней вместе с рейтингами",
  "Share a card as an image, only after the coach approves":
    "Делитесь карточкой как картинкой, только после утверждения тренером",
  "See the card by sport": "Посмотрите карточку по видам спорта",
  "Card Studio with the Gold volleyball card for Layla, and two more cards in front of it: a swimming lane card and a karate belt card":
    "Card Studio с золотой карточкой Лейлы по волейболу и двумя другими перед ней: карточка дорожки по плаванию и карточка пояса по карате",
  "Card Studio with Layla's Gold volleyball card, a swimming lane card and a karate belt card":
    "Card Studio с золотой карточкой Лейлы по волейболу, карточкой дорожки по плаванию и карточкой пояса по карате",
  "Everything below is part of coaching. Items marked Coming follow the first release.":
    "Всё ниже входит в тренерскую работу. Пункты с отметкой «Скоро» появятся после первого релиза.",
  "Develop and assess": "Развивайте и оценивайте",
  "Test grids with norms for each age": "Тестовые таблицы с нормами для каждого возраста",
  "Personal bests kept for every test": "Личные рекорды по каждому тесту",
  "Group assessment, one round for a team": "Групповая оценка, один раунд для команды",
  "Goals and nudges when a goal stalls": "Цели и напоминания, когда цель буксует",
  "Coach notes, shared or kept private": "Заметки тренера, общие или личные",
  "Pathways, scouting and prospects": "Пути развития, скаутинг и перспективные игроки",
  "Match call-up, availability and live scoring":
    "Вызов на матч, доступность и счёт в реальном времени",
  "Competitions, fixtures and standings": "Соревнования, матчи и турнирные таблицы",
  "Video analysis and highlight reels": "Видеоанализ и ролики лучших моментов",
  "Recognise and share": "Отмечайте и делитесь",
  "One card layout for each sport": "Один макет карточки для каждого вида спорта",
  "Card Studio: style, picture and stats": "Card Studio: стиль, фото и статистика",
  "Numbers shown only from the academy's age": "Цифры только с возраста, который выбирает академия",
  "Gradings and promotions with belts and stripes": "Аттестации и повышения с поясами и полосками",
  "Awards and certificates from your templates": "Награды и сертификаты по вашим шаблонам",
  "Suggestions from tests and Footbar, coach approves":
    "Предложения по тестам и Footbar, утверждает тренер",
  "Medals, badges and the family trophy shelf": "Медали, значки и семейная полка с кубками",
  "Public certificate check and Wallet certificate":
    "Публичная проверка сертификата и сертификат в Wallet",
  "Media day portraits": "Портреты ко дню съёмки",
  "Sample case": "Пример из практики",
  "Elite Sports Academy, an invented academy": "Elite Sports Academy, вымышленная академия",
  "Test day for Level 4 gymnastics": "Тестовый день по гимнастике, уровень 4",
  "A coach, a Saturday morning and a squad that rotates through four stations. By Sunday every family has an answer to the question they always ask.":
    "Тренер, субботнее утро и группа, которая обходит четыре станции. К воскресенью у каждой семьи есть ответ на вопрос, который они всегда задают.",
  "Enter the results": "Внесите результаты",
  "Omar types floor, vault, bars and beam results on his phone while the squad rotates through apparatus.":
    "Омар вводит результаты по полу, опорному прыжку, брусьям и бревну на телефоне, пока группа переходит от снаряда к снаряду.",
  "Drafts wait": "Черновики ждут",
  "Each child with new results has a draft card. The family sees nothing yet.":
    "У каждого ребёнка с новыми результатами есть черновик карточки. Семья пока ничего не видит.",
  "Approve, add a sentence": "Утвердить и добавить фразу",
  "He approves the drafts he agrees with, edits one, and writes a line for each family.":
    "Он утверждает черновики, с которыми согласен, правит один и пишет строку для каждой семьи.",
  "The family opens the card": "Семья открывает карточку",
  "Next morning each family has a notification, the updated card and the shared note.":
    "Утром каждая семья получает уведомление, обновлённую карточку и общую заметку.",
  "Maya's card on a family phone, with a notification that Omar approved it and a coach note shared":
    "Карточка Майи на телефоне семьи, с уведомлением, что Омар её утвердил, и общей заметкой тренера",
  "Keep exploring Coaching and the app": "Продолжите знакомство: тренировки и приложение",
  "Give every family an answer": "Дайте каждой семье ответ",
  "Assessments, gradings, awards and player cards are part of Academorix. Book a demo and we will set up your first test round with you.":
    "Оценки, аттестации, награды и карточки игроков входят в Academorix. Запишитесь на демо, и мы вместе настроим ваш первый тестовый раунд.",
  "One app for families, coaches and staff: the week, the register, the pass and the pay sheet in one place, in Arabic, English and Russian.":
    "Одно приложение для семей, тренеров и сотрудников: неделя, журнал, пропуск и платёжная ведомость в одном месте, на арабском, английском и русском.",
  "One app instead of five and a clipboard": "Одно приложение вместо пяти и планшета с зажимом",
  "Families juggle a group chat, a payments page, a calendar and a form for every child, and coaches type attendance on a clipboard. The Academorix app puts the week, the register, the pass and the pay sheet in one place, and opens on your academy.":
    "Семьи мечутся между чатом, страницей платежей, календарём и формой на каждого ребёнка, а тренеры вносят посещаемость на планшете с зажимом. Приложение Academorix собирает неделю, журнал, пропуск и платёжную ведомость в одном месте и открывается на вашей академии.",
  "Get the Academorix app for iPhone": "Скачать приложение Academorix для iPhone",
  "The family week in the app for Zayd and Layla with a fee waiting, tonight's training with a Going button and Saturday's away match, between the coach register and an athlete's card":
    "Неделя семьи в приложении для Зайда и Лейлы: ждёт оплаты взнос, вечерняя тренировка с кнопкой «Иду» и выездной матч в субботу, между журналом тренера и карточкой спортсмена",
  "The family week in the app: Zayd and Layla, a fee waiting and tonight's training with a Going button":
    "Неделя семьи в приложении: Зайд и Лейла, ждущий оплаты взнос и вечерняя тренировка с кнопкой «Иду»",
  "One app, a different home for each person": "Одно приложение, у каждого своя главная",
  "Sign in once and the app shows what that person needs: the family week, the coach's register, an athlete's card and goals. Staff tools arrive as staff mode, wave by wave.":
    "Войдите один раз, и приложение покажет то, что нужно этому человеку: неделю семьи, журнал тренера, карточку спортсмена и цели. Инструменты для сотрудников приходят в режиме сотрудника, волна за волной.",
  "Families: the week": "Семьи: неделя",
  "Every child's sessions, RSVPs and absence reports in one list, and the pay sheet when something is due.":
    "Занятия каждого ребёнка, ответы о посещении и сообщения о пропусках в одном списке, и платёжная ведомость, когда что-то подошло к оплате.",
  "The family week for two children, with a fee waiting and a Going button":
    "Неделя семьи для двух детей, с ждущим оплаты взносом и кнопкой «Иду»",
  "Coaches: the register": "Тренеры: журнал",
  "Mark attendance on the phone, see the medical flag while you are on duty, release a child to a named pickup person.":
    "Отмечайте посещаемость на телефоне, видите медицинскую отметку, пока вы на смене, и передавайте ребёнка названному человеку.",
  "The coach register with Present, Late, Absent and Excused marks and a medical flag":
    "Журнал тренера с отметками «Присутствует», «Опоздал», «Отсутствует» и «Уважительная причина» и медицинской отметкой",
  "Athletes: card and goals": "Спортсмены: карточка и цели",
  "A card, goals and awards, with numbers shown only from the age your academy chooses.":
    "Карточка, цели и награды, с цифрами только с возраста, который выбирает ваша академия.",
  "An athlete's player card in the app": "Карточка игрока спортсмена в приложении",
  "Staff mode, one wave at a time": "Режим сотрудника, волна за волной",
  "Front desk, duty managers and medical staff get the tools for their role inside the same app, behind the same sign-in. Coaches already have the register and the medical flag; the rest of the working day follows after launch.":
    "Ресепшен, дежурные менеджеры и медики получают инструменты для своей роли в том же приложении, с тем же входом. У тренеров уже есть журнал и медицинская отметка; остальной рабочий день появится после запуска.",
  "Front desk, duty managers and medical staff get the tools for their role inside the same app, behind the same sign-in. Coaches have the register and the medical flag, and the rest of the working day sits beside them: checklists, the duty rota and stock checks.":
    "Ресепшен, дежурные менеджеры и медики получают инструменты для своей роли в том же приложении, с тем же входом. У тренеров есть журнал и медицинская отметка, а остальной рабочий день рядом: чек-листы, график дежурств и проверка запасов.",
  "Coach register with a medical flag": "Журнал тренера с медицинской отметкой",
  "Opening and closing checklists with photo evidence":
    "Чек-листы открытия и закрытия с фотоподтверждением",
  "Duty rota with swaps and open shifts": "График дежурств с обменами и свободными сменами",
  "Inventory and stock checks on the phone": "Склад и проверка запасов на телефоне",
  "On the move": "В движении",
  "Made for car parks and touchlines": "Создано для парковок и кромки поля",
  "The app stays out of the way. A pass in the Wallet, pushes that are worth the buzz, and a queue that holds a coach's changes until the signal is back.":
    "Приложение не мешает. Пропуск в Wallet, пуши, ради которых стоит вибрировать, и очередь, которая хранит изменения тренера, пока не вернётся сигнал.",
  "A pass in the Wallet": "Пропуск в Wallet",
  "A membership and check-in pass for Apple Wallet. Hold the phone near the reader at the gate.":
    "Пропуск членства и регистрации для Apple Wallet. Поднесите телефон к считывателю у входа.",
  "The membership and check-in pass with a code to scan at the gate and an Add to Wallet button":
    "Пропуск членства и регистрации с кодом для сканирования у входа и кнопкой «Добавить в Wallet»",
  "Notifications that matter": "Уведомления по делу",
  "Training moved, a card approved, a fee due: one push, one tap, and the right screen opens.":
    "Тренировку перенесли, карточку утвердили, подошёл срок взноса: один пуш, одно касание, и открывается нужный экран.",
  "The notifications list: training moved, a new card, a fee due, an absence recorded and a message":
    "Список уведомлений: перенос тренировки, новая карточка, срок взноса, отмеченный пропуск и сообщение",
  "A queue for the touchline": "Очередь для кромки поля",
  "When the signal drops, changes wait on the phone and go in order, with a conflict shown when two phones disagree.":
    "Когда пропадает сигнал, изменения ждут на телефоне и уходят по порядку, а конфликт виден, если два телефона расходятся.",
  "Waiting changes on a coach's phone while offline, with a conflict to resolve":
    "Ожидающие изменения на телефоне тренера без связи, с конфликтом, который нужно решить",
  Languages: "Языки",
  "Arabic first, not Arabic added": "Сначала арабский, а не добавленный арабский",
  "Software that treats Arabic as a translation, with screens that break when the text turns around.":
    "Программы, где арабский всего лишь перевод, а экраны ломаются, когда текст разворачивается.",
  "Arabic, English and Russian, with the whole layout turning right to left. Each person picks their own language, whatever the academy uses.":
    "Арабский, английский и русский, а весь макет разворачивается справа налево. Каждый выбирает свой язык, какой бы ни использовала академия.",
  "Layouts mirror, including arrows, tabs and swipes":
    "Макеты зеркально отражаются, включая стрелки, вкладки и свайпы",
  "Arabic type designed for screens, never squeezed into a Latin face":
    "Арабский шрифт, созданный для экранов, а не втиснутый в латинский",
  "Dates, times and amounts read correctly in both directions":
    "Даты, время и суммы читаются правильно в обоих направлениях",
  "All the languages": "Все языки",
  "The family week in Arabic, right to left, beside the same screen in English":
    "Неделя семьи на арабском, справа налево, рядом с тем же экраном на английском",
  "The family week in Arabic beside the same screen in English":
    "Неделя семьи на арабском рядом с тем же экраном на английском",
  "One app for every role, in Arabic, English and Russian. Items marked Coming follow the first release. The Android listing on Google Play follows too.":
    "Одно приложение для каждой роли, на арабском, английском и русском. Пункты с отметкой «Скоро» появятся после первого релиза. Android-версия в Google Play тоже появится позже.",
  "One app for every role, in Arabic, English and Russian. The Android app on Google Play is in review.":
    "Одно приложение для каждой роли, на арабском, английском и русском. Приложение для Android в Google Play на проверке.",
  "Every child's week in one list": "Неделя каждого ребёнка в одном списке",
  "RSVP and absence report in two taps": "Ответ о посещении и сообщение о пропуске в два касания",
  "Calendar feeds for the whole family": "Календарные ленты для всей семьи",
  "Family pay sheet and balance": "Платёжная ведомость и баланс семьи",
  "Guest invite and free trial sessions": "Гостевое приглашение и бесплатные пробные занятия",
  "Private sessions: request, pay, cancel": "Индивидуальные занятия: запрос, оплата, отмена",
  "Push notifications, one tap to the screen": "Пуш-уведомления, одно касание до нужного экрана",
  "Community stories and live, in the 1.1 release": "Истории и прямые эфиры в релизе 1.1",
  "Community stories and live": "Истории сообщества и прямые эфиры",
  "For coaches and staff": "Для тренеров и сотрудников",
  "Register on the phone": "Журнал на телефоне",
  "Medical flag while you are on duty": "Медицинская отметка, пока вы на смене",
  "Pickup release with a one-time code": "Выдача ребёнка по одноразовому коду",
  "Test results and trial attendance pitch-side":
    "Результаты тестов и посещаемость пробных занятий у кромки поля",
  "Live scoring on match day": "Счёт в реальном времени в день матча",
  "Footbar connection on the phone": "Подключение Footbar на телефоне",
  "Staff mode, wave by wave": "Режим сотрудника, волна за волной",
  "Offline queue with conflicts": "Офлайн-очередь с конфликтами",
  "A Thursday for the Al Zaabi family": "Четверг в семье Аль-Заби",
  "Two children, two parents and one phone each. Here is a day with the app, from the first push to the last receipt.":
    "Двое детей, двое родителей и по телефону у каждого. Вот день с приложением, от первого пуша до последней квитанции.",
  "Morning: a push": "Утро: пуш",
  "Training is moved to lanes 4 to 6. Ahmed taps the notification and sees the new time.":
    "Тренировку перенесли на дорожки с 4 по 6. Ахмед нажимает на уведомление и видит новое время.",
  "Before school: two taps": "Перед школой: два касания",
  "He confirms Zayd is going to swim and tells the coach Layla will miss Saturday's match.":
    "Он подтверждает, что Зайд идёт на плавание, и сообщает тренеру, что Лейла пропустит матч в субботу.",
  "At the gate: the pass": "У входа: пропуск",
  "Layla holds the phone near the reader. No list, no queue at the desk.":
    "Лейла подносит телефон к считывателю. Ни списка, ни очереди на ресепшене.",
  "Evening: the pay sheet": "Вечер: платёжная ведомость",
  "A fee is waiting. Fatima pays from the same app and the receipt arrives.":
    "Ждёт оплаты взнос. Фатима платит из того же приложения, и приходит квитанция.",
  "The notification list on a family phone, with Layla's pass ready at the gate and a receipt for term 2 beside it":
    "Список уведомлений на телефоне семьи: пропуск Лейлы готов у входа, а рядом квитанция за семестр 2",
  "Get the app on your phone": "Установите приложение на телефон",
  "Families and coaches download the Academorix app and sign in to their academy. It is on the App Store now, and Android on Google Play is in review.":
    "Семьи и тренеры скачивают приложение Academorix и входят в свою академию. Оно уже в App Store, а версия для Android в Google Play на проверке.",
  "Arabic and English, laid out right to left where it should be":
    "Арабский и английский, с макетом справа налево там, где нужно",
  "A membership pass for Apple Wallet, scanned at the gate":
    "Пропуск членства для Apple Wallet, который сканируют у входа",
  "Push notifications that are worth the buzz": "Пуш-уведомления, ради которых стоит вибрировать",
  "Put the whole week in a pocket": "Положите всю неделю в карман",
  "Families find their academy by name and sign in with a link or a code. Coaches and staff sign in the same way and see their own home.":
    "Семьи находят свою академию по названию и входят по ссылке или коду. Тренеры и сотрудники входят так же и видят свою главную.",
  "One academy inbox for threads, announcements and a members-only community, with a guardian copied on every staff thread with a child under 18.":
    "Один общий ящик академии для переписок, объявлений и сообщества только для участников, с опекуном в копии каждой переписки с ребёнком до 18.",
  "Stop texting children from personal phones": "Хватит писать детям с личных телефонов",
  "Coaches text from their own numbers, families sit in five WhatsApp groups, and nobody can show what was said. Academorix gives the academy one inbox for threads, announcements and a members-only community, and a guardian is copied on every thread with a child under 18.":
    "Тренеры пишут со своих номеров, семьи сидят в пяти группах WhatsApp, и никто не может показать, что было сказано. Academorix даёт академии один ящик для переписок, объявлений и сообщества только для участников, а опекун оказывается в копии каждой переписки с ребёнком до 18 лет.",
  "One inbox for threads, announcements and a members-only community. A guardian is copied on every thread with a child under 18.":
    "Один ящик для переписок, объявлений и сообщества только для участников. Опекун в копии каждой переписки с ребёнком до 18 лет.",
  "Threads and announcements are live. The community follows launch.":
    "Переписки и объявления уже работают. Сообщество появится после запуска.",
  "Threads, announcements and the community are live.":
    "Переписки, объявления и сообщество уже работают.",
  "A staff thread with the guardian copied, a team announcement being read by 31 of 38, and the same inbox on a phone":
    "Переписка сотрудника с опекуном в копии, объявление для команды, которое прочитали 31 из 38, и тот же ящик на телефоне",
  "A staff thread on a phone with the guardian copied, and an announcement read by 31 of 38":
    "Переписка сотрудника на телефоне с опекуном в копии и объявление, прочитанное 31 из 38",
  "Threads that protect everyone in them": "Переписки, которые защищают всех в них",
  "Direct, group, team and broadcast threads live in the academy inbox, not on anyone's personal phone. A guardian is copied on every staff thread with a child under 18, and messages are kept for safeguarding.":
    "Личные, групповые, командные и рассылочные переписки живут в ящике академии, а не на чьём-то личном телефоне. Опекун в копии каждой переписки сотрудника с ребёнком до 18 лет, а сообщения хранятся для защиты детей.",
  "A guardian is always copied": "Опекун всегда в копии",
  "The rule adds her to the thread and says so, so the child, the coach and the family all know. Nobody at the academy can remove her.":
    "Правило добавляет его в переписку и сообщает об этом, чтобы знали и ребёнок, и тренер, и семья. Никто в академии не может его убрать.",
  "Holiday training plan thread: a notice says the guardian is copied":
    "Переписка о плане праздничных тренировок: уведомление сообщает, что опекун в копии",
  "Oversight that leaves a trail": "Надзор, который оставляет след",
  "Families can report a message. The safeguarding lead reads any thread, and every read is logged with a name, a time and a reason.":
    "Семьи могут пожаловаться на сообщение. Ответственный за защиту детей читает любую переписку, и каждое чтение записывается с именем, временем и причиной.",
  "Safeguarding oversight on a thread: the read is logged with a name and a time":
    "Надзор за защитой детей в переписке: чтение записано с именем и временем",
  "The same thread on the phone": "Та же переписка на телефоне",
  "Coaches and families answer from the Academorix app, with a push when something new arrives.":
    "Тренеры и семьи отвечают из приложения Academorix, а о новом приходит пуш.",
  "A staff thread with an athlete under 18 on a phone: the guardian is copied and a notice says so":
    "Переписка сотрудника со спортсменом до 18 лет на телефоне: опекун в копии, и уведомление об этом",
  "Announcements and notices that arrive": "Объявления и уведомления, которые доходят",
  "Tell a whole team about a pitch change and see who has read it. Push, email and text follow each person's own settings, with quiet hours and a weekly digest for families, coaches and owners. WhatsApp is coming.":
    "Сообщите всей команде о смене поля и посмотрите, кто прочитал. Пуши, письма и СМС следуют настройкам каждого человека, с тихими часами и недельной сводкой для семей, тренеров и владельцев. WhatsApp скоро появится.",
  "Announcements with read receipts": "Объявления с отметками о прочтении",
  "Choose an audience, write once, and see who has read it and who has not yet.":
    "Выберите аудиторию, напишите один раз и смотрите, кто прочитал, а кто ещё нет.",
  "A new announcement to U10 Boys families with push, email and text chosen":
    "Новое объявление для семей U10 (мальчики) с выбранными пушем, письмом и СМС",
  "Your wording, in each language": "Ваши формулировки на каждом языке",
  "Change how any notice reads for push, texts and the first lines of an email.":
    "Меняйте, как читается любое уведомление в пушах, СМС и первых строках письма.",
  "Notification wording settings with the session moved, session cancelled and payment notices":
    "Настройки формулировок уведомлений: перенос занятия, отмена занятия и уведомления об оплате",
  "Your own channels": "Ваши собственные каналы",
  "Send texts and WhatsApp through your own Unifonic, Twilio or WhatsApp account. Connecting is free.":
    "Отправляйте СМС и WhatsApp через собственный аккаунт Unifonic, Twilio или WhatsApp. Подключение бесплатное.",
  "Channel settings with the app, push, email, text messages through Unifonic and WhatsApp":
    "Настройки каналов: приложение, пуши, почта, СМС через Unifonic и WhatsApp",
  "A members-only community you can see into":
    "Сообщество только для участников, в которое видно изнутри",
  "Parents' groups grow without you": "Группы родителей растут без вас",
  "No rules, no moderator, and photos of children shared that nobody agreed to.":
    "Ни правил, ни модератора, и фото детей, которыми поделились без чьего-либо согласия.",
  "Spaces for every team and branch, inside your own academy. Nothing is public, and nothing from an athlete under 18 appears until a moderator approves it.":
    "Пространства для каждой команды и филиала внутри вашей академии. Ничего не публично, и ничего от спортсмена до 18 лет не появится, пока модератор не одобрит.",
  "Spaces for each team, branch and the whole academy":
    "Пространства для каждой команды, филиала и всей академии",
  "Posts and photos only with the family's yes": "Посты и фото только с согласия семьи",
  "A moderation queue with a reason on every item": "Очередь модерации с причиной у каждого пункта",
  "Stories that last 24 hours, with counts and never names":
    "Истории на 24 часа, с количеством, а не с именами",
  "The community moderation queue with posts held for child safety, bullying reports and an author under 18, beside a family home with the community strip":
    "Очередь модерации сообщества: посты, задержанные ради безопасности детей, жалобы на травлю и автор до 18 лет, рядом с главной семьи с лентой сообщества",
  "The community moderation queue with posts held for review":
    "Очередь модерации сообщества с постами, задержанными на проверку",
  "Stories from the touchline": "Истории с кромки поля",
  "Coaches share a short story with a team space: a result, a gala, a first dive. Members see it in the community, and the academy moderates it.":
    "Тренеры делятся короткой историей в пространстве команды: результат, турнир, первый прыжок в воду. Участники видят её в сообществе, а академия её модерирует.",
  "Saturday: 3 to 1 at home": "Суббота: 3:1 дома",
  "Posted by Omar Haddad in U12 Boys": "Опубликовал Омар Хаддад в U12 (мальчики)",
  "Gala day, first dive": "День турнира, первый прыжок",
  "Seen by 24 of 31 members of the space": "Видели 24 из 31 участника пространства",
  "Members only": "Только для участников",
  "Moderated before it shows": "Модерация до показа",
  "A coach or the front desk can hold, hide or remove a story":
    "Тренер или ресепшен могут задержать, скрыть или удалить историю",
  "Rules the academy cannot switch off": "Правила, которые академия не может отключить",
  "The protections sit in the product, not in a policy document. They apply to every staff thread with a child, and every read of a reported thread leaves a trail.":
    "Защита встроена в продукт, а не в документ с политикой. Она действует для каждой переписки сотрудника с ребёнком, и каждое чтение жалобной переписки оставляет след.",
  "A guardian is copied": "Опекун в копии",
  "Added by the rule on any staff thread with a child under 18, and nobody at the academy can remove her":
    "Добавляется правилом в любую переписку сотрудника с ребёнком до 18 лет, и никто в академии не может его убрать",
  "Staff cannot delete": "Сотрудники не могут удалять",
  "Families hide a message for themselves only": "Семьи скрывают сообщение только для себя",
  "The safeguarding lead can read a reported thread":
    "Ответственный за защиту детей может прочитать переписку с жалобой",
  "Every read is logged with a name, a time and a reason":
    "Каждое чтение записывается с именем, временем и причиной",
  "Kept 7 years for a minor, 2 years for an adult":
    "Хранится 7 лет для несовершеннолетнего, 2 года для взрослого",
  "Previews never show an attachment name": "В превью никогда не показывается название вложения",
  "Keep children safe": "Берегите детей",
  "A guardian copied on every staff thread with a child under 18":
    "Опекун в копии каждой переписки сотрудника с ребёнком до 18 лет",
  "Staff cannot delete messages; families hide for themselves":
    "Сотрудники не могут удалять сообщения; семьи скрывают их только для себя",
  "Report a message in two taps": "Пожаловаться на сообщение в два касания",
  "Safeguarding lead reads any thread, every read logged":
    "Ответственный за защиту детей читает любую переписку, каждое чтение записано",
  "Reach everyone": "Доходите до всех",
  "Direct, group, team and broadcast threads":
    "Личные, групповые, командные и рассылочные переписки",
  "Announcements to an audience with read receipts":
    "Объявления для аудитории с отметками о прочтении",
  "Push, email and text with retries": "Пуши, письма и СМС с повторными попытками",
  "Quiet hours and digest mode per person": "Тихие часы и режим сводки для каждого человека",
  "Weekly digests for families, coaches and owners":
    "Недельные сводки для семей, тренеров и владельцев",
  "Notice wording per academy and language": "Формулировки уведомлений для каждой академии и языка",
  "Bring your own channels": "Подключите свои каналы",
  "Your own Unifonic account, free to connect": "Ваш аккаунт Unifonic, подключение бесплатное",
  "Your own Twilio account, free to connect": "Ваш аккаунт Twilio, подключение бесплатное",
  "Your own WhatsApp account, free to connect": "Ваш аккаунт WhatsApp, подключение бесплатное",
  "An own WhatsApp number on Academorix's account": "Свой номер WhatsApp в аккаунте Academorix",
  "Delivery log with the provider's error": "Журнал доставки с ошибкой от провайдера",
  "Texts to people who said yes only": "СМС только тем, кто согласился",
  "Spaces, posts, polls and events": "Пространства, посты, опросы и события",
  "Moderation queue with the reason shown": "Очередь модерации с указанием причины",
  "Stories gone in 24 hours": "Истории, которые исчезают через 24 часа",
  "Rules per space, set by the academy": "Правила для каждого пространства, задаёт академия",
  "Live streaming control room": "Пульт управления прямыми эфирами",
  "Stories and live on the phone, in version 1.1.0":
    "Истории и прямые эфиры на телефоне, в версии 1.1.0",
  "Stories and live on the phone": "Истории и прямые эфиры на телефоне",
  "A sample case": "Пример из практики",
  "Saturday's away match, told to every family": "Выездной матч в субботу, сообщённый каждой семье",
  "One pitch change, 38 families, no personal phones":
    "Одна смена поля, 38 семей, никаких личных телефонов",
  "Omar Haddad announces that Thursday's U10 Boys session moves to Pitch 3. Each guardian gets it the way they chose, and Omar sees who has read it before he leaves home.":
    "Омар Хаддад объявляет, что четверговое занятие U10 (мальчики) переносится на поле 3. Каждый опекун получает его так, как выбрал сам, а Омар видит, кто прочитал, ещё до того, как выйдет из дома.",
  "Announcement sent": "Объявление отправлено",
  "to U10 Boys families, 38 recipients.": "семьям U10 (мальчики), 38 получателей.",
  "The first guardians read it.": "Первые опекуны его прочитали.",
  "Replies arrive in the same thread.": "Ответы приходят в той же переписке.",
  "Six families have not yet read it.": "Шесть семей ещё не прочитали.",
  "Omar sends one reminder.": "Омар отправляет одно напоминание.",
  "Held for quiet hours:": "Задержано из-за тихих часов:",
  "the reminder goes out when they end.": "напоминание уйдёт, когда они закончатся.",
  "The announcement to U10 Boys families with read receipts, beside a staff thread on a phone where the guardian is copied":
    "Объявление семьям U10 (мальчики) с отметками о прочтении, рядом с перепиской сотрудника на телефоне, где опекун в копии",
  "See messages on your own academy": "Посмотрите сообщения на своей академии",
  "We show you the inbox on a practice academy, set up with your teams, branches and families.":
    "Мы покажем ящик на учебной академии, настроенной с вашими командами, филиалами и семьями.",
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {
  "Fees paid, not chased": "а не выбиты",
  "Send the invoice, skip the chasing": "не напоминая",
  "The books, without the spreadsheet": "без таблиц",
  "Run payroll, not spreadsheets": "а не таблицы",
  "Show parents progress, not a feeling": "прогресс",
  "Give every family an answer": "ответ",
  "One app instead of five and a clipboard": "Одно приложение",
  "Put the whole week in a pocket": "в карман",
  "Stop texting children from personal phones": "с личных телефонов",
};
