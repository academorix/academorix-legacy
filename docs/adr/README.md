# Architecture decision records

One file per decision, numbered in order: `NNNN-<slug>.md`. Format: Status, Date, Deciders, Context,
Decision, Consequences, Revival trigger.

| ADR                                    | Title                                                                                           | Status   |
| -------------------------------------- | ----------------------------------------------------------------------------------------------- | -------- |
| [0001](0001-delegation-to-opencode.md) | Delegation: bounded work goes to opencode (GLM-5 on Bedrock), design and review stay on Claude | Superseded |
| [0002](0002-alternate-app-icons.md)     | Alternate app icons: `expo-alternate-app-icons` (spec 057)                                      | Proposed |
| [0003](0003-whatsapp-cloud-api.md)     | WhatsApp through Meta's WhatsApp Cloud API, called directly                                     | Accepted |
| [0004](0004-malware-scanning-guardduty.md) | Malware scanning: GuardDuty Malware Protection for S3 through a scan-staging bucket | Accepted |
| [0005](0005-native-passkeys-react-native-passkey.md) | Native passkeys on the app: react-native-passkey, verified by identity                       | Accepted |
| [0006](0006-academorix-pay-and-subscription-billing.md) | Academorix Pay (Connect direct charges, amended 2026-10-15) and subscription billing on Stripe | Accepted |
| [0007](0007-ai-engine.md)              | The AI engine: `services/platform/ai` (os tier) on the AI SDK core, Bedrock default; capabilities in `assistant` | Accepted |
| [0008](0008-sentry-mobile-errors.md)   | Sentry for errors and crashes in the mobile app (no personal data, DSN as public config)       | Accepted |
| [0009](0009-native-social-sign-in-and-app-auth-links.md) | Native social sign-in (Apple, Google), native passkey sign-in and app magic links | Proposed |
| [0010](0010-package-and-service-structure.md) | Package and service structure: one domain vocabulary, `domain-<group>` packages, `backend-kit`, script-driven moves | Accepted |
<<<<<<< HEAD
| [0011](0011-uae-pass-in-identity.md) | UAE PASS sign-in and verified identity in `platform/identity` (SOP policy, linking, `idn` handling) | Proposed |
=======
| [0011](0011-organizations-above-academies.md) | Organizations above academies: members layered on per-academy grants, an event-fed roll-up | Accepted |
| [0012](0012-disputes-answered-through-stripe-and-wallet-pay.md) | Disputes answered through Stripe with file evidence, chargeback funds in the ledger, Apple Pay / Google Pay and live keys in the app (amends 0006 §5–6) | Proposed |
| [0013](0013-uae-pass-in-identity.md)   | UAE PASS in identity: a Better Auth generic-OAuth provider, verified attributes per user, sealed Emirates ID | Accepted |
| [0014](0014-identity-verification-service.md) | Identity verification (KYC + KYB): `services/platform/verification`, provider-neutral adapters, normalized statuses, policy versioning | Accepted |
| [0015](0015-coach-studio-operations-formation-comments.md) | Coach Studio: operation batches in the audit log, the formation as an object (board schema v2), board comments on Activity | Accepted |
| [0016](0016-identity-verification-backend.md) | Identity verification backend: the `services/platform/verification` service on the 0014 contract, Didit first | Accepted |
| [0017](0017-error-tracking-web.md) | Error tracking in the console and the landing: Sentry, one shared scrub, faults only, source maps from CI | Accepted |
| [0018](0018-tenant-erasure.md) | Tenant erasure: closing grace period, per-service handlers, erasable append-only tables, step-up | Accepted |
| [0019](0019-rate-limit-counters-on-a-no-eviction-cache.md) | Rate-limit counters on a no-eviction cache cluster (`strictCluster`), not the shared LRU one | Accepted |
| [0020](0020-whatsapp-marketing-channel.md) | WhatsApp as a marketing channel (048 Phase 2) and one SMS send path for leads and digests | Accepted |
| [0021](0021-desktop-app-scope.md)      | The desktop app (Tauri 2): what it adds over the web console, what stays web-only (spec 059) | Proposed |
| [0022](0022-desktop-release-pipeline.md) | Desktop release pipeline: GitHub Releases, staging / production channels, version = console version | Accepted |
| [0023](0023-desktop-sign-in.md) | Desktop sign-in: OS-keychain bearer token, system-browser handoff with a PKCE-bound one-time code | Accepted |
| [0024](0024-kiosk-pin-lock-in-the-webview.md) | The check-in station's PIN lock lives in the webview, hashed, per member and academy (refines 0021, spec 059 R4) | Accepted |
| [0025](0025-desktop-connectivity-telemetry-and-release.md) | Desktop app: connectivity banner, Rust-side telemetry with no personal data, installer list, smoke test | Accepted |
| [0026](0026-event-versioning.md) | Event versioning: topic name carries the version, dual publish with one `dedupeKey`, consumer cut-over, sunset and removal, checked in lint | Accepted |
| [0027](0027-system-rows-for-tenantless-workflow-runs.md) | System rows: tenant-less workflow runs under a narrow RLS policy (`app.system_rows`), operator-only, fanned out per tenant | Accepted |
| [0028](0028-provider-fakes-and-recorded-inbox.md) | Provider fakes in `encore test`, `fake` providers + recorded inbox + signed webhook replay in PR previews only | Accepted |
| [0029](0029-service-settings-stores-move-to-the-settings-service.md) | Service settings stores move into the Settings Service (spec 049 task 9): one editor per key, move on first read, secrets and pages included | Accepted |
| [0030](0030-durable-workflows.md) | Durable workflows: a library engine on each service's own Postgres (steps, retries, timers, compensation, sweeper) with a transactional outbox | Accepted |
>>>>>>> run/integration
