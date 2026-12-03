/**
 * Webinars (`webinar`). Both are "upcoming — date to be confirmed": no `date` and no
 * registration link yet, so the page offers "tell me when it's scheduled" instead.
 */
import type { WebinarDoc } from "../schema";
import { entry } from "./rich.constant";

export const WEBINARS = [
  entry<WebinarDoc>(
    "webinar",
    "console-tour",
    { status: "upcoming", durationMinutes: 30 },
    {
      en: {
        title: "A tour of the Academorix console",
        summary:
          "Thirty minutes in the console with the team: setting up a term, taking attendance, and seeing what's collected and overdue.",
        extra: { hosts: ["The Academorix team"] },
        body: `
A live walkthrough for academy owners and admins, followed by questions.
## What we'll cover
- Setting up branches, programmes and teams for a new term
- How coaches take attendance, even with no signal
- Fees, invoices and the collected, due and overdue view
- What families see in their app
## Who it's for
Owners, directors and admins thinking about moving their academy off spreadsheets and group chats.
The date isn't set yet. Ask us to tell you when it's scheduled, or book a 1:1 demo if you'd rather not wait.
`,
      },
      ar: {
        title: "جولة في لوحة تحكم أكاديموريكس",
        summary:
          "ثلاثون دقيقة في لوحة التحكم مع الفريق: إعداد فصل، وتسجيل الحضور، ومعرفة المُحصَّل والمتأخر.",
        extra: { hosts: ["فريق أكاديموريكس"] },
        body: `
جولة مباشرة لمالكي الأكاديميات والإداريين، تليها أسئلة.
## ما سنتناوله
- إعداد الفروع والبرامج والفرق لفصل جديد
- كيف يسجّل المدرّبون الحضور، حتى دون اتصال
- الرسوم والفواتير وعرض المُحصَّل والمستحق والمتأخر
- ما تراه العائلات في تطبيقها
## لمن هذه الجلسة
للمالكين والمديرين والإداريين الذين يفكرون في نقل أكاديميتهم من جداول البيانات والمجموعات الدردشية.
لم يُحدَّد الموعد بعد. اطلب منّا إبلاغك عند تحديده، أو احجز عرضاً توضيحياً فردياً إن كنت لا تريد الانتظار.
`,
      },
      ru: {
        title: "Обзор панели управления Academorix",
        summary:
          "Тридцать минут в панели управления с нашей командой: настройка учебного периода, отметка посещаемости и что собрано, а что просрочено.",
        extra: { hosts: ["Команда Academorix"] },
        body: `
Живая демонстрация для владельцев и администраторов академий, после неё — ответы на вопросы.
## Что мы разберём
- Настройка филиалов, программ и команд на новый учебный период
- Как тренеры отмечают посещаемость даже без связи
- Оплата занятий, счета и сводка «собрано, к оплате, просрочено»
- Что семьи видят в своём приложении
## Для кого
Для владельцев, директоров и администраторов, которые думают перевести академию с таблиц и групповых чатов.
Дата пока не назначена. Попросите нас сообщить, когда она появится, или запишитесь на индивидуальную демонстрацию, если не хотите ждать.
`,
      },
    },
  ),
  entry<WebinarDoc>(
    "webinar",
    "safeguarding-by-design",
    { status: "upcoming", durationMinutes: 45 },
    {
      en: {
        title: "Safeguarding by design: safe pickup, consent and access logs",
        seoTitle: "Webinar: safeguarding by design",
        summary:
          "How Academorix builds safeguarding into everyday work: pickup codes at the gate, consent that's enforced, and a log of who viewed a child's data.",
        extra: { hosts: ["The Academorix team"] },
        body: `
A live session for safeguarding leads, owners and head coaches.
## What we'll cover
- Pickup lists and one-time codes at the gate
- Consent for photos, medical information and travel, and what happens when a guardian changes their mind
- Who can see a child's medical notes, and the log that records every view
- Raising and recording a concern
## Who it's for
Safeguarding leads and anyone responsible for children's safety at an academy.
The date isn't set yet. Ask us to tell you when it's scheduled.
`,
      },
      ar: {
        title: "الحماية بالتصميم: الاستلام الآمن والموافقات وسجلات الوصول",
        seoTitle: "ندوة: الحماية بالتصميم",
        summary:
          "كيف يدمج أكاديموريكس الحماية في العمل اليومي: رموز الاستلام عند البوابة، وموافقات مُلزِمة، وسجل بمن اطّلع على بيانات الطفل.",
        extra: { hosts: ["فريق أكاديموريكس"] },
        body: `
جلسة مباشرة لمسؤولي الحماية والمالكين والمدرّبين الرئيسيين.
## ما سنتناوله
- قوائم الاستلام والرموز لمرة واحدة عند البوابة
- الموافقات على الصور والمعلومات الطبية والسفر، وما يحدث حين يغيّر وليّ الأمر رأيه
- من يستطيع رؤية الملاحظات الطبية للطفل، والسجل الذي يوثّق كل اطلاع
- الإبلاغ عن قلق وتسجيله
## لمن هذه الجلسة
لمسؤولي الحماية وكل من يتحمّل مسؤولية سلامة الأطفال في أكاديمية.
لم يُحدَّد الموعد بعد. اطلب منّا إبلاغك عند تحديده.
`,
      },
      ru: {
        title: "Защита детей по умолчанию: безопасная передача, согласия и журналы доступа",
        seoTitle: "Вебинар: защита детей по умолчанию",
        summary:
          "Как Academorix встраивает защиту детей в повседневную работу: коды передачи у ворот, согласия, которые соблюдаются, и журнал того, кто просматривал данные ребёнка.",
        extra: { hosts: ["Команда Academorix"] },
        body: `
Живая сессия для ответственных за защиту детей, владельцев и главных тренеров.
## Что мы разберём
- Списки для передачи детей и одноразовые коды у ворот
- Согласия на фото, медицинскую информацию и поездки — и что происходит, когда родитель передумал
- Кто может видеть медицинские заметки ребёнка и журнал, фиксирующий каждый просмотр
- Как сообщить о беспокойстве и зафиксировать его
## Для кого
Для ответственных за защиту детей и всех, кто отвечает за безопасность детей в академии.
Дата пока не назначена. Попросите нас сообщить, когда она появится.
`,
      },
    },
  ),
];
