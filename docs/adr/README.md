# Architecture decision records

One file per decision, numbered in order: `NNNN-<slug>.md`. Format: Status, Date, Deciders, Context,
Decision, Consequences, Revival trigger.

| ADR                                    | Title                                                                                           | Status   |
| -------------------------------------- | ----------------------------------------------------------------------------------------------- | -------- |
| [0001](0001-delegation-to-opencode.md) | Delegation: bounded work goes to opencode (GLM-5 on Bedrock), design and review stay on Claude | Superseded (2026-10-15) |
| [0002](0002-alternate-app-icons.md)     | Alternate app icons: `expo-alternate-app-icons` (spec 057)                                      | Proposed |
| [0003](0003-whatsapp-cloud-api.md)     | WhatsApp through Meta's WhatsApp Cloud API, called directly                                     | Accepted |
| [0004](0004-malware-scanning-guardduty.md) | Malware scanning: GuardDuty Malware Protection for S3 through a scan-staging bucket | Accepted |
| [0005](0005-native-passkeys-react-native-passkey.md) | Native passkeys on the app: react-native-passkey, verified by identity                       | Accepted |
| [0006](0006-academorix-pay-and-subscription-billing.md) | Academorix Pay (Connect direct charges, amended 2026-10-15) and subscription billing on Stripe | Accepted |
| [0007](0007-ai-engine.md)              | The AI engine: `services/platform/ai` (os tier) on the AI SDK core, Bedrock default; capabilities in `assistant` | Accepted; decision 4 superseded by ADR 0054 |
| [0008](0008-sentry-mobile-errors.md)   | Sentry for errors and crashes in the mobile app (no personal data, DSN as public config)       | Accepted |
| [0009](0009-native-social-sign-in-and-app-auth-links.md) | Native social sign-in (Apple, Google), native passkey sign-in and app magic links | Proposed |
| [0010](0010-package-and-service-structure.md) | Package and service structure: one domain vocabulary, `domain-<group>` packages, `backend-kit`, script-driven moves | Accepted; decisions 2, 3, 6 and the 2026-10-14 amendment superseded by ADR 0051 |
| [0011](0011-uae-pass-in-identity.md) | UAE PASS sign-in and verified identity in `platform/identity` (SOP policy, linking, `idn` handling) | Proposed |
| [0012](0012-identity-verification-service.md) | Identity verification (KYC + KYB): `services/platform/verification`, provider-neutral adapters, normalized statuses, policy versioning | Proposed |
| [0013](0013-desktop-app-scope.md)      | The desktop app (Tauri 2): what it adds over the web console, what stays web-only | Proposed |
| [0014](0014-domain-map-and-tenant-hosts.md) | Domain map (`auth.`, `app.`, `<slug>.`, `ops.`), one-level tenant hosts, custom domains via Cloudflare for SaaS, per-tab tenant hint | Accepted |
| [0015](0015-ops-console.md) | The ops console: `apps/operator` on `ops.`, host-only operator session via its Worker, `/support/operator/*` over owners' `/internal/ops/*` | Proposed |
| [0016](0016-durable-workflows-engine.md) | Durable workflows: a Postgres-backed library per service (`packages/figentra/workflows`), not a service | Proposed; accepted as built (ADR 0054) |
| [0017](0017-provider-fakes.md) | Provider fakes: recording fakes at the provider registries, recorded inbox on previews | Accepted |
| [0018](0018-api-hooks-generator.md) | Generate hooks, query keys, Refine provider and fixtures from the endpoint registry | Proposed; superseded in part by ADR 0050 |
| [0019](0019-define-endpoint-and-registry.md) | `defineEndpoint()` + one endpoint registry (`services/endpoints.json`), emitted by encore-compose | Superseded by ADR 0050 |
| [0020](0020-session-entitlements-and-pricing-in-commerce.md) | Session entitlements and pricing inside commerce (pricing + entitlements sub-domains, scheduling → commerce funding call, two-phase hold) | Proposed |
| [0021](0021-academy-website.md) | Academy website: `apps/sites` on Cloudflare, schema-driven `SiteDocument` in `marketing`, slug and website custom-domain hosts | Proposed |
| [0022](0022-outbound-webhooks.md) | Outbound webhooks: `services/platform/webhooks` — catalog, endpoints, signing, retries, delivery log + replay | Proposed |
| [0023](0023-wallet-passes-service.md) | Wallet passes: `services/platform/wallet`, opaque revocable QR token (hash only), Apple .pkpass + Google save link | Proposed |
| [0024](0024-ocr-document-processing.md) | OCR / document processing: `services/platform/ocr`, Amazon Textract behind a neutral adapter, every result reviewed by a person | Proposed |
| [0026](0026-shared-platform-packages-home-and-scopes.md) | Shared platform packages: home `github.com/figentra/os`, scopes `@stackra` / `@figentra` / product, private npm, products consume by semver | Superseded by ADR 0052 |
| [0027](0027-tenant-form-builder-service.md) | Tenant form builder: `services/platform/forms` stores academy-authored, versioned forms; renderers read published versions only | Proposed |
| [0028](0028-expo-insights-no-observe.md) | Expo Insights yes (random install id, version, platform), Expo Observe no | Accepted |
| [0029](0029-coach-studio-operations-and-board-comments.md) | Coach Studio: operation batches in the audit log, remote-delete conflicts, board comments (pins, coach readers) on Activity | Accepted |
| [0030](0030-organizations-above-academies.md) | Organizations above academies: members layered on per-academy grants, an event-fed roll-up | Accepted |
| [0031](0031-document-template-body-format.md) | Document template body format: plain text with a small Markdown subset (heading, bullet, bold) | Accepted |
| [0032](0032-custom-roles.md) | Academy-defined custom roles: built from the scoped API key permission groups (Full, Read), never restricted permissions | Accepted |
| [0033](0033-academy-community-service.md) | Academy community: a new service `services/comms/community`, rules in the domain package, messaging stays the only private channel | Proposed |
| [0034](0034-video-provider-interface.md) | Community video: Cloudflare Stream behind a provider interface (signed playback, direct uploads, live inputs), with a fake for tests | Accepted |
| [0035](0035-community-client-dependencies.md) | Community clients: an in-app emoji picker (no dependency) and `expo-video` | Proposed |
| [0036](0036-kiosk-pin-lock-in-the-webview.md) | The check-in station's PIN lock lives in the webview: a salted PBKDF2 hash per member and academy, one implementation for the desktop app and the browser | Accepted |
| [0037](0037-ai-client-ui-tools.md) | AI moves around the app: client UI tools in four tiers, a typed route and drawer registry, the person's own session | Proposed; accepted as built (ADR 0054) |
| [0038](0038-ai-credits-ledger.md) | AI credits ledger: integer credits per step from tokens × model price, allowances, caps, alerts and pause | Proposed; accepted as built (ADR 0054) |
| [0039](0039-ai-live-board-participant.md) | Academorix AI on Live Boards: a participant for one member, drafting on its own layer | Proposed |
| [0040](0040-background-job-resume-and-locks.md) | Background jobs resume from a checkpoint after a lost worker; duplicate jobs refused; same-kind jobs on one scope hold an exclusive lock | Accepted |
| [0041](0041-video-analysis-pipeline.md) | Video analysis pipeline: deterministic computer vision first, language only over structured stats | Proposed |
| [0042](0042-object-detector-licence.md) | Object detector licence: an Apache-2.0 detector (RF-DETR first), not Ultralytics YOLO, unless an enterprise licence is bought | Proposed |
| [0043](0043-ai-model-routing-and-prompt-caching.md) | Model routing and prompt caching: the small model for short tasks, the main model for chat, operator flags | Proposed; accepted as built (ADR 0054) |
| [0044](0044-platform-infrastructure-self-hosted-ops.md) | Platform infrastructure as code: self-hosted Chatwoot, Twenty and GlitchTip in the UAE, security baseline, upload scanning, status page, CI cache; zero manual deploys | Proposed; support part superseded by ADR 0055 |
| [0045](0045-video-worker-deployment.md) | Video worker deployment: AWS Batch on GPU spot in me-central-1, presigned URLs only, keyless submit, CDK in `infra/video-analysis` | Superseded by ADR 0073; AWS GPU stack retired 27 Nov 2026; Vision runs on GCP |
| [0046](0046-regional-cells-data-residency.md) | Regional cells: one Encore environment per region, accounts per region, a global slug/domain directory with no personal data | Proposed (Phase 0 implemented) |
| [0047](0047-apps-built-in-add-on-connection-pack.md) | Apps: built in, add-on, connection, pack; one catalogue, one entitlement gate (vocabulary and never-gated list decided; catalogue index and gate not built) | Proposed; sections 4 to 6 superseded by ADR 0053 |
| [0048](0048-modules-thin-services-logic-in-packages.md) | Modules: thin services, logic in packages; `@academorix/domain` split by folder behind re-exports (amends ADR 0010) | Proposed |
| [0049](0049-add-on-boundary-and-manifest.md) | Add-on boundary and manifest: the core never imports an add-on; own service, RLS, entitlement, downgrade and erase declared | Proposed; section 1 superseded by ADR 0053 |
| [0050](0050-website-revamp-exceptions.md) | The website revamp: flags on from day 1, Turnstile and widget-frame exceptions, own-domain add-on and re-check rules, one hub and workspace address namespace, website operator routes in marketing, account-owned hub rows, emailed step-up code | Accepted |
| [0050](0050-api-catalogue-from-code.md) | API catalogue extracted from code (`docs/api/actions.json`), compatibility check, `defineEndpoint` with `run` for new endpoints; amended 17 Nov: the Academorix generator (`defineService`, `defineAction`, `defineQuery`, committed generated Encore files); compose and the hand registry withdrawn (supersedes 0019, 0018 in part) | Accepted (path A), amended |
| [0051](0051-service-and-package-structure.md) | Services stay flat; `@academorix/domain` split by folder behind a re-export; ADR 0048 amended (EntityManager as the port, endpoint declaration) (supersedes 0010 decisions 2, 3, 6) | Accepted (path A) |
| [0052](0052-shared-platform-packages-stay-local.md) | Shared platform packages stay in this repository; no Stackra dependency; copies carry a NOTICE (supersedes 0026) | Accepted (path A) |
| [0053](0053-apps-catalogue-row-and-gate.md) | Apps and add-ons: generated facts plus a hand-written decision manifest, the catalogue row and one server gate `assertApp` (supersedes 0047 sections 4 to 6, 0049 section 1) | Accepted (path A) |
| [0054](0054-ai-agent-tools-and-approvals-as-built.md) | AI writes behind approval cards; tools a closed list; generated tools from the catalogue, off by default, never special-category (supersedes 0007 decision 4; accepts 0016, 0037, 0038, 0043 as built) | Accepted (path A) |
| [0055](0055-support-stack-chatwoot-twenty.md) | Support stack: Chatwoot and Twenty, no Intercom (supersedes 0044 support part, spec 046 Intercom parts) | Accepted |
| [0056](0056-realm-registry-and-sign-in-context.md) | Realm registry and sign-in context: the host decides the realm | Accepted |
| [0057](0057-authority-principal.md) | The authority principal: Oversight officials are not academy members | Accepted |
| [0058](0058-venue-shape-model-and-3d-engine.md) | Venue shape model (one JSON document per venue, draft and published versions in facilities) and the 3D engine `@academorix/venue` on three.js, loaded only when 3D opens | Proposed |
| [0060](0060-oversight-own-contract-package.md) | Oversight has its own contract package, `@academorix/oversight-api`: the exception to AGENTS rule 1, why it is not inside `@academorix/api`, what may move later, the adapter swap rule | Proposed |
| [0061](0061-oversight-privacy-levels-and-suppression.md) | Oversight privacy levels A to D and suppression: officials never see a child's name, named records only in an approved view, floor and secondary suppression, one pure module | Proposed |
| [0062](0062-oversight-route-table-source-of-truth.md) | The Oversight route table (`OVERSIGHT_ROUTES`) is the source of truth for HTTP: generated spec, OpenAPI, JSON Schemas, drift test, mock server, service skeletons; relation to ADR 0018 and 0019 | Proposed |
| [0063](0063-oversight-wire-protocol.md) | The Oversight wire protocol: the platform's error shape, reason codes, step-up, request id, idempotency, `If-Match` revisions, CSRF header, paging, `202`, retries | Proposed |
| [0064](0064-oversight-jurisdiction-profile-and-languages.md) | The jurisdiction profile and the language module: jurisdiction words as data, the law's terms, fifteen languages with a 90% offer rule, Latin digits, Gregorian dates, region as a registry id | Proposed |
| [0065](0065-oversight-authority-audit-and-governed-writes.md) | Authority audit and governed writes: the approvals engine, the authority's own audit log outside the tenant chain, openings mirrored to academies | Proposed |
| [0066](0066-oversight-regional-cells-and-apps-catalogue.md) | Oversight, regional cells and the Apps catalogue: an authority and its academies in one cell, a product of its own (not an Apps tile), the `services/oversight` plan; proposes amendments to ADR 0046 | Proposed |
| [0067](0067-landing-architecture-and-delivery.md) | The landing: a limited marketing styling layer (tokens only, named artwork exceptions), content in Sanity with prices from the price book, Next.js on Cloudflare through OpenNext, the check scripts (renumbered from 0050, 18 Nov) | Proposed |
| [0068](0068-landing-languages.md) | Landing languages: fifteen, three prerendered (en, ar, ru), twelve served on demand from static dictionaries, all Beta except English and Arabic (renumbered from 0051, 18 Nov) | Proposed |
| [0069](0069-generated-live-shot-frames.md) | Landing product frames are generated live HTML: canvas markup captured into the repo, rendered inert, regenerated from the design canvas (renumbered from 0052, 18 Nov) | Proposed |
| [0070](0070-ops-website-control.md) | Ops website control: Ops is the one door, Sanity the engine behind it, global code-enforced tables, a versioned price catalogue behind `billing.catalogue.fromRecord` (amends ADR 0015 for the website service; renumbered from 0053, 18 Nov) | Proposed |
| [0071](0071-console-base-components-stackra-ui.md) | The console's base components come from `@stackra/ui`: moved by a checked codemod from a type-generated mapping, themed by an Academorix bridge (never Stackra's theme), HeroUI Pro kept where Stackra has no equivalent, HeroUI pinned to Stackra's version; drawers next (renumbered from 0068, 26 Nov) | Proposed |
| [0072](0072-one-layout-for-every-repo.md) | One layout for every repo: the OS layout (`docs/standards/repo-layout.md`), app renames ops / cms / landing, three stages with every move by script, a report-only structure check (supersedes 0051 decision 1; written as 0052, renumbered 26 Nov) | Accepted |
| [0073](0073-video-analysis-cpu-doha.md) | Video analysis on CPU in Doha (GCP me-central1): a Cloud Run job, the generic RF-DETR Small weights (v1 / v2 fine-tunes not shipped), the fake engine as rollback, per-kind runner flags, a GCS store with resumable uploads (supersedes 0045) | Proposed |
| [0076](0076-device-proof-webauthn.md) | Device proof: WebAuthn passkeys on web and native (`react-native-passkey`), one server verifier in identity (`@simplewebauthn/server`); device binding, signed challenge, attestation stored as given, place check separate, offline challenges per ACA-883 (ACA-810) | Accepted (CTO decision) |
| [0079](0079-product-apps-own-a-path-on-the-academy-host.md) | Product apps own a path on the academy host: Venue at `/venue/*` on every console host, its own Worker behind the console Worker's service binding, same origin so session, tenant hint, scope and lock carry over; the console keeps "Open Venue →" and two guards keep Venue code out of its bundle (amends 0014 §6; written as 0074, renumbered 28 Nov) | Accepted |
