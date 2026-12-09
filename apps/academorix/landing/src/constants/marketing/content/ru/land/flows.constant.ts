/**
 * Russian for the "flows" area of the 2026-11 redesign. See `../index.ts` for the voice and the
 * rules. Only strings no other part of the dictionary has: the same English text never gets two
 * translations.
 */
export const STRINGS: Record<string, string> = {
  // System status page (/status)
  "Whether the console, the app, academy websites, payments, notifications and AI are working.":
    "Работают ли панель управления, приложение, сайты академий, платежи, уведомления и ИИ.",
  "A preview of our status page with sample figures. Live status opens at status.academorix.com.":
    "Макет страницы статуса с примерными цифрами. Актуальный статус откроется на status.academorix.com.",
  "Live status": "Актуальный статус",
  "All systems working": "Все системы работают",
  "Checked 1 minute ago, 16:40 GST, Saturday 14 Nov 2026":
    "Проверено минуту назад, 16:40 по времени Персидского залива (GST), суббота, 14 ноября 2026",
  Working: "Работает",
  "Last 90 days": "Последние 90 дней",
  "No problems": "Без сбоев",
  "Short slowdown": "Короткое замедление",
  Outage: "Сбой",
  "90 days ago": "90 дней назад",
  "console.academorix.com and the desktop app":
    "console.academorix.com и приложение для компьютера",
  "99.98% uptime": "доступность 99.98%",
  "Console: 99.98% uptime over the last 90 days, 1 day with a short slowdown":
    "Панель управления: доступность 99.98% за последние 90 дней, 1 день с коротким замедлением",
  "Coach, family and athlete app": "Приложение для тренеров, семей и спортсменов",
  "iPhone and Android": "iPhone и Android",
  "99.97% uptime": "доступность 99.97%",
  "Coach, family and athlete app: 99.97% uptime over the last 90 days, 2 days with a short slowdown":
    "Приложение для тренеров, семей и спортсменов: доступность 99.97% за последние 90 дней, 2 дня с коротким замедлением",
  "<slug>.academorix.com and own domains": "<slug>.academorix.com и собственные домены",
  "100.00% uptime": "доступность 100.00%",
  "Academy websites: 100.00% uptime over the last 90 days, no problems":
    "Сайты академий: доступность 100.00% за последние 90 дней, без сбоев",
  "Payments and invoices": "Платежи и счета",
  "Card, Apple Pay and Google Pay": "Карты, Apple Pay и Google Pay",
  "99.99% uptime": "доступность 99.99%",
  "Payments and invoices: 99.99% uptime over the last 90 days, 1 day with a short slowdown":
    "Платежи и счета: доступность 99.99% за последние 90 дней, 1 день с коротким замедлением",
  "Push, email and text messages": "Пуш-уведомления, письма и СМС",
  "99.95% uptime": "доступность 99.95%",
  "Notifications: 99.95% uptime over the last 90 days, 1 day with a short slowdown":
    "Уведомления: доступность 99.95% за последние 90 дней, 1 день с коротким замедлением",
  "The Assistant and drafts": "Ассистент и черновики",
  "99.90% uptime": "доступность 99.90%",
  "Academorix AI: 99.90% uptime over the last 90 days, 2 days with a short slowdown":
    "Academorix AI: доступность 99.90% за последние 90 дней, 2 дня с коротким замедлением",
  "academorix.com": "academorix.com",
  "This website and Book a demo": "Этот сайт и запись на демо",
  "academorix.com: 100.00% uptime over the last 90 days, no problems":
    "academorix.com: доступность 100.00% за последние 90 дней, без сбоев",
  "Uptime counts every minute a service answered. Planned maintenance is announced at least 7 days before.":
    "В доступность входит каждая минута, когда сервис отвечал. О плановых работах мы сообщаем не позже чем за 7 дней.",
  "Past incidents": "Прошлые инциденты",
  "11 Nov 2026": "11 ноября 2026",
  "Push notifications arrived late": "Пуш-уведомления приходили с опозданием",
  Resolved: "Устранено",
  "Resolved.": "Устранено.",
  "Every queued notification has been delivered. Nothing was lost.":
    "Все уведомления из очереди доставлены. Ничего не потеряно.",
  "Found.": "Причина найдена.",
  "A delivery queue fell behind after a provider slowdown. We moved traffic to the second route.":
    "Очередь доставки отстала из-за замедления у провайдера. Мы перенаправили поток на второй маршрут.",
  "Looking into it.": "Разбираемся.",
  "Some families got session reminders up to 15 minutes late.":
    "Некоторые семьи получили напоминания о занятиях с опозданием до 15 минут.",
  "Affected: Notifications, Academorix AI · 39 minutes":
    "Затронуто: уведомления, Academorix AI · 39 минут",
  "3 Nov 2026": "3 ноября 2026",
  "Planned maintenance: database upgrade": "Плановые работы: обновление базы данных",
  Completed: "Завершено",
  "Completed.": "Завершено.",
  "Finished 10 minutes early. The console was read-only for 4 minutes.":
    "Закончили на 10 минут раньше срока. Панель управления работала только на чтение 4 минуты.",
  "Started.": "Начато.",
  "Announced to every academy 7 days before, by email and in the console.":
    "Мы предупредили каждую академию за 7 дней, письмом и в панели управления.",
  "Affected: Console, Coach, family and athlete app · planned":
    "Затронуто: панель управления, приложение для тренеров, семей и спортсменов · плановые работы",
  "Earlier in November": "Раньше в ноябре",
  "No other incidents.": "Других инцидентов нет.",
  "See the incident history": "История инцидентов",
  "Every academy's personal data is hosted on Amazon Web Services in Milan, Italy (eu-south-1), for now. Some features also process data in other places: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic).":
    "Персональные данные каждой академии пока размещены в Amazon Web Services в Милане (Италия), eu-south-1. Некоторые функции также обрабатывают данные в других местах: функции ИИ — в Швеции (Amazon Bedrock) и США (Anthropic).",
  "Times in Gulf Standard Time (GST) · Run on Better Stack":
    "Время по Персидскому заливу (GST) · работает на Better Stack",
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {};
