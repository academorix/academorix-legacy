# support — agent notes

- Support power lives only in `operator_roster`. Never derive the Operator Flag from a tenant
  role, never grant it through iam, never add an endpoint that changes the roster from outside
  `internal.ts` (`addOperator` / `removeOperator`, roster capability, logged in
  `operator_roster_changes`). Capabilities: `support`, `roster`, `verification_review` (the
  verification review console reads it through `operatorCapabilities`; none implies another).
- Every operator action (operator lists, enter, roster changes) goes through
  `requireOperatorFlag` / `operatorFactorSatisfied` (policy.ts): the Operator Flag AND a second
  factor on this sign-in (`AuthData.secondFactor` — TOTP, backup code or passkey, stamped on the
  session by identity's `second-factor.ts`). Fail closed; never relax it per academy or per env.
  The console reads the answer as `GET /support/session` → `operatorFactor`.
- An Impersonation Session is minted ONLY by `POST /support/grants/:id/enter` → identity's
  internal `impersonate`. Do not enable Better Auth's `admin` plugin: its "any admin can
  impersonate anyone" routes bypass the grant.
- `withPrivileged` (bypass clause) is used only by cross-academy operator paths: the expiry sweep,
  the operator's open-grants list (plus `anyGrantPrivileged` for "enter") and the operator ticket
  queue / ticket lookup (tickets.ts; writes then go through `withTenant` of the ticket's academy). Every other read of
  `support_grants` / `support_tickets` goes through `withTenant(AuthData)`.
- The ops console MVP (`operator-console.ts`, feedback #62): academy page, account actions
  (trial, plan, credit, owner verification email, support-access REQUEST), leads, flags, the
  platform banner, health. Reads need the Operator Flag + second factor; writes also need the
  roster's `support` capability, a 10–500 character reason and an Idempotency-Key, and land in
  the academy's audit log AND `operator_tenant_log`. It never reads member / athlete records:
  looking inside an academy needs a Support Grant the owner gives (the operator can only ask).
- `GET /support/operator/tenants/:id/payments` (row 20.19) is the one READ that needs the
  roster's `support` capability: the academy's live Stripe balance and recent payouts through
  commerce's internal `opsConnectMoney`. Each read writes an `operator_tenant_log` row
  (`payments.balance_viewed`) before Stripe is asked. Amounts, statuses and dates only; never
  add a bank account, destination or full `po_…` / `acct_…` id to it.
- Nothing in this service may be called as the member from inside a session except
  `GET /support/session` and `PUT /support/sessions/:id/exit` (`refuseInsideSession`).
- The Stripping List and the Financial Tag live in `services/lib/support-access.ts`; the
  per-request record lives in `services/lib/impersonation.ts` + each service's
  `support-recorder.ts`. A new tenant-data service mounts
  `impersonationGuard(supportRecorder)` next to `readOnlyGuard`; a new endpoint that moves money
  or changes bank / card details carries `tags: ["financial"]`.
- The support chat provider is the platform setting `support.chat.provider` (none | intercom |
  chatwoot, default none: no chat). `GET /support/chat/identity` (chatwoot.ts) answers the
  provider for both apps; Intercom keeps `GET /support/intercom/identity`, which answers
  `not_configured` unless the provider is "intercom". Both use the same audience rule
  (`chatAudience`) and are off inside an Impersonation Session. The academy's
  `support.chat.enabled` gates its staff AND its families (owner decision 2026-11-13): a
  guardian also needs `support.chat.mobile` and their own consent.
- Intercom receives exactly `INTERCOM_ATTRIBUTE_KEYS` (intercom.ts); Chatwoot receives the user id
  as its identifier plus exactly `CHATWOOT_ATTRIBUTE_KEYS` (chatwoot.ts) — the same data. Adding a
  key is a privacy change: DPO sign-off first. `IntercomIdentitySecret` and
  `ChatwootIdentityValidationToken` are set by a human; never read them except through
  `secrets.ts` (`readAppSecret`), never log them.
- `support.chat.mobile` is a setting read here only (`settings-read.ts`). Do not add a flag of the
  same name to the client catalogue again: the mobile app asks `GET /support/chat/identity` and
  follows the server's answer, so the two can never disagree.
- Chatwoot's origin is pinned (`pinnedChatwootOrigin` in @academorix/api, and the
  `support.chatwoot.baseUrl` validator): support.academorix.com or a staging `support` host under
  academorix.online, never an operator-chosen host. The identity hash never expires: the only
  revocation is rotating the inbox token (docs/runbooks/ops-integrations-uae.md, "Rotation").
- `support.*` settings are declared in `settings.ts` (spec 049) and read through
  `settings-read.ts` (Effective Values for the caller's academy, cached, dropped on
  `settings-changed`). The console reads the Intercom app id from `GET /support/intercom/identity`
  and the Chatwoot base URL / website token from `GET /support/chat/identity`.

## PII

| Data                                                        | Table                                      | Class    | Notes                                                                                          |
| ----------------------------------------------------------- | ------------------------------------------ | -------- | ---------------------------------------------------------------------------------------------- |
| Grantor / impersonated member / operator display names      | `support_grants`, `account_grants`, `impersonation_sessions` | pii      | shown to the grantor, the academy's owners / admins (academy grants) and operators             |
| Grant reason                                                | `support_grants`, `account_grants`         | pii      | the grantor's own words; shown to operators and in the audit diff (`internal` class)           |
| Ticket message (free text), route, app version, locale      | `support_tickets`                          | pii      | may contain anything the member typed; sent to the support mailbox; retention 2 years (to do)  |
| Ticket thread messages (free text, file refs, author name)  | `support_ticket_messages`                  | pii      | the filer, the academy's owners / admins and support operators; never audited or in a notification (the reply notice names the request id only) |
| Screenshot reference                                        | `support_tickets.screenshot_ref`           | pii      | a platform/files id the member chose to attach; may show special-category data (warned)        |
| Requests served in a session (method, path, outcome)        | `impersonation_requests`                   | internal | paths can carry record ids; special-category routes are redacted in the activity view          |
| Operator roster (user ids, capabilities) and its change log | `operator_roster`, `operator_roster_changes` | internal | Academorix staff only                                                                          |
| Intercom identity                                           | none (computed per request)                | pii      | user id, role, academy id + name, plan, locale only; `intercom_user_jwt` from `IntercomIdentitySecret` |
| Chatwoot identity                                           | none (computed per request)                | pii      | user id (identifier), role, academy id + name, plan, locale only; `identifier_hash` = HMAC-SHA256 with `ChatwootIdentityValidationToken`; transcripts live in the self-hosted Chatwoot (UAE) |
| Operator notes + action reasons (free text), operator name   | `operator_tenant_log`                      | pii      | operators only (never shown to the academy); the action itself is also in the academy's audit log |
| Academy owners on the ops academy page                      | none (iam root owners → identity, per request) | pii  | name + masked address (`o•••@domain`) only; the full address never leaves the server           |
| Ops Slack posts (`ops-slack.ts`, row 20.41)                 | none (sent to `SlackOpsWebhook`)           | none     | ids, action, plan / status / country / amount only — never a name, label, actor or free text   |
