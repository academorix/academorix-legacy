# verification

KYC orchestration (backlog 17.4, first slice). Didit is the first provider behind
`IndividualVerificationProvider` (`domain.ts`).

| Endpoint | |
| --- | --- |
| `POST /verification/cases` | open (or reuse) my case for a purpose, under the versioned policy |
| `GET /verification/cases/:id` | status and safe next step |
| `POST /verification/cases/:id/consent` | record the notice accepted (required before a session) |
| `POST /verification/cases/:id/sessions` | start a provider session, returns the launch URL |
| `POST /verification/cases/:id/appeal` | the subject asks for another look at a rejection (once, 30 days) |
| `POST /verification/webhooks/didit` | public, signed; moves the case forward, audited |
| `GET /verification/review/queue` | reviewer: cases awaiting review, all academies, oldest first (17.5) |
| `GET /verification/review/cases/:id` | reviewer: case, attempts, decision history; the read is audited |
| `POST /verification/review/cases/:id/decision` | reviewer: approve / reject / request_resubmission / escalate / provider_issue + reason code; audited |

Reviewers (17.5) are platform operators with the roster capability `verification_review` (support's
`operator_roster`; `support` does not imply it) who signed in with a second factor. Everyone else gets
`not_found`. Decisions are append-only (`verification_reviews`).

Not built yet (rest of 17.4): Didit KYB adapter and parent / linked-person aggregation, evidence
deletion + retention jobs, guardian-led and admin-initiated cases (17.6), the console screen for the review queue (17.5),
provider events on `encore.dev/pubsub`. The Didit webhook signature scheme and endpoints must be
re-checked against Didit's current docs before the first live call (17.2).

Owner: set `DiditApiKey`, `DiditWebhookSecret`, `DiditKycWorkflowId` per environment, and register
`https://api.academorix.com/verification/webhooks/didit` in the Didit console.
