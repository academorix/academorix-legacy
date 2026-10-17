# verification

KYC orchestration (backlog 17.4, first slice). Didit is the first provider behind
`IndividualVerificationProvider` (`domain.ts`).

| Endpoint | |
| --- | --- |
| `POST /verification/cases` | open (or reuse) my case for a purpose, under the versioned policy |
| `GET /verification/cases/:id` | status and safe next step |
| `POST /verification/cases/:id/consent` | record the notice accepted (required before a session) |
| `POST /verification/cases/:id/sessions` | start a provider session, returns the launch URL |
| `POST /verification/webhooks/didit` | public, signed; moves the case forward, audited |

Not built yet (rest of 17.4): Didit KYB adapter and parent / linked-person aggregation, evidence
deletion + retention jobs, guardian-led and admin-initiated cases (17.6), reviewer decisions (17.5),
provider events on `encore.dev/pubsub`. The Didit webhook signature scheme and endpoints must be
re-checked against Didit's current docs before the first live call (17.2).

Owner: set `DiditApiKey`, `DiditWebhookSecret`, `DiditKycWorkflowId` per environment, and register
`https://api.academorix.com/verification/webhooks/didit` in the Didit console.
