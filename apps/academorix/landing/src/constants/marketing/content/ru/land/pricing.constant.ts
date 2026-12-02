/**
 * Russian for the "pricing" area of the 2026-11 redesign. See `../index.ts` for the voice and the
 * rules. Only strings no other part of the dictionary has: the same English text never gets two
 * translations.
 */
export const STRINGS: Record<string, string> = {
  // Hero and plan picker
  "A bill you can read first": "Счёт, который вы видите заранее",
  "Per-seat pricing turns every new coach and every busy month into a surprise. Academorix plans differ by size only: move the slider, see the bill, then start {{plan:trial.days}} days of every Pro feature. Every plan includes the coach, family and athlete apps, guardian safety and an academy website.":
    "Оплата за место превращает каждого нового тренера и каждый загруженный месяц в сюрприз. Тарифы Academorix отличаются только размером: подвигайте ползунок, посмотрите счёт и начните {{plan:trial.days}} дней со всеми функциями Pro. В каждый тариф входят приложения для тренеров, семей и спортсменов, безопасность детей и сайт академии.",
  "No card needed": "Карта не нужна",
  "No setup fee": "Без платы за подключение",
  "No VAT charged": "НДС не взимается",
  "The trial": "Пробный период",
  "Plan picker": "Выбор тарифа",
  "The plan picker: move the slider to your athletes and see the bill.":
    "Выбор тарифа: установите ползунок на число ваших спортсменов и посмотрите счёт.",
  "Athletes on your busiest day": "Спортсмены в самый загруженный день",
  "{plan} fits": "Подходит {plan}",
  "Bill preview": "Предпросмотр счёта",
  "{billing}, {currency}, no VAT charged": "{billing}, {currency}, НДС не взимается",
  "Athletes, {athletes} of {included}": "Спортсмены: {athletes} из {included}",
  "Total a month": "Итого в месяц",
  "Fits {plan}": "Подходит {plan}",
  "Enterprise, priced with you": "Enterprise, цена обсуждается с вами",
  "Over a limit? You are told, never blocked": "Превысили лимит? Мы предупредим, но не остановим",
  "Alerts at 80% and 100%, extra billed at a price shown in advance":
    "Уведомления на 80% и 100%, лишнее оплачивается по цене, которую вы видите заранее",

  // Plans
  "{{plan:plans.count|Word}} plans, sized to your academy":
    "{{plan:plans.count|Word}} тарифа под размер вашей академии",
  "Academy look and e-signatures.": "Фирменный стиль академии и электронные подписи.",
  "Adds white label, own email sender, payroll for {{plan:addon.payroll.business.included}} and the developer API.":
    "Добавляет white label, собственный адрес отправителя, зарплаты на {{plan:addon.payroll.business.included}} сотрудников и API для разработчиков.",
  "Adds live streaming, premium support, guided onboarding and payroll for {{plan:addon.payroll.enterprise.included}}.":
    "Добавляет прямые трансляции, премиальную поддержку, запуск с наставником и зарплаты на {{plan:addon.payroll.enterprise.included}} сотрудников.",
  "{{plan:trial.days}} days free, on Pro": "{{plan:trial.days}} дней бесплатно, на Pro",
  "Set up with your own teams and times. After the trial the academy is read-only until you choose a plan.":
    "Настроена под ваши команды и расписание. После пробного периода академия доступна только для чтения, пока вы не выберете тариф.",
  "Card fee": "Комиссия за карты",
  "Priority, phone": "Приоритетная, по телефону",
  "Named manager": "Персональный менеджер",
  "Apps included": "Включённые приложения",
  "{price} a month if billed yearly": "{price} в месяц при оплате за год",
  "{price} a month if billed monthly": "{price} в месяц при помесячной оплате",
  "{{plan:enterprise.term_months}} months minimum, yearly price agreed":
    "Минимум {{plan:enterprise.term_months}} месяцев, годовая цена по договорённости",
  "No VAT charged. Also priced in SAR, QAR, KWD, BHD and OMR, each in its own currency.":
    "НДС не взимается. Цены есть также в SAR, QAR, KWD, BHD и OMR, каждая в своей валюте.",

  // Currencies
  "{code}, {name}": "{code}, {name}",
  Gulf: "Страны Залива",
  Elsewhere: "Остальной мир",
  "UAE dirhams": "дирхамы ОАЭ",
  "the UAE": "ОАЭ",
  "Saudi riyals": "саудовские риялы",
  "Qatari riyals": "катарские риялы",
  "Kuwaiti dinars": "кувейтские динары",
  "Bahraini dinars": "бахрейнские динары",
  "Omani rials": "оманские риалы",
  "US dollar, everywhere else": "Доллар США, для остальных стран",
  "US dollars": "доллары США",
  "Shown in {currency} because you are visiting from {country}.":
    "Показано в валюте ({currency}), потому что вы заходите из {country}.",
  "You are billed in the currency of the country your academy signs up in.":
    "Счёт выставляется в валюте страны, где регистрируется ваша академия.",

  // What every plan includes
  "The whole academy, from the first plan": "Вся академия, начиная с первого тарифа",
  "A bigger plan gives you room to grow. It never unlocks safety or the apps families use.":
    "Больший тариф даёт простор для роста. Безопасность и приложения для семей за ним не прячутся.",
  "Sessions, replies and a register that works with no signal and syncs later.":
    "Занятия, ответы семей и журнал, который работает без сети и синхронизируется позже.",
  "Pickup by code, the medical card for the on-duty coach, and the access log families read.":
    "Выдача ребёнка по коду, медкарта для дежурного тренера и журнал доступа, который читают семьи.",
  "Coach, family and athlete apps": "Приложения для тренеров, семей и спортсменов",
  "One app on iPhone and Android, opened on what matters to each person.":
    "Одно приложение для iPhone и Android, открывается на самом важном для каждого.",
  "Online payments and invoices": "Онлайн-платежи и счета",
  "Card, Apple Pay and Google Pay, paid straight to your academy's Stripe account.":
    "Картой, через Apple Pay и Google Pay, деньги идут прямо на счёт Stripe вашей академии.",
  "A card shaped by each sport, and boards for sessions and tactics.":
    "Карточка под каждый вид спорта и доски для занятий и тактики.",
  "Your academy website": "Сайт вашей академии",
  "Built from your teams and times, with Powered by Academorix in the footer.":
    "Собирается из ваших команд и расписания, с надписью Powered by Academorix внизу.",
  "Messages and notices": "Сообщения и объявления",
  "A guardian is copied on every thread between staff and an athlete under 18.":
    "Родитель в копии каждой переписки сотрудников со спортсменом младше 18 лет.",
  "Monthly AI credits for answers with their sources and drafts you confirm.":
    "Ежемесячные ИИ-кредиты: ответы с указанием источников и черновики, которые подтверждаете вы.",
  "Also on every plan: your crest and colours in the apps, e-signatures for consents and pickup permissions, memberships and payment plans, and reports.":
    "Также в каждом тарифе: ваш герб и цвета в приложениях, электронные подписи для согласий и разрешений на выдачу ребёнка, абонементы и планы оплаты, отчёты.",

  // Never blocked
  "Never blocked": "Без блокировок",
  "Grow past a plan without hitting a wall": "Вырастайте из тарифа, не упираясь в стену",
  "Each plan comes with monthly allowances. Go over one and the academy keeps working: you are told at 80% and at 100%, and the extra is billed at a price shown in advance.":
    "В каждом тарифе есть месячные лимиты. Если вы превысили один из них, академия продолжает работать: мы предупреждаем на 80% и на 100%, а лишнее оплачивается по цене, которую вы видите заранее.",
  "Athletes are counted on the busiest day, free up to the cap plus {{plan:plans.tolerance_pct}}%":
    "Спортсменов считаем в самый загруженный день, бесплатно до лимита плюс {{plan:plans.tolerance_pct}}%",
  "Then {{price:plan.starter.overage}}, {{amount:plan.pro.overage}}, {{amount:plan.business.overage}} or {{amount:plan.enterprise.overage}} an athlete a month, by plan":
    "Дальше {{price:plan.starter.overage}}, {{amount:plan.pro.overage}}, {{amount:plan.business.overage}} или {{amount:plan.enterprise.overage}} за спортсмена в месяц, в зависимости от тарифа",
  "The card fee is a share of each family card payment, on top of the card provider's own fee":
    "Комиссия за карты — доля от каждого платежа семьи картой, сверх комиссии самого платёжного провайдера",
  "Set your own spending cap: only optional use such as AI or video pauses":
    "Задайте свой предел расходов: приостанавливается только необязательное, например ИИ или видео",
  "Packs of AI credits, video hours and messages for busy months":
    "Пакеты ИИ-кредитов, часов видео и сообщений для загруженных месяцев",
  "Billing and usage in the console: athletes, AI credits, SMS, storage and WhatsApp against the plan's allowances, with alerts at 80% and 100%.":
    "Оплата и расход в панели управления: спортсмены, ИИ-кредиты, СМС, хранилище и WhatsApp в сравнении с лимитами тарифа, с уведомлениями на 80% и 100%.",
  "Every meter against its allowance, with the price above it shown in advance.":
    "Каждый счётчик рядом со своим лимитом, а цена сверх лимита видна заранее.",

  // Child safety
  "Child safety": "Безопасность детей",
  "Safety is never counted": "Безопасность не считается",
  "On every plan, safety is never metered and never locked, on any channel, even when an allowance runs out or a payment is late.":
    "В каждом тарифе безопасность не ограничивается и не блокируется ни по одному каналу, даже если лимит исчерпан или платёж задержан.",
  Registers: "Журналы посещаемости",
  "Check-in and out": "Приход и уход",
  "Emergency alerts": "Экстренные оповещения",
  "The messages these send, by push, email or SMS, are never counted against an allowance.":
    "Сообщения, которые они отправляют через пуш, почту или СМС, никогда не расходуют лимит.",

  // Enterprise
  "Enterprise starts at {{plan:enterprise.athletes}} athletes and {{plan:enterprise.academies|word}} academies under one organization, with a named manager and terms agreed with you.":
    "Enterprise начинается от {{plan:enterprise.athletes}} спортсменов и {{plan:enterprise.academies|word}} академий в одной организации, с персональным менеджером и условиями, которые мы согласуем с вами.",
  "{{plan:enterprise.academies|Word}} academies and unlimited branches, more by contract":
    "{{plan:enterprise.academies|Word}} академий и неограниченное число филиалов, больше по договору",
  "A named manager and a 4-hour response": "Персональный менеджер и ответ в течение 4 часов",
  "Guided onboarding with your data imported": "Запуск с наставником и перенос ваших данных",
  "A card fee of {{plan:enterprise.fee_pct}}% on family payments":
    "Комиссия за карты {{plan:enterprise.fee_pct}}% на платежи семей",
  "A {{plan:enterprise.term_months}}-month minimum term":
    "Минимальный срок {{plan:enterprise.term_months}} месяцев",
  "No VAT charged. The yearly price is agreed with you.":
    "НДС не взимается. Годовая цена согласуется с вами.",
  "Compare every plan": "Сравнить все тарифы",

  // Add-ons
  "Add only what you need": "Добавляйте только то, что нужно",
  "Extras are add-ons, each priced once in Apps. Higher plans include more of them, so moving up is the better deal once you need several.":
    "Всё необязательное — дополнения, у каждого одна цена в разделе «Приложения». Старшие тарифы включают их больше, поэтому, когда нужно несколько, перейти выгоднее.",
  "Your console and family sign-up page at an address you own.":
    "Панель управления и страница регистрации семей на вашем собственном адресе.",
  "No Powered by Academorix on your site, widgets, sign-in page and emails. Your own fonts.":
    "Без надписи Powered by Academorix на сайте, в виджетах, на странице входа и в письмах. Ваши шрифты.",
  "Your own app in the App Store and Google Play, with your name and icon.":
    "Ваше приложение в App Store и Google Play, с вашим названием и значком.",
  "See every add-on and compare plans": "Все дополнения и сравнение тарифов",
  "{{price:addon.own_domain.starter}} a month": "{{price:addon.own_domain.starter}} в месяц",
  "A priced add-on on every plan.": "Платное дополнение на любом тарифе.",
  "Included on": "Входит в",
  "No plan includes it": "Ни один тариф не включает",
  Needs: "Требует",
  "Any plan": "Любой тариф",
  "{{price:addon.white_label.pro}} a month": "{{price:addon.white_label.pro}} в месяц",
  "From Pro: no Powered by Academorix. Included on Business and Enterprise.":
    "Начиная с Pro: без Powered by Academorix. Входит в Business и Enterprise.",
  "Business, Enterprise": "Business, Enterprise",
  "Pro or higher": "Pro или выше",
  // An add-on off sale (the Ads connector, CTO 28 Nov): no price and nothing to buy.
  "Not on sale yet": "Пока не продаётся",
  "{{price:addon.branded_app.business}} a month": "{{price:addon.branded_app.business}} в месяц",
  "From Business, billed yearly, plus {{price:addon.branded_app.business.setup}} to set up.":
    "Начиная с Business, оплата за год, плюс {{price:addon.branded_app.business.setup}} за настройку.",
  "{{price:addon.branded_app.business}} a month on Business, {{amount:addon.branded_app.enterprise}} on Enterprise, billed yearly":
    "{{price:addon.branded_app.business}} в месяц на Business, {{amount:addon.branded_app.enterprise}} на Enterprise, оплата за год",
  "Set-up": "Настройка",
  "{{price:addon.branded_app.business.setup}} once":
    "{{price:addon.branded_app.business.setup}} единоразово",
  "Business or higher": "Business или выше",

  // Currencies band
  "Your currency": "Ваша валюта",
  "Every plan in every Gulf currency": "Каждый тариф в каждой валюте Залива",
  "The same plans in the UAE, Saudi Arabia, Qatar, Kuwait, Bahrain and Oman, each priced in its own currency, never converted on the day. Everywhere else pays in US dollars.":
    "Те же тарифы в ОАЭ, Саудовской Аравии, Катаре, Кувейте, Бахрейне и Омане, с ценой в своей валюте, без пересчёта в день платежа. В остальных странах платят в долларах США.",
  "{price} yearly": "{price} в год",
  "from {price}": "от {price}",
  // The word before a price ("from AED 3,299.00 a month"): isolated from the price in the component.
  from: "от",
  "Shown above": "Показана выше",
  "yearly price agreed": "годовая цена по договорённости",
  "Monthly prices; yearly billing charges {{plan:plans.annual_months|word}} months for twelve":
    "Цены за месяц; при оплате за год вы платите за {{plan:plans.annual_months|word}} месяцев из двенадцати",
  "No VAT charged on Academorix plans": "НДС на тарифы Academorix не взимается",
  "Dinar and rial prices show three decimals, as they are charged":
    "Цены в динарах и риалах показаны с тремя знаками после запятой, как и списываются",

  // Founding offer
  "{months} months free on {plan} for founding academies":
    "{months} месяцев {plan} бесплатно для академий-основателей",
  "The first {places} academies to sign up are founding academies, with {months} months of {plan} free and no card. Then the list price of {{price:founding.founding_2026.list}} a month: we ask for a card {noticeDays} days before the first charge. No VAT charged.":
    "Первые {places} академий, которые зарегистрируются, становятся академиями-основателями: {months} месяцев {plan} бесплатно и без карты. Затем по прайсу {{price:founding.founding_2026.list}} в месяц: карту мы попросим за {noticeDays} дней до первого списания. НДС не взимается.",
  "Free for {months} months from the day you create your academy":
    "Бесплатно {months} месяцев со дня создания академии",
  "No card to start, and none until the first charge": "Без карты на старте и до первого списания",
  "Automatic while places remain, with no closing date":
    "Автоматически, пока есть места, без даты закрытия",
  "Apply to be a founding academy": "Подать заявку на участие в числе первых академий",
  "Read the plain terms": "Прочитать условия простыми словами",
  "{months}": "{months}",
  "months free": "месяцев бесплатно",
  "Then {{price:founding.founding_2026.list}} a month, with {noticeDays} days' notice. No VAT charged.":
    "Затем {{price:founding.founding_2026.list}} в месяц, с уведомлением за {noticeDays} дней. НДС не взимается.",
  Joining: "Вступление",
  "Sign up, no card": "Регистрация, без карты",

  // Questions
  "Before you choose": "Прежде чем выбрать",
  "No VAT is charged on Academorix plans. What families pay you shows VAT where it applies, in the app and on every invoice.":
    "НДС на тарифы Academorix не взимается. В том, что семьи платят вам, НДС указывается там, где он применяется, в приложении и в каждом счёте.",
  "What happens after the free trial?": "Что будет после бесплатного периода?",
  "The trial runs for {{plan:trial.days}} days on Pro, with no card. We remind you on day {{plan:trial.reminder_1}} and day {{plan:trial.reminder_2}}. If you don't choose a plan, the academy turns read-only: nothing is deleted, and safety features keep working.":
    "Пробный период длится {{plan:trial.days}} дней на Pro, без карты. Мы напомним на {{plan:trial.reminder_1}}-й и {{plan:trial.reminder_2}}-й день. Если вы не выберете тариф, академия станет доступной только для чтения: ничего не удаляется, а функции безопасности продолжают работать.",
  "What if we pass our plan's athletes?": "Что, если спортсменов станет больше, чем в тарифе?",
  "The academy keeps working. Athletes are counted on the busiest day of the month, and up to {{plan:plans.tolerance_pct}}% above your plan's athletes is free. Past that, each athlete costs {{price:plan.starter.overage}}, {{amount:plan.pro.overage}}, {{amount:plan.business.overage}} or {{amount:plan.enterprise.overage}} a month, by plan. The free trial stops at {{plan:pro.athletes}} athletes, so you choose a plan to add more.":
    "Академия продолжает работать. Спортсменов считают в самый загруженный день месяца, а до {{plan:plans.tolerance_pct}}% сверх числа в вашем тарифе бесплатно. Дальше каждый спортсмен стоит {{price:plan.starter.overage}}, {{amount:plan.pro.overage}}, {{amount:plan.business.overage}} или {{amount:plan.enterprise.overage}} в месяц, в зависимости от тарифа. Пробный период ограничен {{plan:pro.athletes}} спортсменами, поэтому для большего числа нужно выбрать тариф.",
  "Is VAT included?": "НДС включён?",
  "No VAT charged: Figentra Technologies FZ-LLC is not registered for VAT, so no Academorix price, plan or add-on carries VAT. What families pay your academy follows your academy's own VAT status, shown in the app and on every invoice.":
    "НДС не взимается: Figentra Technologies FZ-LLC не зарегистрирована как плательщик НДС, поэтому ни в одной цене, тарифе или дополнении Academorix НДС нет. То, что семьи платят вашей академии, зависит от налогового статуса вашей академии и показано в приложении и в каждом счёте.",
  "Can we change plan later?": "Можно ли сменить тариф позже?",
  "What is the card fee on family payments?": "Какая комиссия за карты при платежах семей?",
  "Which currencies can we pay in?": "В каких валютах можно платить?",
  "Academies are billed in their local currency in the UAE (AED), Saudi Arabia (SAR), Qatar (QAR), Kuwait (KWD), Bahrain (BHD) and Oman (OMR), and elsewhere in US dollars (USD). Each currency has its own prices, set in advance and never converted on the day.":
    "Академии платят в местной валюте: в ОАЭ (AED), Саудовской Аравии (SAR), Катаре (QAR), Кувейте (KWD), Бахрейне (BHD) и Омане (OMR), в остальных странах в долларах США (USD). У каждой валюты свои цены, заданные заранее и не пересчитываемые в день платежа.",
  "Tell us your sports, branches and size. We set up a practice academy with them and show you what you would pay.":
    "Расскажите о своих видах спорта, филиалах и размере. Мы настроим учебную академию под них и покажем, сколько вы будете платить.",
  "Own domain {{price:addon.own_domain.starter}} a month, on every plan. No VAT on Academorix prices.":
    "Собственный домен {{price:addon.own_domain.starter}} в месяц, на любом тарифе. НДС на цены Academorix не начисляется.",

  // Add-ons and plans compared
  "Add-ons and plans compared": "Дополнения и тарифы в сравнении",
  "Every Academorix add-on with one price, the same on this page, in the console and on your invoice. Estimate your month and compare every plan. No VAT charged.":
    "Каждое дополнение Academorix с одной ценой: на этой странице, в панели управления и в вашем счёте она одинаковая. Оцените свой месяц и сравните все тарифы. НДС не взимается.",
  Breadcrumb: "Навигационная цепочка",
  "Every extra, one honest price": "Каждое дополнение: одна честная цена",
  "Hidden extras are how a cheap plan gets expensive. Plans differ by size. Everything else is an add-on with a single price, the same on this page, in the console and on your invoice, and higher plans include more of them.":
    "Скрытые доплаты делают дешёвый тариф дорогим. Тарифы отличаются только размером. Всё остальное — дополнения с одной ценой, одинаковой на этой странице, в панели управления и в счёте, а старшие тарифы включают их больше.",
  "Bought in Apps, in the console": "Подключаются в разделе «Приложения» панели управления",
  "{{currency}}, no VAT charged": "{{currency}}, НДС не взимается",
  "How add-ons are bought": "Как подключаются дополнения",
  "The Apps shelf in the console: add-on tiles with switches, own domain, payroll and video analysis on, and a price line of the add-ons on Pro a month.":
    "Раздел «Приложения» в панели управления: плитки дополнений с переключателями, включены собственный домен, зарплаты и видеоанализ, строка с ценой дополнений на Pro в месяц.",
  "Payroll and WPS switched on": "Зарплаты и WPS включены",
  "{{price:addon.payroll.pro}} a month, on your next invoice":
    "{{price:addon.payroll.pro}} в месяц, в вашем следующем счёте",
  "Emails come from an address at your domain instead of via Academorix.":
    "Письма приходят с адреса на вашем домене, а не через Academorix.",
  "Messages to families from your academy's own number.":
    "Сообщения семьям с номера вашей академии.",
  "SMS sender name": "Имя отправителя СМС",
  "Texts show your academy's name instead of a number, through your own provider account.":
    "Вместо номера в СМС видно название вашей академии, через ваш аккаунт у провайдера.",
  "Coming: match and training footage turned into numbers your coaches approve.":
    "Скоро: записи матчей и тренировок превращаются в цифры, которые подтверждают ваши тренеры.",
  "Payslips and the WPS salary file each month, with bank details masked.":
    "Расчётные листки и файл зарплат WPS каждый месяц, банковские реквизиты скрыты.",
  "Consents, pickup permissions and forms signed in the family app.":
    "Согласия, разрешения на выдачу ребёнка и формы подписываются в приложении для семей.",
  "Keys and webhooks to connect your own systems.":
    "Ключи и webhooks для подключения ваших систем.",
  "Matches streamed to families in the app, with replays.":
    "Трансляции матчей для семей в приложении, с повторами.",
  "Trial bookings reported to your ad accounts, for adults who said yes.":
    "Записи на пробное занятие передаются в ваши рекламные кабинеты, только для взрослых, которые согласились.",
  "Order a check for a coach or staff member from their profile and keep the outcome with their credentials.":
    "Закажите проверку тренера или сотрудника из его профиля и храните результат рядом с его документами.",
  "Coming: stylised player portraits and props for cards and posts, made only from a photo a guardian has agreed to share.":
    "Скоро: стилизованные портреты игроков и реквизит для карточек и публикаций, только по фото, которым родитель согласился поделиться.",
  "Coming: a kit and equipment shop for your families, with products, sizes and orders paid in the app.":
    "Скоро: магазин формы и экипировки для ваших семей — товары, размеры и заказы с оплатой в приложении.",
  Workforce: "Персонал",
  "Coming: staff tasks and checklists and the duty rota, in one place for your team.":
    "Скоро: задачи и чек-листы сотрудников и график дежурств в одном месте для вашей команды.",
  "Add-ons are bought in Apps, in the console. Prices in {{currency}}, no VAT charged.":
    "Дополнения подключаются в разделе «Приложения» панели управления. Цены в {{currency}}, НДС не взимается.",
  "{{price:addon.email_sender.starter}} a month": "{{price:addon.email_sender.starter}} в месяц",
  "{{price:addon.whatsapp_number.starter}} on Starter, {{amount:addon.whatsapp_number.pro}} on Pro":
    "{{price:addon.whatsapp_number.starter}} на Starter, {{amount:addon.whatsapp_number.pro}} на Pro",
  "{{price:addon.whatsapp_number.starter.setup}} once":
    "{{price:addon.whatsapp_number.starter.setup}} единоразово",
  "Free to connect": "Подключение бесплатно",
  "Billed by": "Счёт выставляет",
  "Your Unifonic or Twilio account": "Ваш аккаунт Unifonic или Twilio",
  Allowance: "Лимит",
  "{{plan:starter.video_hours}}, {{plan:pro.video_hours}}, {{plan:business.video_hours}} or {{plan:enterprise.video_hours}} footage hours a month, by plan":
    "{{plan:starter.video_hours}}, {{plan:pro.video_hours}}, {{plan:business.video_hours}} или {{plan:enterprise.video_hours}} часа записей в месяц, в зависимости от тарифа",
  Then: "Затем",
  "{{price:meter.video.footage_minutes}} an hour, or {{plan:pack.video_10h.hours}} hours for {{price:pack.video_10h}}":
    "{{price:meter.video.footage_minutes}} за час или {{plan:pack.video_10h.hours}} часов за {{price:pack.video_10h}}",
  "{{price:addon.payroll.starter}} on Starter, {{amount:addon.payroll.pro}} on Pro, with {{plan:addon.payroll.starter.included}} employees":
    "{{price:addon.payroll.starter}} на Starter, {{amount:addon.payroll.pro}} на Pro, с {{plan:addon.payroll.starter.included}} сотрудниками",
  "{{price:addon.payroll.starter.unit}} an employee a month":
    "{{price:addon.payroll.starter.unit}} за сотрудника в месяц",
  "Business for {{plan:addon.payroll.business.included}}, Enterprise for {{plan:addon.payroll.enterprise.included}}":
    "Business на {{plan:addon.payroll.business.included}}, Enterprise на {{plan:addon.payroll.enterprise.included}}",
  "Fair use": "Добросовестное использование",
  "{{plan:addon.developer_api.business.included}} requests on Business, {{plan:addon.developer_api.enterprise.included}} on Enterprise":
    "{{plan:addon.developer_api.business.included}} запросов на Business, {{plan:addon.developer_api.enterprise.included}} на Enterprise",
  "{{price:meter.api.requests}} per {{plan:meter.api.requests.per}}":
    "{{price:meter.api.requests}} за {{plan:meter.api.requests.per}}",
  "{{price:addon.live_streaming.pro}} on Pro, {{amount:addon.live_streaming.business}} on Business":
    "{{price:addon.live_streaming.pro}} на Pro, {{amount:addon.live_streaming.business}} на Business",
  "{{price:addon.ads_connector.pro}} on Pro, {{amount:addon.ads_connector.business}} on Business":
    "{{price:addon.ads_connector.pro}} на Pro, {{amount:addon.ads_connector.business}} на Business",
  "{{price:addon.background_checks.starter.unit}} a check":
    "{{price:addon.background_checks.starter.unit}} за проверку",
  Billed: "Оплата",
  "Per check, no monthly fee": "За каждую проверку, без ежемесячной платы",
  "A guardian's yes for every child": "Согласие родителя на каждого ребёнка",

  // Best price
  "Best price": "Лучшая цена",
  "Stacking never beats moving up":
    "Набор дополнений никогда не обойдётся дороже, чем переход на тариф выше",
  "On Starter and Pro, your bill never passes what the next plan would cost for the same month. The difference comes off as a best-price adjustment.":
    "На Starter и Pro ваш счёт никогда не превышает стоимость следующего тарифа за тот же месяц. Разница вычитается как корректировка до лучшей цены.",
  "An example month on Pro": "Пример месяца на Pro",
  "Pro plan": "Тариф Pro",

  "White label, own email sender, extra branch and 2 staff logins":
    "White label, свой адрес отправителя, дополнительный филиал и 2 входа для сотрудников",

  "Payroll and WPS for 19 employees": "Зарплаты и WPS для 19 сотрудников",

  "Use above the allowances": "Расход сверх лимитов",

  Subtotal: "Промежуточный итог",

  "Best-price adjustment: Business would bill {{price:example.next}}":
    "Корректировка до лучшей цены: на Business счёт был бы {{price:example.next}}",

  "You pay": "К оплате",

  "At 85% of the step up, the console shows what Business would include for the difference.":
    "Когда вы набираете 85% стоимости перехода, панель управления показывает, что за разницу включает Business.",

  // Estimator
  "Move the sliders to your size and pick your add-ons. We choose the lowest-cost plan that fits, counting extra athletes where that costs less than moving up a plan.":
    "Установите ползунки по своему размеру и выберите дополнения. Мы подберём самый недорогой подходящий тариф, считая лишних спортсменов там, где это дешевле перехода на тариф выше.",
  "Estimate only, before card processing fees. Your quote is confirmed on the demo call.":
    "Только оценка, до комиссий за обработку карт. Точная цена подтверждается на демонстрации.",
  "More than {{plan:business.branches}} branches is an Enterprise plan. We price it with you, based on your branches, programmes and rollout.":
    "Больше {{plan:business.branches}} филиалов — это тариф Enterprise. Цену мы рассчитываем вместе с вами по филиалам, программам и срокам запуска.",
  Fewer: "Меньше",
  "Best fit": "Лучший выбор",
  "a month, no VAT charged": "в месяц, НДС не взимается",
  "{plan} plan, {athletes} of {included} athletes":
    "Тариф {plan}, спортсменов: {athletes} из {included}",
  "About {price} an athlete.": "Около {price} за спортсмена.",
  "Card fee on family payments {fee}.": "Комиссия за карты при платежах семей: {fee}.",
  "{plan} would cost {price} for the same academy.": "Для той же академии {plan} стоил бы {price}.",
  "Add-on prices are set in UAE dirhams, Saudi riyals and US dollars. Choose one of them to add add-ons.":
    "Цены дополнений заданы в дирхамах ОАЭ, саудовских риялах и долларах США. Выберите одну из этих валют, чтобы добавить дополнения.",
  own_domain: "own_domain",

  // Comparison table
  VAT: "НДС",
  "None charged": "Не взимается",
  "A month, no VAT charged": "В месяц, НДС не взимается",
  Compare: "Сравнить",
  "Price, no VAT charged": "Цена, НДС не взимается",
  "A month": "В месяц",
  "A month, billed yearly": "В месяц, оплата за год",
  "Minimum term": "Минимальный срок",
  "Agreed with you": "По договорённости",
  "{count} months": "{count} мес.",
  "No VAT charged. Open a group to see its rows.":
    "НДС не взимается. Откройте группу, чтобы увидеть её строки.",
  "Branded store app, billed yearly": "Приложение в магазине под вашим брендом, оплата за год",
  "Never counted": "Не считается никогда",
  "Included for {{plan:addon.payroll.business.included}}":
    "Входит для {{plan:addon.payroll.business.included}}",
  "Included for {{plan:addon.payroll.enterprise.included}}":
    "Входит для {{plan:addon.payroll.enterprise.included}}",
  "Needs Pro": "Требует Pro",
  "Needs Business": "Требует Business",
  "Monthly and yearly": "Помесячно и за год",
  "Athletes, academies, branches, staff": "Спортсмены, академии, филиалы, сотрудники",
  "Allowances each month": "Лимиты на месяц",
  "AI credits, storage, video, messages": "ИИ-кредиты, хранилище, видео, сообщения",
  "Schedule, safety, apps, payments, website":
    "Расписание, безопасность, приложения, платежи, сайт",
  "Add-ons: included, or their price a month": "Дополнения: включены или их цена в месяц",
  "Included, or their price a month": "Включено или цена в месяц",
  "Fees and support": "Комиссии и поддержка",
  "Card fee and how we help": "Комиссия за карты и как мы помогаем",
  "Athletes, on the busiest day": "Спортсмены в самый загруженный день",
  "Each athlete above the cap plus {{plan:plans.tolerance_pct}}%":
    "Каждый спортсмен сверх лимита плюс {{plan:plans.tolerance_pct}}%",

  "AI credits": "ИИ-кредиты",
  "{{plan:starter.storage_gb}} GB": "{{plan:starter.storage_gb}} ГБ",
  "{{plan:pro.storage_gb}} GB": "{{plan:pro.storage_gb}} ГБ",
  "{{plan:business.storage_gb}} GB": "{{plan:business.storage_gb}} ГБ",
  "{{plan:enterprise.storage_gb}} GB": "{{plan:enterprise.storage_gb}} ГБ",
  "Video analysis, footage hours": "Видеоанализ, часы записей",
  "SMS segments": "СМС-сегменты",
  "WhatsApp messages": "Сообщения WhatsApp",
  "Bulk and marketing email": "Массовые и маркетинговые рассылки",
  "Child safety and its messages": "Безопасность детей и её сообщения",
  "Schedule, attendance and the offline register": "Расписание, посещаемость и журнал без сети",
  "Guardian safety, pickup and the family access log":
    "Безопасность для родителей, выдача ребёнка и журнал доступа для семей",
  "Online payments, invoices and memberships": "Онлайн-платежи, счета и абонементы",
  "Academy website, look and e-signatures": "Сайт академии, фирменный стиль и электронные подписи",

  "{{price:addon.payroll.starter}} for {{plan:addon.payroll.starter.included}}":
    "{{price:addon.payroll.starter}} за {{plan:addon.payroll.starter.included}} сотрудников",
  "{{price:addon.payroll.pro}} for {{plan:addon.payroll.pro.included}}":
    "{{price:addon.payroll.pro}} за {{plan:addon.payroll.pro.included}} сотрудников",

  "Background check, each": "Проверка биографии, за каждую",

  "Price shown at checkout, on every plan": "Цена показывается при оформлении, на любом тарифе",

  "Premium support, 4-hour response": "Премиальная поддержка, ответ за 4 часа",

  "Guided onboarding, once": "Запуск с наставником, единоразово",

  "Card fee on family payments": "Комиссия за карты при платежах семей",
  "Email, 2 working days": "Почта, 2 рабочих дня",
  "Chat, 1 working day": "Чат, 1 рабочий день",
  "Priority, same day": "Приоритетная, в тот же день",
  "No VAT is charged on Academorix prices. Usage above an allowance is billed monthly at the price shown in the console. The card fee is on top of the card provider's own fee.":
    "НДС на цены Academorix не взимается. Расход сверх лимита оплачивается ежемесячно по цене, указанной в панели управления. Комиссия за карты берётся сверх комиссии самого платёжного провайдера.",
  "Not sure which plan fits?": "Не уверены, какой тариф подойдёт?",
  "Tell us your sports, branches and size. We set up a practice academy and show you the plan and add-ons you would pay for.":
    "Расскажите о своих видах спорта, филиалах и размере. Мы настроим учебную академию и покажем тариф и дополнения, за которые вы будете платить.",
  "The address console.elitesports.ae in a browser address bar with a lock, marked Verified":
    "Адрес console.elitesports.ae в адресной строке браузера с замком и отметкой «Подтверждено»",
  "Sign-in and family sign-up open at your address":
    "Вход и регистрация семей открываются по вашему адресу",
  "A sign-in card with the academy crest and name and no Powered by line":
    "Карточка входа с эмблемой и названием академии и без строки Powered by",
  "A phone home-screen row of three app icons; the middle one is the academy crest with Elite Sports Academy under it":
    "Ряд из трёх значков приложений на главном экране телефона; средний — эмблема академии, под ней Elite Sports Academy",
  "An email header from Elite Sports Academy, hello@elitesports.ae, subject Term 2 timetable":
    "Заголовок письма от Elite Sports Academy, hello@elitesports.ae, тема: расписание второго триместра",
  "A WhatsApp message from Elite Sports Academy with a business tick: Session moved to 17:30":
    "Сообщение в WhatsApp от Elite Sports Academy с отметкой делового аккаунта: занятие перенесено на 17:30",
  "Session moved to 17:30": "Занятие перенесено на 17:30",
  "A text message preview whose sender reads ELITESPORT":
    "Превью SMS, где отправитель указан как ELITESPORT",
  "Text message": "SMS",
  "A clip frame with a pitch, three tracked dots and a Sprints 14 chip":
    "Кадр клипа с полем, тремя отслеживаемыми точками и меткой «Спринты 14»",
  "Sprints 14": "Спринты 14",
  "Two payslip rows with masked bank details such as AE07 •••• 3456 and a WPS file ready status":
    "Две строки расчётных листков со скрытыми банковскими данными, например AE07 •••• 3456, и статусом «файл WPS готов»",
  "AED 4,200.00": "AED 4,200.00",
  "AE07 •••• 8841": "AE07 •••• 8841",
  "AED 3,650.00": "AED 3,650.00",
  "2 payslips": "2 расчётных листка",
  "A signature line with a drawn signature and the words Signed 14 Nov, 16:32":
    "Строка подписи с нарисованной подписью и словами «Подписано 14 нояб., 16:32»",
  "Pickup permission, guardian": "Разрешение на забор, опекун",
  "Signed 14 Nov, 16:32": "Подписано 14 нояб., 16:32",
  "A three-line code block: a GET request, an authorization line and a 200 status":
    "Блок кода из трёх строк: запрос GET, строка авторизации и статус 200",
  "/v1/sessions?date=today": "/v1/sessions?date=today",
  "Authorization: Bearer ••••••••": "Authorization: Bearer ••••••••",
  "200 OK  4 sessions": "200 OK  4 sessions",
  "A video tile with a Live status and a viewer count chip, 42 watching":
    "Плитка видео со статусом «В эфире» и меткой числа зрителей: смотрят 42",
  "42 watching": "Смотрят 42",
  "A Trial booked row flowing to two connector chips, Meta and Google, sent with consent":
    "Строка «Пробное записано» передаётся двум коннекторам, Meta и Google, с согласия",
  "Sent with consent": "Отправлено с согласия",
  "A staff row with the status Clear, valid to Nov 2027 and the last four of a reference":
    "Строка сотрудника со статусом «Допущен», действует до нояб. 2027, и последние четыре знака номера",
  "Ref •••• 4821": "Номер •••• 4821",
  "Clear, valid to Nov 2027": "Допущен, действует до нояб. 2027",
  "A small reel frame with a caption bar and an Export button":
    "Небольшой кадр ролика с полосой подписи и кнопкой «Экспорт»",
  "Week 6 reel": "Ролик 6-й недели",
  "Portrait, 0:12": "Вертикальный, 0:12",
  "A product tile for a training top in sizes 6 to 13 and a basket with a count of 2":
    "Плитка товара — тренировочная футболка размеров от 6 до 13 — и корзина с 2 позициями",
  "Basket, 2 items": "Корзина, 2 товара",
  "A staff checklist with two tasks done and one waiting, and the person on duty":
    "Чек-лист сотрудников: две задачи выполнены, одна ждёт, и указан дежурный",
  "Open the hall": "Открыть зал",
  "Set out the cones": "Расставить конусы",
  "Lock up": "Закрыть помещение",
  "On duty: Mariam Saleh": "Дежурный: Mariam Saleh",
  "How {name} works": "Как работает {name}",
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {
  "A bill you can read first": "видите заранее",
  "Every extra, one honest price": "одна честная цена",
};
