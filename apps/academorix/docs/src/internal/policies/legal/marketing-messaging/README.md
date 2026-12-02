# Marketing messaging pack: consent, STOP, WhatsApp templates, SMS sender ID (ACA-1049, MSG-10)

**Draft for counsel review. Not legal advice.** Prepared 26 Nov 2026 from the code. Nothing has
been sent or submitted.

| | |
|---|---|
| Who reviews | 1. UAE counsel (marketing consent, TDRA SMS rules, PDPL). 2. A native Arabic reader and a native Russian reader for the wording. 3. The owner submits the sender-ID application (through Twilio or Unifonic) and the WhatsApp templates (Meta WhatsApp Manager); we only prepare the text. |
| What we need back | Counsel: OK / Fix on each proposed text, and answers to every "TO CONFIRM" line. Readers: OK / Fix per row in `texts.csv` and on the Arabic and Russian texts in the four files below. Owner: the go to submit. |
| By when | TO SET |
| State | Partly built. **Marketing and SMS sends stay off for the pilot** (ACA-1049). This pack is what has to be true before they go on. |
| Related | ACA-109 (duplicate, closed into ACA-522), ACA-523 (messaging providers), ACA-273 (WhatsApp Cloud API), `apps/academorix/docs/src/internal/runbooks/integrations-and-secrets.md` |

## The files

| File | For | What it holds |
|---|---|---|
| [`consent-and-opt-in.md`](consent-and-opt-in.md) | Counsel, readers | The consent text (current and proposed, en / ar / ru) and the opt-in copy on every surface |
| [`stop-keywords.md`](stop-keywords.md) | Counsel, Arabic and Russian readers | The STOP and START words (current and proposed) and the reply after a STOP |
| [`whatsapp-templates.md`](whatsapp-templates.md) | Owner (Meta), Arabic reader | The template texts to submit in WhatsApp Manager, with sample values |
| [`sms-sender-id.md`](sms-sender-id.md) | Owner (TDRA through the provider), counsel | The sender-ID application text, the authorisation letter and sample messages |
| `texts.csv` | Readers | Every consent / opt-in / opt-out text the product shows today, en / ar / ru, from the code |
| `make.mjs` | Engineers | Rebuilds `texts.csv` from the code: `node apps/academorix/docs/src/internal/policies/legal/marketing-messaging/make.mjs` |

## What the product does today (facts from the code)

- **Who gets promotions.** Only guardians and adult athletes (18+), never a minor
  (`packages/academorix/domain/src/marketing.ts`; `services/comms/marketing/AGENTS.md`).
- **Consent is per person, per channel, per academy**, opt-in only. Channels: email, push, in-app,
  SMS. WhatsApp is not a marketing channel (`MARKETING_CHANNELS`; "WhatsApp is Phase 2").
- **The ledger.** Every yes or no is appended to `consent_records` (never edited) with the channel,
  the source (registration, staff, the app, a STOP keyword, an unsubscribe link, an import) and the
  version of the consent text shown. The latest record wins; on a tie, an opt-out wins.
- **Imports need a double opt-in.** People added by a contact import get a confirmation email; only
  their click counts as an opt-in (`services/comms/marketing/imports.ts`).
- **Quiet hours and caps.** Promotional sends are held 21:00 to 08:00 by default (academy-local). The
  code enforces a floor of 21:00 to 07:00, noted in the code as the UAE TDRA rule. Default cap: 3
  promotional messages per person per channel per rolling 7 days (academy can set 1 to 7).
- **Opting out.** Email: an unsubscribe link and `List-Unsubscribe` one-click. SMS: every promotional
  SMS ends with "Reply STOP to opt out". In-app: a line pointing to notification settings. The app
  has one switch per channel.
- **STOP is wide.** An SMS STOP stops **every** SMS from that academy to that number, service
  messages too. A WhatsApp STOP switches WhatsApp off for the number **in every academy**.
- **Consent text.** One per academy, English and Arabic only, 1,000 characters each; changing it
  makes a new version (`services/comms/marketing/settings-definitions.ts`).

## Gaps found while preparing this pack (for engineering, after counsel answers)

1. **The STOP reply says the wrong thing.** It says "You're unsubscribed from {academy} marketing
   messages", but an SMS STOP stops all SMS from the academy, reminders included, and a WhatsApp
   STOP stops WhatsApp from every academy. Proposed replies are in `stop-keywords.md`.
2. **Russian speakers see English.** The consent text has no Russian (`DEFAULT_CONSENT_TEXT` en / ar;
   the app shows English when the locale is not Arabic). The SMS STOP reply is chosen by script:
   Arabic letters get Arabic, everything else English, so a Russian "СТОП" gets an English reply
   (WhatsApp does pick Russian). The unsubscribe page is English and Arabic only.
3. **Twilio and our list disagree.** Twilio blocks `optout` and `revoke` itself, but our
   `STOP_KEYWORDS` lacks them, so the ledger never records those opt-outs. TO CONFIRM: Twilio's own
   opt-in words (we believe START, YES, UNSTOP; our START list has start and unstop only).
4. **Arabic STOP matching is exact.** No hamza, alef or ya normalisation and no tatweel or vowel
   removal, so "أوقف", "ايقافـ" or "ایقاف" (Persian keyboard ی) are not read as STOP.
5. **Registration tick vs ledger.** The app's registration form tick ("Send me news and offers")
   is stored on the enquiry (`services/academy/people/crm`), not in the marketing ledger, and the
   form does not show the consent text or its version. TO CONFIRM: does that tick ever become a
   ledger opt-in, and with which text version?
6. **Promotional SMS carry no sender identification in the body.** The body is the academy's text
   plus the STOP line (`renderFor` in `services/comms/marketing/campaigns.ts`). TO CONFIRM with
   counsel whether the academy name or an "Ad" marker must be in the text.

## Questions for counsel (TO CONFIRM)

1. Is the proposed consent text (`consent-and-opt-in.md`) enough for UAE PDPL and TDRA rules for
   email, push, in-app and SMS marketing? Must it name each channel, the frequency or the data used?
2. Is a single tick for "news, offers and event invitations" acceptable, or must offers and
   invitations be separate choices?
3. Quiet hours: is 21:00 to 07:00 the right legal floor for promotional SMS in the UAE? Does it also
   apply to push and email?
4. Must a promotional SMS carry an "AD" marker or a separate promotional sender ID (for example a
   sender with an "AD-" prefix)? Does the opt-out line need a fixed wording or a short code?
5. Is it acceptable that STOP also stops service SMS (reminders, schedule changes) from that
   academy, as long as the reply says so? Or must STOP stop promotions only?
6. Imports: is double opt-in by email enough for a contact the academy says agreed on paper?
7. Do we need Saudi (PDPL, CST / CITC) or Qatar wording now, or only when an academy there signs up?
8. Retention of the consent ledger: how long must a withdrawn consent be kept as evidence?

## How the answers are applied

Agents change the code texts named in each file (domain `marketing.ts`, notifications
`webhooks.ts` / `whatsapp.ts` / `whatsapp-send.ts`, marketing `settings-definitions.ts`,
`imports.ts`, `api-consent.ts`, and the i18n catalogues), bump `DEFAULT_CONSENT_TEXT_VERSION`, and
re-run `make.mjs`. A new consent text version does not change past consents: each opt-in keeps the
version it was given under.
