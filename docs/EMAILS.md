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
| `academy-welcome` | Academorix | `tenancy/signup.ts` (`sendWelcome`, transactional, best effort) | the founder, once the academy is created: finish setup, import, invite staff, console link (from server config) |
| `staff-invite` | academy | `iam/invites.ts` | invite a coach / head coach / front desk (academy's language) |
| `announcement` | academy | `emailFor()` fallback, console announcements, landing lead forms | free-form news |
| `payment-due` | academy | `emailFor()` ← `payments.invoice_issued` / `payment_due` | invoice reminder |
| `payment-failed` | academy | `emailFor()` ← `payments.payment_failed` | failed payment (mandatory) |
| `payment-receipt` | academy | `emailFor()` ← `payments.payment_received` / `refund_decided` / `wallet_credit_added` | receipt, refund decision, credit |
| `session-change` | academy | `emailFor()` ← `schedule.session_changed` / `session_cancelled` | session moved / cancelled |
| `document-request` | academy | `emailFor()` ← `documents.document_expiring` / `document_rejected` / `signature_requested` | documents & forms |
| `pickup-notice` | academy | `emailFor()` ← `safeguarding.pickup_notice` | child collected (mandatory) |
| `incident-report` | academy | `emailFor()` ← `safeguarding.incident_reported` | incident awaiting sign-off — **no child name, no detail** (mandatory) |
| `staff-notice` | academy | `emailFor()` ← `staff.registration_submitted` / `staff.incident_reported_staff` / `staff.approval_requested` / `staff.expense_submitted` | staff: a registration, an approval or an expense waits for review; an incident was reported for a session — **kind only, no child name, no detail** (the incident notice is mandatory) |
| `event-notice` | academy, or Academorix for account mail | `emailFor()` ← `account.trial_ended` / `subscription_payment_failed` / `operator_action` / `closure_update` / `role_changed` / `organization_member_changed`, `payments.dispute_opened` / `invoice_voided` / `plan_cancelled` / `membership_paused` (`eventNoticeOf` in `notifications/core.ts`); identity sends `account_deletion_requested` / `account_erased` directly (`identity/account-deletion-mail.ts`) | one plain notice (kicker, heading, body, optional one-line summary, one button) in en / ar / ru; **system values only** (plan key, date, amount, role key), never typed text or a child's name |
| `registration-notice` | academy | `people/crm/registrations.ts` (transactional, best effort) | the guardian: request received (also from the public link, no account); declined when the guardian has no account — **no child name, no reason** |
| `new-message` | academy | `emailFor()` ← `messages.message` / `messages.mention` | a member with no push device: "you have a new message" + link — **never the sender, subject, text or an attachment name**; at most one per thread per hour |
| `membership-suspended` | academy | `emailFor()` ← `payments.membership_suspended` (commerce `suspension.ts`) | the payer: membership on hold for an unpaid invoice, sessions cancelled (mandatory, no child name) |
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

### Notification gaps audit, second pass (2026-11-11)

Every "Should" and most "Later" rows of `.claude/worktrees/NOTIFICATION-GAPS-2026-11-11.md` now tell
someone. Pure builders live in `packages/academorix/domain/src/gap-intents.ts`; the per-kind channel
cap in `notification-policy.ts` (in-app always; push for time-sensitive; email only for financial /
legal / account matters and kinds with their own template; never email for special-category kinds,
`DETAIL_FREE_KINDS`).

| Event | Who | Channels | Wired in |
| --- | --- | --- | --- |
| Trial ended | billing managers | in-app + email | `tenancy/plans.ts` sweep → `tenancy.account-notice` |
| First failed subscription payment | billing managers | in-app + email | `tenancy/billing.ts` webhook → `account-notice` |
| Operator: trial extended / plan changed / credit / live | owners | in-app + email | `tenancy/ops.ts` → `account-notice` |
| Academy closure started / cancelled | owners + admins | in-app + email | `tenancy.tenant-erasure-requested` → `notifications/account-notices.ts` |
| Account deletion requested / erased | the member | email | `identity/account-deletion*.ts`, `account-erase-job.ts` |
| Role granted / changed / revoked | the staff member | in-app + email | `iam/api.ts` (never when they did it themselves) |
| Staff invite accepted | the inviter | in-app | `iam/invites.ts` |
| Approval requested / decided | approvers / the requester | in-app + push (+ email for requested) | `front-desk/approvals.ts` |
| Private session requested … no-show | guardian + coach, not the actor | in-app + push | `scheduling.private-booking-changed` → `notifications/scheduling-notices.ts` |
| Seat booked / given back | guardians | in-app + push | `scheduling.session-booking-changed` → same file |
| Chargeback opened | finance staff (`disputes.manage`) | in-app + email | `commerce.commerce-notice` → `notifications/money-notices.ts` |
| Invoice voided; plan cancelled; membership paused | the payer | in-app + email | `invoice-changed` / `commerce-notice` |
| Return-to-play step / clearance | guardians + coaches | in-app + push, status word only | `safety/rtp-notices.ts` |
| Assessment published | guardians + the athlete | in-app + push | `development.card-updated` → `notifications/development-notices.ts` |

Family notices go through `deliverIntent`, so an academy in setup mode or a sandbox reaches families
in-app only. Not built: the staff-invite expiry reminder (needs a cross-tenant sweep in iam) and a
family invite on SMS / WhatsApp (invites exist only for email and paper: no number is stored).

## Open

Open work: `REMAINING-TASKS.md` rows 2.36 (`marketing.promotion`, lead reply-to + unsubscribe; a signed-in `/change-password` alert),
1.15 and 11.15 (DMARC reports, Postmaster, BIMI — owner steps in `docs/runbooks/email-deliverability.md`; one-click unsubscribe is done), 15.38 and 18.4 (Resend webhook secret + endpoint,
production key), 9.7 (native Arabic review).
