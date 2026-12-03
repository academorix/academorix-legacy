# support — agent notes

- Support power lives only in `operator_roster`. Never derive the Operator Flag from a tenant
  role, never grant it through iam, never add an endpoint that changes the roster from outside
  `internal.ts` (`addOperator` / `removeOperator`, roster capability, logged in
  `operator_roster_changes`). The one exception is `ops-bootstrap.ts` (ACA-2142): the first operators come from the
  `OpsBootstrapOperators` secret, once, on a roster that is empty and was never used; a request with no caller is
  always refused. Capabilities (none implies another; `authority.ts` names what each
  carries): `support` (academy notes, suspend / reinstate, go-live, owner email, access request,
  tickets, entering a Support Grant, academy invites, dead-letter retry, registration kit put-back retry), `platform_config` (global,
  per-academy and per-user flag writes, the platform banner, platform-scope settings), `billing`
  (plan, trial, credit, founding offer, unpaid hold, billing-country review, an academy's
  add-on grants: `ops-add-ons.ts`, ACA-2501), `releases`
  (minimum / force-update versions), `roster`, `verification_review` (the verification review
  console reads it through `operatorCapabilities`), `website_content` (the websites' words catalogue, starter
  templates, policy templates and the native readers' records, served by marketing under `/marketing/ops/*`
  after `operatorCapabilities`, ADR 0050 section 5; making words live needs a fresh second factor).
- Migration 7 gave every operator who held `support` both `platform_config` and `billing`, one
  `operator_roster_changes` row each (`changed_by` NULL), so nobody lost access silently. They
  keep both until a roster holder prunes them on the Operators screen: until then `support` alone
  still writes flags and billing for those people. Never edit migration 7; prune through the
  roster. Changes to the roster apply to the very next request (capabilities are read per call).
- Sensitive operator writes (flags, banner, releases, plan / trial / credit, roster, entering a
  grant, suspend / reinstate) need a second factor proved in the last 10 minutes, asked AFTER the
  capability check (`operatorWith(cap, { stepUp: true })`, `operator_step_up_required`), and a
  10–500 character reason. A new operator write names its capability and decides on step-up in its
  PR; one with only `operatorFor(true)` (support, no step-up) is for low-stakes notes, not for
  anything that changes platform behaviour, money or what a member sees. A low-stakes write that
  an operator might want to confirm goes through `operatorWithStepUpPolicy(<action>)` and is added
  to `STEP_UP_OPTIONAL_ACTIONS` (step-up-actions.ts): the step-up policy setting then decides.
- The operator trail (`operator_tenant_log`, `operator_roster_changes`) and the platform change
  tables are append-only in the database (UPDATE / DELETE / TRUNCATE are refused by trigger,
  migration 8). Nothing may purge or edit them; tenant erasure never touches the trail. Where an
  action also writes the academy's audit record, write the audit record FIRST and the trail row
  after it, catching a trail failure (`enterGrant`, `exitSession`, settings, verification): a
  trail error must never leave an action done without its audit row.
- The Change history (`GET /support/operator/change-history`) reads flags, settings, platform
  changes and the trail. Its `trail` source needs `roster`; its `flags` source hides user-layer
  rows (which account has which preview) from an operator without `platform_config`, like
  `GET /support/operator/users/:userId/flags`.
- Every operator action (operator lists, enter, roster changes) goes through
  `requireOperatorFlag` / `operatorFactorSatisfied` (policy.ts): the Operator Flag AND a second
  factor on this sign-in (`AuthData.secondFactor` — TOTP, backup code or passkey, stamped on the
  session by identity's `second-factor.ts`). Fail closed; never relax it per academy or per env.
  The console reads the answer as `GET /support/session` → `operatorFactor`.
- An Impersonation Session is minted ONLY under an open Support Grant: `POST /support/grants/:id/enter`
  (console) or `POST /support/operator/sessions` (Ops, ACA-2638) open it, and identity's internal
  `impersonate` mints the member token only from `enterGrant` or `POST /support/sessions/:id/resume`
  (the operator's OWN open session under a still-active grant; anyone else's answers `not_found`). Do not
  enable Better Auth's `admin` plugin: its "any admin can impersonate anyone" routes bypass the grant.
- Support sessions in Ops (ACA-2638, ported by ACA-3951: `src/modules/support_access/actions/ops-sessions.action.ts`,
  rules in `services/platform/service-kit/support-sessions.ts`):
  `GET /support/operator/sessions` (last 30 days, Active / Ended / Expired, page COUNTS only) and
  `GET /support/operator/sessions/:id` ("What the academy sees": the pages opened, medical and
  safeguarding routes ALWAYS redacted for operators) need the Operator Flag + second factor. Starting a
  session from Ops (`support` + fresh second factor + reason; 30, 60 or 240 minutes, never past the
  grant; the academy's audit row carries the reason, the grantor is notified), continuing it in the
  console (`resume`) and `POST /support/operator/sessions/export` (CSV, the trail row with the count is
  written BEFORE the file leaves; never values in the trail) are refused with `support_ops_sessions_off`
  while the platform flag `support.opsSessions` is off (HIGH, OFF in production). Ops never holds a
  member token: it links the console's `/operator?session=<id>`, which asks `resume` in its own tab. A
  session's own end (shorter than its grant) ends only that session (`endOneSession`), never the
  others under the grant.
- `withPrivileged` (bypass clause) is used only by cross-academy operator paths: the expiry sweep,
  the operator's open-grants list (plus `anyGrantPrivileged` for "enter") and the operator ticket
  queue / ticket lookup (tickets.ts; writes then go through `withTenant` of the ticket's academy), and account erasure
  (`account-erasure.listener.ts`, ACA-3116: an ids-only read of the academies where the member has support rows, then
  every delete and clear inside that academy's `withTenant`). Every other read of
  `support_grants` / `support_tickets` goes through `withTenant(AuthData)`.
- The ops console MVP (`operator-console.ts`, feedback #62): academy page, account actions
  (trial, plan, credit, owner verification email, support-access REQUEST), leads, flags, the
  platform banner, health. Reads need the Operator Flag + second factor; writes also need the
  roster's `support` capability, a 10–500 character reason and an Idempotency-Key, and land in
  the academy's audit log AND `operator_tenant_log`. It never reads member / athlete records:
  looking inside an academy needs a Support Grant the owner gives (the operator can only ask).
- Add-on grants (`ops-add-ons.ts`, ACA-2501): an operator grants an add-on from Ops (source `operator`, or
  `contract` for a signed order form) or ends a grant Ops made, through tenancy's internal
  `/internal/tenancy/add-ons/start` and `/end`. Roster `billing`, a fresh second factor, a reason and an
  Idempotency-Key; the request is in the trail before tenancy commits, then the academy's audit log gets
  `add_on.granted` / `add_on.grant_ended` with the reason. What may be granted or ended is the pure rule in
  `ops-add-ons-rule.ts`: only `OPS_GRANTABLE_ADD_ONS` (the own domain), never while it runs, never where the
  plan includes it; an end only for an `operator` / `contract` stretch, passed to tenancy as `sources` so a
  purchase is never ended from Ops (its Stripe subscription would keep charging). Never add a price here.
- `GET /support/operator/tenants/:id/payments` (row 20.19) is the one READ that needs the
  roster's `support` capability: the academy's live Stripe balance and recent payouts through
  commerce's internal `opsConnectMoney`. Each read writes an `operator_tenant_log` row
  (`payments.balance_viewed`) before Stripe is asked. Amounts, statuses and dates only; never
  add a bank account, destination or full `po_…` / `acct_…` id to it.
- Nothing in this service may be called as the member from inside a session except
  `GET /support/session` and `PUT /support/sessions/:id/exit` (`refuseInsideSession`).
- The Stripping List and the Financial Tag live in `services/platform/service-kit/support-access.ts`; the
  per-request record lives in `services/platform/service-kit/impersonation.ts` + each service's
  `support-recorder.ts`. A new tenant-data service mounts
  `impersonationGuard(supportRecorder)` next to `readOnlyGuard`; a new endpoint that moves money
  or changes bank / card details carries `tags: ["financial"]`.
- The support chat provider is the platform setting `support.chat.provider`, whose only choice is
  none (in-app support: help articles, the Help Centre and contact-support tickets).
  `GET /support/chat/identity` (chat.ts) answers the provider only, for both apps, and carries no
  identity. The self-hosted chat was retired on 29 Nov 2026 (ACA-2838, settings migration 4) and
  the outside chat provider was declined by the owner on 23 Nov 2026 (ACA-2884, settings migration
  5, which also retired the chat's academy and mobile switches, the guardian consent and the
  workspace settings). Support runs on Zoho Desk; do not add a chat provider back without a
  processors-registry row and a privacy review.
- App requests (`app-requests.ts`, ACA-2607) replace the Apps store's email to hello@: `POST
  /public/support/app-requests` (signed out, never tied to a session even when one is sent) and `POST
  /support/app-requests` (a member: the user and, unless `withAcademy: false`, the session's academy from
  AuthData). The request carries no tenant, user or academy name; `checkAppRequest` (@academorix/domain)
  keeps five fields. Both are rate limited (`APP_REQUEST_RULES`, the public path fails closed) and answer
  `not_found` in production while the Apps store is closed (`appsStoreOpen`). `withPrivileged` reads them
  only for the team mail retry and the 90-day retention sweep.
- `support.*` settings are declared in `settings.ts` (spec 049) and read through
  `settings-read.ts` (Effective Values for the caller's academy, cached, dropped on
  `settings-changed`).

- Account erasure (`identity.account-erased`, ACA-3116): every support column that holds a user id has a rule in
  `member-erasure-rules.function.ts` (deleted, cleared or kept with the reason); `member-erasure-rules.test.ts` reads the
  migrations and fails on a new user-id column without one. A new table with a person's id adds its rule in the same PR.

## PII

| Data                                                        | Table                                      | Class    | Notes                                                                                          |
| ----------------------------------------------------------- | ------------------------------------------ | -------- | ---------------------------------------------------------------------------------------------- |
| Grantor / impersonated member / operator display names      | `support_grants`, `account_grants`, `impersonation_sessions` | pii      | shown to the grantor, the academy's owners / admins (academy grants) and operators             |
| Grant reason                                                | `support_grants`, `account_grants`         | pii      | the grantor's own words; shown to operators and in the audit diff (`internal` class)           |
| Ticket message (free text), route, app version, locale      | `support_tickets`                          | pii      | may contain anything the member typed; sent to the support mailbox; retention 2 years (to do); an erased account takes its own tickets with every message and file request on them (`support-tickets-account-erased`, ACA-3116), an erased academy takes them all (tenant erasure) |
| Ticket thread messages (free text, file refs, author name)  | `support_ticket_messages`                  | pii      | the filer, the academy's owners / admins and support operators; never audited or in a notification (the reply notice names the request id only); on account erasure a message the member wrote on someone else's ticket keeps its place with the name "Deleted user", an empty body and no file refs (ACA-3116) |
| Screenshot reference                                        | `support_tickets.screenshot_ref`           | pii      | a platform/files id the member chose to attach; may show special-category data (warned)        |
| Requests served in a session (method, path, outcome)        | `impersonation_requests`                   | internal | paths can carry record ids; special-category routes are redacted in the activity view          |
| Operator's reason for a session started from Ops (ACA-2638) | `impersonation_sessions.reason`            | internal | operators (sessions list, export) and the academy's owners / admins (audit row); never in a notification |
| Operator roster (user ids, capabilities) and its change log | `operator_roster`, `operator_roster_changes` | internal | Academorix staff only; the change log and the operator trail are append-only (migration 8)     |
| AI triage / Ops assistant placeholder map (ACA-2896)        | none (memory, one request)                 | pii      | names, e-mails, phones and person ids swapped for `[name 1]`… before a model call (`support.ai.redaction`, off in production; ai-redaction.ts); put back on the server for the operator's screen only; never stored, logged or audited (the audit `support_ticket.ai_triaged` carries the ticket id, provider and counts). Flag off: the ai service runs the call on Bedrock or refuses it |
| Operator notes + action reasons (free text), operator name   | `operator_tenant_log`                      | pii      | operators only (never shown to the academy); the action itself is also in the academy's audit log |
| Academy owners on the ops academy page                      | none (iam root owners → identity, per request) | pii  | name + masked address (`o•••@domain`) only; the full address never leaves the server           |
| Organization owner on the ops academies list (ACA-2633)     | none (tenancy `account_members` owner id → identity `userDirectory`, per request) | pii | operators only: the owner's name (founding owner first) in the Owner column, never an address; not in the list's CSV export; "Last active" is a time per academy (identity `tenantActivity`), never who |
| Academy subscription card + invoices and month figures on the ops academy page (ACA-2634) | none (tenancy `opsBillingCard` → Stripe, ai `opsAcademyCredits`, notifications `opsMessagingUsage`, per request) | internal | operators only: the card that pays the Academorix subscription as brand word, last four and expiry (never the number, holder or address), the academy's own subscription invoices (number, status, amounts, date, Stripe's hosted page) and this month's AI credit and text message counts; nothing stored, logged or put in the trail; the Assistant brief is worked out in the app from these figures (no model call) |
| Ops sales leads (ACA-2636): prospect academy name, contact name + role, email, phone, country, size, demo time | `sales_leads` (global, code-enforced, migration 15) | pii | operators with `support` only (`sales-leads.ts`); a person who is not a member, so the operator trail records ids and stage words only, never the name, address or phone; Send invitation reuses `issueInviteAs` (note = academy name only); deleted by Delete lead and after 730 days without a change (swept on the list read) |
| App request: the email to answer, the tool, what it should do (free text), source, language; the member's user id and session academy id when signed in | `app_requests` (ACA-2607) | pii | only to answer: deleted 90 days after it was sent (`support-app-request-retention`), with an erased account (`support-app-requests-account-erased`) or academy (tenant erasure); mailed to the support mailbox with the email as reply-to; never logged (reference and counts only), never in analytics; RLS on app.tenant_id, a row without an academy answers to no tenant |
| Ops Slack posts (`ops-slack.ts`, row 20.41)                 | none (sent to `SlackOpsWebhook`)           | none     | ids, action, plan / status / country / amount only — never a name, label, actor or free text   |
| Platform incidents (ACA-1054): title, update words, operator name | `platform_incidents`, `platform_incident_updates` | pii (operator name) | operators only; the words are refused when they hold an email address, phone number or person's id (`checkDeclare` / `checkUpdate`); updates append-only (migration 12), never edited or deleted |
| Ops proposals (ACA-1015): academy name, quoted terms and amounts, note, operator name | `ops_proposals`, `ops_proposal_events` | pii (operator name) | operators only; the note is refused when it holds an email address, phone number or person's id (`cleanNote`); the trail carries ids and statuses only, never the note or an amount; history append-only (migration 14) |
