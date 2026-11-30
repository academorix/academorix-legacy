# Status page templates

**DRAFT, awaiting the owner's approval (ACA-2933).** Once the owner approves this page, the CTO may post
these texts on `status.academorix.com` without asking each time. A change to the wording needs the owner's
approval again.

Used by `docs/runbooks/incident-response.md` (step 4 and section 4). The automatic "Investigating" post is
described in `docs/runbooks/incident.md` ("Status page posts").

## Rules for every post

- Plain words. Short sentences. No technical terms.
- No blame. Never name a vendor, a provider, a person or a team.
- No personal data. Never name an academy, a child, a family or a member of staff.
- Never say that data was, or was not, exposed. Only a decider says that (`incident-response.md` section 2).
- Never promise a fix time. Promise only the time of the next update, and keep it.
- Post the English and the Arabic text together, English first, in the same post.
- Arabic is Modern Standard Arabic, written first-hand. Write "Academorix" in Latin script, also inside
  Arabic text (`docs/standards/arabic-glossary.md`).

## Placeholders

| Placeholder | Write | Example |
| --- | --- | --- |
| `{affected}` | The service, as users know it, in the language of the text. | sign-in / تسجيل الدخول |
| `{time}` | A time with its time zone. | 14:30 UAE time (UTC+4) / 14:30 بتوقيت الإمارات |
| `{next_update}` | The time of the next update, with its time zone. | 15:00 UAE time / 15:00 بتوقيت الإمارات |
| `{date}` | The day and date. | Sunday 7 December 2026 / الأحد 7 ديسمبر 2026 |
| `{start}`, `{end}` | Start and end time of a maintenance window, with the time zone. | 01:00 and 03:00 UAE time / 01:00 و03:00 بتوقيت الإمارات |

Suggested names for `{affected}` (a native reader confirms before approval):

| English | Arabic |
| --- | --- |
| sign-in | تسجيل الدخول |
| the Academorix app | تطبيق Academorix |
| the academy console | لوحة إدارة الأكاديمية |
| academy websites | مواقع الأكاديميات |
| payments | المدفوعات |
| notifications | الإشعارات |
| all Academorix services | جميع خدمات Academorix |

## 1. Investigating

**English**

> **Title:** We are investigating a problem with {affected}
>
> We are investigating a problem with {affected}. Some people may be affected right now. We will post an
> update by {next_update}.

**Arabic**

> **العنوان:** نتحقق من مشكلة في {affected}
>
> نتحقق حاليًا من مشكلة في {affected}. قد يواجه بعض المستخدمين صعوبة في الاستخدام في الوقت الحالي.
> سننشر تحديثًا بحلول {next_update}.

## 2. Identified

**English**

> **Title:** We have found the cause of the problem with {affected}
>
> We have found the cause of the problem with {affected}, and we are working on a fix. Until the fix is in
> place, {affected} may stay unavailable. We will post an update by {next_update}.

**Arabic**

> **العنوان:** حدّدنا سبب المشكلة في {affected}
>
> حدّدنا سبب المشكلة في {affected}، ونعمل الآن على إصلاحها. قد يبقى الاستخدام متعذّرًا حتى يكتمل
> الإصلاح. سننشر تحديثًا بحلول {next_update}.

## 3. Monitoring

**English**

> **Title:** A fix is in place for {affected}
>
> We have put a fix in place for {affected}, and the service is working again. We are watching closely to
> make sure it stays stable. We will post an update by {next_update}.

**Arabic**

> **العنوان:** طبّقنا إصلاحًا للمشكلة في {affected}
>
> طبّقنا إصلاحًا للمشكلة في {affected}، وعادت الخدمة إلى العمل. نتابع الوضع عن كثب للتأكد من
> استقرارها. سننشر تحديثًا بحلول {next_update}.

## 4. Resolved

**English**

> **Title:** Resolved: the problem with {affected}
>
> The problem with {affected} is resolved. Everything has worked normally since {time}. If something still
> does not work for you, please contact support through the help centre. We are sorry for the disruption.

**Arabic**

> **العنوان:** تم حل المشكلة في {affected}
>
> تم حل المشكلة في {affected}، وكل شيء يعمل بشكل طبيعي منذ {time}. إذا استمر أي خلل لديك، يُرجى
> التواصل مع فريق الدعم عبر مركز المساعدة. نعتذر عمّا سبّبه ذلك من إزعاج.

## 5. Scheduled maintenance

Post at least 48 hours before the start (`incident-response.md` section 4). Keep the bracketed sentence only
when it is true; delete it otherwise.

**English**

> **Title:** Scheduled maintenance on {date}
>
> We will carry out planned maintenance on {date}, from {start} to {end}. During this time, {affected} will
> not be available. [Other parts of Academorix will keep working.] We will post here when the work is
> complete.

**Arabic**

> **العنوان:** صيانة مجدولة يوم {date}
>
> سنُجري صيانة مخططًا لها يوم {date}، من الساعة {start} حتى الساعة {end}. سيتعذّر استخدام {affected}
> خلال هذه الفترة. [تبقى الأجزاء الأخرى من Academorix تعمل كالمعتاد.] سننشر هنا إشعارًا عند اكتمال
> العمل.

## 6. Maintenance completed

**English**

> **Title:** Maintenance complete
>
> The planned maintenance is complete, and you can use {affected} again. Thank you for your patience.

**Arabic**

> **العنوان:** اكتملت الصيانة
>
> اكتملت الصيانة المجدولة، وأصبح بالإمكان استخدام {affected} مجددًا. شكرًا لتفهّمكم.

## Approval

| | Owner |
| --- | --- |
| Approved | |
| Date | |
| Native Arabic read by | |
