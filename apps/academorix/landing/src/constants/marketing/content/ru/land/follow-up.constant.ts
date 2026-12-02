/**
 * Russian for the snapshot strings added after the 2026-11 redesign dictionary parts were written
 * (own domain on Starter and Pro, the XbotGo page, the marketing and reports captions, the trust
 * analytics line, the e-signature step). See `../index.ts` for the voice and the rules. Only strings
 * no other part of the dictionary has: the same English text never gets two translations (ACA-2793).
 */
export const STRINGS: Record<string, string> = {
  "Add your own domain: {{price:addon.own_domain.starter}} a month on Starter and Pro, included on Business and Enterprise. Each step says what happens next, and a stuck domain says which record is wrong and how to fix it.":
    "Добавьте свой домен: {{price:addon.own_domain.starter}} в месяц на Starter и Pro, входит в Business и Enterprise. Каждый шаг говорит, что будет дальше, а застрявший домен показывает, какая запись неверна и как её исправить.",
  "{{price:addon.own_domain.starter}} a month on Starter and Pro, included on Business and Enterprise":
    "{{price:addon.own_domain.starter}} в месяц на Starter и Pro, входит в Business и Enterprise",
  "Add the own domain elitesports.example: {{price:addon.own_domain.starter}} a month on Starter and Pro, included on Business and Enterprise.":
    "Добавьте свой домен elitesports.example: {{price:addon.own_domain.starter}} в месяц на Starter и Pro, входит в Business и Enterprise.",
  "The audience builder: five saved audiences with their rules and how many people each one matches":
    "Конструктор аудиторий: пять сохранённых аудиторий с их правилами и числом людей, которым соответствует каждая",
  "The text part of a campaign: the allowance left this month, the English text with its opt-out line, and the cost in message parts for each language":
    "Текстовая часть кампании: остаток лимита в этом месяце, английский текст со строкой отказа от рассылки и стоимость в частях сообщения для каждого языка",
  "From delivery to results for a sent campaign: delivered, opened, clicked, then the registrations and purchases that followed within 14 days":
    "От доставки до результатов отправленной кампании: доставлено, открыто, кликнуто, затем регистрации и покупки в течение 14 дней",
  "Automations: the trial follow-up journey with its trigger, a two-day wait, the checks before every message and a push and email":
    "Автоматизации: цепочка после пробного с триггером, ожиданием в два дня, проверками перед каждым сообщением, push и письмом",
  "Website and sign-up totals: 4,820 visits, 16 trial bookings, 9 registrations and 7 purchases":
    "Итоги сайта и регистрации: 4,820 посещений, 16 записей на пробное, 9 регистраций и 7 покупок",
  "The Ads audience: 214 guardians and adult athletes who said yes to ads, when it was last sent to Meta and Google, and the 104 left out":
    "Аудитория для рекламы: 214 родителей и взрослых спортсменов, сказавших рекламе «да», когда она в последний раз отправлялась в Meta и Google, и 104 исключённых",
  "The owner's overview: athletes active, attendance over 30 days, collected against billed, overdue and new registrations, each with its change":
    "Обзор владельца: активные спортсмены, посещаемость за 30 дней, собрано от выставленного, просрочки и новые регистрации, с изменением по каждому показателю",
  "The dashboard per role: overview, finance, marketing, enrolment, analytics, coach, front desk and medical, who each opens first for and its main button":
    "Панель для каждой роли: обзор, финансы, маркетинг, запись, аналитика, тренер, ресепшен и медицина, кому она открывается первой и её главная кнопка",
  "A reception wall screen in kiosk mode: sessions on now and next with the coach on duty, today's attendance and a closure notice":
    "Экран на стене ресепшена в режиме киоска: идущие и следующие занятия с дежурным тренером, посещаемость за сегодня и объявление о закрытии",
  "The reports catalogue: starred reports, then the attendance group with each report and what it answers":
    "Каталог отчётов: отчёты со звёздочкой, затем группа посещаемости с каждым отчётом и вопросом, на который он отвечает",
  "The export menu of a report: CSV, Excel or PDF of what you see, recorded with your name, the filters and the row count":
    "Меню экспорта отчёта: CSV, Excel или PDF того, что вы видите, с записью вашего имени, фильтров и числа строк",
  "Scheduled reports: each report, how often it is sent and its last result, one failed with a button to send it now":
    "Отчёты по расписанию: каждый отчёт, как часто он отправляется и его последний результат, один завершился ошибкой, рядом кнопка «Отправить сейчас»",
  "The enrolment dashboard figures: open leads, trials in the next 7 days, offers waiting for an answer, the waiting list and places left":
    "Показатели панели записи: открытые лиды, пробные на ближайшие 7 дней, предложения, ожидающие ответа, лист ожидания и свободные места",
  "The marketing dashboard figures: new leads, trial bookings, registrations from leads and conversion, each with its change":
    "Показатели панели маркетинга: новые лиды, записи на пробное, регистрации из лидов и конверсия, с изменением по каждому показателю",
  "Product analytics receive opaque ids only. Children's names, photos and medical notes never leave the product.":
    "В продуктовую аналитику попадают только обезличенные идентификаторы. Имена детей, фото и медицинские заметки никогда не покидают продукт.",
  "From {{price:addon.wearables.enterprise.unit}} per athlete a month":
    "От {{price:addon.wearables.enterprise.unit}} за спортсмена в месяц",
  "In development: match recordings from your XbotGo camera, on your sessions and matches.":
    "В разработке: записи матчей с вашей камеры XbotGo, на ваших занятиях и матчах.",
  "Keys and a requests meter, to read your own data from your own tools. Included from Business, with {{plan:addon.developer_api.business.included}} requests a month.":
    "Ключи и счётчик запросов, чтобы читать свои данные из своих инструментов. Входит с Business, {{plan:addon.developer_api.business.included}} запросов в месяц.",
  XbotGo: "XbotGo",
  "XbotGo integration: Match recordings from your XbotGo camera":
    "Интеграция XbotGo: записи матчей с вашей камеры XbotGo",
  "In development: match recordings from your XbotGo camera, on your sessions and matches. What it does with your data, what is coming, and the questions academies ask.":
    "В разработке: записи матчей с вашей камеры XbotGo, на ваших занятиях и матчах. Что она делает с вашими данными, что будет дальше и вопросы, которые задают академии.",
  "Match recordings from your XbotGo camera": "Записи матчей с вашей камеры XbotGo",
  "XbotGo for Academorix": "XbotGo для Academorix",
  "When XbotGo ships, it appears in Apps in your console and you connect it there. There is nothing to set up before then.":
    "Когда интеграция с XbotGo выйдет, она появится в «Приложениях» в консоли, и вы подключите её там. До этого настраивать нечего.",
  "{{price:addon.own_domain.starter}} a month on Starter and Pro. Included on Business and Enterprise. Needs any plan.":
    "{{price:addon.own_domain.starter}} в месяц на Starter и Pro. Входит в Business и Enterprise. Подходит для любого тарифа.",
  "{{price:addon.own_domain.starter}} a month on Starter and Pro":
    "{{price:addon.own_domain.starter}} в месяц на Starter и Pro",
  Locked: "Заблокировано",
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {};
