# Marketing consent text and opt-in copy

**Draft for counsel review. Not legal advice.** Part of the ACA-1049 pack (see `README.md`).

| | |
|---|---|
| Who reviews | UAE counsel (the substance); a native Arabic reader and a native Russian reader (the wording). |
| What we need back | OK / Fix on each proposed text in Parts 1 and 2. For a Fix, the corrected text. Counsel also answers the TO CONFIRM lines. |
| By when | TO SET |

## Part 1: the consent text

The consent text is what a person agrees to when they opt in. It is shown next to the channel
switches in the app, quoted in the double opt-in email, and shown to staff when they record a
consent. Each academy can edit it in Console → Marketing → Settings (English and Arabic, at most
1,000 characters each). Every opt-in records the version shown. Source:
`services/comms/marketing/settings-definitions.ts` (`DEFAULT_CONSENT_TEXT`), version
`2026-10-v1` (`DEFAULT_CONSENT_TEXT_VERSION` in `packages/academorix/domain/src/marketing.ts`).

### Current default (version 2026-10-v1)

| Language | Text |
|---|---|
| English | I agree to receive news, offers and event invitations from the academy by the channels I choose. I can unsubscribe at any time. |
| Arabic | أوافق على تلقي الأخبار والعروض ودعوات الفعاليات من الأكاديمية عبر القنوات التي أختارها، ويمكنني إلغاء الاشتراك في أي وقت. |
| Russian | none (the setting holds English and Arabic only; Russian speakers see English) |

What it does not say: that the choice is optional, that service messages continue, how to stop on
each channel, that children never get promotions, or where the privacy notice is.

### Proposed default (would become version 2026-12-v2)

`{academy}` is the academy's name. TO CONFIRM (engineering): the setting is plain text today, with
no placeholder. Either the academy types its name when it edits the text, or the code fills
`{academy}` in.

**English** (532 characters; Arabic 581, Russian 597; the limit is 1,000)

> I agree that {academy} may send me news, offers and invitations to its events on the channels I
> choose below (email, app notifications, in-app messages, SMS). This is optional. If I say no, I
> still get messages about my family's sessions, payments and safety. I can stop at any time: with
> the unsubscribe link in an email, by replying STOP to an SMS, or in the app under notification
> settings. Offers go only to parents, guardians and adult athletes, never to children. The
> academy's privacy notice explains how my details are used.

**Arabic**

> أوافق على أن ترسل إليّ {academy} الأخبار والعروض ودعوات فعالياتها عبر القنوات التي أختارها أدناه
> (البريد الإلكتروني، وإشعارات التطبيق، والرسائل داخل التطبيق، والرسائل النصية). هذه الموافقة
> اختيارية، وإن لم أوافق فستصلني مع ذلك الرسائل المتعلقة بحصص عائلتي ومدفوعاتها وسلامتها. ويمكنني
> الإيقاف في أي وقت عبر رابط إلغاء الاشتراك في البريد الإلكتروني، أو بالرد على الرسالة النصية بكلمة
> STOP أو «إيقاف»، أو من إعدادات الإشعارات في التطبيق. تُرسَل العروض إلى أولياء الأمور والرياضيين
> البالغين فقط، ولا تُرسَل إلى الأطفال أبدًا. وتوضّح سياسة الخصوصية لدى الأكاديمية كيف تُستخدَم بياناتي.

**Russian** (needs a code change: the setting has no Russian today)

> Я соглашаюсь получать от {academy} новости, предложения и приглашения на мероприятия по
> выбранным ниже каналам (электронная почта, уведомления приложения, сообщения в приложении, SMS).
> Это необязательно: если я откажусь, сообщения о занятиях, оплатах и безопасности моей семьи всё
> равно будут приходить. Я могу отписаться в любой момент: по ссылке в письме, ответив STOP или
> СТОП на SMS или в настройках уведомлений в приложении. Предложения отправляются только родителям,
> опекунам и взрослым спортсменам, никогда детям. Как используются мои данные, описано в политике
> конфиденциальности академии.

TO CONFIRM (counsel):

- Must the text list the channels, or is "the channels I choose" enough when the switches sit next
  to it?
- Must it state a frequency ("at most a few messages a week")? The cap is an academy setting (1 to
  7 per channel per week), so a fixed number could be wrong for some academies.
- Is the academy the only controller named, or must Academorix (Figentra Technologies FZ-LLC) be named
  as the processor sending on its behalf?
- Is a link to the academy's privacy notice required inside the text? The app has no per-academy
  privacy link next to the switches today.

## Part 2: opt-in and opt-out copy on each surface

The current English, Arabic and Russian of every string is in `texts.csv` (generated from the
code). Below, only the strings we propose to change. Keep the rest.

### 2.1 App: registration request form (`mobile.forms.register.marketingConsent.*`)

| | Current | Proposed |
|---|---|---|
| Label (en) | Send me news and offers | Send me news, offers and event invitations |
| Label (ar) | أرسلوا لي الأخبار والعروض | أرسلوا إليّ الأخبار والعروض ودعوات الفعاليات |
| Label (ru) | Присылать новости и предложения | Присылать новости, предложения и приглашения |
| Description (en) | Optional. You'll always get messages about this request. | Optional. You'll get messages about this request either way. You can stop offers at any time in the app. |
| Description (ar) | اختياري. ستصلك دائمًا الرسائل المتعلقة بهذا الطلب. | اختياري. ستصلك الرسائل المتعلقة بهذا الطلب في كل الأحوال، ويمكنك إيقاف العروض في أي وقت من التطبيق. |
| Description (ru) | Необязательно. Сообщения об этой заявке вы будете получать всегда. | Необязательно. Сообщения об этой заявке будут приходить в любом случае. Отказаться от предложений можно в любой момент в приложении. |

TO CONFIRM (counsel): should this form show the full consent text (Part 1) under the tick, as the
notification settings do? Today it shows the label and description only, and the tick is stored on
the enquiry, not in the marketing ledger (`README.md`, gap 5).

### 2.2 App: Notifications → Marketing messages (`mobile.marketing.*`)

Current intro (en): "News, offers and invitations from {academy}. Messages about your family's
sessions, payments and safety are not affected." Proposed: keep. It matches Part 1.

The card shows the consent text and "text version {version}" under the switches. Keep.

### 2.3 Push and in-app promotional messages (`preferenceLine`)

| | Current | Proposed |
|---|---|---|
| en | Turn off marketing messages in notification settings. | Turn off offers from {academy} in notification settings. |
| ar | يمكنك إيقاف الرسائل التسويقية من إعدادات الإشعارات. | يمكنك إيقاف عروض {academy} من إعدادات الإشعارات. |
| ru | Отключите маркетинговые сообщения в настройках уведомлений. | Отключите предложения от {academy} в настройках уведомлений. |

TO CONFIRM (engineering): `preferenceLine` takes only the locale today; naming the academy needs
the academy name passed in.

### 2.4 Promotional SMS (`smsOptOutLine`)

| | Current | Proposed |
|---|---|---|
| en | Reply STOP to opt out | Reply STOP to opt out |
| ar | لإيقاف الرسائل أرسل STOP | لإيقاف الرسائل أرسل STOP أو إيقاف |
| ru | Ответьте STOP, чтобы отписаться | Ответьте STOP или СТОП, чтобы отписаться |

Arabic and Russian SMS use UCS-2: 70 characters in one part, 67 per part after that. The proposed
Arabic and Russian lines each add 9 characters. TO CONFIRM (counsel): fixed wording required by
TDRA? Must the academy's name start the message?

### 2.5 Double opt-in email after a contact import (`confirmationEmail` in `imports.ts`)

Current texts are in `texts.csv` (rows `email.confirm.*`). Proposed change, all languages: say who
sent the list. The current intro says "{academy} added you to the list of people who agreed …",
which reads as if the person already agreed.

| | Proposed intro |
|---|---|
| en | {academy} says you agreed to hear about its news and offers ({channels}). Please confirm. Nothing promotional is sent until you do. |
| ar | تقول {academy} إنك وافقت على تلقي أخبارها وعروضها ({channels}). يُرجى التأكيد، فلن نرسل إليك أي رسالة تسويقية قبل ذلك. |
| ru | {academy} сообщает, что вы согласились получать её новости и предложения ({channels}). Пожалуйста, подтвердите. До этого мы ничего рекламного не отправим. |

The consent text quoted under the intro is the academy's English text for a Russian reader today
(no Russian consent text). With Part 1 adopted, it becomes the Russian text.

### 2.6 Unsubscribe page (`api-consent.ts`, public)

Current: one page in English and Arabic together ("Unsubscribe / إلغاء الاشتراك"; "Stop marketing
emails from this academy? Service messages about your family continue."). Proposed: keep the
wording, add Russian, and name the academy when the token is valid.

| | Title | Body | Button |
|---|---|---|---|
| ru | Отписаться | Больше не получать рекламные письма от этой академии? Сообщения о вашей семье продолжат приходить. | Отписаться |
| ru (done) | Вы отписались | Рекламные письма от этой академии больше не будут приходить. | |

### 2.7 Console: recording a consent for someone (`marketing.consent.*`)

Current English: "The person agreed to the text above"; evidence hint "For example: paper form at
reception. No personal details." Proposed: keep. TO CONFIRM (counsel): is a staff-recorded consent
(source `console_staff`, with the free-text evidence) enough proof, or must it be followed by a
confirmation message to the person, as imports are?
