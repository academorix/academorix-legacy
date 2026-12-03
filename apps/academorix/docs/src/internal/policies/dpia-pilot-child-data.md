# Privacy assessment: children's data in the pilot (DRAFT, ACA-105)

Status: **draft for the DPO's review. Not signed.** Prepared by the CTO's box on 26 Nov 2026 under the owner's
"apply all recommendations" decision of 26 Nov. It is not legal advice and no lawyer has reviewed it. The DPO reviews
it and signs section 10; the owner signs after the DPO.

This is one of three documents for row 7.1 (ACA-105):

1. this privacy assessment (DPIA) for the pilot;
2. the sub-processor list, `apps/academorix/docs/src/internal/policies/sub-processors.md`;
3. the DPA changes for version 1.1 with the UAE and KSA PDPL mapping, `apps/academorix/docs/src/internal/policies/dpa-v1.1-draft.md`.

Sources read: the root `AGENTS.md` PII table and each service's `AGENTS.md`; the pilot agreement
(`apps/academorix/docs/src/internal/policies/legal/pilot-agreement.md`, clauses 3, 6 and Schedule 2); legal text v1.0 (`apps/academorix/docs/src/internal/policies/legal/v1.0`); the backup runbook
(`apps/academorix/docs/src/internal/runbooks/backups-and-restore.md`); the pilot threat model (`apps/academorix/docs/src/internal/security/threat-model-pilot.md`, ACA-106); the
tenant erasure policy (`apps/academorix/docs/src/internal/policies/tenant-erasure.md`); the AI addendum (`apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md`);
`cbc6fc6270:docs/history/REMAINING-TASKS.md` row 0.17 (the 21 Nov owner decisions). Where a fact needs a running environment, it says
**check in production**.

## 1. Scope

The assessment covers what a Founding Academy uses in the pilot (pilot agreement Schedule 2):

| In scope | Out of scope for this assessment (each has, or needs, its own) |
|---|---|
| Athletes, guardians, staff, teams, schedules, attendance | Online payments, pay links, packs and credits (off in the pilot, clause 3.5) |
| Fee plans, invoices and manual payment records | Two-way messaging (off in the pilot, clause 3.6) |
| Safety functions: medical card, pickup people and codes, incidents, safeguarding cases, consents, access log | Academy community (`dpia-academy-community.md`, off in production) |
| Academy-to-family notices and notifications (in-app, push, email, SMS) | Match video, skills and highlights (`dpia-video-analysis.md`, off in production) |
| Academorix AI, off until the academy's administrator turns it on (clause 3.7) | Stylised avatars (`dpia-stylised-avatars.md`), brand import (`dpia-brand-import-context-dev.md`) |
| Accounts, sign-in, sessions, the audit log, support access | Oversight (`dpia-oversight.md`, fixture only) |
| Interim hosting in Doha (section 6) | Wearables (Footbar), only when a guardian connects one; covered by its consent and the AGENTS.md row |

## 2. Roles

- **Controller:** the academy (pilot agreement 6.1; DPA section 2).
- **Processor:** Figentra Technologies FZ-LLC, which operates Academorix.
- **Sub-processors:** `apps/academorix/docs/src/internal/policies/sub-processors.md`.
- **Data protection officer:** none appointed today (DPA section 18 says so). Section 8 asks whether one is needed.

## 3. The processing

| Data subjects | Data | Where it lives | Who sees it |
|---|---|---|---|
| Athletes, mostly children | Name, date of birth, team, attendance, progress, goals, awards | `services/academy/people`, scheduling, attendance, development | The academy's staff under their grants; the child's guardians; an adult athlete themself |
| Athletes | Character avatar (preset ids only, never a photo) | `athletes.avatar` | Wherever the athlete is shown; set by guardians and the athlete |
| Athletes, **special category** | Medical card (allergies, conditions, medication, emergency contacts), medical notes, clearances, injuries | `services/care/safety`, `services/care/medical` (own database), `athletes.medical_notes` | Guardians; medical staff with restricted `medical.profile.read`; a coach only for emergency information from 30 minutes before to 30 minutes after a session with the child |
| Athletes, **special category** | Safeguarding cases | `services/care/safety` (restrictive RLS) | The safeguarding lead (DSL) rota and people they add; never the owner or admin; the raiser cannot read it back |
| Athletes and guardians, **special category** | Pickup people and photos, one-time pickup codes | `services/care/safety`; photos in the private `care-files` bucket | The child's guardians; the on-duty coach at release |
| Guardians | Name, phone, email | `services/academy/people` | The child's coaches and co-guardians |
| Staff | Name, role, credentials (last 4 of a reference only), official photo | people, safety, tenancy | Console staff; the photo to the academy's members once approved |
| Everyone with an account | Email, sessions, passkeys, second factor, sign-in history | `services/platform/identity` | The member themself |
| Families | Invoices, manual payments, ledger | `services/money/commerce` | `invoices`/finance roles; the payer |
| Everyone | Audit lines (actor, diffs with personal values masked, salted hashes of IP and user agent) | `services/platform/audit` | Owner and admin with `audit.view`; reveal needs a reason and is logged |
| Recipients | Notification inbox and delivery log | `services/platform/notifications` | The recipient; console staff see the delivery log |
| AI users (if on) | Prompts and outputs: children's first names, ages, teams, attendance, balances | Sent to the Claude API (US); drafts in `ai_drafts` 90 days | The asker; never medical, safeguarding, incident or message text; never an athlete under 18 as a user |

## 4. Necessity and proportionality

- **Purpose.** Running the academy's programmes: scheduling, attendance, safety, fees, notices (DPA Annex A).
- **Lawful basis.** The academy's, as controller: contract with the family for the core service; the guardian's
  consent for photos, video, medical sharing, AI and marketing, recorded per purpose in the Consent Centre
  (`services/care/safety` `consents`, append-only, with who and when). No consent is presumed: no decision means no.
- **Minimisation.** Analytics carry no personal data (catalogued props only, ids redacted, replay off on medical and
  safeguarding routes). Crash reports carry no user, IP or screenshot. Notifications about safeguarding carry no child
  name. Documents keep the last 4 of an identity number. Device lines are coarse.
- **Accuracy.** Guardians and staff correct records in the app; registration answers are checked against the form
  version answered.
- **Retention.** Section 7.
- **Rights.** The academy finds, exports, corrects and deletes data with the console's tools (DPA section 9). A member
  erases their own account; an academy closes with a 30-day grace (`tenant-erasure.md`).

## 5. Owner decisions this assessment records

| Date | Decision | Where it shows |
|---|---|---|
| 12 Nov 2026 | AI is on for every academy, UAE included; processing outside the UAE (United States) is a recorded exception; storage stays put | `dpia-ai-agent-addendum.md` §1a |
| 21 Nov 2026 | When a guardian's account is erased, safety revokes that guardian's own pickup authorisation (`revoked_at`, audit reason "account erased"); other people's rows stay | ACA-2018; `cbc6fc6270:docs/history/REMAINING-TASKS.md` row 0.17 |
| 21 Nov 2026 | Medical handles `account-erased`: a guardian's ids on the child's card, profile and prompt are anonymised and the child's data kept; an adult athlete's own card, profile and prompt are erased; clinical notes, injuries and clearances stay under a recorded legal hold (`LEGAL_HOLD_CLINICAL`) | ACA-2018; `cbc6fc6270:docs/history/REMAINING-TASKS.md` row 0.17 |
| 23 Nov 2026 | Interim hosting in Doha, with notice before a move to AWS UAE | Pilot agreement 6.6 to 6.11; DPA v1.0 section 8 |
| 26 Nov 2026 | Apply all recommendations: this pack; backups 14 daily copies plus 7 days of point-in-time recovery; provider locations from ACA-1088 | This pack. Backups: on 27 Nov this pack states the 30 daily backups production keeps (section 7), as the setting was not lowered to 14 |

## 6. Hosting and transfers

**Doha interim hosting.** Customer data, backups included, is on Google Cloud in Doha, Qatar (`me-central1`),
instance `academorix-xt52-f43f4bee` in project `academorix-prod` (backup runbook §1). The planned home is AWS UAE
(`me-central-1`). The academy gets at least 14 days' written notice before a move, and the Doha copies, backups
included, are deleted within 90 days after it (pilot agreement 6.8, 6.9; DPA section 8). Each pilot academy initials
the hosting line (6.11).

- **Risk:** data about UAE (and possibly KSA) children is stored outside the country where the academy sits. UAE PDPL
  and KSA PDPL treat this as a cross-border transfer. Qatar's own law (Law No. 13 of 2016) may also apply to data stored
  there. **For the DPO:** confirm the basis we rely on (the academy's documented instruction plus the signed
  acknowledgement, and Google's data processing terms) and whether a KSA academy needs a transfer risk assessment under
  the Saudi transfer regulation before it joins.
- **Staging** is a separate project with EU backups and fictional data only (runbook §1). Nobody restores production
  into staging.

**US AI inference addendum.** When an academy turns AI on, the minimum data each request needs goes to Amazon Bedrock in
Stockholm (`eu-north-1`), the production default since 26 Nov 2026 (ACA-2391), or to the Claude API with
`inference_geo` "us" (`services/platform/ai/src/modules/ai/functions/inference-geo.function.ts`) when the academy chooses it, for web searches, or as the
automatic fallback when Bedrock is unavailable (`services/platform/ai/src/modules/ai/functions/fallback.function.ts`). Controls: the academy switch and the accepted AI
notice (`ai.noticeAccepted`), the platform kill switch (fails closed), the child's AI consent read per call, no AI for
athletes under 18 as users, never medical, safeguarding, incident or message text, redaction before the call, no
training on customer data. Open: Anthropic's retention for API inputs and outputs (zero data retention requested; AI
addendum §1).

<!-- TODO(v1.0.3): align with the signed-off v1.0.3 wording: approved AI providers (AWS; Anthropic; Google when added) in the EU or the US, with consent. -->

## 7. Retention

| Data | Period | Source |
|---|---|---|
| Database backups | **30 daily backups** (kept by count, so 30 days), in the hosting region | Runbook §1: the production setting, checked 24 Nov. The owner's 26 Nov target was 14; until the Encore/Cloud SQL setting is lowered, this assessment and DPA v1.1 state 30 |
| Point-in-time recovery logs | **7 days** | Runbook §1 |
| Messages (only if two-way messaging is activated) | 7 years when a minor is involved, 2 years for adults | `services/comms/messaging` |
| Guardian return hold (`address_key`, date, category) — **DRAFT pending counsel** (Layla's draft, ACA-2769 k1) | 12 months from the hold opening, then the key is purged; earlier on tenant erasure | `services/academy/people` (CTO ruling 1 Dec 2026) |
| Financial records | 5 years from the end of the VAT period (floor; academy may lengthen) | `tenant-erasure.md` |
| Safeguarding records | Until the child turns 25 or 7 years after the case closes, whichever is later | `tenant-erasure.md` |
| Audit log | `retention.audit.years` (academy setting) | `tenant-erasure.md` |
| AI drafts and saved prompts | 90 days | AGENTS.md |
| Security events | 2 years | AGENTS.md |
| Queued import or export files | 1 day | AGENTS.md |
| Academy closure | 30-day grace with export, then erasure by every service | `tenant-erasure.md` |
| End of contract | Export for 30 days, deletion within 90 days, backups roll off on their cycle (30 days with the setting above) | DPA section 11 |

## 8. Risks and measures

Likelihood and severity: L = low, M = medium, H = high. "Residual" is after the measures.

| # | Risk | Measures in the code | Residual |
|---|---|---|---|
| R1 | A member of one academy sees another academy's children | Tenant from the session only (`identity.switchTenant`, `X-Tenant-Hint` checked against memberships, ADR 0014); RLS ENABLE + FORCE on every tenant table, so a missed filter returns nothing | L |
| R2 | A coach reads medical data outside duty | Coach window 30 min before to 30 min after a session with the child; every read logged and shown in the family's access log; not cached (`gcTime: 0`); medical in its own database | L |
| R3 | Owner or admin reads a safeguarding case | Restrictive RLS, DSL rota only, tested; reads logged but hidden from the family access log | L |
| R4 | A wrong person collects a child | Pickup people set by guardians only; single-use, expiring codes stored as HMACs; on-duty coach confirms; erased guardian's pickup revoked (21 Nov decision) | L |
| R5 | A child's data reaches analytics, crash reports or a push | Catalogued analytics props only, consent first; crash reports without user or IP; notifications about safeguarding name no child | L |
| R6 | Data stored outside the UAE (Doha) | Region pinned to `me-central1`, backups included; academy instruction and acknowledgement; notice before a move; deletion after it. **Open:** transfer basis for KSA academies (section 6) | M |
| R7 | AI request carries a child's data to the US | Opt-in at three levels (academy, notice, child consent); denylist and redaction; kill switch; no training | M |
| R8 | Sign-in takeover of a staff account | Passkeys, second factor (academies can require it for admins), one-time email codes bound to the asking browser, step-up for erasure; see threat model ACA-106 for open HIGH items due 3 Dec | M until ACA-106 HIGH items close |
| R9 | Backups keep erased data longer than promised | 30-backup count (30 days) plus 7-day PITR, the same figures DPA v1.1 §11 promises; erasure confirmation after the cycle | L |
| R10 | Support staff see academy data | Support access needs a grant from the academy, time-bound, every request logged; special-category routes redacted without `audit.reveal_special` | L |
| R11 | Restore not proven | Runbook §6 restore rehearsal is still to run (DPA Annex B promises "restores rehearsed") | M until rehearsed |

## 9. Open items for the DPO

1. Confirm the transfer basis for Doha hosting, per country (UAE, KSA), and whether Qatar's law adds duties.
2. Decide whether Figentra must appoint a DPO (UAE PDPL Article 10; KSA implementing regulations: sensitive data of
   children processed as a core activity). This assessment recommends appointing one before the first KSA academy.
3. Confirm Anthropic's retention period and record it in the privacy policy.
4. Fill the four provider locations still open in `sub-processors.md` (ACA-1088).
5. Production checks: backup count 30, PITR 7 days, location `me-central1`; restore rehearsal done.
6. Close the HIGH findings of the pilot threat model (ACA-106) before the pilot starts.

## 10. Sign-off

| Role | Name | Decision | Date | Signature |
|---|---|---|---|---|
| DPO (reviewer) | | Approved / approved with changes / not approved | | |
| Owner | | | | |
