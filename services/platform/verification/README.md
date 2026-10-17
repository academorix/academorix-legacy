# verification

KYC orchestration (backlog 17.4, first slice). Didit is the first provider behind
`IndividualVerificationProvider` (`domain.ts`).

| Endpoint | |
| --- | --- |
| `POST /verification/cases` | open (or reuse) my case for a purpose, under the versioned policy |
| `GET /verification/cases/:id` | status and safe next step |
| `POST /verification/cases/:id/consent` | record the notice accepted (required before a session) |
| `POST /verification/cases/:id/sessions` | start a provider session, returns the launch URL |
| `POST /verification/webhooks/didit` | public, signed; moves the case forward, audited; a terminal result publishes `verification-case-decided` v1 |

Jobs: `verification-evidence-retention` (daily) deletes provider-held evidence past `delete_after`
at the provider, then marks the reference and audits `verification_evidence.deleted`.

Not built yet (rest of 17.4): Didit KYB adapter and parent / linked-person aggregation,
guardian-led and admin-initiated cases (17.6), reviewer decisions (17.5). The retention period
(`EVIDENCE_RETENTION_DAYS`, 30) is a default pending 17.1 / 17.2. The Didit webhook signature scheme and endpoints must be
re-checked against Didit's current docs before the first live call (17.2).

Owner: set `DiditApiKey`, `DiditWebhookSecret`, `DiditKycWorkflowId` per environment, and register
`https://api.academorix.com/verification/webhooks/didit` in the Didit console.
