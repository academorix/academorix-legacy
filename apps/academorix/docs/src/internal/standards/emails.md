# Email inventory

Every email Academorix sends: who sends it, how it is built, and what is still open.
Provider: **Resend** (`ResendApiKey` — Encore secret for the backend, Worker secret for the
landing). Domain `academorix.com` is verified. Local dev without a key → Mailpit (`localhost:8025`);
`encore test` → skipped (no network).

Senders:

| From | Used by | Defined in |
| --- | --- | --- |
| `Academorix <notifications@academorix.com>` | account mail: sign-in, verification, invites, founder and support mail, Academorix billing notices | `services/platform/service-kit/env-config.ts` (`email.from.account`); `providers/email.ts` (`fromFor`) |
| `<Academy> via Academorix <notifications@mail.academorix.com>` | academy mail: notifications, digests, campaigns, lead and family mail (staging and production; `mail.academorix.com` verified in Resend eu-west-1, `apps/academorix/docs/src/internal/runbooks/email-sending-domain.md`) | `services/platform/service-kit/env-config.ts` (`email.from.academy`); the `sender` field on `EmailInput` |
| `forms@academorix.com` (`LEADS_FROM`) → `hello@academorix.com` (`LEADS_TO`) | landing lead forms | `apps/academorix/landing/src/functions/forms/deliver.function.ts` |

All backend sends go through one function, `sendEmail()` in `services/platform/notifications/src/modules/notifications/services/channels.service.ts`
(Resend idempotency key per send). Account emails and staff invites reach it through the internal
endpoint `notifications.sendTransactionalEmail` (`sensitive: true` — it carries sign-in links).

## One system: `@academorix/emails`

Every email is a React Email template in `packages/academorix/emails/src/core/emails/`, rendered with
`renderEmail(name, props)` → `{ subject, html, text }` (the plain-text part is always present).

- **One frame** (`components/layout.tsx`): see "The design" below. It has a light and a dark
  scheme: see "Light and dark".
  - **Academy mail** (`academy: { name, logoUrl }`): the academy's crest + name in the header;
    footer = "Manage notifications" (or why the email is mandatory), the academy's contact line,
    then the signature "Sent for <academy> by ACADEMORIX".
  - **Academorix mail** (`academy: null` — account, security, plan): the Academorix app icon and
    name in the header; footer = why it was sent + the legal line (privacy link).
- **Academy branding (#65)**: every academy email takes its frame from tenancy's one branding
  read (`tenancy.brandingFor` → `emailFrameOf` / `emailAcademy`, never a request field): the logo
  pair (always on a tile: white under the light-ground logo, night under the
  dark-ground one, which is preferred when both exist), the academy colour on the header bars,
  **button, links and soft tint** (`components/brand.ts`: the palette names the colours, the text on them is
  picked by contrast there, for both schemes), the academy name in the account mails' subject and
  title ("Sign in to Kouta's"), and a footer with the academy's address, phone, contact email,
  website and social links (settings `branding.email.address` / `.phone` / `.contactEmail` /
  `.website` / `.socials`, Settings → Branding) above the "by ACADEMORIX" signature.
  Preview + "Send me a test" for sign-in link, invites, reset, verify, invoice, receipt and
  session change: Settings → Notifications → Email branding
  (`GET /notifications/admin/email-branding/preview`, `POST …/email-branding/test-send`, to the
  caller only).
- **One set of body parts** (`components/parts.tsx`): `Title`, `Paragraph`, `Cta` (the one
  full-width button, in the sender's colour; danger tone only for a failed payment), `Small`,
  `LinkFallback` (one small line under the button for clients that strip it: "Button not
  working? Open" and the link's host and path, `shortLink`), `Who`, `Steps`, `Facts`
  (the summary block), `Note`, `InlineLink`.
- **Tokens** from `@academorix/brand/tokens.css` as hex (`tokens.ts`, drift-tested). Fonts: Barlow
  with email-safe fallbacks; Arabic uses the Tajawal → Segoe UI → Tahoma stack.
- **English + Arabic in every template** (`locale: "en" | "ar"`; Arabic is RTL, `lang`/`dir` set,
  `Facts` and tables align to the reading edge). Subjects, preheaders and frame copy are translated.
- **Preheader** on every email (`preview`).
- Brand images (absolute URLs, served by the landing): only the app icon,
  `https://academorix.com/apple-touch-icon.png` (180 px, opaque, shown at 40 px), in the header of
  Academorix's own mail (since 26 Nov; `ACADEMORIX_ICON`). It is already live, and being an opaque
  raster no client can recolour its ground. The wordmarks in `apps/academorix/landing/public/brand/email/`
  (`wordmark-en-dark-2x.png`, which the old night band carried, `wordmark-en-light-2x.png`,
  `wordmark-ar-light-2x.png`, `wordmark-ar-dark-2x.png`) are no longer referenced by new mail;
  they stay for emails already sent. No `@` in a file name:
  on Cloudflare Workers `@2x.png` answers 307 → `%402x.png`, which some email image proxies
  don't follow.
  - The old `wordmark-*@2x.png` copies were removed on 2026-11-17 (the date set here, 2026-11-03,
    had passed; each was byte-identical to its `-2x.png` twin).
- Light and dark: both schemes, in every template. See "Light and dark" below.

### The design

One design for every email (owner decision 2026-11-11, from the staff-invite concept; simplified
2026-11-26, `apps/academorix/docs/src/internal/standards/ui.md` 5g.12 "Email"). The academy leads in its own colour; Academorix
is a small signature. Academorix's own mail uses the same frame in Academorix's colours (the app
icon, volt bars; the main button is chalk on ink with a lime keyline, so clients that recolour
emails in dark mode keep it readable).

**One surface** holds the whole message, top to bottom:

- **Header**, one compact row (about 56 px): the sender's mark (the academy crest on its tile, or
  the Academorix app icon), the name and, where the caller has one, a short second line
  (`Academy.subtitle`, a city or a branch). At the end edge, four slanted bars (the brand motif)
  in the sender's colour. No band: the header sits on the same surface as the message.
- **Message**, each a slot a template fills only where it has the content: a pill **kicker**
  (`eyebrow`), a bold italic **heading** (`Title`), short copy, a **who** row (`Who`: initials,
  name, one line), one full-width **button** (`Cta`) with small print under it (`Small`,
  `LinkFallback`), numbered **steps** (`Steps`), a **summary block** for facts (`Facts`), a quiet
  **note** (`Note`).
- **Footer** under a hairline: why the email was sent or how to turn it off, the academy's
  contact line, then the signature **"Sent for <academy> by ACADEMORIX"** on one line.

**Phone and desktop** (`components/frame.ts`):

- **Below 600 px** (the inline styles, so every client gets it, media queries or not): the
  surface runs edge to edge. No page gutter, no card, no inset box; rows padded 20 px; the heading
  24 px.
- **From 600 px** (a `min-width` media query): one centred card, at most 600 px, on the paper
  page, with a hairline and 16 px corners; rows padded 32 px; the heading 28 px. A client that
  ignores media queries shows the phone layout as a plain 600 px column.
- **Until 26 Nov** the frame was a night (or academy-colour) band, a card rising into it and the
  sheet around both, inside a gutter on the page: three nested frames. On a phone that cost about
  a fifth of the width to margins and a screen of band before the message, and in Zoho's dark mode
  (iPhone) the night band showed as a light-grey slab holding only the logo mark (owner report,
  the "Sign in to Academorix Ops" email). The fallback line repeated the button's words
  ("…use this link instead: Sign in to Ops"); it now shows the address's host and path.

Which templates fill which slots today:

| Slot | Templates |
| --- | --- |
| Steps | `staff-invite` (3), `family-invite` (3), `academy-invite` (2). Each step restates something the email already promised; none is new copy about the product. |
| Who row | `staff-invite`, when the inviter's account has a real name (otherwise the sentence says "Someone at <academy>"). |
| Summary block | every template with facts: `payment-due`, `payment-failed`, `payment-receipt`, `session-change`, `document-request`, `pickup-notice`, `new-sign-in`, `factor-changed`, `password-changed`, `data-export-ready`, `trial-reminder`, `report-digest`, `lead-received`, `lead-acknowledged` (the reference), `academy-invite` (the code). |
| Second line in the header | none yet: no service passes `subtitle`. It needs a field the branding read does not have (a city or branch chosen by the academy). |

How it holds up in mail clients:

- **No negative margins and no overlap**: one surface in plain tables, so every client draws the
  same picture. Where rounded corners are not supported (Outlook for Windows) the card is square.
- **No dark block in the light scheme.** The grounds are the surface, the page and the quiet
  boxes; only the button is dark. A client that recolours mail turns a dark ground light, which is
  what made the old night band a grey slab.
- **The bars are CSS, not an image**: each is a stripe drawn by a gradient (`barStyle`), in volt
  for Academorix and the academy's link shade otherwise, so nothing is fetched and nothing breaks
  when images are blocked. A client without gradients (Outlook for Windows) shows none. They lean
  forward in the reading direction and mirror for Arabic, and carry no text, so they do not break
  the "text on a plain ground" rule below.
- **The plain-text part starts with the message**: the header is branding and is left out of it
  (a one-time code stays on the first line).
- **No web font is needed.** The heading asks for the display font and falls back to the system's
  bold italic; Arabic headings are upright (Arabic has no italic) in the Arabic stack.
- **Arabic** mirrors the whole frame: lockup at the right, bars at the left, steps and the who
  row reversed, and the signature reads "… عبر أكاديموريكس".
- **The signature is live text**, not an image: no tile, no wordmark to host, readable in both
  schemes. The first letter of ACADEMORIX is the brand green (volt in dark).

### Send one to yourself (staging)

After `fix/email-dark-light` is deployed to staging (`backend.yml`, and `frontends.yml` for the
landing, which serves the app icon in Academorix's own mail):

1. **All three in the academy's brand, with sample content.** Sign in at
   `https://staging.console.academorix.com` as an owner or admin of the academy, open
   **Settings → Notifications** (`/settings/notifications`), the **Email branding** card, choose the email (Sign-in link, Staff invite,
   Family invite), choose the language, press **Send me a test**. It goes to your own account
   address with `[Test]` in the subject (`POST /notifications/admin/email-branding/test-send`).
2. **A real staff invite.** Console → **People → Staff → Invite**
   (`/people/staff/invite`): enter a second address of yours (a `+tag` address works), pick a
   role, send. Sent by `iam/invites.ts`.
3. **A real family invite.** Console → **People → Athletes**: add an athlete with a guardian
   email that is yours (or add a guardian with your address to an existing athlete). The invite
   is sent when the guardian is linked (`people/athletes.ts`, `people/guardians.ts` →
   `inviteGuardians`). To send it again: the **Families to chase** list → resend
   (`PUT /people/invites/:id/resend`).
4. **A real sign-in link.** Open the staff invite from step 2, press its button, and on the
   sign-in page ask for a sign-in link: it arrives in the academy's brand (the invite names the
   academy). Asking from the plain `https://staging.console.academorix.com/sign-in` gives the
   academy's brand only if your address belongs to exactly one academy, else Academorix's.

Look at each in the client's light and dark mode; the list of clients is under "Light and dark".

### Light and dark

Until 2026-11-11 the emails were light-only and fought the client's dark mode. That day a staff
invite in Zoho Mail's dark mode showed why that fails: Zoho recoloured the text (white academy
name to dark, white button label to dark) but could not recolour the grounds we had locked with a
gradient or left a mid-tone purple, so dark text sat on a dark band and on the button. Emails now
have two schemes and are built to survive a client that recolours them anyway.

**The rule** (enforced by `packages/academorix/emails/src/core/components/__tests__/schemes.test.tsx` on every template):

1. **The inline styles are the light scheme. `components/dark-mode.ts` is the dark scheme.** Both
   are declared (`color-scheme` and `supported-color-schemes` metas, `:root`). The dark scheme
   restyles hooked elements (`ax-*` classes) under `@media (prefers-color-scheme: dark)` and under
   Outlook's `[data-ogsc]` (text) / `[data-ogsb]` (ground) markers. The dark colours are the
   brand's dark theme (`tokens.ts` `dark`, drift-tested against `tokens.css`).
2. **No colour without a hook.** Any element that sets `color`, a background or a border colour
   inline carries an `ax-*` hook (`DARK_HOOK`), so the dark scheme can restyle it. A template that
   adds its own coloured element without one fails the test.
3. **Text sits on a plain ground; images sit on a locked ground.** Text and its ground are both
   plain colours, so a client that recolours an email changes both or neither. An image cannot be
   recoloured, so its ground is locked with a same-colour gradient (`lockedGround`): the academy
   logo's tile (white under a light-ground logo, night under a dark-ground one). The Academorix
   app icon is an opaque image and needs no ground. Never lock a ground under text. The header's
   bars are the one other gradient: texture with no text on it.
   **No dark block in the light scheme** (26 Nov): in Zoho's night mode the locked
   night band showed as a light-grey slab (the owner's report; it looks as if Zoho drops the lock). The light scheme's
   grounds are now the surface, the page and the quiet boxes; only the button is dark (and it is
   held to 4.5:1 after the forced-dark model).
4. **Text on a brand colour is picked from that colour.** `brandOf` takes the academy palette's
   band, button and link colours and chooses black or white text by contrast; it does not trust
   the palette's own foregrounds. Each pair reaches 4.5:1 in light and in dark, and keeps 3:1
   after a forced dark mode (`forcedDark` in `components/contrast.ts`, a model: flip the HSL
   lightness of every colour). A colour that cannot do that as given is shaded to the nearest
   darker or lighter one that can (the #7C3AED button becomes a deeper purple). Links are a
   darker shade of the academy colour in light and a lighter one in dark, 4.5:1 on the sheet,
   the page ground and the note box. The header name, the copy and the footer are plain text on
   the surface: 4.5:1 in both schemes, and 3:1 after the forced-dark model on every light ground.
5. **Nothing depends on an image.** No text is baked into an image and no meaning is carried by a
   background image. The header name and the "by ACADEMORIX" signature are live text; the bars
   are CSS. The only images are the academy logo and, in Academorix's own header, the app icon.
6. **Chips.** In an academy's email the neutral and success kickers wear a soft tint of the
   academy's own colour (as do step numbers and initials), not Academorix's lime or green. Warning and danger keep amber and red; the label always says it in words.
7. **A person's name is a name.** `personName()` (`src/names.ts`): a missing name, an address or
   an address's local part (`akouta66+oryxtest`) is never printed. The staff invite then says
   "Someone at <academy> invited you"; greetings fall back to "Hi,".

**Clients considered, and what each gets:**

| Client | Its dark mode | What it gets |
| --- | --- | --- |
| Apple Mail (macOS), iOS Mail | honours `prefers-color-scheme` and the scheme metas | our dark scheme |
| Outlook.com, Outlook for iOS / Android, new Outlook for Windows | recolours, marks what it changed with `data-ogsc` / `data-ogsb` | our dark scheme through those markers |
| Outlook for Windows (classic, Word engine) | no media queries; recolours on its own | the light scheme, recoloured by Outlook, in the phone layout as a plain column (no card corners). The templates use no VML: the button is React Email's padded link |
| Gmail web | leaves the email light | the light scheme |
| Gmail Android / iOS | partial or full recolouring, no `prefers-color-scheme` | the light scheme, recoloured by Gmail (rules 3 to 5 are for this) |
| Yahoo Mail, AOL | recolours in its apps; drops some head styles | the light scheme, possibly recoloured |
| Zoho Mail | recolours ("night mode") | the light scheme, recoloured (rules 3 to 5); our dark scheme if it also honours the media query |
| Proton Mail | recolours on web and in its apps | the light scheme, possibly recoloured |
| Samsung Mail, Thunderbird, Fastmail, HEY | mostly honour `prefers-color-scheme` | our dark scheme |

**Not verified.** No real mail client was available where this was built. What was checked: the
HTML of every template (contrast in light, in dark and under the forced-dark model, both schemes
declared, hooks complete), and the review sheet in a desktop browser. What was **not** checked in
a real client, and may differ from the table above:

- whether Zoho Mail honours `prefers-color-scheme`, and whether its recolouring matches the model
  (the model reproduces the 2026-11-11 screenshot, nothing more);
- Gmail's Android and iOS recolouring of the button, bars and chips;
- that Outlook.com and the Outlook apps apply the `[data-ogsc]` / `[data-ogsb]` rules as written
  (they rewrite class names and selectors);
- classic Outlook for Windows in its dark theme (whether it keeps a `background-image`);
- Yahoo, AOL, Proton, Samsung Mail and Thunderbird in dark;
- the one-surface frame (26 Nov) in any real client: edge to edge on an iPhone in Zoho, Gmail and
  iOS Mail; the desktop card (the `min-width` query) in Gmail web, Outlook.com and Apple Mail;
  the bars in Gmail, Yahoo and the Outlook apps (expected: no bars in Outlook for Windows); the
  full-width button in Outlook for Windows; and the mirrored Arabic frame;
- an academy logo's locked tile in Zoho's night mode: if Zoho drops the lock (as the night band
  suggests) it may recolour the tile too (a light-ground logo on a darkened tile). The only fix is an
  opaque logo image, which the upload would have to produce.

**Do a real-client pass before calling this done:** send `staff-invite`, `magic-link` (academy
framed), `payment-failed` and `reset-password` (Academorix framed), in English and Arabic, for a
purple and a pale academy, through a rendering service (Litmus or Email on Acid) or to real
inboxes: Zoho web and app, Gmail web / Android / iOS, Apple Mail and iOS Mail, Outlook.com,
Outlook for Windows, Outlook mobile, Yahoo, Proton. Look at each in light and in dark.

**Review sheet:** `packages/academorix/emails/assets/docs/generated/email-schemes.html` shows every
template on a phone (375 px, light) and as the desktop card in light, in dark and under the
forced-dark simulation, for two academy colours. It is
generated by the test and checked for drift; after changing a template run
`UPDATE_EMAIL_SHEET=1 pnpm --filter @academorix/emails exec vitest run src/schemes.test.tsx`.
Open it from the repository (it reads the app icon from `apps/academorix/landing/public/`).

### Whose brand an email wears

An email about one academy wears that academy's brand; an email that is not about one academy
wears Academorix's. The academy is always read on the server (`tenancy.brandingFor`), never taken
from a request.

| Templates | Academy known at send time? | Brand |
| --- | --- | --- |
| `staff-invite`, `family-invite`, `announcement`, `payment-due`, `payment-failed`, `payment-receipt`, `session-change`, `document-request`, `pickup-notice`, `incident-report`, `digest`, `report-digest`, `lead-message`, `marketing-campaign`, `assistant-answer` | always: the sending academy is the tenant of the request or the event | the academy's |
| `magic-link`, `verify-email`, `reset-password` | sometimes: when the link names an invite (`invite=`, or the sign-in page's `next=/invite/accept?token=…` for an invitee signing in to accept), a workspace (`workspace=`, `<slug>.academorix.com`, a verified custom domain) the address belongs to, or the address has exactly one active membership | the academy's when known, else Academorix's |
| `one-time-code`, `account-exists`, `new-sign-in`, `sign-in-attempts`, `factor-changed`, `account-change`, `email-change-code`, `email-change-taken`, `password-breached`, `password-changed`, `data-export-ready` | never: they are about the person's Academorix account, which can span academies | Academorix's |
| `academy-invite`, `trial-reminder`, `lead-received`, `lead-acknowledged` | not applicable: Academorix writing to a founder, an owner, its own team or a website visitor | Academorix's |

Still Academorix-branded although an academy invited the person: someone with a pending invite
and no membership yet who opens the plain sign-in page (not through the invite link) and asks
for a sign-in link. Nothing in that request names the academy, and pending invites cannot be
looked up by address across academies (`staff_invites` is readable only inside its tenant).
Account mail is academy-framed only for an academy entitled to email branding (`frameOf`:
`source === "academy"`); otherwise it keeps the Academorix frame.

### Templates

| Template | Frame | Sent by | For |
| --- | --- | --- | --- |
| `verify-email` | Academorix, or the academy the link names (an invite, or a workspace slug / custom domain the address is a member of), else the only active membership (spec 057 V.14) | `identity/mailer.ts` (`verify_email`) ← Better Auth `sendVerificationEmail` | confirm the address after sign-up |
| `magic-link` | Academorix, or the academy (V.14, as verify-email) | mailer (`magic_link`) ← Better Auth magic link | one-time sign-in link |
| `account-exists` | Academorix | mailer (`account_exists`) ← `signup.ts` | sign-up with a taken address (no enumeration) |
| `reset-password` | Academorix, or the academy (V.14, as verify-email) | mailer (`reset_password`) ← Better Auth `sendResetPassword` | "Forgot password?" link → console `/reset-password?token=…` |
| `new-sign-in` | Academorix | mailer (`new_sign_in`) ← `identity/sign-in-alert.ts` | security alert: a new browser / device |
| `password-breached` | Academorix | mailer (`password_breached`) ← `identity/breach-check.ts` (hourly re-check) | a password accepted while the breach lookup was down was later found breached (spec 044, 5.4) |
| `password-changed` | Academorix | none since ACA-2772 (a password change is an `account-change` mail); kept for its renderer and tests | security alert: the password was set from a reset link (other sessions signed out) |
| `account-change` | Academorix | mailer (`account_change`) ← `identity/account-change.ts` `recordAccountChange`, from the one account-event table (`identity/account-events.ts`) | security alert for every account change (ACA-2772): password changed (signed in or reset), email changed (old and new address), authenticator app on / off, passkey added / removed, backup codes made again, API key created, a session revoked, recovery started / finished, a sign-in from a new country. Names the change, the time (UTC, Latin digits), the device label and the coarse place (the edge country's name in the mail's language), with "This wasn't me" → recovery (Ops for an operator; for the previous address of an email change, the 7-day undo link, ACA-2771); 15 languages; **never a code, a token, a sign-in link or anyone's address**; once per change (claimed in `account_changes`); always sent (mandatory). The look is the existing frame; the security email family's board (ACA-2786 item 6) restyles it |
| `email-change-code` | Academorix | mailer (`email_change_code`) ← `identity/email-change.ts` `startEmailChange` (the person's own request, and an owner's or admin's proposal from `email-change-proposal.ts`) | the code that confirms a new sign-in address (ACA-2771), to the NEW address only: the code in the subject and first line, 15 minutes for the person's own request or 7 days for a proposal (which names the academy); typed by the account itself, signed in, so it never signs anyone in; no link and no address; 15 languages; mandatory |
| `email-change-taken` | Academorix | mailer (`email_change_taken`) ← `identity/email-change.ts` (a change or proposal named an address that already has an account) | tells the owner of the address that someone asked to move another account to it and nothing changed (ACA-2771); the asker is answered as for a free address, so nothing of theirs is in it (no address, name or account); sign-in and reset links; 15 languages; mandatory |
| `academy-invite` | Academorix | `support/academy-invites.ts` `issueAcademyInvite` | an operator invited a founder: the code (body only, never subject / preview), the console academy step, the expiry (the language the operator chose) |
| `trial-reminder` | Academorix | `emailFor()` ← `account.trial_reminder` | the academy's free trial is ending |
| `academy-welcome` | Academorix | `tenancy/signup.ts` (`sendWelcome`, transactional, best effort) | the founder, once the academy is created: finish setup, import, invite staff, console link (from server config) |
| `lead-acknowledged` | Academorix | the landing (built in `apps/academorix/landing/src/functions/forms/acknowledge.function.ts`, sent by `deliver.ts` `acknowledge` after the team email was sent, after the response; same Resend sender `LEADS_FROM`, Reply-To `LEADS_REPLY_TO` → `LEADS_TO`); when the landing hands the lead to the backend instead, `marketing/website-leads.ts` (`sendTransactionalEmail`, Reply-To the team inbox) on the first receipt of the `ref` | the visitor who sent a landing form (demo, DPA, beta; waitlist on the backend): what happens next and the reference, in the page's language (en / ar / ru) — **nothing the visitor typed** (no name, academy, phone or message), no button, no link, no marketing; once per submission, best effort (a failure never fails the lead; logs carry a code only) (NL2) |
| `staff-invite` | academy | `iam/invites.ts` | invite a coach / head coach / front desk (academy's language) |
| `announcement` | academy | `emailFor()` fallback, console announcements, landing lead forms | free-form news |
| `payment-due` | academy | `emailFor()` ← `payments.invoice_issued` / `payment_due` | invoice reminder |
| `payment-failed` | academy | `emailFor()` ← `payments.payment_failed` | failed payment (mandatory) |
| `payment-receipt` | academy | `emailFor()` ← `payments.payment_received` / `refund_decided` / `wallet_credit_added` | receipt, refund decision, credit |
| `session-change` | academy | `emailFor()` ← `schedule.session_changed` / `session_cancelled` | session moved / cancelled |
| `document-request` | academy | `emailFor()` ← `documents.document_expiring` / `document_rejected` / `signature_requested` | documents & forms |
| `pickup-notice` | academy | `emailFor()` ← `safeguarding.pickup_notice` | child collected (mandatory) |
| `incident-report` | academy | `emailFor()` ← `safeguarding.incident_reported` | incident awaiting sign-off — **no child name, no detail** (mandatory) |
| `staff-notice` | academy | `emailFor()` ← `staff.registration_submitted` / `staff.incident_reported_staff` / `staff.approval_requested` / `staff.expense_submitted`; `safeguarding.emergency_alert` / `concern_raised` / `pickup_blocked` / `late_pickup` / `welfare_check` / `concern_update` | staff: a registration, an approval or an expense waits for review; an incident was reported for a session; a safeguarding notice (also to the guardians it concerns) — **kind only, no child name, no detail** (the incident and safeguarding notices are mandatory) |
| `event-notice` | academy, or Academorix for account mail | `emailFor()` ← `account.trial_ended` / `subscription_payment_failed` / `operator_action` / `closure_update` / `role_changed` / `organization_member_changed` / `requirement_requested`, `payments.dispute_opened` / `invoice_voided` / `plan_cancelled` / `membership_paused` (`eventNoticeOf` in `notifications/core.ts`); identity sends `account_deletion_requested` / `account_erased` directly (`identity/account-deletion-mail.ts`) | one plain notice (kicker, heading, body, optional one-line summary, one button) in en / ar / ru; **system values only** (plan key, date, amount, role key), never typed text or a child's name |
| `registration-notice` | academy | `people/crm/registrations.ts` (transactional, best effort) | the guardian: request received (also from the public link, no account); declined when the guardian has no account — **no child name, no reason** |
| `new-message` | academy | `emailFor()` ← `messages.message` / `messages.mention` | a member with no push device: "you have a new message" + link — **never the sender, subject, text or an attachment name**; at most one per thread per hour |
| `membership-suspended` | academy | `emailFor()` ← `payments.membership_suspended` (commerce `suspension.ts`) | the payer: membership on hold for an unpaid invoice, sessions cancelled (mandatory, no child name) |
| `staff-task` | academy | `emailFor()` ← `staff.clearance_due` (spec 054 B5; the template also knows approval, expense, registration and incident, which `staff-notice` sends) | kind-only staff task — **no child name, amount or detail** |
| `digest` | academy | `notifications/core.ts` `sendDigests()` | daily digest |
| `report-digest` | academy | `notifications/wiring.ts` | scheduled report |
| `assistant-answer` | academy | `insights/assistant/channels/fallback.ts` (rendered there; the email channel sends it, ACA-2738) | an Assistant answer by email (ACA-2731): the answer's lines from the channel kit (`@academorix/domain` `ai-channel-forms.ts`; a child by first name only, no guide or message draft), the next steps as links that re-check the person, the conversation's link; an answer whose words carry a contact detail or a special-category term is held and the email says to open Academorix. The subject and preheader are the template's own words, **never a name or any of the answer** |
| `lead-message` | academy | `notifications/lead-messages.ts` ← `people.lead-message-requested` | CRM "Message leads" (email channel) |
| `marketing-campaign` | academy | `emailFor()` ← `marketing.promotion` (spec 048, `services/academorix/marketing` dispatcher) | a campaign email to a guardian / adult athlete who opted in — unsubscribe link + `List-Unsubscribe` / one-click POST; from-name "<academy> via Academorix" |

### Gmail highlights (email markup)

A template can put schema.org JSON-LD in the head of its HTML part (`markup` on `Layout`, one `<script type="application/ld+json">` per object; the plain-text part never carries it). The builders live in `packages/academorix/emails/src/core/components/markup.ts`; there is one email system and no fork.

| Markup | Where it is attached today | Not attached yet |
| --- | --- | --- |
| `EmailMessage` + `ViewAction` | `academy-invite`, `document-request`, `family-invite`, `payment-due`, `session-change`, `staff-invite`: only where the button opens the exact page | never a `ConfirmAction` (it needs an HTTP action endpoint) |
| `Invoice` (`invoiceMarkup`, `invoiceMarkupFor`) | `payment-due` and `payment-failed` (`PaymentDue`), `payment-receipt` kind `payment` (`PaymentComplete`; `PaymentDue` for the balance after a part payment) | refunds and wallet credit carry none |
| `EventReservation` (`eventReservationMarkup`) | no email: booking confirmations (`schedule.booking_confirmed`) are in-app + push | build the template first |
| `Order` (`orderMarkup`), `ParcelDelivery` (`parcelDeliveryMarkup`) | no email: shop order updates (`payments.order_updated`) are in-app + push, and no shipping email exists | build the templates first |

Rules: no person and no child data in any markup (the builders have no field for a name, email, phone, birth date or a person's address; `EventReservation` leaves out `underName` for that reason; a `ParcelDelivery` carries a delivery address only when it is the academy's own collection point). Money is integer minor units plus an ISO currency (`InvoiceFacts`, filled by `notifications/core.ts` from the notification's `amountMinor` / `currency`), written as a decimal string by the currency's exponent through integers; the visible text keeps `formatMoney`. Every value is locale-independent, so English and Arabic carry the same Invoice. `src/__tests__/emails.test.tsx` asserts presence, valid JSON-LD, the type and its required fields, and that no person or child field reaches any template's markup. Gmail shows a highlight only for a sender registered with Google (an owner step, ACA-2874 item 4); until then the markup is ignored, which is harmless. Check a rendered email in Google's Email Markup Tester (a manual owner check).

### Language

- **Every template is written in all fifteen languages** (en, ar, hi, ur, bn, ml, fil, fa, ru, zh-Hans, fr,
  es, pt-BR, de, tr): each copy table is a `FullCopy`, so a missing language is a type error, never an
  English fallback. ar, ur and fa render right to left (ACA-2072).
- **Account mail** (identity mailer): the request's language (sign-up / reset form) → the account's
  saved `user.locale` (set at account creation from the sign-up's language) → English.
- **Notification mail** (`emailRecipient()` in `notifications/core.ts`): the guardian's chosen
  language for this academy (people `guardian_links.communication.language`, via
  `people.contactLanguages`) → the account's `user.locale` (`identity.contacts`) → the academy's
  `defaultLocale` (`tenancy.tenantSummaries`) → English. Report digests use the same lookup.
- **Staff invites and lead messages**: the academy's `defaultLocale` → English.
- **Website lead acknowledgement**: the language of the page the form was sent from (`/ar/…`, `/ru/…`,
  else English; the landing's `X-Page-Locale` header, else the Referer path).

## Flows

- **Password reset.** `POST /identity/password/forgot` (public, `sensitive`, 10/h per IP + 3/h per
  address, same answer for every address; Better Auth also mitigates timing) → Better Auth
  `requestPasswordReset` → `sendResetPassword` emails `<consoleUrl>/reset-password?token=…` (always
  the console origin, checked with `isTrustedCallbackURL`; token valid 60 minutes, single use) →
  `POST /identity/password/reset` (public, `sensitive`, 20/h per IP) sets the password and signs
  out every other session. UI: console `/forgot-password` + `/reset-password` ("Forgot password?"
  on `/sign-in`), mobile `forgot-password` form sheet from sign-in (request only — the link opens
  the console). Hooks: `useRequestPasswordReset`, `useResetPassword` (`@academorix/api/react`).
- **New-sign-in alert.** Better Auth `databaseHooks.session.create.after` → `noteSignIn()`: the
  user agent is reduced to a coarse label (browser family + OS, no versions) and stored only as an
  HMAC (keyed by `BetterAuthSecret`) in `identity.known_devices` — never the raw UA or an IP. The
  first device is remembered silently; a new device of a verified account gets `new-sign-in`.
- **Emitters** (already in place): documents (`services/care/documents/src/modules/documents/actions/api.action.ts`: rejected, signature
  requested; expiry reminders via `expiryReminderIntents`), safety (`services/care/safety/src/modules/session_safety/actions/coach.action.ts`:
  pickup completed, incident reported) → `notifications.emitIntents`. Their payloads now carry the
  child's first name / document label / local time the emails need (incident: ids only).
- **Pilot notices (gaps audit, 2026-11-11).** Academy created → `academy-welcome` to the founder
  (`tenancy/signup.ts`). Registration submitted → `staff.registration_submitted` (in-app + email) to
  the `registrations.review` holders whose grant covers the request's scope, and `registration-notice`
  to the guardian, public link included (`people/crm/registration-notices.ts`); declined with no
  account → `registration-notice` to the guardian. A moved or cancelled session also notifies the
  session's coaches (in-app + push, `notifications/subscriptions.ts`). A new message emails a member
  only when they have no push device, at most once per thread per hour, and only as `new-message`
  ("you have a new message" + link: never the sender, subject, text or an attachment name; an
  academy's copy override can't replace it). An incident report notifies the welfare lead and the
  head coach (`staff.incident_reported_staff`, mandatory, push + email, no child name, no detail;
  `care/safety/incident-staff.ts`). A membership suspended for non-payment tells the payer once
  (`payments.membership_suspended`, mandatory email + push, `commerce/entitlements/suspension.ts`).
  Setup-mode academies still hold family delivery; staff notices are never held.
- **CRM lead messages.** `people.messageLeads` gates consent (`contactBlocker`: marketing needs a
  recorded opt-in, a lost lead gets no service mail) and publishes `lead-message-requested`;
  `notifications-lead-messages` renders `lead-message` per lead with an address (Resend
  idempotency key per message × lead). WhatsApp stays the unavailable-channel stub.

## Adding an email

1. Add `packages/academorix/emails/src/core/emails/<name>.tsx`: a props interface (pre-formatted strings + optional
   `locale`), a `bilingual({ en: {...}, ar: {...} })` copy table, `export const subject`, the default
   component built from `Layout` + the parts in `components/parts.tsx` (no ad-hoc colours or type
   sizes), and `PreviewProps`.
2. Register it in `src/index.ts` (`EmailTemplates`, `EMAIL_TEMPLATES`, `SUBJECTS`, exports). The
   test suite renders every template in EN and AR automatically; add assertions for anything
   special (mandatory copy, PII that must never appear).
3. Notification email? Set `emailTemplate` in `services/platform/notifications/src/modules/notifications/functions/templates.function.ts` and add a case
   to `emailFor()` in `services/platform/notifications/src/modules/notifications/services/core.service.ts` that maps the intent's `data` to props
   (always pass `locale`). Account email? Add a kind to `services/id/identity/src/modules/identity/services/mailer.service.ts`.
4. Preview: `pnpm --filter @academorix/emails preview` (port 3300). Never put a secret, a real
   address or a real link in `PreviewProps`.

### Notification gaps audit, second pass (2026-11-11)

Every "Should" and most "Later" rows of `.claude/worktrees/NOTIFICATION-GAPS-2026-11-11.md` now tell
someone. Pure builders live in `packages/academorix/domain/src/core/onboarding/gap-intents.ts`; the per-kind channel
cap in `notification-policy.ts` (in-app always; push for time-sensitive; email only for financial /
legal / account matters and kinds with their own template; never email for the new special-category
kinds, `DETAIL_FREE_KINDS`).

**The cap lists only the kinds this pass added.** A kind that existed before has no row and keeps
what it had: the preferences matrix (and a per-child opt-in) decides, safeguarding and
account-security notices are forced on in-app + push + email, and SMS / WhatsApp go out for an
academy that set them up and a member who turned them on. Never add a row for an older kind: it
takes a channel away from people who have it today (`gap-intents.test.ts` pins the list).

The mandatory email of a safeguarding notice (`emergency_alert`, `concern_raised`,
`pickup_blocked`, `late_pickup`, `welfare_check`, `concern_update`) is the kind-only `staff-notice`:
no child's name, no time, no count, none of the alert's text, no preferences link, and an academy
cannot replace its wording (`NO_EMAIL_OVERRIDE`). The detail stays in the app.

| Event | Who | Channels | Wired in |
| --- | --- | --- | --- |
| Trial ended | billing managers | in-app + email | `tenancy/plans.ts` sweep → `tenancy.account-notice` |
| First failed subscription payment | billing managers | in-app + email | `tenancy/billing.ts` webhook → `account-notice` |
| Operator: trial extended / plan changed / credit / live | owners | in-app + email | `tenancy/ops.ts` → `account-notice` |
| Academy closure started / cancelled | owners + admins | in-app + email | `tenancy.tenant-erasure-requested` → `notifications/account-notices.ts` |
| Account deletion requested / erased | the member | email | `identity/account-deletion*.ts`, `account-erase-job.ts` |
| Role granted / changed / revoked | the staff member | in-app + email | `iam/api.ts` (never when they did it themselves) |
| Staff invite accepted | the inviter | in-app | `iam/invites.ts` |
| Approval requested / decided | approvers whose grant covers the request's scope (the academy root for a tenant-wide one) / the requester; never the person who acted | in-app + push (+ email for requested) | `front-desk/approvals.ts`, `approval-notices.ts` |
| Private session requested … no-show | guardian + coach, not the actor | in-app + push | `scheduling.private-booking-changed` → `notifications/scheduling-notices.ts` |
| Seat booked / given back | guardians | in-app + push | `scheduling.session-booking-changed` → same file |
| Chargeback opened | finance staff (`disputes.manage`) | in-app + push + email | `commerce.commerce-notice` → `notifications/money-notices.ts` |
| Invoice voided; plan cancelled; membership paused | the payer | in-app + email | `invoice-changed` / `commerce-notice` |
| Return-to-play step / clearance | guardians + coaches | in-app + push, status word only | `safety/rtp-notices.ts` |
| Assessment published | guardians + the athlete | in-app + push | `development.card-updated` → `notifications/development-notices.ts` |

Family notices go through `deliverIntent`, so an academy in setup mode or a sandbox reaches families
in-app only. Not built: the staff-invite expiry reminder (needs a cross-tenant sweep in iam) and a
family invite on SMS / WhatsApp (invites exist only for email and paper: no number is stored).

## Open

Open work: `cbc6fc6270:docs/history/REMAINING-TASKS.md` rows 2.36 (`marketing.promotion`, lead reply-to + unsubscribe; a signed-in `/change-password` alert),
1.15 and 11.15 (DMARC reports, Postmaster, BIMI — owner steps in `apps/academorix/docs/src/internal/runbooks/email-deliverability.md`; one-click unsubscribe is done), 15.38 and 18.4 (Resend webhook secret + endpoint,
production key), 9.7 (native Arabic review).
