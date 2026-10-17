# verification

KYC orchestration (backlog 17.4, first slice). Didit is the first provider behind
`IndividualVerificationProvider` (`domain.ts`).

| Endpoint | |
| --- | --- |
| `POST /verification/cases` | open (or reuse) my case for a purpose, under the versioned policy |
| `GET /verification/cases/:id` | status and safe next step |
| `POST /verification/cases/:id/consent` | record the notice accepted (required before a session) |
| `POST /verification/cases/:id/sessions` | start a provider session, returns the launch URL |
| `POST /verification/requests` | owner / admin asks a member to verify (staff onboarding, guardian step-up; 17.6) |
| `GET /verification/badges?userIds=` | verified yes / no + when, for members (display only, never grants access) |
| `POST /verification/webhooks/didit` | public, signed; moves the case forward, audited |

Not built yet (rest of 17.4): Didit KYB adapter and parent / linked-person aggregation, evidence
deletion + retention jobs, guardian-led cases for a minor and the console / mobile UI for requests and badges (17.6), academy KYB before Pay activation (needs the KYB adapter), reviewer decisions (17.5),
provider events on `encore.dev/pubsub`. The Didit webhook signature scheme and endpoints must be
re-checked against Didit's current docs before the first live call (17.2).

Owner: set `DiditApiKey`, `DiditWebhookSecret`, `DiditKycWorkflowId` per environment, and register
`https://api.academorix.com/verification/webhooks/didit` in the Didit console.
