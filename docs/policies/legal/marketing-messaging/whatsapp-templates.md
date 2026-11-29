# WhatsApp message templates for Meta review

**Draft for counsel review. Not legal advice.** Part of the ACA-1049 pack (see `README.md`).

| | |
|---|---|
| Who reviews | The owner (submits in Meta WhatsApp Manager); a native Arabic reader for the Arabic body; counsel only for the TO CONFIRM lines. |
| What we need back | OK / Fix on each template text; then the owner's go to submit. After Meta answers, the approval status (it syncs into the console every hour). |
| By when | TO SET |

## What the code sends (facts)

- One WhatsApp Business Account for all academies. Outside the 24-hour customer-service window,
  every notification goes out as **one template**: name `academy_update`, languages `en` and `ar`
  (the first is the fallback), parameters `{{1}}` = the academy's name and `{{2}}` = the message text
  (`WHATSAPP_TEMPLATE` in `services/lib/env-config.ts`; `whatsappTemplateFor` in
  `services/platform/notifications/whatsapp-templates.ts`).
- The text parameter is folded to one line (new lines become " · ") and cut at 1,000 characters
  (`templateText` in `providers/whatsapp.ts`).
- Inside the 24-hour window (the person wrote to us), a plain text is sent instead.
- Sign-in codes do **not** use this template: they go through Twilio Verify's own WhatsApp
  authentication template (`services/platform/identity/phone-verify.ts`).
- WhatsApp is **not** a marketing channel in the code. No promotional message goes on WhatsApp.
- The template body is not in the repo; it lives in Meta. This file is the text to submit.

## Template 1: `academy_update` (submit now)

| Field | Value |
|---|---|
| Name | `academy_update` (must match the code exactly) |
| Category | Utility |
| Languages | English (`en`), Arabic (`ar`) |
| Header | none |
| Buttons | none |

**Body, English**

```
Update from {{1}}: {{2}}

You get this because you are a member of this academy on Academorix.
```

**Footer, English** (60 characters at most): `Reply STOP to stop WhatsApp messages`

**Body, Arabic**

```
تحديث من {{1}}: {{2}}

تصلك هذه الرسالة لأنك عضو في هذه الأكاديمية على Academorix.
```

**Footer, Arabic**: `للإيقاف أرسل STOP أو إيقاف`

**Sample values for Meta's reviewers** (made up, no real person):

| | {{1}} | {{2}} |
|---|---|---|
| en | Desert Falcons Academy | Saturday's U10 session moves to 5 pm on Pitch 2. |
| ar | أكاديمية صقور الصحراء | تم نقل حصة تحت ١٠ سنوات يوم السبت إلى الساعة ٥ مساءً على الملعب ٢. |

Why the body has fixed words around the parameters: as we understand Meta's template guidelines, a
template may not start or end with a parameter or be mostly parameters (TO CONFIRM at submission). Meta may
also reject or re-categorise a generic "{{2}} = any text" utility template. If it does, use the
fall-back set below.

## Fall-back: one template per kind (needs a code change)

Only if Meta rejects Template 1. The code then needs `whatsappTemplateFor(kind)` to map each
notification kind to its own name. Each is Utility, en and ar, no header, the same footer.

| Name | English body | Arabic body |
|---|---|---|
| `session_change` | {{1}} changed a session: {{2}}. Open the app for details. | غيّرت {{1}} موعد حصة: {{2}}. افتح التطبيق لمعرفة التفاصيل. |
| `session_reminder` | Reminder from {{1}}: {{2}}. See you there. | تذكير من {{1}}: {{2}}. نراك هناك. |
| `payment_reminder` | {{1}}: a payment is due. {{2}}. Pay or see the invoice in the app. | {{1}}: لديك دفعة مستحقة. {{2}}. ادفع أو اطّلع على الفاتورة في التطبيق. |
| `academy_notice` | Notice from {{1}}: {{2}}. Open the app to read more. | إشعار من {{1}}: {{2}}. افتح التطبيق لقراءة المزيد. |

## Later: a marketing template (do NOT submit now)

For when WhatsApp becomes a marketing channel (Phase 2) and counsel has approved the consent
wording for it. Category: Marketing. Name: `academy_offer`.

| | Body | Footer | Quick-reply button |
|---|---|---|---|
| en | {{1}} has news for you: {{2}} | Reply STOP to opt out | Stop offers |
| ar | لدى {{1}} جديد لك: {{2}} | للإيقاف أرسل STOP | إيقاف العروض |

Engineering note: the "Stop offers" button arrives as a button reply, not as text; the inbound
handler would need to read it as a STOP for marketing only.

## TO CONFIRM

1. (Owner) The WhatsApp display name to request. The runbook says Meta reviews it; we suggest
   "Academorix", as for the SMS sender.
2. (Counsel) A WhatsApp STOP today stops all WhatsApp messages for the number in every academy. Is
   that acceptable, or must it stop only the academy that sent the last message?
3. (Owner) Russian: the code supports only en and ar templates. Add `ru` to `WHATSAPP_TEMPLATE.languages`
   and submit a Russian body, or keep Russian speakers on the English template?
