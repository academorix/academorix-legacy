# UAE SMS sender ID: application text

**Draft for counsel review. Not legal advice.** Part of the ACA-1049 pack (see `README.md`).

| | |
|---|---|
| Who reviews | Counsel (is this the right category and wording for TDRA?); then the owner submits through the SMS provider (Twilio for the managed account, or Unifonic). |
| What we need back | OK / Fix on Parts 2 to 4; answers to the TO CONFIRM lines; the owner's go to submit. |
| By when | TO SET |
| Owner checklist | `apps/academorix/docs/src/internal/runbooks/owner-checklist-2026-10-24.md` row 14: "register the UAE alphanumeric sender 'Academorix'" (ACA-523 / ACA-174). |

## Part 1: facts from the code

- **Two account models** (`ACCOUNT_MODELS` in `packages/academorix/domain/src/marketing.ts`):
  `managed` = Academorix's own provider account; `byo` = the academy's own Twilio or Unifonic
  account. The sender is set per academy in Console → Settings → Messaging.
- **Providers:** Twilio and Unifonic (`SMS_PROVIDERS`). The runbook prefers Unifonic for Saudi
  Arabia, where sender IDs need local registration.
- **Service SMS** are opt-in per person and off by default (`TEXT_POLICY` in
  `packages/academorix/domain/src/notification-policy.ts`): session created, changed or cancelled;
  fixture results and moves; attendance; RSVP reminders; progress notices; invoices, payments due
  and received. Health, injury and safeguarding notices never go by SMS.
- **Promotional SMS** go only to guardians and adult athletes who opted in to SMS, never to a
  minor, never between 21:00 and 07:00 (product floor), with "Reply STOP to opt out" at the end.
- **Sign-in codes** go through Twilio Verify (its own sender), not through this sender ID.
- **Languages:** English, Arabic, Russian.
- **State:** marketing and SMS sends stay off for the pilot (ACA-1049).

## Part 2: application form text

Field names differ by provider; map these answers to the form.

| Field | Answer |
|---|---|
| Sender ID requested | Academorix |
| Sender type | Alphanumeric. TO CONFIRM (counsel): one sender for both service and promotional SMS, or a second promotional sender (for example "AD-Academorix")? |
| Company (applicant) | Figentra Technologies FZ-LLC |
| Brand | Academorix (a Figentra product) |
| Trade licence number | TO CONFIRM: pending the new licence (ACA-2113). `apps/academorix/docs/src/internal/policies/legal/company-facts.md` says no licence number is printed until it is issued. |
| Country | United Arab Emirates |
| Website | https://academorix.com |
| Contact email | hello@academorix.com |
| Authorised signatory | TO CONFIRM (owner): the company's manager or another authorised person. |
| Expected monthly volume | TO CONFIRM (owner): estimate after the pilot. |
| Destination countries | United Arab Emirates. TO CONFIRM: Saudi Arabia and Qatar later (separate registrations). |

**Use case (paste as the description):**

> Academorix is software for sports academies in the UAE. Academies use it to run sessions,
> attendance, payments and communication with families. The sender "Academorix" carries text
> messages from an academy to parents, guardians and adult athletes who have chosen to receive
> them by SMS: session changes and cancellations, match results, attendance notices, and payment
> reminders and receipts. With separate, recorded opt-in consent only, it also carries academy news
> and offers (for example a holiday camp). Promotional messages are never sent to children, never
> between 21:00 and 07:00, and always end with "Reply STOP to opt out". A STOP reply is honoured at
> once and recorded. Messages are in English, Arabic and Russian. One-time sign-in codes are not
> sent from this sender.

## Part 3: sample messages

Made up; no real person or academy. `{academy}` is the academy's name as it appears in the app.

| # | Kind | English | Arabic |
|---|---|---|---|
| 1 | Service: session change | {academy}: Saturday's U10 session moves to 5 pm, Pitch 2. | {academy}: تم نقل حصة تحت ١٠ سنوات يوم السبت إلى الساعة ٥ مساءً، الملعب ٢. |
| 2 | Service: cancellation | {academy}: today's 6 pm session is cancelled because of the weather. | {academy}: أُلغيت حصة اليوم الساعة ٦ مساءً بسبب الطقس. |
| 3 | Service: payment due | {academy}: your invoice for December is due on 5 Dec. Pay in the app. | {academy}: تستحق فاتورة ديسمبر في ٥ ديسمبر. ادفع عبر التطبيق. |
| 4 | Promotional (opt-in only) | {academy}: our winter camp opens 20 Dec, ages 6 to 14. Book in the app. Reply STOP to opt out | {academy}: يبدأ مخيمنا الشتوي في ٢٠ ديسمبر للأعمار من ٦ إلى ١٤. احجز عبر التطبيق. لإيقاف الرسائل أرسل STOP |

TO CONFIRM (engineering): service SMS bodies come from the notification templates; the samples
above show the intended shape (academy name first). Promotional SMS do not start with the academy
name today (`renderFor` in `services/comms/marketing/campaigns.ts`); counsel's answer decides
whether they must.

## Part 4: authorisation letter (NOC) draft

Some providers ask for a signed letter on company letterhead. Draft:

> **To:** {provider}, for submission to the Telecommunications and Digital Government Regulatory
> Authority (TDRA)
>
> **Subject:** Request to register the alphanumeric sender ID "Academorix"
>
> Figentra Technologies FZ-LLC, a company in the United Arab Emirates, asks you to register the sender
> ID **Academorix** for text messages sent on behalf of our product Academorix.
>
> We confirm that:
>
> 1. "Academorix" is our own product brand.
> 2. Messages from this sender go only to people who chose to receive them by SMS.
> 3. Promotional messages go only to adults who gave recorded opt-in consent, never to children,
>    never between 21:00 and 07:00, and always with a way to opt out by replying STOP.
> 4. We keep a record of every consent and every opt-out.
> 5. We will tell you at once if the brand or the use of this sender changes.
>
> Trade licence number: TO CONFIRM (pending the new licence).
>
> Signed: ____________________ Name: TO CONFIRM  Title: TO CONFIRM  Date: TO SET
>
> Company stamp:

## Part 5: academies with their own sender (`byo`)

When an academy uses its own Twilio or Unifonic account, it registers its own sender ID. Text for
the console help or the onboarding email (TO CONFIRM where it is shown):

> To send SMS from your own name, register a sender ID with your SMS provider first. In the UAE this
> goes to TDRA through the provider and can take some days (TO CONFIRM with the provider). Use your academy's short name (up to 11
> letters or digits). Until it is approved, SMS from your academy cannot be sent.

TO CONFIRM (counsel): may Academorix's own "Academorix" sender carry messages for many academies
(the academy named in the text), or does each academy need its own sender?
