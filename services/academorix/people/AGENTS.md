# people — agent notes

- Owner: agent-be-people. Rules live in `@academorix/domain`; do not re-implement them here.
- Every query runs in `withTenant` / `withScope`; tenant and scope come only from AuthData
  (internal sync endpoints take `tenantId` from the calling service, never from a client).
- Access to one athlete goes through `access.ts` (`visibleAthlete`): staff by permission at the
  athlete's scope, everyone else by relationship. A miss is `not_found`, never a hint.
- Children's data: list rows never carry medical notes; document numbers are stored in full and
  returned only masked; custody notes are for staff and coaches only.
- `shareable.ts` (`/internal/people/shareable-profile`) is the ONE cross-tenant read: the home
  academy's shareable view of an athlete (name, DOB, photo ref, sport history — an allow-list,
  nothing medical / safeguarding / contact). Only person-registry calls it, after checking an
  approved family link, and projects it to the granted fields. Never widen it or call it elsewhere.
- New scoped table → add it to `subscriptions.ts` `SCOPED_TABLES` and `migrations.test.ts`.
- Secrets: `EdgeWorkerSharedSecret` (forwarded-IP proof), and `BetterAuthSecret` (the base of the
  guardian return address key: HKDF-SHA-256, label `academorix/people/guardian-return-address-key/v1`,
  ACA-2769 k1), both read only through `readAppSecret`. No previous secret is declared (ACA-2769 k2):
  the older bases a match also tries come from ONE function, `previousBaseSecrets()` in
  `return-hold-address-key.ts`, which returns nothing today; tests inject a previous base only
  through `setAddressKeyBasesForTest`. **Rotating BetterAuthSecret: first ship a PR that declares
  BetterAuthSecretPrevious and returns it from previousBaseSecrets(); the owner sets it to the old
  value; then rotate. Remove both after 12 months.** There is no re-key job: the address itself is
  never stored, so a hold is re-keyed only when the same address comes back (in the same transaction
  as the match); rotating without the previous value readable leaves a hold keyed under the old value
  matching no one (runbook: `apps/academorix/docs/src/internal/runbooks/integrations-and-secrets.md`).
- A guardian's return (ACA-2769 k2): the readmission payload (`GET /people/invites/:id/readmission`)
  carries `confirmTier` (`standard` | `safeguarding_lead` | `no_safeguarding_lead`, from the same tier
  the confirm checks plus iam's `safeguardingLeadHolders`), so the console never recomputes who may
  confirm. A confirmed return is audited `family_invite.readmission_confirmed`, a staff revoke or the
  person's decline of a waiting one `family_invite.readmission_declined`: ids and the category word
  (class `pii`) only. The safeguarding lead reads both, and nothing else, at audit's
  `GET /audit/readmissions`.

## PII

| Table / field                                                              | Class                       | Who reads it                                                                         |
| -------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------ |
| `athletes.first_name`, `last_name`, `date_of_birth`, `gender`, `photo_url` | PII (a child)               | staff with `athletes.view` on the scope; the child's guardians, coaches, the athlete |
| `athletes.medical_notes`                                                   | special category            | staff with the restricted `medical.profile.read` only (every read audited `record.viewed` and in the family's access log; changing them needs `medical.profile.edit`), the child's guardians (also a staff member who is the child's guardian), the athlete from 18; never in lists, never coaches, never the owner's "*" (ACA-2208) |
| `athletes.avatar` (character avatar: preset ids)                          | internal (a preference)     | everyone who may see the athlete; written only by the child's guardians and the athlete (`PATCH /people/athletes/:id/avatar`, allow-listed); audit names the field, never the values |
| `guardians.*` (name, email, phone)                                         | PII                         | staff; other guardians of the same child (household); cleared when the member's account is erased (`member-erasure.ts`: name → "Deleted" "user", email → `deleted+<usr_…>@invalid.academorix.com`, phone null) |
| `athletes.user_id` (the athlete's own login link)                          | internal (an id)            | `self` access; cleared when that login's account is erased (the athlete record stays) |
| `registrations.guardian` (name, email, phone copy)                         | PII                         | reviewers; the same erasure rewrites the copy of the erased user's registrations (the user id stays) |
| `family_invites.guardian_email`, `family_invite_inbox`                     | PII / ids                   | the invite flow; erasure revokes unused invites, replaces the address and deletes the user's inbox rows |
| `guardian_links.custody_note`                                              | sensitive                   | staff and coaches                                                                    |
| **Guardian return hold** (`guardian_return_holds`: `address_key` = keyed HMAC-SHA-256 of academy id + normalised email, `address_key_version`, `address_key_expires_at`; hold date; category removed / left / deprovisioned / account deleted; ACA-2769 b1 + c1 + k1, migrations 32 and 33) | pseudonymous (a keyed one-way value of an address) | nobody reads the key: it is only compared server-side when a person is written as a guardian or accepts an own-login invite (`return-hold-address-key.ts`); set once, only on the hold an account deletion opened; HMAC key derived with HKDF-SHA-256 from `BetterAuthSecret` (read only through `readAppSecret`; a fixed non-secret key under `encore test` / local only; unset elsewhere fails closed), never a plain hash; staff confirming a re-link see the date and category only, never the key, the address or a reason; never in analytics, notifications, logs or audit (ids + category / counts only); the address is never stored in the hold; the key is cleared 12 months after the hold opened (daily cron `people-return-hold-address-key-purge`) and at once when staff confirm the return; the hold row stays (ids, a time, a category) and then matches no one; deleted with the academy on tenant erasure (RLS ENABLE + FORCE; `lib/tenant-erasure.ts` finds it). DPIA: `apps/academorix/docs/src/internal/policies/dpia-pilot-child-data.md` §7 (DRAFT pending counsel) |
| `guardian_links.consents`, `consent_log`                                   | PII (decisions)             | read-only history since ACA-2584 (never written again); handed to the Consent Centre once per academy by `people-consent-legacy-export` (a guardian's own decision as theirs, a staff-recorded one as legacy paper, never inventing a guardian signer) |
| `athlete_consents` (ACA-2584: photo / emergency treatment / transport, granted in force, in-force-until, basis, when) | PII (decisions)             | a mirror of the Consent Centre's current answer IN FORCE (ACA-1883: a lapsed unversioned or legacy photo yes is a no; the facts sweep turns a row off when its grace ends and republishes the snapshot) (RLS ENABLE + FORCE); staff, the child's guardians, coaches (read-only); written only from safety's RESOLVED answer (`consent-changed`, the guardian's own `setConsents`, the legacy hand-over's `importLegacyConsents` reply; never a raw people row), kept by the greater (`decisions_through`, `resolved_at`), never the newer decision time (a guardian's own no stands over a later desk yes, CTO rule R1); `unattributed` (R4: "Recorded by the academy, not confirmed", never counted) and `pending_paper` (R2: paper after a guardian's own no, waiting for them) |
| `athlete_documents.number`                                                 | PII                         | nobody — returned masked (`•••• 1234`)                                               |
| `athlete_documents.*` (type, dates, verification)                          | PII                         | staff, the child's guardians, coaches (read-only)                                    |
| `athlete_status_changes.reason`                                            | PII (safeguarding-relevant) | staff                                                                                |
| `guest_visits.*` (consent version, photo / medical / terms flags, visit end)          | PII (decisions)             | staff with `athletes.create` registered it; since ACA-2584 staff can't tick photo / medical (the family answers in the app, or staff put a signed paper form on file in safety); old ticks are handed over as legacy paper, then (flag `care.consentDataMinimum`, ACA-3017) cleared from `guest_visits` once the academy's hand-over is marked done, so a guest visit keeps only the window and the terms; scheduling / commerce read only "is a guest until <day>"; the child's name stays in `athletes` |
| `leads.contact`, `leads.child`                                             | PII                         | staff with `leads.manage`                                                            |
| `registrations.child`, `guardian`                                          | PII (a child)               | reviewers; the requesting guardian; `child.medicalNotes` only to the submitting guardian and `medical.profile.read` holders (ACA-2208) |
| `waitlist_entries.child`, `offers.child`, `guardian_name`                  | PII                         | `waitlist.manage` staff; the family; `guardian_name` → "Deleted user" on account erasure (both rows carry `guardian_user_id`) |
| `trial_bookings.child_name`                                                | PII                         | `leads.manage` staff                                                                 |
| `trial_candidates.child` (name, date of birth, gender)                     | PII (a child)               | `leads.manage` staff; the team's coaches (Teams › Trials)                            |
| `trial_candidates.guardian` (name, email, phone)                           | PII                         | `leads.manage` staff only — a coach gets `guardian: null`                            |
| `trial_candidates.video_consent` (granted, guardian / trialist / paper_form, who recorded it, when, text version, paper form: scan file id, form template + version, attestation) | PII (a decision)              | `leads.manage` staff and the team's coaches see the state; ACA-2584: staff never record the family's yes — `leads.manage` / `registrations.review` put the signed paper form on file (scan, the academy's form version, attestation) or record a refusal the family made; the guardian's own no in the app is kept on the record (`guardianRefusal`, CTO rule R1): a desk refusal over it changes nothing and a paper form after it is stored as received, waiting for the guardian to confirm (`pending`, video off, R2); the request's own guardian account confirms or withdraws it (`setMyTrialVideoConsent`, consent text B10, `trial-video-v1`) and sees it (`myTrialVideoConsents`); the scan is a private `consent_paper_form` file signed per read (`trialVideoPaperFormFileUrl`) for that guardian and the staff above; legacy staff-recorded yeses read as ask again; a refusal publishes `trial-video-consent-changed` and video-analysis deletes the trialist's clips and stats |
| The website lead (parent name, email, phone; the child's first name only when typed; the session asked for) | `leads` (source `website`, `crm/website-lead.ts`) | PII | made only after the family confirmed the code, by the internal call marketing makes with the tenant it resolved from the host (never client input); never an account, guardian, athlete or child record, no marketing consent; staff with `leads.manage` / `registrations.review`; unconverted website leads are purged after 12 months (the daily cron `people-website-leads-purge`, with their activity and the child's name on trial bookings; one audit line before the commit); what the family answered on the academy's own questions sits in `leads.website_answers` (never in the activity text) and is copied into `registrations.form_answers` when a request comes from that lead; it is stored only when the email was proved with the code (a registration finds its lead by email), with an unverified email nothing is stored and the lead's first line says so; one request is one lead: the lead's id is derived from tenant + request id and the transaction takes an advisory lock on it first (`websiteLeadId`) |
| Queued background-job input (ACA-2467): an import's CSV rows (athletes, guardians: names, contacts, dates of birth) and import options, the starter's AuthData; table `job_inputs` (migration 21, RLS ENABLE + FORCE, tenant from `app.tenant_id`) | PII (may be a child's) | the owning job's worker only, as the member who started it, in that job's academy; never returned, logged or audited (ids and counts only); deleted when the job completes; after a failure kept (resumable) up to 24 h for \"Try again\", then deleted on a successful retry, the member's Discard or the 24 h purge (hourly `people-job-inputs-sweep`, which also takes orphans; `lib/job-inputs.ts`) |
| Registration kit put-back outbox (ACA-1912): the registration id, a derived Idempotency-Key, the deciding member's public user id, attempt counts and the last error code; table `registration_kit_outbox` (migration 25, RLS ENABLE + FORCE, tenant from `app.tenant_id`) | ids only (no name, contact or kit detail) | the relay only (`crm/registration-kit-outbox.ts`), in the row's academy; never returned by an endpoint (the retry answers counts only); logs and the dead-letter alert (`people.kit_reversal_dead_letter`) carry ids, counts and codes only; a done row is deleted 30 days after it finished (the every-minute `people-registration-kit-relay`); a dead letter stays until the kit is put back or someone re-queues it (`crm/registration-kit-retry.ts`: an academy admin with `workflows.manage`, or a platform operator through the Support Service; audited `registration.kit_put_back_retried`, ids and counts only). Migration 26 adds the hand-out's guard rows (phase `hand_out_guard`) and `registrations.kit_state` (none / attempted / issued, NULL = unknown and the column default; create sets none explicitly; no personal data) |
| Guardian attestation evidence (ACA-2550, migration 30): `registrations.guardian_attestation`, `family_invites.guardian_attestation` (text version, adult + authority both true, server time, the attesting `usr_` id or null on the public link, where: family app / public link / family invite) | PII (a decision) | server-side only (no read returns it today); the audit line carries the text version only |

## Retention (what is true today)

Three time-based retentions run in people, the website-lead purge, the guardian return-hold address
key purge and the kit put-back outbox's purge below (plus the 24 h job-input purge in the PII table); otherwise nothing here
deletes a row because it is old, and there is no academy retention setting yet. The rules that do run:

- **Website-lead purge** (`crm/website-lead.ts` `purgeWebsiteLeadsOf`, daily cron
  `people-website-leads-purge`): deletes an unconverted website lead, its activity and the child's
  name on its trial bookings 12 months (the platform setting `people.leads.retentionMonths`, 1 to
  12, never more) after the lead's last change of stage (a lead with a registration, or won, is
  never deleted; the rows are locked first, and the audit line `website_lead.purged` is sent inside
  the transaction, before the commit, so a failed send rolls the delete back).

- **Guardian return-hold address key** (`return-hold-address-key-purge.ts`, daily cron
  `people-return-hold-address-key-purge`, ACA-2769 k1): clears `address_key` and its version 12
  months after the hold opened (`address_key_expires_at`, written once with the key and never moved by
  a repeat, a re-open or a merge). Batched, idempotent, each academy in its own tenant transaction,
  one audit line `guardian.return_keys_purged` per academy per run (the academy and a count) sent
  before the commit. The hold row stays and matches no one. A confirmed return clears the key at
  once (invites.ts `closeReturnHold`); a declined or revoked re-link keeps it to the end of the window.

- **Kit put-back outbox** (`crm/registration-kit-outbox.ts`, cron `people-registration-kit-relay`,
  every minute): a declined or withdrawn registration's kit goes back through this outbox, never a
  call from the decision. A row that finished is deleted 30 days later; a dead-lettered row (ten
  failed attempts, or one refusal no retry can change) is kept and alerted once
  (`people.kit_reversal_dead_letter`, ids only) until someone puts the kit back, or re-queues it
  (`crm/registration-kit-retry.ts`). A hand-out arms a guard row before commerce takes stock and
  removes it once commerce answered; only a hand-out that died in between leaves one, which the
  relay runs after 15 minutes (ACA-1912 follow-up, migration 26). A decision skips its row when
  `registrations.kit_state` says no hand-out was ever started.

- **Archive** (`athletes.ts` `changeStatus`) is a status, not a deletion: it ends the athlete's
  active enrollments and keeps the athlete, guardians, links, consents, documents and the
  append-only `athlete_status_changes` / `lead_activities` histories. Reactivating brings them
  back.
- **Member erasure** (below) anonymises one person's contact copies in every academy; the
  academy's record stays.
- **Tenant erasure** (`erasure.ts`, `apps/academorix/docs/src/internal/policies/tenant-erasure.md`) hard-deletes every
  people table of that academy, the append-only histories included, plus its global
  `sweep_schedule` and `family_invite_inbox` rows. This is the only path that removes
  children's records.
- Deletions a person or the flow asks for: a removed guardian link, a deleted document,
  used or revoked invites' inbox rows, a tenant's `sweep_schedule` row once nothing is due.
- Trial video: people only records the consent and the trial's outcome; video-analysis owns
  the clips' purge (`trial-video.ts`).

Deleting an archived child's record after a period needs the DPO decision and an academy policy;
until both exist, do not promise a retention period for people data anywhere (UI, help, policy
text). Build it as a setting plus a sweep here, and update this section.

## Guardian attestation (ACA-2550, Legal v2.2 T04)

- Before a guardian asks for a place (family app `submitRegistration`, public link
  `submitPublicRegistration`) or accepts a family invite that claims a guardian link
  (`acceptFamilyInvite`: a guardian invite, or an own-login invite with guardian links pending),
  they state they are 18 or older and the child's parent or legal guardian, or act with that
  person's authority: `GUARDIAN_ATTESTATION_TEXT` at `GUARDIAN_ATTESTATION_VERSION`
  (`@academorix/domain` enrollment/guardian-attestation.ts). The wire field is
  `guardianAttestation: { adult, authority, version }`.
- Flag `people.guardianAttestation` (global, default OFF everywhere; HIGH ships flag-off). On: a
  missing or invalid attestation is refused before anything is written
  (`people_guardian_attestation_required`, `people_guardian_must_be_adult`,
  `people_guardian_authority_required`: invalid_argument; `people_guardian_attestation_outdated`:
  failed_precondition, the app reloads). On the invite it is refused after `not_found`, so nothing
  leaks. Off: nothing is refused. A flag read that fails keeps the last value read, else off.
- Evidence: a valid attestation is stored whatever the flag says, once, with the row it was given
  for (`registrations.guardian_attestation` on create; `family_invites.guardian_attestation` on
  every invite that acceptance claims): who (`usr_` id, null on the public link, whose request
  names the guardian), when (server time), the text version and where. Never changed after. The
  audit line records the text version only.
- Not asked: the front desk (the guardian attests when they accept the family invite that links
  them, as every staff-added guardian does) and an own login that claims no guardian link. Each
  guardian attests for themselves: one co-guardian's attestation never marks another's invite.
- Turning it on: only after the family app and the public form show the step and send the field
  (no board has the step yet; filed frozen). Then staging, then production by a Platform
  Operator; then on everywhere and the flag removed (`flags.meta.ts`).
- A wording change needs a new version: stored evidence names the version agreed to, and an app
  still showing the older text is refused `outdated` while the flag is on.

## Session settings (who sets what)

- `app.tenant_id`, `app.user_id` and the confined `role`: set transaction-local by
  `withTenant` / `withGlobal` in `@academorix/db`, never by code in this service.
- `app.bypass_rls`: no TypeScript in this service (or `@academorix/db`) sets it. It is set
  (a) by migrations for backfills (migration 18 sets it session-wide around its backfill and
  clears it), (b) by tests (`migrations.test.ts`), and (c) inside two SQL functions that set it
  transaction-local, return tenant ids only (no athlete or contact data) and turn it off before
  they return; application code calls them through `withGlobal`, then visits each tenant under
  its own RLS context: `athletes_owing_facts_tenants()` (migration 18, `people-facts-sweep`
  cron, `core.ts` `tenantsOwingFacts`) and `people_tenants_of_user(uuid, text)` (migration 19,
  member erasure below; it also pins its `search_path`, and sees guardians, links, athlete
  logins, invites, registrations, waitlist entries and offers). A new caller of either, or a
  third such function, is a review item.
  One more place sets it in application code, for ids only: the website-lead purge's academy
  finder (`crm/website-lead.ts` `tenantsWithOldWebsiteLeads`, the way `coach-reminders.ts` reads
  its academies: one `SELECT DISTINCT tenant_id`, transaction-local, nothing else read under it).
- `app.erasing`: set transaction-local by application code, the shared tenant-erasure core
  (`services/platform/service-kit/tenant-erasure.ts`, inside `withTenant`) when people's `erasure.ts` runs. The
  append-only triggers on `athlete_status_changes` and `lead_activities` (migration 10) admit a
  DELETE only while it is on and the row's tenant is the transaction's. The website-lead purge
  (`crm/website-lead.ts` `purgeWebsiteLeadsOf`) also sets it, inside the academy's own
  transaction, only to delete an unconverted website lead and its activity (Retention above).
  Nothing else in people may set it: a new job that needs to delete append-only rows adds itself
  here and to the DPO's list first.

## Member erasure

`member-erasure.ts` (subscription `people-account-erased` on identity's
`account-erased`, DPIA C8): in every academy the user appears in (guardian, guardian link, athlete
login, invite, registration), clears the guardian's phone, email and name copy, the same copy in
`registrations.guardian`, the invite address (unused invites are revoked), `athletes.user_id` and the
`guardian_name` of the user's `waitlist_entries` and `offers` (both carry `guardian_user_id`), and
deletes the user's `family_invite_inbox` rows. Kept, because they are the academy's record: the
guardian ↔ child link, relationship, `consents` / `consent_log` (who decided is the anonymised user
id), `custody_note`, the athlete, documents, enrollments, attendance, `payer_user_id` and every
`created_by` / `by_user_id`. One `people_member.erased` audit event per academy, counts only,
published inside the academy's transaction before it commits (stable dedupeKey), so a failed publish
rolls the erasure back for the redelivery.
Idempotent. Not covered (they carry no user id; see the report): `leads.contact`,
`trial_candidates.guardian`, `athlete_status_changes.by_name`.
