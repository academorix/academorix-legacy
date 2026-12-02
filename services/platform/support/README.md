# support

Consented, time-boxed, audited **support access** (spec 046): a member — or, for the whole
academy, an Academy Owner — grants Academorix support access for 1, 4, 24 or 72 hours or 7 days
(24 hours by default, 7 days at most: owner decision P-11) with a reason; an operator on the roster enters an **Impersonation Session** that sees what the member
sees; every request is recorded and audited with both identities; the grant expires on its own
and the grantor can revoke it at any moment. Plus in-app help (route topics published from the Studio's `helpTopic` documents — read from
Sanity's public CDN, cached 5 minutes, filtered to the caller's personas (from their grant roles; untagged topics are for everyone), falling back to `help-articles.ts`, and to the getting-started ("/") topics when a route has none, so the panel is never empty; seeded by `apps/academorix/cms` `pnpm seed:help` — the Help Centre,
contact-support tickets) and the support chat provider (`support.chat.provider`: none, the only
choice, so the apps load no chat; support runs on Zoho Desk).

| Endpoint                                     | Method | Path                               | Who                                                      |
| -------------------------------------------- | ------ | ---------------------------------- | -------------------------------------------------------- |
| `createGrant`                                | POST   | `/support/grants`                  | any member (`account`); an Academy Owner (`academy`)     |
| `listGrants`                                 | GET    | `/support/grants`                  | own grants + the academy's for owners / admins           |
| `revokeGrant`                                | PUT    | `/support/grants/:id/revoke`       | grantor; an owner for an academy grant (idempotent)      |
| `grantActivity`                              | GET    | `/support/grants/:id/activity`     | grantor (+ owners); special routes redacted w/o reveal   |
| `supportSession`                             | GET    | `/support/session`                 | anyone: Operator Flag + Acting-For Marker (banner)       |
| `operatorTenants` / `operatorGrants`         | GET    | `/support/operator/*`              | Operator Flag (else `not_found`)                         |
| `enterGrant`                                 | POST   | `/support/grants/:id/enter`        | operator with `support` capability and a fresh second factor |
| `exitSession`                                | PUT    | `/support/sessions/:id/exit`       | the session's operator, or the session itself            |
| `help`                                       | GET    | `/support/help?route=&locale=`     | member                                                   |
| `createTicket`                               | POST   | `/support/tickets`                 | member (mailbox notified, member copied)                 |
| `consoleContent`                             | GET    | `/public/console-content?locale=&context=` | anyone (sign-in panel slides, ACA-757): Studio `signInSlide` over Sanity's public CDN (no token), cached 5 minutes per locale, rate-limited per network (`console-content-ip`, 600 / 10 min); empty (= the console's built-in slides) while `console.content.sanity` is off (production default), nothing is published or the CDN is down |
| `whatsNew`                                   | GET    | `/support/whats-new?locale=`       | member: Studio `whatsNewNote` for the caller's personas, newest 10, same cache and flag; empty = the console's built-in release notes (ACA-757) |
| `listTickets` / `getTicket`                  | GET    | `/support/tickets[/:id]`           | own tickets; owners / admins see the academy's          |
| `postTicketMessage`                          | POST   | `/support/tickets/:id/messages`    | as above; reopens a waiting / resolved ticket           |
| `closeTicket`                                | PUT    | `/support/tickets/:id/close`       | as above; idempotent, audited (ids + counts)             |
| `operatorTickets` / `operatorTicket`         | GET    | `/support/operator/tickets[/:id]`  | operator with `support` (else `not_found`)               |
| `operatorReply`                              | POST   | `/support/operator/tickets/:id/messages` | → `waiting_on_member` + inbox `account.support_ticket_replied` (no body) |
| `operatorResolveTicket`                      | PUT    | `/support/operator/tickets/:id/resolve` | → `resolved` (idempotent, audited)                   |
| `operatorRequestFile`                        | POST   | `/support/operator/tickets/:id/file-requests` | ACA-949: ask for a file (the ask is the operator's message; ≤ 5 open; audited + trail, ids only) |
| `sendRequestedFile`                          | POST   | `/support/tickets/:id/file-requests/:requestId/send` | whoever sees the ticket: their own clean `support_file` upload, attached to the request (audited, ids only) |
| `operatorRequestedFile`                      | GET    | `/support/operator/tickets/:id/file-requests/:requestId/file` | operator with `support`: a five-minute signed link through files `ownedFileUrl` (trail) |
| `apiKeyRequests`                             | GET    | `/support/api-keys/:keyId/requests` | ACA-949: a key's request log + meter (method, route template, status, latency, time; 90 days); `settings.tenant.edit` |
| `recordApiKeyRequest`                        | POST   | `/internal/support/api-key-requests` | every tenant-data service's middleware, as the key's caller (lib/impersonation.ts) |
| `supportRouting`                             | GET    | `/support/routing`                 | ACA-949: premium routing (the `premium_support` add-on through the app gate); any member |
| `supportChatIdentity`                        | GET    | `/support/chat/identity`           | the chat provider only (none); any member                |
| `isOperator` / `impersonationContext`        | POST   | `/internal/support/*`              | identity's authHandler                                   |
| `begin/endImpersonatedRequest`               | POST   | `/internal/support/requests/*`     | the Impersonation Middleware in every tenant service     |
| `addOperator` / `removeOperator` / `listOperators` | POST | `/internal/support/roster/*`   | an operator with `roster` (a request with no caller is refused) |
| `opsBootstrap`                               | POST   | `/internal/support/ops-bootstrap`  | cron `ops-bootstrap` (10 min): the first operators from the `OpsBootstrapOperators` secret, once |
| `resetOperatorFactor`                        | PUT    | `/support/operator/roster/:userId/reset-factor` | `roster`: clears another roster member's two-step + passkeys (never self, never a non-operator), reason required, operator trail |
| `operatorAiProviderSwitch` / `setOperatorAiProviderSwitch` | GET / PUT | `/support/operator/ai/provider-switch` | Ops provider switch (ACA-1386, `ai-provider-switch.ts`): GET for any operator (Operator Flag + second factor), PUT needs roster `platform_config` + a fresh second factor, a reason, an Idempotency-Key and the version it was made from (stale = `aborted`). The rules are ai's (`ai.aiProviderSwitchPlan`): Bedrock off by default and refused while the AI notice does not name it; Bedrock model and Region on the ACA-1383 allow-list. One trail row `ai.provider_switch.changed`, ids and enums only |
| `operatorAiSpend` / `operatorAiFeedback`     | GET    | `/support/operator/ai/spend`, `/support/operator/ai/feedback` | Operator Flag + second factor (else `not_found` / `permission_denied`): AI credits + provider cost per academy per month (`ai.aiOperatorSpend`), AI feedback counts per capability / model / price version (`assistant.operatorFeedback`); counts and money only (`ai-operator.ts`, ADR 0038) |
| `expirySweep`                                | POST   | `/internal/support/expiry-sweep`   | cron `support-grant-expiry`, every 5 minutes             |
| `opsPlatformAlert`                           | POST   | `/internal/support/ops/platform-alert` | ACA-3115: a platform-level Ops alert (no academy), e.g. safety's `safeguarding_reminder.run_failed`; posts one line (check id, error class, time) to the action's Ops channel (`ops-slack.service.ts` `OPS_PLATFORM_ROUTES`) |

## Operator capabilities, step-up and history

Roster capabilities are separate and none implies another: `support`, `platform_config`,
`billing`, `releases`, `roster`, `verification_review` (what each carries: `authority.ts`).
Migration 7 gave every operator who held `support` both `platform_config` and `billing` (one
`operator_roster_changes` row each, `changed_by` NULL), so nobody lost access silently; they keep
them until a roster holder removes them on the Operators screen. Sensitive writes also need a
second factor proved in the last 10 minutes (`operator_step_up_required`: confirm, then send the
same request with the same Idempotency-Key) and a typed reason. The operator step-up policy
(Ops > Step-up policy, R1-108c) can make a lower-stakes write ask too: the platform setting
`support.operator.stepUpActions` lists them (`step-up-actions.ts`, `operatorWithStepUpPolicy`);
it only adds a step-up, the always-asking writes stay fixed in code. The operator trail and the
platform change tables are append-only (migration 8 adds the refusal triggers); `GET
/support/operator/change-history?source=flags|settings|platform|trail` reads them (`trail` needs
`roster`; user-layer flag rows need `platform_config`).

## Platform incidents

Ops > Incidents (R1-108d, ACA-1054; `incidents.ts`, rules in `incident-rule.ts`) keeps outages and
slowdowns of Academorix itself: `GET /support/operator/incidents?state=open|resolved|all` (open
ones first) and `GET /support/operator/incidents/:id` (with its updates, oldest first) for every
operator; `POST /support/operator/incidents` (declare) and `POST
/support/operator/incidents/:id/updates` (status, words, a new severity) for roster `support`, no
step-up, each on the operator trail. `resolved` closes an incident; it takes no more updates. The
title and the words are refused when they hold an email address, a phone number or a person's id
(`platformIncidentTextProblem` in @academorix/api). Global tables `platform_incidents` and
`platform_incident_updates` (migration 12; updates append-only). The public status page stays on
Better Stack: nothing here publishes to it.

## Ops proposals

Ops > Proposals (R1-32c, ACA-1015; `proposals.ts`, rules in `proposal-rule.ts`) keeps what
Academorix offers a lead academy: `GET /support/operator/proposals?state=open|closed|all` (open
ones first) and `GET /support/operator/proposals/:id` (with its history, oldest first) for every
operator; `POST /support/operator/proposals` (write a draft from the calculator's quote) and `POST
/support/operator/proposals/:id/status` (send, accepted / declined, withdrawn) for roster
`billing`, no step-up, each on that academy's operator trail (ids and statuses only). A proposal
keeps the quote as rated when it was written (charges, price book version); the totals are worked
out from the charges, never taken from the form. A sent proposal past its last day cannot be
accepted. Accepting changes no plan: the plan changes on the academy's page as before. The note is
refused when it holds an email address, a phone number or a person's id. Global tables
`ops_proposals` and `ops_proposal_events` (migration 14; history append-only).

Things to know when operating it:

1. A cache outage locks every operator session until the cache answers again: the lock and
   activity marks are read from the cluster cache and an unreadable cache reads as locked (fail
   closed, there is no break-glass).
2. The idle timeout is refreshed by any request the session makes while unlocked, so the maximum
   age (12 hours by default, 24 at most) is the hard limit for a stolen session.
3. Platform-scope and operator-only setting writes (`PUT /settings/values`, `POST
   /settings/values/reset`) need a reason, `platform_config` and a fresh second factor. No app
   screen sends them yet.
4. The operator trail is immutable and has no erasure path (append-only triggers, nothing purges
   it), so operator notes and reasons must not hold personal data.

## How a session is enforced

1. `enterGrant` writes the session row, then identity's internal `impersonate` inserts a Better
   Auth session row carrying `impersonationId` (no sign-in hook fires) and returns its bearer token.
2. The authHandler (identity/auth.ts) resolves `impersonationId` through `impersonationContext`
   (≤ 3 s in-process cache): an ended session, a revoked or expired grant, or a different user ⇒
   `unauthenticated` "support access ended" (criterion 2.5). An academy grant pins the session to
   its academy. `AuthData.actingFor` carries operator, grant, session and Special Allowance;
   `AuthData.operator` is false inside a session and comes from the roster otherwise.
3. Without Special Allowance the Stripping List (`medical.*`, `safeguarding.*`, `cases.*`,
   `messages.oversee`, `audit.reveal_special`, `audit.reveal_pii`) is removed in `toIamGrants`
   (lib/grants.ts) — every permission check through AuthData is bounded the same way.
4. `impersonationGuard` (lib/impersonation.ts, mounted by every tenant service): operator outside
   a session ⇒ `not_found`; `financial` tag ⇒ `failed_precondition`; otherwise the request is
   recorded before it runs (refused if that fails) and its outcome after (an audit event
   `support_session.requested` in the academy; the request fails if that fails).
5. Writes' own audit events name the operator as actor and the member as `onBehalfOf`
   (lib/audit.ts `actorOf`), so `record.viewed` under Special Allowance reaches the family's
   access log with the operator's id.
6. Credential changes (password, email, 2FA, passkeys, sessions, delete, JWT mint) are refused by
   identity's Better Auth route for an impersonated session.

## Setup a human does

- The first operators (ACA-2142): `encore secret set --type <env> OpsBootstrapOperators` with one to five email
  addresses (comma separated). They must already have a VERIFIED account (sign up and confirm the address first).
  The cron `ops-bootstrap` (`ops-bootstrap.ts`) then adds them once, while the roster is empty and has never been
  used, with `roster` + `support` and a 7-day enrolment window for their first second factor. A request with no
  caller can no longer add an operator. Later changes need an operator holding `roster`.

Tests: `policy.test.ts`, `migrations.test.ts`, `isolation.test.ts`, `grants.test.ts`, plus
`identity/impersonation.test.ts` (end to end) and `lib/support-access.test.ts`.
