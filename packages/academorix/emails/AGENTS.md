# @academorix/emails — agent rules

- Fifteen languages (`EmailLocale`, `EMAIL_LOCALES`, owner 16 Nov 2026): a template writes English, Arabic
  and Russian by hand (`bilingual`); the twelve others read English until their words are in
  `src/words-15.ts` (the frame and the one-time-code mail; wave 9 fills it, one word at a time, through
  `withBeta`). Arabic, Urdu and Persian are right to left (`isRtl`, never `locale === "ar"`); headings are
  upright where the script has no italic (`hasItalic`). Latin digits in every language.
- Every template is a React Email component with English and Arabic copy. Adding a template means
  adding both languages and a row in `assets/docs/standards/EMAILS.md`.
- The colours come from `src/core/tokens.ts`, which is the hex form of the brand tokens. A test fails
  when they drift; update the tokens, not the test.
- Every email has a light and a dark scheme (`assets/docs/standards/EMAILS.md` "Light and dark"). An element that
  sets a colour inline carries an `ax-*` hook from `components/dark-mode.ts`; text never sits on a
  locked (gradient) ground; text on an academy colour is picked by `brandOf`, never hard-coded.
  The frame and parts are one design (`assets/docs/standards/EMAILS.md` "The design"): use the slots, never a
  template's own layout. After changing a template, regenerate `assets/docs/generated/email-schemes.html` (see `schemes.test.tsx`).
- Print a person's name through `personName()` (`src/core/names.ts`): never an address or its local part.
- Notifications carry no child name and no detail for safeguarding (`incident-report`). Keep that
  rule in any new template that concerns a child.
- Previews, personalisation and subject lines never carry a child's name or a document name.
- Templates take data as props and do not fetch. Sending is the notifications service's job.
- Never import from `services/` or `apps/`.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Recipient first name, academy name | props on every template | Rendered into the message only; the rendered HTML is not stored here |
| Collector name on a pickup notice | `pickup-notice`, props | Special category (safeguarding); the name is as on the authorised list, never a photo |
| Staff display name (recorded by) | `pickup-notice`, props | Staff identity on the safeguarding record |
| Sign-in details (device, location, time) | `new-sign-in`, `session-change` props | Security alert content; no session token |
| One-time code for a new sign-in address; an academy name for a proposal (ACA-2771) | `email-change-code` props | sent to the new address only; the code is a credential (never logged); no address |
| Undo link of an email change (ACA-2771) | `account-change` `recoveryUrl` with `undoDays` | to the previous address only; a single-use credential that restores the address (never logged); never a sign-in link |
| Account email and magic-link or reset URL | `verify-email`, `magic-link`, `reset-password` props | One-time link; never logged or reused |
