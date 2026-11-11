# Email inventory

Every email Academorix sends: who sends it, how it is built, and what is still open.
Provider: **Resend** (`ResendApiKey` — Encore secret for the backend, Worker secret for the
landing). Domain `academorix.com` is verified. Local dev without a key → Mailpit (`localhost:8025`);
`encore test` → skipped (no network).

Senders:

| From | Used by | Defined in |
| --- | --- | --- |
| `Academorix <notifications@academorix.com>` | every backend email | `services/platform/notifications/channels.ts` (`EMAIL_FROM`) |
| `forms@academorix.com` (`LEADS_FROM`) → `hello@academorix.com` (`LEADS_TO`) | landing lead forms | `apps/web/lib/forms/deliver.ts` |

All backend sends go through one function, `sendEmail()` in `services/platform/notifications/channels.ts`
(Resend idempotency key per send). Account emails and staff invites reach it through the internal
endpoint `notifications.sendTransactionalEmail` (`sensitive: true` — it carries sign-in links).

## One system: `@academorix/emails`

Every email is a React Email template in `packages/academorix/emails/src/emails/`, rendered with
`renderEmail(name, props)` → `{ subject, html, text }` (the plain-text part is always present).

- **One frame** (`components/layout.tsx`): paper page, night header band with the volt rule, white
  sheet with a keyline, footer on the paper ground. Light-only (`color-scheme: light`, explicit
  `bgcolor` on every ground) so forced dark modes invert a whole palette, never half of one.
  - **Academy mail** (`academy: { name, logoUrl }`): the academy's crest + name in the band; footer
    = "Manage notifications" (or why the email is mandatory), "Sent by Academorix on behalf of …",
    then "Powered by" + the Academorix wordmark.
  - **Academorix mail** (`academy: null` — account, security, plan): the Academorix wordmark in the
    band; footer = why it was sent + the legal line (privacy link).
- **Academy branding (#65)**: every academy email takes its frame from tenancy's one branding
  read (`tenancy.brandingFor` → `emailFrameOf` / `emailAcademy`, never a request field): the logo
  pair (the band is always dark, so the logo for dark backgrounds goes on it untiled, else the
  light logo on a white tile), the academy palette on the band, keyline, **button and links**
  (`components/brand.ts`, contrast-checked by `@academorix/theming/email`; the Outlook dark-mode
  sheet is generated in the same colours), the academy name in the account mails' subject and
  title ("Sign in to Kouta's"), and a footer with the academy's address, phone, contact email,
  website and social links (settings `branding.email.address` / `.phone` / `.contactEmail` /
  `.website` / `.socials`, Settings → Branding) above a small "Powered by Academorix".
  Preview + "Send me a test" for sign-in link, invites, reset, verify, invoice, receipt and
  session change: Settings → Notifications → Email branding
  (`GET /notifications/admin/email-branding/preview`, `POST …/email-branding/test-send`, to the
  caller only).
- **One set of body parts** (`components/parts.tsx`): `Title`, `Paragraph`, `Facts`, `Cta` (the one
  button: volt, graphite keyline; danger tone only for a failed payment), `LinkFallback` (the link
  spelled out for clients that strip buttons), `Note`, `InlineLink`, `Small`.
- **Tokens** from `@academorix/brand/tokens.css` as hex (`tokens.ts`, drift-tested). Fonts: Barlow
  with email-safe fallbacks; Arabic uses the Tajawal → Segoe UI → Tahoma stack.
- **English + Arabic in every template** (`locale: "en" | "ar"`; Arabic is RTL, `lang`/`dir` set,
  `Facts` and tables align to the reading edge). Subjects, preheaders and frame copy are translated.
- **Preheader** on every email (`preview`).
- Brand images (absolute URLs, served by the landing from `apps/web/public/brand/email/`):
  `wordmark-en-light-2x.png`, `wordmark-ar-light-2x.png` (footer, on paper) and
  `wordmark-en-dark-2x.png` (header band, rendered from `brand/wordmark.dark.svg`). **They show
  once the landing is deployed** — until then clients show the alt text. No `@` in a file name:
  on Cloudflare Workers `@2x.png` answers 307 → `%402x.png`, which some email image proxies
  don't follow.
  - The old `wordmark-*@2x.png` files stay as copies for one release so emails already sent keep
    their logo — **remove the @2x copies after 2026-11-03**.
- Dark mode: light-only (`color-scheme: light only` meta + `:root`); Outlook's recolouring is
  undone by `src/components/dark-mode.ts` (`[data-ogsc]` / `[data-ogsb]` overrides and a
  same-colour gradient on the night header and the volt button).

### Templates

| Template | Frame | Sent by | For |
| --- | --- | --- | --- |
| `verify-email` | Academorix, or the academy the link names (an invite, or a workspace slug / custom domain the address is a member of), else the only active membership (spec 057 V.14) | `identity/mailer.ts` (`verify_email`) ← Better Auth `sendVerificationEmail` | confirm the address after sign-up |
| `magic-link` | Academorix, or the academy (V.14, as verify-email) | mailer (`magic_link`) ← Better Auth magic link | one-time sign-in link |
| `account-exists` | Academorix | mailer (`account_exists`) ← `signup.ts` | sign-up with a taken address (no enumeration) |
| `reset-password` | Academorix, or the academy (V.14, as verify-email) | mailer (`reset_password`) ← Better Auth `sendResetPassword` | "Forgot password?" link → console `/reset-password?token=…` |
| `new-sign-in` | Academorix | mailer (`new_sign_in`) ← `identity/sign-in-alert.ts` | security alert: a new browser / device |
| `password-breached` | Academorix | mailer (`password_breached`) ← `identity/breach-check.ts` (hourly re-check) | a password accepted while the breach lookup was down was later found breached (spec 044, 5.4) |
| `password-changed` | Academorix | mailer (`password_changed`) ← Better Auth `onPasswordReset` | security alert: the password was set from a reset link (other sessions signed out) |
| `academy-invite` | Academorix | `support/academy-invites.ts` `issueAcademyInvite` | an operator invited a founder: the code (body only, never subject / preview), the console academy step, the expiry (the language the operator chose) |
| `trial-reminder` | Academorix | `emailFor()` ← `account.trial_reminder` | the academy's free trial is ending |
| `staff-invite` | academy | `iam/invites.ts` | invite a coach / head coach / front desk (academy's language) |
| `announcement` | academy | `emailFor()` fallback, console announcements, landing lead forms | free-form news |
| `payment-due` | academy | `emailFor()` ← `payments.invoice_issued` / `payment_due` | invoice reminder |
| `payment-failed` | academy | `emailFor()` ← `payments.payment_failed` | failed payment (mandatory) |
| `payment-receipt` | academy | `emailFor()` ← `payments.payment_received` / `refund_decided` / `wallet_credit_added` | receipt, refund decision, credit |
| `session-change` | academy | `emailFor()` ← `schedule.session_changed` / `session_cancelled` | session moved / cancelled |
| `document-request` | academy | `emailFor()` ← `documents.document_expiring` / `document_rejected` / `signature_requested` | documents & forms |
| `pickup-notice` | academy | `emailFor()` ← `safeguarding.pickup_notice` | child collected (mandatory) |
| `incident-report` | academy | `emailFor()` ← `safeguarding.incident_reported` | incident awaiting sign-off — **no child name, no detail** (mandatory) |
| `digest` | academy | `notifications/core.ts` `sendDigests()` | daily digest |
| `report-digest` | academy | `notifications/wiring.ts` | scheduled report |
| `lead-message` | academy | `notifications/lead-messages.ts` ← `people.lead-message-requested` | CRM "Message leads" (email channel) |
| `marketing-campaign` | academy | `emailFor()` ← `marketing.promotion` (spec 048, `services/comms/marketing` dispatcher) | a campaign email to a guardian / adult athlete who opted in — unsubscribe link + `List-Unsubscribe` / one-click POST; from-name "<academy> via Academorix" |

### Language

- **Account mail** (identity mailer): the request's language (sign-up / reset form) → the account's
  saved `user.locale` (set at account creation from the sign-up's language) → English.
- **Notification mail** (`emailRecipient()` in `notifications/core.ts`): the guardian's chosen
  language for this academy (people `guardian_links.communication.language`, via
  `people.contactLanguages`) → the account's `user.locale` (`identity.contacts`) → the academy's
  `defaultLocale` (`tenancy.tenantSummaries`) → English. Report digests use the same lookup.
- **Staff invites and lead messages**: the academy's `defaultLocale` → English.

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
- **Emitters** (already in place): documents (`services/care/documents/api.ts`: rejected, signature
  requested; expiry reminders via `expiryReminderIntents`), safety (`services/care/safety/coach.ts`:
  pickup completed, incident reported) → `notifications.emitIntents`. Their payloads now carry the
  child's first name / document label / local time the emails need (incident: ids only).
- **CRM lead messages.** `people.messageLeads` gates consent (`contactBlocker`: marketing needs a
  recorded opt-in, a lost lead gets no service mail) and publishes `lead-message-requested`;
  `notifications-lead-messages` renders `lead-message` per lead with an address (Resend
  idempotency key per message × lead). WhatsApp stays the unavailable-channel stub.

## Adding an email

1. Add `packages/academorix/emails/src/emails/<name>.tsx`: a props interface (pre-formatted strings + optional
   `locale`), a `bilingual({ en: {...}, ar: {...} })` copy table, `export const subject`, the default
   component built from `Layout` + the parts in `components/parts.tsx` (no ad-hoc colours or type
   sizes), and `PreviewProps`.
2. Register it in `src/index.ts` (`EmailTemplates`, `EMAIL_TEMPLATES`, `SUBJECTS`, exports). The
   test suite renders every template in EN and AR automatically; add assertions for anything
   special (mandatory copy, PII that must never appear).
3. Notification email? Set `emailTemplate` in `services/platform/notifications/templates.ts` and add a case
   to `emailFor()` in `services/platform/notifications/core.ts` that maps the intent's `data` to props
   (always pass `locale`). Account email? Add a kind to `services/platform/identity/mailer.ts`.
4. Preview: `pnpm --filter @academorix/emails preview` (port 3300). Never put a secret, a real
   address or a real link in `PreviewProps`.

## Open

Open work: `REMAINING-TASKS.md` rows 2.36 (`marketing.promotion`, lead reply-to + unsubscribe; a signed-in `/change-password` alert),
1.15 and 11.15 (DMARC reports, Postmaster, BIMI — owner steps in `docs/runbooks/email-deliverability.md`; one-click unsubscribe is done), 15.38 and 18.4 (Resend webhook secret + endpoint,
production key), 9.7 (native Arabic review).
