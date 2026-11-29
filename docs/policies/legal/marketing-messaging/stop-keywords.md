# STOP and START keywords, and the reply after a STOP

**Draft for counsel review. Not legal advice.** Part of the ACA-1049 pack (see `README.md`).

| | |
|---|---|
| Who reviews | A native Arabic reader (Gulf usage first) and a native Russian reader for the word lists; UAE counsel for what a STOP must do and what the reply must say. |
| What we need back | Keep / remove / add on each word in Tables 1 and 2; OK / Fix on the replies in Table 3; answers to the TO CONFIRM lines. |
| By when | TO SET |

## How it works today (facts from the code)

- An inbound SMS or WhatsApp message is a STOP when the **whole message**, lower-cased, with
  trailing `. ! ? ؟` removed, equals a word in `STOP_KEYWORDS`
  (`packages/academorix/domain/src/marketing.ts`, `isStopKeyword`). Nothing else is normalised.
- **SMS STOP** (`services/platform/notifications/webhooks.ts`): stops every SMS from that academy to
  that number, service messages too; records a marketing SMS opt-out in the ledger for the member
  last texted at that number (source "STOP reply"); sends one reply, in Arabic if the STOP had
  Arabic letters, else English. Twilio answers its own words itself (`TWILIO_KEYWORDS`), so we
  send no reply to those.
- **WhatsApp STOP** (`services/platform/notifications/whatsapp.ts`): switches WhatsApp off for the
  number in every academy; each academy that had messaged the number confirms once, in Arabic,
  Russian or English by the script of the STOP.
- **START** (`START_KEYWORDS` in `whatsapp-send.ts`) lifts the stop: on SMS for this academy, on
  WhatsApp where the academy holds the number. The marketing opt-out in the ledger stays: START
  does not opt anyone back in to promotions.

## Table 1: STOP words

| Word | Language | In the code today | Proposal | Why |
|---|---|---|---|---|
| stop | en | yes | keep | |
| stopall | en | yes | keep | Twilio word |
| unsubscribe | en | yes | keep | |
| cancel | en | yes | keep | |
| end | en | yes | keep | |
| quit | en | yes | keep | |
| optout | en | **no** | **add** | Twilio blocks it itself; without it our ledger misses the opt-out |
| revoke | en | **no** | **add** | Same as optout |
| opt out | en | no | add | Two-word spelling (whole-message match) |
| unsub | en | no | add | Common short form |
| إيقاف | ar | yes | keep | |
| ايقاف | ar | yes | keep | Without hamza |
| توقف | ar | yes | keep | |
| الغاء | ar | yes | keep | Without hamza |
| إلغاء | ar | yes | keep | |
| أوقف / اوقف | ar | no | add | Imperative "stop" |
| وقف | ar | no | add | Colloquial "stop" |
| إلغاء الاشتراك / الغاء الاشتراك | ar | no | add | "Unsubscribe", as our own pages say it |
| ستوب | ar | no | add | STOP written in Arabic letters |
| كفاية / بس | ar | no | **reviewer decides** | "Enough"; risk: a normal reply to a reminder ("بس" also means "but / only") |
| ایقاف | ar (Persian keyboard ی) | no | handled by normalisation below | |
| стоп | ru | yes | keep | |
| отписаться | ru | yes | keep | |
| отписка | ru | yes | keep | |
| отмена / отменить | ru | no | add | "Cancel" |
| хватит | ru | no | **reviewer decides** | "Enough"; risk of a normal reply |

**Matching rule proposed (engineering):** before comparing, also remove Arabic vowel marks and
tatweel, read أ إ آ as ا, ى and ی as ي, ة as ه, ё as е, and collapse inner spaces. Then the list
needs one spelling per word.

## Table 2: START words

| Word | Language | In the code today | Proposal |
|---|---|---|---|
| start | en | yes | keep |
| unstop | en | yes | keep |
| yes | en | no | TO CONFIRM: Twilio lifts its own block on YES (we believe START, YES, UNSTOP); if we do not, Twilio sends and our system still blocks. Adding it lifts a STOP on any "yes" reply. |
| ابدأ / ابدا | ar | ابدأ yes | keep; the normalisation covers ابدا |
| بدء | ar | yes | keep |
| اشتراك | ar | no | add ("subscribe") |
| старт | ru | yes | keep |
| начать | ru | no | add ("begin") |

## Table 3: the reply after a STOP

**Problem today:** the reply says only marketing stopped, but an SMS STOP stops all SMS from the
academy and a WhatsApp STOP stops WhatsApp from every academy. The reply must say what really
happened and how to undo it.

Current (`stopConfirmation`, all channels):

| | Text |
|---|---|
| en | You're unsubscribed from {academy} marketing messages. No more will be sent. |
| ar | تم إيقاف الرسائل التسويقية من {academy}. لن تصلك رسائل أخرى. |
| ru | Вы отписались от маркетинговых сообщений {academy}. Больше сообщения не будут отправляться. |

Proposed, **SMS** (one reply, sent once):

| | Text | Length |
|---|---|---|
| en | {academy}: you won't get any more texts from us, reminders included. Reply START to turn them back on. | 93 + name (GSM: one part while the name is under 67 characters) |
| ar | {academy}: لن تصلك منّا رسائل نصية بعد الآن، ومنها التذكيرات. أرسل START أو «ابدأ» لإعادتها. | 83 + name (UCS-2: 2 parts) |
| ru | {academy}: мы больше не будем присылать вам SMS, в том числе напоминания. Чтобы вернуть их, ответьте START или СТАРТ. | 108 + name (UCS-2: 2 parts) |

Proposed, **WhatsApp**:

| | Text |
|---|---|
| en | You won't get any more WhatsApp messages from {academy} or other academies on Academorix. Reply START to turn them back on. |
| ar | لن تصلك بعد الآن رسائل واتساب من {academy} ولا من الأكاديميات الأخرى على Academorix. أرسل START أو «ابدأ» لإعادتها. |
| ru | Вы больше не будете получать сообщения в WhatsApp от {academy} и других академий на Academorix. Чтобы вернуть их, ответьте START или СТАРТ. |

Engineering notes: the SMS reply needs a Russian branch (`webhooks.ts` picks only Arabic or
English); the replies need a channel argument (one text per channel).

TO CONFIRM (counsel):

1. Must a STOP stop promotions only, or is stopping all SMS from the academy acceptable if the
   reply says so? A family that stops all SMS will miss schedule changes by SMS (they still get
   them in the app and by email).
2. Must the reply be free of charge to the person, and is one reply allowed after a STOP?
3. Should the reply name a way to keep service messages, for example "reply START, then turn off
   offers in the app"?
4. Twilio's own reply to its words is English only. Should we turn on Twilio's Advanced Opt-Out with
   our Arabic text, or keep Unifonic for Arabic-speaking academies? (Unifonic does not answer
   keywords itself, so our reply is sent.)
