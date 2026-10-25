# Russian glossary (ru)

Russian is a full day-one language (owner decision 2026-10-25). A native review (ACA-480) follows
later; it does not gate shipping. Use these terms in every catalog (`packages/figentra/i18n/locales`),
email, PDF, push and server text so one word means one thing everywhere.

## Rules

- Address people as **вы** (lower case, polite), never **ты**.
- Buttons and actions: infinitive (`Сохранить`, `Отправить`), not imperative (`Сохраните`).
  Hints and errors that tell someone what to do: polite imperative (`Выберите команду`).
- Sentence case, like English. No full stop on buttons, labels and titles.
- Quotes: «ёлочки» for names and titles inside Russian text; keep `"` inside code, URLs and ICU.
- Dashes: em dash `—` with spaces between clauses; en dash `–` without spaces in ranges (`3–5`).
- Write **ё** where it belongs (`ещё`, `счёт`, `всё`).
- Plurals: ICU `one / few / many / other` on every count (`{count, plural, one {# занятие} few {# занятия} many {# занятий} other {# занятия}}`).
- Never translate or reorder placeholders (`{name}`, `{{name}}`, `{p0}`), ICU keywords, markup or URLs.
- Brand and product names stay in Latin: Academorix, Figentra, Stripe, Apple Pay, Google Pay,
  WhatsApp, Footbar, UAE PASS, ZATCA, Fatoora, Studio AI, Claude, Bedrock.
- Digits are Latin; dates and numbers come from the formatters (`ru` locale), never hand-built.
- Money keeps the ISO code (`AED 1,150.00`) as in every language.

## Terms

| English | Russian | Notes |
| --- | --- | --- |
| academy | академия | |
| athlete | спортсмен | not «атлет», not «игрок» (player card is the exception) |
| player card | карточка игрока | |
| guardian | опекун | parent or legal guardian; «родитель» only in marketing copy |
| family / household | семья | |
| payer | плательщик | |
| staff | сотрудники | «персонал» only for a collective noun in headings |
| coach / head coach | тренер / главный тренер | |
| owner / admin | владелец / администратор | |
| front desk | ресепшен | |
| branch | филиал | tenant labels may rename levels |
| region | регион | |
| team | команда | |
| squad / roster | состав | |
| programme | программа | |
| season | сезон | |
| session | занятие | «тренировка» only for a training plan |
| private session | индивидуальное занятие | |
| session pack | пакет занятий | |
| schedule | расписание | |
| register (attendance) | журнал посещаемости | short: журнал |
| attendance | посещаемость | |
| mark absent / present | отметить отсутствие / присутствие | |
| RSVP | ответ об участии | |
| check-in | отметка прихода | |
| pickup | забирание ребёнка | «Кто забрал» in short labels |
| trial (session) | пробное занятие | |
| trial (Academorix plan) | пробный период | |
| lead | лид | |
| offer (a place) | предложение места | |
| waitlist | лист ожидания | |
| enrollment / registration | запись / регистрация | |
| fixture / match | матч | |
| competition | соревнование | |
| award / certificate | награда / сертификат | |
| goal / milestone | цель / этап | |
| pathway | путь развития | |
| assessment | оценка | |
| invoice | счёт | plural «счета» |
| receipt | квитанция | |
| membership | абонемент | |
| plan (Academorix) | тариф | |
| subscription | подписка | |
| payment plan | план платежей | |
| discount / promo code | скидка / промокод | |
| refund | возврат | |
| credit (on account) | кредит | wallet balance: «баланс кошелька» |
| wallet | кошелёк | |
| dispute (chargeback) | спор | |
| case (support / commerce) | обращение | safeguarding case: «дело» |
| payout | выплата | |
| VAT | НДС | |
| till | касса | |
| payroll / payslip | зарплата / расчётный листок | |
| expense | расход | |
| venue / facility | площадка / объект | |
| booking | бронирование | |
| day pass | разовый пропуск | |
| visitor | посетитель | |
| safeguarding | защита детей | |
| welfare lead | ответственный за защиту детей | |
| incident | инцидент | |
| consent | согласие | |
| waiver | отказ от претензий | |
| medical clearance | медицинский допуск | |
| return to play | возвращение к игре | |
| announcement | объявление | |
| notification / push | уведомление / push-уведомление | |
| digest | сводка | |
| message / conversation | сообщение / переписка | |
| sign in / sign out | войти / выйти; вход / выход | |
| two-factor | двухфакторная аутентификация | |
| passkey | ключ доступа | |
| workspace | рабочее пространство | |
| settings | настройки | |
| role / permission | роль / право доступа | |
| support access | доступ поддержки | |
