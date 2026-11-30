# Status page templates

**DRAFT, awaiting the owner's approval (ACA-2933).** Once the owner approves this page, the CTO may post
these texts on the product's status page without asking each time. A change to the wording needs the
owner's approval again.

These templates serve every Figentra product. `{product}` is the product's name. Used by
`docs/runbooks/incident-standard.md` (step 4 and section 5). Each product's annex names its status page and
the names for `{affected}`. For Academorix: `docs/runbooks/incident-annex-academorix.md` (sections 2 and
3).

## Rules for every post

- Plain words. Short sentences. No technical terms.
- No blame. Never name a vendor, a provider, a person or a team.
- No personal data. Never name a customer, a child, a family or a member of staff.
- Never say that data was, or was not, exposed. Only a decider says that (`incident-standard.md` section 3).
- Never promise a fix time. Promise only the time of the next update, and keep it.
- Post the English and the Arabic text together, English first, in the same post.
- Arabic is Modern Standard Arabic, written first-hand. Write `{product}` in Latin script, also inside
  Arabic text (`docs/standards/arabic-glossary.md`).

## Placeholders

| Placeholder | Write | Example |
| --- | --- | --- |
| `{product}` | The product's name, in Latin script in both languages. It starts every title and appears in the first line. | Academorix |
| `{affected}` | The service, as users know it, in the language of the text. The product's annex lists the names. | sign-in / تسجيل الدخول |
| `{time}` | A time with its time zone. | 14:30 UAE time (UTC+4) / 14:30 بتوقيت الإمارات |
| `{next_update}` | The time of the next update, with its time zone. | 15:00 UAE time / 15:00 بتوقيت الإمارات |
| `{date}` | The day and date. | Sunday 7 December 2026 / الأحد 7 ديسمبر 2026 |
| `{start}`, `{end}` | Start and end time of a maintenance window, with the time zone. | 01:00 and 03:00 UAE time / 01:00 و03:00 بتوقيت الإمارات |

## 1. Investigating

**English**

> **Title:** {product}: we are investigating a problem with {affected}
>
> We are investigating a problem with {affected} in {product}. Some people may be affected right now. We
> will post an update by {next_update}.

**Arabic**

> **العنوان:** {product}: نتحقق من مشكلة في {affected}
>
> نتحقق حاليًا من مشكلة في {affected} ضمن خدمات {product}. قد يواجه بعض المستخدمين صعوبة في الاستخدام
> في الوقت الحالي. سننشر تحديثًا بحلول {next_update}.

## 2. Identified

**English**

> **Title:** {product}: we have found the cause of the problem with {affected}
>
> We have found the cause of the problem with {affected} in {product}, and we are working on a fix. Until
> the fix is in place, {affected} may stay unavailable. We will post an update by {next_update}.

**Arabic**

> **العنوان:** {product}: حدّدنا سبب المشكلة في {affected}
>
> حدّدنا سبب المشكلة في {affected} ضمن خدمات {product}، ونعمل الآن على إصلاحها. قد يبقى الاستخدام
> متعذّرًا حتى يكتمل الإصلاح. سننشر تحديثًا بحلول {next_update}.

## 3. Monitoring

**English**

> **Title:** {product}: a fix is in place for {affected}
>
> We have put a fix in place for {affected} in {product}, and the service is working again. We are
> watching closely to make sure it stays stable. We will post an update by {next_update}.

**Arabic**

> **العنوان:** {product}: طبّقنا إصلاحًا للمشكلة في {affected}
>
> طبّقنا إصلاحًا للمشكلة في {affected} ضمن خدمات {product}، وعادت الخدمة إلى العمل. نتابع الوضع عن
> كثب للتأكد من استقرارها. سننشر تحديثًا بحلول {next_update}.

## 4. Resolved

**English**

> **Title:** {product}: the problem with {affected} is resolved
>
> The problem with {affected} in {product} is resolved. Everything has worked normally since {time}. If
> something still does not work for you, please contact support through the help centre. We are sorry for
> the disruption.

**Arabic**

> **العنوان:** {product}: حُلّت المشكلة في {affected}
>
> حُلّت المشكلة في {affected} ضمن خدمات {product}، ويعمل كل شيء بشكل طبيعي منذ {time}. إذا استمر أي
> خلل لديك، يُرجى التواصل مع فريق الدعم عبر مركز المساعدة. نعتذر عمّا سبّبه ذلك من إزعاج.

## 5. Scheduled maintenance

Post at least 48 hours before the start (`incident-standard.md` section 5). Keep the bracketed sentence
only when it is true; delete it otherwise.

**English**

> **Title:** {product}: scheduled maintenance on {date}
>
> We will carry out planned maintenance on {product} on {date}, from {start} to {end}. During this time,
> {affected} will not be available. [Other parts of {product} will keep working.] We will post here when
> the work is complete.

**Arabic**

> **العنوان:** {product}: صيانة مجدولة يوم {date}
>
> سنُجري صيانة مخططًا لها على خدمات {product} يوم {date}، من الساعة {start} حتى الساعة {end}. سيتعذّر
> استخدام {affected} خلال هذه الفترة. [ستبقى الأجزاء الأخرى من {product} تعمل كالمعتاد.] سننشر هنا
> إشعارًا عند اكتمال العمل.

## 6. Maintenance completed

**English**

> **Title:** {product}: maintenance complete
>
> The planned maintenance on {product} is complete, and you can use {affected} again. Thank you for your
> patience.

**Arabic**

> **العنوان:** {product}: اكتملت الصيانة
>
> اكتملت الصيانة المجدولة لخدمات {product}، وأصبح بالإمكان استخدام {affected} مجددًا. شكرًا لتفهّمكم.

## Approval

| | Owner |
| --- | --- |
| Approved | |
| Date | |
| Native Arabic read by | |
