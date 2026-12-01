# Academy Identity Verification Service — KYC + KYB

**Status:** Draft final plan for engineering, product, security, privacy, and procurement review  
**Version:** 1.0  
**Prepared:** 15 October 2026  
**Product context:** Academy / Academorix multi-tenant academy-management platform, covering athletes, parents and guardians, coaches, staff, academy administrators, and academy businesses.  
**Decision requested:** Approve a provider-neutral identity-verification service; use Didit KYC and Didit Business Verification (KYB) as the first proof-of-concept candidates, subject to country-coverage, security, legal, privacy, data-residency, and pricing validation.

## Contents

1. [Executive recommendation](#1-executive-recommendation)
2. [What KYC means for Academy](#2-what-kyc-means-for-academy)
3. [Provider options and cost comparison](#3-provider-options-and-cost-comparison)
4. [Functional requirements](#4-functional-requirements)
5. [Architecture recommendation](#5-architecture-recommendation)
6. [Data model](#6-data-model)
7. [API and event contract](#7-api-and-event-contract)
8. [Security, privacy, and child safeguards](#8-security-privacy-and-child-safeguards)
9. [Open source and self-hosting](#9-open-source-what-is-reasonable-to-self-host)
10. [Delivery roadmap](#10-delivery-roadmap)
11. [Acceptance criteria](#11-acceptance-criteria)
12. [Open decisions before production](#12-open-decisions-before-production)
13. [Final decision proposal](#13-final-decision-proposal)
14. [References checked](#14-references-checked)


---

## 1. Executive recommendation

Build **Academy's own identity-verification orchestration service** and integrate a managed provider for high-assurance individual identity checks and business verification. Academy should own its workflow, policy, consent/notice records, tenant boundaries, normalized results, manual review, audit trail, and provider abstraction. The specialist provider should perform identity-document checks, liveness/face match when justified, and registry-based business verification.

### Recommended decision

1. **Use Didit KYC as the first individual-verification POC** for roles and cases that genuinely require government-ID assurance. Keep lower-risk account, age, and guardian workflows lighter where policy permits.
2. **Use Didit's Business Verification / KYB as the first organization-verification POC.** Didit describes a business workflow that can combine registry lookup, entity details, key people, supporting documents, and optional AML screening; linked individuals may need separate KYC sessions. See the current [Didit KYB workflow documentation](https://help.didit.me/business-verification/business-verification-kyb).
3. **Do not treat Didit as approved for production yet.** Prove real-world company coverage for the exact UAE jurisdictions and entity types that Academy will onboard (including relevant mainland and free-zone entities), and Saudi registrations if KSA is in the launch scope. Registry coverage is per data point; a company match does not guarantee that officers or ultimate beneficial owners (UBOs) are available from the registry.
4. Keep the provider behind provider-neutral interfaces. KYC and KYB have different capabilities, workflows, pricing, and child-person sessions, so do not force them into one undifferentiated API or status model.
5. Avoid storing raw identity documents, selfie images, biometric templates, or full vendor payloads in Academy by default. Use the provider's hosted/SDK flow and retain minimized results and references only when sufficient.
6. **Do not require full KYC for every Academy user.** Athlete/guardian, coach/staff, tenant administrator, legal entity, and business representative are different subjects and require different evidence.
7. Keep AML/sanctions screening optional and policy-driven. Do not switch it on merely because the vendor exposes it; enable it only when Academy's documented risk model, business model, contract, or legal obligations justify it.
8. Reconfirm the pricing before implementation starts. As of this plan date, Didit publishes $0.33 for its full-KYC bundle with 500 free monthly bundles, and $2.00 per KYB business verification before add-ons. Didit also announces pricing changes effective **1 November 2026**. KYB is not in the free tier, and linked KYC, AML, registry tiers, and other modules may add cost.
9. Use open-source libraries selectively for non-authoritative OCR or workflow support, not as the initial source of truth for document authenticity, liveness, business-registry validation, or ownership verification.

### Terminology

Use **KYC** for individual identity verification and **KYB** (Know Your Business) for legal-entity/business verification throughout the codebase and product. “KYP” may be used informally by some organizations for “Know Your Partner,” but Didit's product is named **Business Verification / KYB**. If Academy later needs partner, vendor, or sponsor due diligence, model that as a business onboarding purpose using KYB plus separately configured checks—not as a new synonym for individual KYC.

### Decision in one sentence

**Build Academy-owned orchestration, policy, records, and review; pilot Didit for both KYC and KYB; enable only the minimum checks required per role and market; launch only after live country/entity tests and privacy/security approvals.**

---

## 2. What “KYC” means for Academy

Academy is an academy-management platform, not automatically a regulated financial institution. The service should therefore support configurable identity and eligibility checks rather than automatically impose a financial-services KYC process on every member.

### Verification tracks

| Track | Who | What it proves | Recommended initial treatment |
|---|---|---|---|
| Account assurance | Every account | Control of email/phone; stronger account security | Email verification; phone OTP where useful; MFA for privileged staff |
| Athlete enrollment | Athlete | Claimed identity attributes and age/eligibility information | Collect minimum profile data; validate age using the least intrusive acceptable method |
| Parent / guardian | Parent or legal guardian | Adult identity and, where required, authority to act for a minor | Verify the adult when necessary; record consent and relationship evidence separately |
| Coach / staff | Coaches, medical/safeguarding staff, academy employees | Identity of the adult who will work with athletes | ID verification where justified; treat qualifications, licenses, references, and background checks as separate checks |
| Academy / organization (KYB) | Academy, club, operator, franchise, supplier, or business tenant where verification is required | Legal-entity existence, registry attributes, declared/available ownership and officers, and supporting documents | Pilot Didit KYB; verify exact registry coverage and use documented manual fallback for gaps |
| High-risk / exception | A user or transaction flagged by policy | Additional assurance due to risk or suspected fraud | Step-up identity verification, manual review, and a documented appeal/retry path |

### Important distinctions

- **Identity proofing:** Is the person presenting the claimed identity document likely to be that person?
- **Account authentication:** Is the person controlling an account that was previously enrolled? Use passkeys/MFA/session security; KYC is not a replacement for authentication.
- **Age verification:** Is the user within the permitted age group? This can sometimes be satisfied by a less intrusive age assertion or guardian workflow instead of a full document-and-selfie check.
- **Guardian authority:** Is this adult authorized to consent or manage the minor's account? Adult ID verification alone does not establish the relationship.
- **Professional credential verification:** Is a coach's certificate/license authentic and current? This is separate from identity verification.
- **KYB:** Does the legal entity exist, what is its registration/status, who are its available officers/owners, and what evidence supports the declared structure? KYB alone does not always prove that the specific person initiating onboarding has authority to bind the entity; Academy should verify that authority separately when required.
- **KYP / partner due diligence:** If Academy later uses this phrase for a supplier, sponsor, agent, or partner, implement it as a business-onboarding use case that composes KYB with additional contractual or risk checks. Do not treat “KYP” as a substitute for the provider's KYB product name.
- **AML/sanctions screening:** Only enable if the operating model, contract, risk decision, or law genuinely requires it. A provider offering it does not by itself make it necessary for Academy.


---

## 3. Provider options and cost comparison

Prices below are the public prices found during research on 15 October 2026. They are indicative, not offers or a guarantee of account eligibility. Prices, supported document types, and terms must be reconfirmed directly with each vendor before procurement.

| Option | Public starting price found | Strengths | Weaknesses / checks | Academy recommendation |
|---|---:|---|---|---|
| **Didit** | $0.33 per full KYC workflow after the published free allowance; 500 full workflows/month advertised free | Public pricing, pay-as-you-go, no stated monthly minimum on the public page, web and mobile SDKs, UAE page lists Emirates ID/GCC ID/passports | Public page says pricing changes 1 Nov 2026; default processing/storage is in the EU; country/document coverage, deletion, enterprise residency, and terms need verification | **First POC candidate** |
| **Veriff Essential** | $0.80/check and $49/month minimum on its self-serve page | Hosted flow, ID data extraction, automated decisioning, liveness; clear self-serve pricing | Minimum monthly commitment; confirm required country/document coverage, regions, SDK support, review model, and contract terms | Second provider for a comparative POC if needed |
| **Sumsub Basic** | $1.35/verification and $149 monthly minimum on its pricing page | Broad verification and configurable compliance workflows; useful if later needs become more regulated | Higher published minimum; includes or offers features Academy may not need; check actual country coverage and data-region options | Consider if compliance/workflow depth outweighs cost |
| **Stripe Identity** | $1.50 per document + selfie verification; first 50 verifications free on its public page | Straightforward integration, polished hosted flow, good if Academy already uses Stripe in a supported configuration | Public pricing is much higher than Didit's; confirm Identity availability for the actual Stripe account country, document types, and business model | Not the cost leader for this use case |
| **Self-hosted open-source stack** | No per-check vendor fee; infrastructure and engineering cost are variable | Control over infrastructure and data flow; can help with OCR and document intake | Academy must build and validate liveness, spoof/deepfake resistance, document authenticity, country-specific validation, fraud operations, reviewer tooling, monitoring, and model governance; licensing of model weights may differ from code | **Do not use as the initial production KYC engine**; use open-source selectively for low-risk document workflows or later in-house capability |

Sources: Didit pricing and UAE coverage ([pricing](https://didit.me/pricing/), [UAE verification](https://didit.me/solutions/countries/uae/), [developer docs](https://didit.me/developers/)); Veriff self-serve plans ([pricing](https://www.veriff.com/plans/self-serve)); Sumsub pricing ([pricing](https://sumsub.com/pricing/)); Stripe Identity ([product and pricing](https://stripe.com/identity)); PaddleOCR licensing ([repository](https://github.com/PaddlePaddle/PaddleOCR)).

### Didit cost examples

Using the published $0.33 price for a full-KYC workflow and assuming one paid workflow per verified person, before discounts, retries, extra modules, tax, or special contract terms:

| Full-KYC workflows/month | Simple list-price estimate |
|---:|---:|
| 100 | $0, if all fall within the advertised monthly free allowance |
| 500 | $0, if eligible for the advertised monthly free allowance |
| 1,000 | About $165 for 500 paid workflows |
| 2,000 | About $495 for 1,500 paid workflows |
| 5,000 | About $1,485 for 4,500 paid workflows |

These are not total Academy costs; they are **provider-fee illustrations only**. They assume the current published rates remain applicable, and the provider advertises automatic volume discounts. The pricing page states that its pricing changes on **1 November 2026**, which is after this plan's preparation date. Recheck the actual price and included modules before approval.

The cheapest product decision is usually not selecting the cheapest full-KYC vendor. It is **avoiding unnecessary full-KYC checks**. If, for example, only coaches and tenant administrators need government-ID verification, Academy may require far fewer checks than its total athlete/parent user count.

### Didit KYB cost model and budget assumptions

Didit's published help page currently lists the following KYB line items. These are provider list prices observed on 15 October 2026, not a quote or a production price guarantee:

| KYB component | Published list price | Planning note |
|---|---:|---|
| Business verification workflow | $2.00 per business | Registry lookup, company data cross-checking, key-person identification where available, and document collection within the selected workflow; confirm the exact enabled registry/data tier. |
| Company AML screen | $0.20 per screen | Optional; do not enable by default. |
| Person AML screen | $0.20 per UBO/officer screen | Optional and priced per person screened. |
| KYC for a linked person | Standard KYC workflow price | May be required for particular officers/UBOs; cost depends on the selected workflow and current rate card. |
| Extra registry data tier or jurisdiction-specific source | May vary | Confirm country and entity-type pricing with Didit before calculating production cost. |

**Illustrative example only:** one $2.00 KYB workflow, one $0.20 company AML screen, two $0.20 person AML screens, and two individual KYC flows at the currently published $0.33 full-KYC rate would total **$3.26**. This is not the default Academy flow: without optional AML and without linked person KYC, the same example begins at $2.00, before any special registry tier or other billable module. A provider may bill completed modules even when an overall case is declined or incomplete.

KYB is not included in Didit's advertised 500-free-monthly-full-KYC allowance. The public pricing page announces a price change effective 1 November 2026. Because Academy's build and launch may straddle that date, obtain a dated quote or written confirmation for: (a) the selected full-KYC modules, (b) each required KYB tier/country, (c) linked-person KYC, (d) optional AML, (e) retries/declines, and (f) retention/data-residency requirements. Do not use the illustrations above as a locked budget.

Official references: [Didit KYB workflow and prices](https://help.didit.me/business-verification/business-verification-kyb), [Didit KYB registry coverage](https://help.didit.me/business-verification/kyb-registry-coverage), and [Didit's current public pricing page](https://didit.me/pricing/).

### What the initial provider POC must prove

Do not select a vendor from price alone. Run a controlled test using representative, synthetic or consented documents for the launch markets and obtain written answers to:

- Can it verify each required national ID, passport, and residence document, including the latest document formats, Arabic/Latin names, and relevant country-specific fields?
- For KYB, which exact UAE company registries and entity types resolve successfully (mainland, free-zone, branch, sole establishment/proprietorship where relevant), and which KSA company types/registries are supported if Saudi Arabia is in scope?
- For each target jurisdiction, which business data points are returned independently: legal name, registration number, status, address, directors/officers, shareholders, UBOs, source documents, and registry timestamp/source? Request a current coverage matrix in writing and run live lookups using consented/authorized real test companies; a sandbox with mocked registry data cannot prove actual company coverage.
- How are registry mismatches, unsupported entities, unavailable ownership data, recent company changes, and companies that cannot be found handled? Academy must have a documented evidence/manual-review fallback.
- Does the KYB workflow create separate person sessions for officers/UBOs, and how are parent/child sessions, invitations, retries, and terminal statuses represented?
- Is the exact verification flow available to Academy's contracting entity and intended countries?
- Does the response expose the specific attributes Academy needs (e.g., name, date of birth, document expiry, result/reason codes) without requiring long-term storage of raw images?
- Which checks are included in the quoted full-KYC bundle and which are charged separately (active/passive liveness, face match, duplicate detection, manual review, white-labeling, proof of address, business checks)?
- Where are captures, biometrics, logs, backups, and support-access data processed and stored? Can the vendor contractually support the required region, if any?
- Can Academy set retention and delete an individual session and its biometric/document data? What remains in backups and audit records after deletion?
- Is a signed Data Processing Agreement (DPA) available, with a current subprocessor list, breach notification commitments, security assurance reports, and no model-training use outside the agreed purpose?
- Are SDKs compatible with Academy's actual web and mobile stack, accessibility needs, languages, and app-store constraints?
- How are false rejects, failed captures, timeouts, manual-review states, appeals, and provider outages handled?
- How are webhooks signed, retried, versioned, and protected against replay?


---

## 4. Functional requirements

### 4.1 Policy and configuration

- Verification policies per country/market, tenant, user role, age band, legal-entity type, verification purpose, and risk tier.
- A policy must specify the required evidence, provider workflow, whether selfie/liveness is allowed or needed, acceptance/manual-review rules, expiry/reverification period, retention period, notice version, and reviewer permissions.
- Organization policies must specify required registration fields/documents, evidence hierarchy (live registry result vs. official document vs. self-declaration), required officers/UBOs, ownership threshold when applicable, representative-authority evidence, and which missing fields require manual review.
- Keep AML/sanctions configuration separate from the basic KYB policy, with explicit approval, scope, match handling, and cost controls.
- Version every policy. Store the policy version used for a decision so that historic outcomes remain explainable after rules change.
- Allow a tenant to enable only workflows permitted by the Academy platform and applicable law; tenant settings must not be able to disable platform-level safety or privacy controls.

### 4.2 Verification session lifecycle

1. Determine whether the user needs verification and choose the least intrusive acceptable level.
2. Present a clear, localized notice explaining purpose, data collected, provider involvement, retention, and available alternatives where applicable.
3. Record consent or the other applicable legal basis and notice version. For a child or person lacking legal capacity, route through the legally appropriate guardian workflow.
4. Create a provider session from the Academy backend; associate it with tenant ID, subject ID, verification purpose, policy version, and an internal correlation ID.
5. Redirect to the provider's hosted flow or launch its supported SDK. Do not expose the provider secret in a browser or mobile application.
6. Receive a signed webhook and verify the signature, timestamp/replay window, event identity, provider session mapping, and idempotency key.
7. Fetch/confirm the authoritative decision from the provider when appropriate; never trust an unverified client-side “success” callback.
8. Translate provider-specific statuses and reason codes into Academy's stable domain statuses.
9. Auto-approve only when the configured policy passes. Ambiguous results, low confidence, suspected fraud, or unsupported documents go to manual review.
10. Notify the appropriate user/admin of the next step without exposing internal risk signals or another person's data.
11. Retain only required records; expire or delete vendor evidence according to policy; process access/deletion requests as legally appropriate.

### 4.2.1 Organization and business verification (KYB)

1. Academy policy decides whether organization verification is required before tenant activation, marketplace access, sponsorship, payments, or another higher-trust capability. Do not automatically require it for every trial tenant unless product, contractual, or legal requirements justify that friction.
2. Collect the minimum information needed to identify the legal entity: country of registration, legal name or registration number, entity type, and a contact for the authorized representative.
3. Start the Didit KYB session from the backend. Prefer the provider-hosted flow/SDK; never expose API credentials. Preserve a provider parent-session ID and internal organization verification ID.
4. Resolve the correct registry record and compare the provider-returned legal name, registration number, status, address, and available source data with the user's claim. Retain the source and timestamp/registry metadata where supplied.
5. Collect/confirm officers, shareholders, and UBOs as available. Do not interpret an empty registry field as “no owners” or automatically as provider failure; treat it as a coverage gap and follow the policy: collect supporting official documents, ask the business to declare the missing information, or route to manual review.
6. Verify the identity of the representative and any officers/UBOs selected by policy through separate linked KYC child sessions where required. Link each person by internal subject ID and relationship type; do not duplicate individual identity evidence into the organization record.
7. Keep entity-level checks distinct from people-level checks. Company AML screening, person AML screening, and KYC are separate toggles/costs. Default to off unless the approved risk/legal policy explicitly needs them.
8. Aggregate the KYB parent case only when every required sub-check is in an acceptable terminal state. “Awaiting User” is a valid state while required people complete their own sessions; do not classify it as a technical failure.
9. If the registry lookup is mismatched, incomplete, stale, or unavailable, request the right identifier or approved documents and route to manual review. Do not auto-approve solely from a self-declared company name or uploaded certificate when independent verification was required.
10. Final approval of the company must not automatically grant tenant-administrator privileges. Separately authorize the representative's role, control of contact channels, and permission to bind or administer the tenant.
11. Support change monitoring/reverification for material changes (company inactive/dissolved, legal name or registration changes, ownership/control changes, expired licenses, or risk alerts) only where the vendor and Academy's contract/policy support it.

### 4.3 Manual review console

- Queue of cases needing review, filterable by tenant, country, workflow, reason, age band where appropriate, and SLA.
- Business-review reasons: registry mismatch, inactive/unknown company status, insufficient registry data, missing UBO/officer information, entity-type mismatch, supporting document needed, representative authority unclear, and possible name-screening match (if screening is enabled).
- Least-privilege reviewer roles, mandatory MFA for reviewers, and logged access to sensitive results.
- Clear evidence of what the vendor checked and which rules passed/failed; don't expose more source imagery than the reviewer needs.
- Reviewer actions: approve, reject, request resubmission, escalate, or mark provider issue; require a reason code and optional notes.
- Two-person approval for exceptional high-risk overrides where justified.
- Reviewer decisions must not be editable without an audit event. Preserve the previous value, actor, timestamp, reason, and policy version.
- Appeal and re-submission journey; reasonable limit on repeated attempts and abuse controls.

### 4.4 Expiry and re-verification

- Mark verification as expired when the document expires or the configured validity period ends.
- Reverify after a material identity change, suspected account takeover, a high-risk event, a role change, or policy-required interval.
- Don't routinely request a fresh biometric check when a lower-friction authentication or data refresh would meet the purpose.
- Provide a defined deletion path for obsolete evidence and a separate schedule for records that must be retained for a documented legal/operational reason.

### 4.5 Reporting and operations

- Counts of sessions created, completion rate, auto-approval rate, manual-review rate, rejection reasons, time to decision, retry rate, vendor errors, and provider cost.
- Segment business workflows by entity country/type, source (registry vs. document/self-declaration), missing-data rates, number of linked people, parent-session waiting time, and spend per KYB case. Track separately the costs for entity verification, registry tiers, each linked-person KYC, and each optional AML screen.
- Break down by provider/workflow/country/tenant only where privacy policy and access rights permit it.
- Alert on webhook failures, provider outage, queue backlog, error-rate spikes, unexpected cost spikes, duplicate events, and elevated false rejection rates.
- Never send raw IDs, selfies, document numbers, full DOBs, access tokens, or provider secrets to analytics or application logs.


---

## 5. Architecture recommendation

### High-level layout

```text
Academy Web / Mobile Apps
          |
          v
Academy API / BFF (authentication, tenant context, permissions)
          |
          v
Identity Verification Service (NestJS)
  |       |            |             |
  |       |            |             +--> Policy Engine
  |       |            +----------------> Audit / Outbox Events
  |       +-----------------------------> Verification Repository (PostgreSQL)
  +-------------------------------------> Provider Adapter Interface
                                             |
                       +---------------------+--------------------+
                       |                     |                    |
              Didit KYC adapter   Didit KYB adapter   Future provider(s)
                       |
                       v
             Vendor-hosted flow / SDK
                       |
                       v
             Signed webhook endpoint
                       |
                       v
             Result normalization -> policy decision -> Academy events
```

### Suggested placement in the monorepo

Keep provider-neutral contracts and shared types in the platform layer, and deploy the orchestration service independently:

```text
packages/
  os/
    platform/
      identity/                 # provider-neutral identity concepts/contracts
      policy/                   # or a shared policy package, if already present
services/
  identity-verification-service/
    src/
      modules/
        verification/
        provider-registry/
        providers/
          didit/
        policy-engine/
        guardian-consent/
        organization-verification/
        business-parties/
        manual-review/
        audit/
        webhooks/
      main.ts
```

Align names with the current Academy/Figentra workspace conventions before scaffolding. Keep shared contracts separate from provider-specific implementation. Avoid a generic “registry of everything”: the provider registry should only resolve a named adapter and supported capabilities. Policy, workflow, and verification records remain explicit domain modules.

### Service responsibilities

**KYC service owns:** verification cases, sessions, policies, consent/notice evidence, internal states, provider adapters, normalized outcomes, reviewer decisions, audit history, retention orchestration, and events.

**Identity/auth service owns:** login credentials, sessions, MFA/passkeys, account recovery, and authorization. Do not store provider API secrets or government ID images in the ordinary user profile service.

**Academy domain services own:** enrollment, guardian-to-athlete relationship, coach/staff role assignment, tenant onboarding, and business rules. KYC should return a result; Academy's domain service decides what actions that result permits.

### Provider interface

Keep the individual and business capabilities explicit. A provider may implement one or both, but Academy's domain services should not assume KYC and KYB behave identically. Use shared transport/webhook primitives where possible, then separate capability interfaces (names are illustrative):

```ts
export interface IndividualVerificationProvider {
  readonly key: string;
  supports(policy: IndividualVerificationPolicy): Promise<ProviderCapabilityResult>;
  createSession(input: CreateIndividualSessionInput): Promise<ProviderSessionResult>;
  getDecision(input: GetIndividualDecisionInput): Promise<ProviderDecisionResult>;
  verifyWebhook(input: VerifyProviderWebhookInput): Promise<VerifiedProviderEvent>;
  deleteEvidence?(input: DeleteProviderEvidenceInput): Promise<DeleteEvidenceResult>;
}

export interface BusinessVerificationProvider {
  readonly key: string;
  supports(policy: BusinessVerificationPolicy): Promise<ProviderCapabilityResult>;
  createBusinessSession(input: CreateBusinessSessionInput): Promise<ProviderBusinessSessionResult>;
  getBusinessDecision(input: GetBusinessDecisionInput): Promise<ProviderBusinessDecisionResult>;
  verifyWebhook(input: VerifyProviderWebhookInput): Promise<VerifiedProviderEvent>;
  deleteEvidence?(input: DeleteProviderEvidenceInput): Promise<DeleteEvidenceResult>;
}
```

Normalize provider results into Academy-owned enums. Do not leak provider-specific status names into Academy's public API or database domain model. The adapter must normalize both parent KYB outcomes and linked person-session outcomes without losing the relationship between them. Keep the raw vendor payload out of ordinary logs; if operationally necessary, store a tightly access-controlled, minimized version with a short retention period. Preserve provider source/coverage metadata so a reviewer can distinguish independently verified registry data from company-declared data.

### Recommended technical choices

- **Backend:** NestJS service, consistent with the existing stack.
- **Database:** PostgreSQL for cases, policy versions, state transitions, consent records, provider references, and audit metadata.
- **Async processing:** the existing approved queue/event infrastructure; use an outbox pattern to avoid losing events between database commit and publish.
- **Files:** preferably no raw-document storage in Academy. If unavoidable, encrypted object storage, short-lived signed URLs, malware/type validation, strict TTL deletion, and separate KMS-managed keys.
- **Secrets:** central secret manager (e.g., the existing approved Doppler setup); rotate provider secrets and maintain separate sandbox/production credentials.
- **Webhooks:** dedicated endpoint per provider or a clearly routed provider endpoint; raw-body signature verification, timestamp/replay checks, rate limits, idempotency, and durable event processing.
- **Observability:** metrics and correlation IDs; redact sensitive data from logs, traces, error reporting, and support tooling.

### Suggested normalized internal statuses

`not_required`, `not_started`, `session_created`, `in_progress`, `submitted`, `pending_provider`, `awaiting_user`, `needs_review`, `verified`, `rejected`, `expired`, `cancelled`, `provider_error`. For KYB, use additional sub-check states (for example, `registry_match`, `registry_mismatch`, `ownership_data_incomplete`, `representative_pending`, and `linked_persons_pending`) as structured reason/check values—not as substitutes for the overall case status.

Keep the reason separate from the status. Example reason categories: `document_expired`, `unsupported_document`, `document_unreadable`, `face_match_failed`, `liveness_failed`, `possible_duplicate`, `data_mismatch`, `provider_unavailable`, `manual_review_required`. Only return safe, user-facing reasons to the client; keep sensitive anti-fraud indicators restricted.


---

## 6. Data model

Use identifiers and metadata instead of duplicating sensitive evidence. This is a starting model, not a requirement to create a separate table for every noun if the existing architecture has a better pattern.

### Core entities

- `verification-case`: subject type/ID, tenant ID, purpose, country, policy version, internal status, assigned reviewer, created/updated timestamps, expires-at.
- `verification-attempt`: case ID, provider key, provider session ID, attempt number, initiated/completed timestamps, normalized result, safe reason codes, provider latency, billable module summary.
- `verification-evidence-reference`: provider evidence/session reference, evidence type, collection timestamp, deletion deadline/status. Store no document image or selfie here.
- `consent-record`: subject or guardian ID, purpose, notice version, language, recorded action, timestamp, lawful-basis/reference field, withdrawal timestamp if applicable.
- `guardian-link`: guardian subject ID, athlete subject ID, relationship type, proofing state, source/evidence reference, verified-by, validity interval. Do not infer this relationship from an adult's successful KYC result.
- `organization-verification`: tenant/organization ID, legal entity type, registration country, claimed and normalized legal name, registration reference (encrypted or access-restricted where sensitive), registry/provider reference, source/last-checked timestamp, returned company status, document references, representative subject ID, policy version, overall status, review history, and re-verification trigger.
- `organization-party`: organization verification ID, linked internal person/subject ID, party role (director, officer, shareholder, UBO, authorized representative), ownership percentage if applicable, source type (registry/document/self-declared), verification requirement/status, linked KYC case ID if needed, and evidence reference. Store only the ownership and party details required by policy.
- `organization-evidence-reference`: provider evidence ID or internal secure-file reference, document category, issuer/country, created/expiry metadata where required, access restrictions, retention/deletion deadline and state. Do not copy raw documents into ordinary database fields.
- `business-screening-result` (only if screening enabled): screened subject/entity reference, provider screening reference, list/screening type, normalized match state, reviewer disposition, and last-checked timestamp. Do not store unneeded watchlist payloads or unrestricted adverse-media content.
- `verification-policy` and `verification-policy-version`: rules, eligible roles/countries, required checks, threshold/review behavior, expiry, retention, and policy hash/version.
- `review-decision`: reviewer ID, action, reason code, decision timestamp, notes with strict controls, and references to the evidence inspected.
- `audit-event`: actor, tenant, action, target, timestamp, correlation ID, before/after status, source, and relevant policy version.
- `provider-webhook-event`: provider event ID, session ID, signature-verification result, received timestamp, processing status, idempotency key, and minimized payload reference if essential.

### Data minimization defaults

Store only the fields that Academy actually needs after verification, for example: normalized full name when needed, verified date-of-birth/age-band result rather than full DOB where possible, document country/type, expiration date where relevant, outcome, verification time, provider session reference, policy version, and safe reason categories.

Do not store full personal identity number, raw ID image, selfie, video liveness clip, biometric template, or full provider response unless a specific, documented use case and legal review justify it. Treat company registration numbers, tax identifiers, ownership structures, and representative details as restricted business-onboarding data even where they are not biometric data. Do not use a government ID number as the user's primary key. Use a random internal ID and, if duplicate detection is required, prefer the provider's supported feature or a carefully designed keyed token that is not reversible by ordinary application queries.


---

## 7. API and event contract

Illustrative API surface:

- `POST /v1/verification-cases` — create an individual case after authorization and policy evaluation.
- `POST /v1/organizations/{organizationId}/verification-cases` — create or refresh the organization's KYB case after tenant/organization authorization and policy evaluation.
- `GET /v1/organizations/{organizationId}/verification-summary` — return only the business-verification summary permitted to the calling service or authorized tenant admin.
- `POST /v1/organization-verification-cases/{id}/review-decision` — restricted reviewer decision with reason code and audit event.
- `POST /v1/verification-cases/{id}/sessions` — create a provider session and return a short-lived launch URL/token.
- `GET /v1/verification-cases/{id}` — return the caller-permitted status and safe next step.
- `GET /v1/subjects/{subjectId}/verification-summary` — return only the summary permitted to the calling domain service.
- `POST /v1/webhooks/{providerKey}` — validate and queue signed provider events.
- `POST /v1/verification-cases/{id}/review-decision` — restricted reviewer action with reason and audit event.
- `POST /v1/verification-cases/{id}/resubmit` — start an allowed retry after validating policy and retry limits.
- `POST /v1/verification-cases/{id}/deletion-request` — initiate authorized provider/evidence deletion workflow where appropriate.

Use idempotency keys when creating cases/sessions. Apply object-level authorization: a tenant admin must not read a different tenant's case, even if they guess an ID. Never trust the client to provide an arbitrary tenant ID or subject ID without deriving/validating it from the authenticated context.

### Domain events

- `verification.case-created`
- `verification.session-created`
- `verification.submitted`
- `verification.pending-review`
- `verification.verified`
- `verification.rejected`
- `verification.expired`
- `verification.resubmission-requested`
- `verification.evidence-deletion-requested`
- `verification.provider-error`
- `guardian.consent-recorded`
- `organization.verification-updated`
- `organization.verification-review-required`
- `organization.party-verification-required`
- `organization.party-verification-updated`
- `organization.evidence-deletion-requested`
- `organization.reverification-required`

Events should contain IDs, statuses, safe reason categories, tenant, policy version, and correlation IDs—not identity-document images, full document numbers, selfies, or other unnecessary personal information.


---

## 8. Security, privacy, and child safeguards

This section is an engineering checklist, not a legal opinion. Have counsel or the privacy lead map requirements to every market in which Academy operates.

### Security controls

- Encryption in transit and at rest; managed keys and rotation for stored sensitive data.
- Strict tenant isolation at service, database-query, object-storage, admin UI, support-tool, and reporting layers.
- Least-privilege RBAC; MFA for reviewers and tenant/platform administrators; approval for high-risk overrides.
- Verify webhook signatures over the exact raw request body, enforce replay protection, process events idempotently, and queue them durably.
- No secrets in web/mobile bundles; separate sandbox and production credentials; automatic secret rotation where supported.
- Redact PII from logs/traces/crash reports; prohibit raw document/selfie uploads to general support tickets.
- Malware/type/size validation for any upload, plus private storage, short-lived access URLs, and access audit events.
- Vulnerability scanning, dependency/model license review, penetration testing, backup-restoration tests, incident-response runbook, and breach-notification workflow.
- Vendor due diligence: DPA, security reports, subprocessor list, incident commitments, model-training terms, business continuity, deletion behavior, and service-level commitments.
- For KYB, confirm the registry/source provenance, refresh cadence, permitted commercial use, data-source licensing, missing-data behavior, and whether cached data may be retained. Restrict ownership and director information to roles with a business need.
- Separate “business verified” from “user is authorized tenant admin.” Tenant permission grants require an Academy authorization decision and auditable assignment.

### Child and guardian safeguards

- Prefer a guardian-led flow for minors where appropriate and legally required; do not assume that a minor should submit a government ID and selfie directly.
- Collect only the athlete data required for enrollment, eligibility, safety, and operations. Avoid biometric profiling or age estimation where a less intrusive method is adequate.
- Explain the purpose in language a parent/guardian and, where appropriate, the child can understand.
- Record which adult consented, for which child, to which purpose, with which notice version and timestamp. Apply appropriate checks for guardian authority; a relationship checkbox alone may not be sufficient for higher-risk actions.
- Separate identity/guardian verification from sports waivers, emergency contacts, medical clearance, safeguarding/background checks, and media permissions.
- Restrict who can view a child's documents, DOB, contact details, and guardian relationship; provide an auditable path for correction and deletion requests.
- Do not use child identity or biometric data for advertising, unrelated analytics, model training, or tenant-to-tenant data sharing.
- Have a manual alternative for accessibility, unavailable documents, device issues, or provider false rejects; avoid making an automated decision the only recourse for a child's access to core services unless there is a documented legal/safety basis.

### Jurisdiction review points

- **UAE:** obtain legal review of the UAE Personal Data Protection framework and the applicability of Federal Decree-Law No. 26 of 2025 concerning Child Digital Safety. Its published text includes child-safety measures such as age-based controls and age-verification mechanisms for certain digital-platform contexts. Confirm whether and how these obligations apply to Academy's exact service classification and launch model. Do not assume that every platform has the same obligations or that local data hosting is universally required.
- **Saudi Arabia:** map processing to the Personal Data Protection Law and Implementing Regulations. SDAIA's published regulations state that where a data subject lacks full or partial legal capacity, a legal guardian may exercise rights and consent is conditioned on appropriate measures to verify the guardianship relationship. Confirm territorial scope, transfer requirements, notices, and any registration/assessment obligations with counsel.
- **Other countries:** maintain a market checklist for lawful basis/consent, children's data, biometric/sensitive data, cross-border transfers, retention, data-subject rights, breach response, and any sports/education-sector rules.

Official references: [UAE legislation portal — Federal Decree-Law No. 26 of 2025](https://www.uaelegislation.gov.ae/en/legislations/3912/download); [Saudi SDAIA — PDPL implementing regulations / legal guardian provisions](https://dgp.sdaia.gov.sa/wps/portal/pdp/knowledgecenter/details/PDPL2/); [Saudi SDAIA — PDPL resources](https://dgp.sdaia.gov.sa/wps/portal/pdp/home).

### Business-verification and screening safeguards

- Do not interpret a company-registry match as proof that the onboarding individual is an authorized signatory. Collect authority evidence or use a separate approval process when required by policy.
- Maintain provenance for every important KYB field: official registry, uploaded document, or company declaration. Expose provenance to reviewers and apply different confidence/acceptance rules.
- A missing officer/UBO result is a data-coverage gap, not proof of no officer/UBO and not, by itself, grounds for rejection.
- If AML/sanctions screening is enabled, use a documented match threshold, human adjudication for possible matches, and a false-positive/appeal path. Avoid auto-rejecting solely on fuzzy name matches. Confirm that the source license permits the intended screening use.
- Configure retention/deletion separately for company data, person identity data, uploaded evidence, screening results, and audit records; they may have different legal justifications.

### Data retention baseline to validate with counsel

- Raw vendor evidence: do not copy to Academy; set vendor retention to the shortest supported period that meets the documented purpose.
- Academy verification metadata: retain only while needed for enrollment/safety/audit purpose; define a policy by country and case type.
- Failed attempts: store safe failure categories and provider references; avoid keeping raw images indefinitely “just in case.”
- Guardian consent and decision audit: retain for the period justified by the relevant legal/contractual obligations, then delete or irreversibly anonymize.
- Deletion workflow: delete at the provider, delete any Academy evidence/object, clear caches/derived copies when applicable, and record a minimal tombstone/audit record where permitted.

Do not hardcode one universal retention number before legal review. A single global retention period may be incompatible with different purposes and jurisdictions.


---

## 9. Open source: what is reasonable to self-host?

Open-source components can reduce cost for selected non-authoritative steps, but they do not automatically provide a production-grade KYC program.

### Suitable areas for open source

- OCR/text extraction for non-sensitive operational documents or as an assistive pre-processing tool.
- Document type detection and upload validation.
- Internal case-management workflow, audit interfaces, policy logic, and provider abstraction.
- Synthetic test fixtures and local sandbox integrations.

For example, PaddleOCR is published under Apache 2.0 and can be evaluated for OCR. However, OCR only extracts text; it does not by itself prove an ID is genuine, the document has not been altered, the user is physically present, or a selfie belongs to the document holder.

### Why not a DIY production face/document stack first?

A production verifier needs much more than OCR and face similarity: presentation-attack/liveness controls, spoof resistance, handling of screen replays and synthetic media, country-specific document validation, edge-case operations, bias/quality monitoring, accessibility, fraud escalation, and evidence for security and compliance reviews. The model and software licenses also need separate review; open-source code does not always mean every pretrained model or training dataset is commercially licensed.

A self-hosted KYC GitHub project may describe OCR, face matching, liveness, and multi-tenancy, but a repository's own “production-ready” statement is not independent assurance of security, accuracy, legal fitness, or country coverage. Likewise, self-hosted OCR cannot replace authoritative business registry access or UBO ownership sources. Do not approve open-source tooling as the authoritative KYC/KYB engine without substantial due diligence, independent testing, and a documented fallback for each jurisdiction.

### When self-hosting might become justified

Reassess when one or more of these are true:

- recurring provider fees are material at sustained monthly volume;
- a customer or jurisdiction requires an infrastructure arrangement that vendors cannot contractually meet;
- Academy has an experienced identity/fraud ML team and can fund ongoing independent testing and operations;
- the checks are low-risk and do not require authoritative document authenticity or biometric liveness;
- the organization explicitly accepts the lower assurance and residual fraud risk for that workflow.

Even then, keep a SaaS provider available as a step-up or fallback option for higher-risk workflows.


---

## 10. Delivery roadmap

Status and open work live only in `cbc6fc6270:docs/history/REMAINING-TASKS.md` rows 17.1, 17.4–17.7 (and 16.x for UAE PASS); the phases below are the
design sequence the rows follow.

### Phase 0 — Requirements and vendor due diligence (1–2 weeks, estimate)

- Confirm initial launch jurisdictions, supported ID types, organization/entity types, user categories, and expected monthly checks.
- Decide which academy/business tenants require KYB at trial, activation, payment enablement, or only before higher-trust capabilities.
- Ask Didit for an up-to-date KYB country/data-point matrix for UAE mainland, each target free zone, and Saudi Arabia if in scope; obtain live company tests for every required entity route.
- Define which Academy actions require which assurance level.
- Map child/guardian scenarios and identify which flows collect sensitive or biometric data.
- Confirm lawful basis, notices, retention, data-transfer assessment, and provider DPA with counsel/privacy lead.
- Obtain written answers from Didit on exact document support, availability to Academy's contracting entity, processing regions, current pricing, data retention/deletion, model-training use, and incident terms.
- Build a small comparison scorecard against Veriff (and Sumsub only if needed).

**Exit gate:** no production decision until the launch-country document tests and privacy/vendor review pass.

### Phase 1 — Domain contract and sandbox POC (1–2 weeks, estimate)

- Define verification domain types, normalized statuses, policy versioning, provider capability response, and events.
- Integrate an individual KYC session and a business KYB session from Academy web and mobile/admin onboarding flows.
- Test Didit's documented KYB registry mismatch and partial-registry/manual-review scenarios, parent sessions awaiting required linked people, missing UBO/officer data, and a supported manual-document fallback. Do not rely on mocked sandbox registry records to prove country coverage; perform approved live lookups for representative real entities before production.
- Validate signed webhooks, idempotency, timeout/retry handling, pending/manual-review states, and deletion API if available.
- Test a successful case, unreadable document, expired document, mismatch, liveness failure, duplicate callback, out-of-order callback, timeout, provider outage, cancellation, and resubmission.

**Exit gate:** provider-specific data stays behind the adapter and clients never receive vendor secrets.

### Phase 2 — MVP orchestration and internal console (2–4 weeks, estimate)

- Implement case/session storage and lifecycle transitions.
- Implement policy engine for roles, countries, purposes, and required verification steps.
- Implement separate KYC and KYB provider adapters/capability contracts and webhook processing, including KYB parent/child session aggregation.
- Implement manual review queue and strict reviewer permissions.
- Add audit trail, privacy notice/consent records, retention job, and delete workflow.
- Add cost/usage and operational metrics; establish budget alerts.

**Exit gate:** tenant isolation, authorization, audit, retention, and operational alerts pass tests.

### Phase 3 — Academy workflows (2–3 weeks, estimate)

- Integrate verification into guardian onboarding, coach/staff onboarding, tenant/organization KYB onboarding, and exception handling.
- Keep verified-organization status separate from tenant-admin permission, tenant billing activation, and any external regulatory license/permit requirement.
- Keep sports credentials/background/waivers as distinct checks linked to the relevant person/tenant.
- Add localization and accessibility review, especially for Arabic and RTL flows if relevant.
- Add support guidance, user-facing error messages, re-submission, appeal, and manual alternative paths.

**Exit gate:** each role gets only the required flow; child/guardian journeys are end-to-end tested.

### Phase 4 — Pilot, security and launch (2 weeks, estimate)

- Run a limited tenant pilot with real consent and approved retention settings.
- Measure completion rate, false rejects, manual-review burden, average decision latency, cost per successful individual verification, cost per KYB case, linked-person cost, registry match rate, missing-ownership rate, and support cases.
- Conduct security review/penetration test of authorization, tenant isolation, webhook handling, uploads, and reviewer console.
- Run deletion and incident-response exercises; test vendor outage and manual fallback.
- Review contract and SLA, runbook, support access, and escalation contacts.
- Enable production gradually with feature flags and a kill switch per provider/workflow.

**Indicative total:** about 7–13 weeks, depending on the scope and the existing Academy service foundations, number of countries, provider review, and whether legal approvals or data-residency negotiations are needed. Estimates are planning ranges, not delivery commitments.


---

## 11. Acceptance criteria

The first production release should not be considered complete until:

1. Every verification is tied to a subject, tenant, purpose, policy version, and auditable case.
2. Provider secrets never reach client code and provider webhooks are signature-verified and idempotent.
3. Academy does not store raw IDs/selfies by default and can document what information is retained, why, and for how long.
4. The policy engine can require different flows for a guardian, athlete, coach/staff member, and organization.
5. A positive adult identity result cannot automatically set a guardian relationship to verified.
6. Manual review, correction, appeal/resubmission, cancellation, expiry, provider failure, and deletion are supported end-to-end.
7. Cross-tenant reads/writes are prevented and tested; all reviewer access to sensitive results is audited.
8. Provider and application failures do not silently mark someone verified or permanently block them without a recovery path.
9. The product can answer: who verified this person, for what purpose, under which policy, when, with which provider, what the outcome was, and what data remains.
10. The security/privacy owner approves the provider terms, region, retention, notices, and child/guardian flow for each launch jurisdiction.
11. Cost dashboards show monthly sessions and all paid modules so billing surprises can be detected early.
12. Vendor replacement can be tested through the adapter contract without changing Academy domain APIs.
13. Individual KYC and organization KYB are distinct domain workflows with separate policies, cases, status aggregation, permissions, and cost reporting.
14. The product never treats missing registry ownership/officer data as proof that no such persons exist; it follows a configured fallback or review policy.
15. A company verification result alone cannot grant tenant-admin privileges or establish that the initiating person is an authorized signatory.
16. Every required UAE/KSA entity type has passed a documented live-data coverage test, or has an approved manual verification route before production onboarding is enabled.
17. AML/sanctions screening is off unless an approved written policy enables it, and any potential match has a controlled review/appeal process.
18. The billing dashboard separates business verification, registry data tiers, linked-person KYC, company AML, and person AML.


---

## 12. Open decisions before production

The architecture can proceed with defaults, but the following must be confirmed before setting live policies:

The launch-scope answers (countries, ID types, roles, KYB timing, AML) are drafted for sign-off in `apps/academorix/docs/src/internal/integrations/kyc-phase-0-decisions.md` (row 17.1).

- Initial launch country/countries and the exact identity documents to support.
- Which Academy roles genuinely require document-and-selfie KYC, versus email/phone or guardian consent only.
- Whether Academy must verify every organization tenant, or only businesses before activation of higher-trust capabilities (payments, marketplace, sponsorship, vendor access, or other functions).
- Which business legal forms must be supported in each jurisdiction, and whether branches, sole establishments, and free-zone companies need separate fallback procedures.
- What level of evidence is required for a missing UBO/officer result, and which ownership threshold (if any) applies to the relevant operating model. Do not assume one global threshold is legally correct.
- Whether screening company/people against sanctions, PEP, or adverse-media lists is necessary at all for Academy's actual operating model; if so, which subjects and refresh intervals are in scope.
- Expected verified-user volume per month, expected retry rate, and whether KYC is one-time or recurring.
- Whether data must stay in a particular country/region due to law, contracts, customers, or risk appetite.
- Maximum retention per evidence type and whether Academy has any real use case for storing raw evidence.
- Required external checks: coaching certificates, child-safeguarding/background checks, medical clearance, league registration, or other eligibility records. These are not automatically part of KYC.


---

## 13. Final decision proposal

Approve the following implementation path:

- Build a dedicated `identity-verification-service` with provider-neutral individual KYC and business KYB contracts, normalized statuses, policy versioning, manual review, consent/notice metadata, audit trail, retention/deletion orchestration, and billing/usage telemetry.
- **Run Didit KYC and Didit Business Verification (KYB) as the first POC.** Do not make a production-vendor commitment until representative live UAE and, if in scope, Saudi company lookups and individual document tests pass.
- For KYB, use company registry verification and required document/party collection; enable UBO/officer KYC only for the people required by policy. Keep entity AML and person AML off by default unless formally justified and approved.
- Maintain a manual fallback for each supported legal form and jurisdiction where registry or ownership data is incomplete. Preserve source provenance and use different decision rules for registry-sourced vs. self-declared information.
- Launch targeted individual KYC only for roles/cases where it is proportionate: adult coaches/staff and privileged admins where justified, guardians when necessary, and athletes through the least intrusive valid age/guardian flow. Don't collect children's biometric documents by default.
- Use hosted/SDK verification so Academy does not store raw identity material by default. Complete DPA, security, deletion, data-region, cross-border transfer, child-data, and retention review before production.
- Reconfirm all prices before sign-off because Didit announces changes effective 1 November 2026. Cost the full workflow, including KYB business lookup, country/data tier, linked-person KYC, optional AML checks, and billable attempts—not just the headline business price.
- Keep Veriff or another alternative as a fallback comparison if Didit fails country coverage, contractual, privacy, accuracy, or support requirements. Do not implement two providers in the MVP unless the POC exposes a concrete need.
- Do not build a self-hosted production biometric/doc-authenticity engine as the initial path. Reassess only against measured volume, regional requirements, vendor performance, and a realistic total cost of ownership.

### Go / no-go gate for production

**Go** only when: the targeted KYC documents work in live tests; the required business entity types resolve or have an accepted fallback; linked-person flows aggregate correctly; signed webhooks are secure and idempotent; tenant isolation and manual review are tested; deletion and retention work end-to-end; data processing/transfer terms are approved; pricing and enabled modules are documented; and product owners have approved exactly which user and organization roles require verification.

**No-go** if the plan relies only on a sandbox/mock registry response for UAE/KSA coverage, if missing ownership data is treated as a pass without evidence, if provider secrets or raw biometrics are exposed to clients, or if the vendor's data-processing/retention terms do not meet the approved legal and security requirements.


---

## 14. References checked

Provider pages below were reviewed for this draft on 15 October 2026. Prices, capabilities, data residency, and contract terms can change; obtain a written quote/confirmation before procurement.

1. Didit public pricing, module prices, 500 free monthly full-KYC bundles, and announced pricing update effective 1 November 2026: https://didit.me/pricing/
2. Didit Business Verification / KYB workflow and current line-item pricing: https://help.didit.me/business-verification/business-verification-kyb
3. Didit KYB country registry and ownership coverage; data availability differs by data point and missing owners/officers may reflect registry limits: https://help.didit.me/business-verification/kyb-registry-coverage
4. Didit identity verification / UAE document support: https://didit.me/solutions/countries/uae/
5. Didit developer APIs and web/mobile SDKs: https://didit.me/developers/
6. Didit DPA and data residency; public page states EU processing by default and in-country processing may be available on enterprise contracts, subject to availability: https://help.didit.me/data-privacy/dpa-and-data-residency
7. Didit end-user data and deletion responsibilities: https://help.didit.me/end-users/your-data
8. Veriff self-serve plans: https://www.veriff.com/plans/self-serve
9. Sumsub pricing: https://sumsub.com/pricing/
10. Stripe Identity product and pricing: https://stripe.com/identity
11. PaddleOCR repository and license: https://github.com/PaddlePaddle/PaddleOCR
12. UAE Federal Decree-Law No. 26 of 2025 concerning Child Digital Safety: https://www.uaelegislation.gov.ae/en/legislations/3912/download
13. Saudi SDAIA — PDPL resources and implementing regulations: https://dgp.sdaia.gov.sa/wps/portal/pdp/home and https://dgp.sdaia.gov.sa/wps/portal/pdp/knowledgecenter/details/PDPL2/

Prices and legal obligations should be rechecked at procurement/launch. This plan is a technical/product recommendation and does not replace legal review for Academy's actual markets and use cases.
