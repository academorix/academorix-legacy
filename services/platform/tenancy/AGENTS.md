# tenancy — agent notes

- Wiring only; rules live in `@academorix/domain` (scopes, structure, entities). Add a rule
  there, not here.
- `accounts` and `tenants` are the global registry (no RLS): a tenant row IS the tenant.
  `custom_domain_index` (hostname → tenant) is global routing data too; every read of it is
  confirmed against the tenant-owned `custom_domains` row under withTenant.
- Custom domains are a platform mechanism and stay here when the products separate (lead ruling
  19 Nov, move-window decision 7, PL-8k / ACA-1026): `domains.ts`, `domain-connect.ts`, the health
  and erasure jobs and both tables. A product that serves hosts (Sites today) is a client: it calls
  `domain-lookup.ts` (`verifiedDomainTenant`, `verifiedDomainsOf`) and never reads the tables;
  `site-host.test.ts` holds that line for `site-host.ts`.
  `tenants.previous_slug` (old slug, 90 days after a workspace address change) is routing data
  too: the console Worker 301s the old host via `GET /public/tenancy/slug-moves/:slug`.
  Every other table is tenant-owned (RLS ENABLE + FORCE). `business_entities` is account-owned:
  its policy admits every academy of the same account.
- A node's path never changes on rename; it changes only on a move or a level migration, and
  each change is published so denormalised copies follow.
- Tenant and scope come from AuthData (`tenantCaller()`), never from input.
- Seed endpoints (`seed`, `seedWorld`, `startSeedWorld`, `devFoundingChoice`) are public only
  because of the local-dev guard `openDevSeedHere` (`services/platform/service-kit/seed/open-dev-seed.ts`: Encore's
  `appMeta()`, cloud local AND type development or test, both required; `not_found` everywhere
  else, type test in any other cloud included); never deploy a variant without it
  (CTO ruling 28 Nov, ACA-2654; `dev-seed-guard.test.ts`).
- A sandbox academy (`sandbox.ts`, row 20.28) is its own tenant with `tenants.sandbox_of` set to
  its live academy: no plan row, payments on Stripe TEST mode (commerce `paymentProviderFor` picks
  the test client from `tenant.sandbox`, secrets `StripeTest*`; a sandbox connects its own test
  account), staff-only notifications. Create and copy-to-live run from the live academy;
  copy-to-live copies branding, sports, level labels, public settings values (settings
  `copyTenantValuesInternal`: never secrets / credentials) and plan / pack / price-version
  definitions (commerce `copyCatalogueFromSandbox`), never people, invoices, payments,
  subscriptions or files. Both are idempotent and audited.
- Setup mode (feedback #37 / #49): `tenants.live_at` null = not live (self-serve sign-up sets
  `setupMode`; every other academy and every existing one is live). Not live → external
  notifications reach staff only (`tenantSummaries.setupMode`, notifications/core.ts). The steps
  and rules are `readiness-rules.ts` (pure, tested); `GET /tenancy/readiness` gathers the facts
  (other services answer as the caller) and `POST /tenancy/go-live` refuses while a required step
  is open. Sample data never ticks a step (its records are subtracted).
- Reply-To (spec 057 V.7, `reply-to.ts`): `branding.email.replyTo` reaches mail only through
  `brandingFor`, and only when `reply_to_verifications` says `verified` for the same address.
  Never read the setting directly for a Reply-To header. Rules are `reply-to-rules.ts` (pure).
- Organizations (BL 2.12, ADR 0030): `account_members` is global like `accounts` — every read is
  keyed on the caller's own user id or an organization they belong to; anything else is
  `not_found`. An organization role reaches an academy only as that academy's grant
  (`org-access.ts` → `iam.syncOrganizationGrant`, AuthData bound per academy); never add a
  cross-tenant policy or query for it. The roll-up (`academy_rollups`, `rollup_concerns`) is
  tenant-owned and read per academy; safeguarding is a count of `concern_raised` alerts, never a
  read of safety's cases.
- Staff official photos (owner decision 2026-11-14, `staff-photos.ts`, migration 44): one photo per
  staff record in `staff_official_photos` (approved + at most one waiting; RLS ENABLE + FORCE); the
  images are `staff_official_photo` files owned by the staff record. Tenancy decides every read:
  links are signed per request with `files.ownedFileUrls` (derived copy only, 5 minutes); read
  models carry no file id or URL. Adding one's own photo needs any staff role; approving needs
  `staff.photos.review` and never one's own photo unless the caller is the only reviewer. Its owner
  removes their approved photo at any time with no reviewer step (`DELETE /tenancy/staff/me/photo`,
  SP-8): the file is deleted at once, the audit (`staff_photo.removed`, `byOwner`) carries ids only,
  and a new photo is reviewed again. Leavers
  (`iam.grant-changed`, no staff role left) stop showing at once and are purged 30 days later
  (`tenancy-staff-photo-purge`, schedule in the global `staff_photo_purge_schedule`). A lost event
  or a grant that ended by its date is caught within 15 minutes by `tenancy-staff-photo-leaver-check`
  (ACA-2935: only people whose grants changed since its watermark, from `iam.staffStandingChanges`;
  a repair raises `consistency.staff_photo_leavers_repaired`, counts only; a current member, with a
  leaving date in the future or none, is never taken down; each run logs one line of counts,
  `leaverCheckLog`, never a name or an id, not even the academy's). No face
  detection, recognition or matching, ever.
  - "Staff" is iam's answer (`iam.activeStaff`: built-in or custom role, dates applied), never
    `holdsStaffRole(a.grants)`; "the only reviewer" counts every holder `iam.effectiveHolders`
    returns (custom roles, direct grants). A reviewer adds a photo only for someone staff now.
  - Files leave only through `doomed_file_ids`: set in the same locked transaction that lets a
    file go, cleared per id once `files.removeOwnedFiles` confirmed it (strict for this purpose).
    Never delete "every file of the staff record"; the sweep retries what failed (due today).
  - SP-3 (ACA-1142, migration 71): the purge's delete-all runs with no transaction open; a short
    transaction takes the row's `purge_lease` (15 minutes at most) and a second deletes the row under
    it or gives it back; while it stands writes are refused (`tenancy_staff_photo_changed`) and a
    return leaves `left_at`. Account erasure first records the user id in the global
    `staff_photo_erased_users` (ids only): a reviewer add for an erased account is refused
    (`tenancy_staff_photo_not_staff`) even while iam still lists their roles, and the sweep marks due
    any row that appears for one.
  - The purge claims a row under its lock and re-checks `left_at` there; the sweep first
    reconciles every academy's rows with iam (expired / started grants, lost events). A restore
    happens only within the 30 days; erasure marks rows due at once.
  - Idempotency for these routes is bound to the caller (`op:<userId>`), authorised before any
    replay, stores only the stable outcome, and builds every answer fresh.
- The vetting gate and photos: safety's `staffClearance` calls the internal
  `staffPhotoClearance`; with `staff.officialPhoto.missing` = `block` a staff member without an
  approved photo is refused for team, session and private-session assignment (code
  `staff_not_cleared`, reason "<name> can't be assigned: official photo not approved", joined to any
  credential reason with "; "). It fails closed. Ratios and existing assignments are untouched.

- Self-service requirements (ACA-2165, `requirements*.ts`, migration 49): the rules are
  `@academorix/domain` requirements.ts (kinds, rows, statuses, `goLiveGate`, `isVerified`,
  `LEGAL_DOCUMENTS` with the SHA-256 of each approved file in `apps/academorix/docs/src/internal/policies/legal/v<version>`). The server
  answers the gate; readiness steps `verification`, `agreements` and `safeguardingLead` are fed by
  it, so Go live waits for them. An acceptance is append-only (trigger), unique per (academy, kind,
  version), and records the hash the signer was shown: a different hash or a non-current version is
  `tenancy_requirements_document_changed`. A recorded acceptance of an older version still counts
  when every later version is a non-material correction (`LEGAL_VERSIONS` in `@academorix/domain`:
  v1.0.1 corrects only the company's registered name, so a v1.0 acceptance stands, as recorded); a
  material version asks again. The founding agreement (order form) is accepted only
  while a founding offer applies and only once the platform settings
  `legal.foundingAgreement.version|sha256|path` are set (else
  `tenancy_requirements_agreement_unavailable`). Acceptances are RETAINED by academy erasure (the
  contract's retention period); a signer's account erasure replaces only the typed name with
  `erased`. Documents are `requirement_document` files owned by the register row, read only through
  signed links. The Ops queue (`requirements-ops.ts`, internal) has no exposed route here: the
  support alias `/support/operator/requirements*` was removed (ACA-2920); the Ops console reviews
  through `/verification/review/requirements*` (Operator Flag + second factor + roster
  `verification_review`; step-up to decide). Didit stays off until the owner says yes; a person decides every item.
- ONE requirements register (ACA-2586): the review items are no longer stored here. They are rows of
  the verification service's register (`services/platform/verification/src/modules/verification/actions/register.ts`), beside ACA-2444's
  documents and the KYB case. `loadRequirementsInput` reads that register once (as the caller), so the
  Requirements page (`GET /tenancy/requirements`) and every server gate (go-live, the verified badge)
  see the same rows: `registerRecords` sorts them into the page's items (a review kind at its usual
  requester, `isOwedRow`), its `requests` (anything else asked of the academy) and the business
  verification row (`business_verification`, derived, never blocks go-live; it gates Academorix Pay).
  An unreadable register keeps the gate shut (`registerKnown`). Submitting and the document link are
  front doors over the register (validation stays here, so the error codes did not change); the Ops
  queue wraps the register's `opsRegister*` and adds the academy's name and kind. After a decision the
  register calls `requirementsChanged` (`requirements-sync.ts`): `tenants.verified_at` is recomputed
  from the register and the owners and admins get the notice; `GET /tenancy/requirements` heals the
  badge when that word never arrived. `requirement_items` / `requirement_reviews` are legacy: the cron
  in `requirements-adopt.ts` hands them to the register (`registerAdopt`, idempotent) and removes the
  copy once every item is accounted for (migration 74 lets the append-only trail go only with
  `app.requirement_adopted`); `opsRequirementsAdoption` shows where it stands and the register's counts.
- Versioned acceptance (Legal & Compliance Framework v2.2, T16; migration 68, `agreement-records.ts`,
  `agreement-proof.ts`): every acceptance also records its `method` (`click_through` on
  `POST /tenancy/agreements/accept`, `sign_up` when the founder creates the academy: the DPA in force,
  in the language the sign-up page linked), the `authority` the member accepted with
  (`signatory_letter` while the `signatory_authority` item is approved, else `console_role` beside the
  role word) and the `supersedes_version` a re-acceptance replaced; all decided by the server. The
  version in force is `LEGAL_REGISTRY.inForce` in `@academorix/domain`: putting a new version in force
  makes an older acceptance stop counting (the agreement's `renewal` names it, the gate asks again)
  and never edits it. Moving `inForce` needs the new documents and hashes in the repository and the
  effective date set; until then nothing is asked again. The privacy notice is an acknowledgement
  (`acceptanceNatureOf`), never consent: family consents stay in their own services. Owners and admins
  (`settings.tenant.edit`, never in a support session) read the archive
  (`GET /tenancy/agreements/acceptances`, `/acceptances/:id`: another academy's id is
  `tenancy_agreements_acceptance_not_found`) and export the proof (`GET /tenancy/agreements/proof`,
  CSV or JSON with UTC times, document hashes and paths, and the file's own SHA-256); the export is
  audited `agreement.proof_exported` with format, count, acceptance ids and file hash only. An academy
  founded before sign-up acceptances were recorded shows its academy-record DPA (migration 65) as its
  own entry (`foundingDpa`), never as an acceptance row.

## PII

| Data                                            | Table                                                       | Class                                                                 | Notes                                                                        |
| ----------------------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Business legal name, address, VAT / CR numbers  | `business_entities`                                         | internal (company data; an individual sole trader's name is personal) | owners / admins only; mask tax numbers with `maskTaxNumber` in any list view |
| Business entity legal documents (row 12.33): file metadata (id, name, type, size) | `business_entities.documents`; bytes in platform/files (purpose `entity_document`, private bucket) | internal | owners / admins (`settings.tenant.view`) list and download (signed URL per read); attached only from the uploader's own uploads; a change resets a pending / verified review |
| Account and academy names, slugs, brand colours | `accounts`, `tenants`                                       | public                                                                | shown in switchers                                                           |
| Organization members (user id, role, reach, who added them) | `account_members` | internal | the member themself (switcher); the organization's owners / admins (member list, with name + email read from identity at request time, never stored here) |
| Academy roll-up figures (athlete count, overdue / collected amounts, safeguarding concern count) | `academy_rollups` | internal | counts and integer minor units only — no names; the organization's members for academies in reach; the safeguarding count to owners / admins only |
| Safeguarding concern alerts (alert dedupe key + time) | `rollup_concerns` | internal | ids and time only — no child, case or detail; only counted |
| Academorix subscription: Stripe customer / subscription ids, status, period and trial dates, last payment failure time | `tenant_subscriptions` | internal | ids and dates only — no card or bank data (the card lives on Stripe, changed in its hosted portal); owners / `settings.billing.manage` |
| Academorix subscription card + invoices for the ops academy page (ACA-2634) | none (read from Stripe per request by `opsBillingCard`, internal) | internal | the Support Service only, for roster operators: card brand, last four and expiry (`cardOf`) and the subscription invoices (number, status, amounts, date, https hosted page); never stored, logged or audited; no customer or subscription id leaves |
| Academy theme (logo refs, colours, radius, font id, default mode) — spec 043 | Settings Service key `branding.theme` (tenant scope; former `tenants.theme` column is retired and moved on first read or write) | public | any member reads (`GET /tenancy/theme`); `settings.tenant.edit` writes; audited; no personal data |
| Staged academy theme (plan sites-builder §7.2): the theme waiting for the website's Publish, the published theme's version and copy it was staged on | Settings Service key `branding.themeDraft` (tenant scope, operator-only on the generic route) | public | `site.content.edit` or `settings.tenant.edit` read (`GET /tenancy/theme/draft`); `settings.tenant.edit` + `academyBranding` stage and discard (audited "Branding (staged)"); applied only by `applyThemeDraft` as the publisher (same write and audit as `PATCH /tenancy/theme`); behind `sites.builder`; no personal data |
| Academy email Reply-To address (row 2.36; verified by code, row 15.20) | settings `branding.email.replyTo` (settings service); `reply_to_verifications.address` (RLS; the address the code went to, salted code hash, send / attempt counters, who verified); cached in `brandingFor` only once verified | pii | `settings.tenant.edit` writes, asks for a code and enters it; other members read the status only (never the address); masked in the settings audit; the code is mailed in an Academorix-framed mail, never stored, logged or audited; sent only as the Reply-To header of academy mail, and only after verification; clearing the setting blanks the stored address |
| Academy country, starting language, plan        | `tenants.country`, `tenants.default_locale`, `tenant_plans` | internal                                                              | owners / admins; the plan is tenant-owned (RLS)                              |
| Custom domains: hostname, TXT token, DNS / certificate status, Cloudflare hostname id, the name of the member who added one (as then), the cname found, certificate end, daily health and grace date (rows 20.15 / 20.27, sites revamp wave 3h, migrations 60 and 62) | `custom_domains` (RLS), `custom_domain_index` (global: hostname → tenant only) | public / internal / pii (the added-by name) | owners / admins (`settings.tenant.edit`) manage; the index answers signed-out branding by host and the 5-min re-check, and its `health_due_at` (migration 62: a time for a live domain, null otherwise; ids and a time only) is the daily health sweep's due list, read in pages with a cursor; the list answer says `addedByFormerMember` when the added-by name was cleared; live / needs-attention mails go to the member's own address read at send time (recipient never stored; the same mail once per change); adding is rate-limited (10 an hour per academy); the added-by name is cleared when the member's account is erased (`domain-erasure.ts`); the website's own domains need the `own_domain` add-on (plan feature as fallback); `CloudflareApiToken` value set by a human |
| One-click DNS setup (E15, `domain-connect.ts`): the domain's `_domainconnect` TXT host and the provider's public settings document, read per request | not stored; allow-list in platform setting `domains.connect.providers` (empty by default) | public | owners / admins only (`GET /tenancy/domains/:id/connect`); no provider token or customer secret is ever held; the apply URL carries the public TXT value and CNAME target only |
| Brand import preview (plan 2026-11-11 item 12, `brand-import.ts`, flag `branding.import.contextDev` off everywhere): the academy website's domain, and the brand proposal context.dev answers (site title, logo URLs, colours, font names) | not stored: the domain goes to context.dev only; the proposal goes back to the caller; audit `branding.import_previewed` names the domain only; per-academy rate counter in cache `tenancy/brand-import/…` (hashed key) | public | owners / admins (`settings.tenant.edit`); only a public hostname is accepted and only the bare domain is sent (never a path, id or person); every answer field re-checked (`brand-import-rule.ts`); `ContextDevApiKey` read through `readAppSecret`, value set by a human; not live until the owner signs `apps/academorix/docs/src/internal/policies/dpia-brand-import-context-dev.md` |
| Academy data region (row 20.35, ADR 0046 Phase 0): a region id from the registry (`DATA_REGION_REGISTRY` in `@academorix/domain`; `uae` today) | `tenants.data_region` (CHECK = the registry ids, migration 43); returned as `dataRegion` on the tenancy snapshot, memberships, the organization's academy rows and roll-up, and the operator directory; named in the account and athlete data exports | public | set at creation only (`assertDataRegionServed`: this cell's own live region, anything else `tenancy_data_region_not_served`); never editable; no personal data |
| Academy policy texts (row E10): terms, refund, privacy drafts and published versions; the author's display name and `usr_…` id per save / publish | `policy_drafts`, `policy_versions` (RLS ENABLE + FORCE; raw tables, policies.ts) | public (the published text) / internal (drafts, author name) | owners / admins (`settings.tenant.view` / `.edit`) read and write; the author name is a snapshot at write time; the audit records the kind and version number, never the text; starter texts are built from academy name, country, currency and contact email only, and served only while platform `policies.starterTemplates` is on (off until Figentra's counsel approves) |
| Agreement acceptances (ACA-2165, T16): kind, version, locale, document SHA-256, signer user id, typed name (the account name for a sign-up acceptance), role, authority, method, superseded version, time, order form flag | `agreement_acceptances` (append-only) | pii (the typed name) / internal | owners / admins (`settings.tenant.view` on the requirements page; `settings.tenant.edit` for the archive and the CSV / JSON proof export, never in a support session); audit names kind, version, hash, method and authority only, and the export audit ids, count and file hash only; retained after academy erasure for the contract's retention period; the typed name becomes `erased` on the signer's account erasure |
| Requirement items + review trail (ACA-2165, now in the one requirements register in `services/platform/verification`, ACA-2586): document file ids, identity number last 4, SMS sender / signatory name, status, reviewer's reason, submitter / reviewer ids | verification `requirements`, `requirement_decisions` (append-only); here only `tenants.verified_at` and, until moved, the legacy `requirement_items`, `requirement_reviews` | pii | owners / admins and the Ops reviewer (`verification_review`); documents through signed links only (5 minutes); never a full number or document content; the reason is shown to the academy and never audited; cleared on the submitter's account erasure, deleted with the academy; the legacy rows are removed once the register has them |
| Scope node names                                | `scopes`                                                    | public                                                                |                                                                              |
| Staff name, title, work e-mail, login id        | `structure_staff`                                           | pii                                                                   | published on `staff-changed` (safety, calendar-sync, scheduling, reports)    |
| Staff official photos (status, reviewer, reason; file ids) | `staff_official_photos` | pii | signed per read through ownedFileUrls; ids and words only in audit; purged 30 days after the last staff role |
| Starter policy texts (move 6): per kind a draft and approved versions of the template, change note, the operators who edited it and who recorded counsel's approval, counsel's name and a reference | `starter_policy_versions` (global by design, code-enforced: `starter-policies.ts` only, behind the Support Service's operator gate) | internal | Academorix's own wording, no academy or member data; the code's `SEED_TEMPLATES` stays the seed and the fallback; the not-legal-advice notice is added by the code and cannot be removed; academies get the newest approved version only (`approvedTemplate`); another operator than the last editor records counsel's approval (`assertDifferentOperator`); approved versions are never deleted or edited; the operator trail records kind, version and the note, never the text |
| Team profiles, seasons, settings pages          | `structure_teams`, `structure_seasons`, Setting Values `pages.<page>` (retired `scope_settings`) | public / internal                                                     | coach names travel in `team-changed` snapshots                               |
| Workflow runs (BL 14.15, `provision-scope-node`) | `workflow_runs`, `workflow_steps`, `workflow_outbox` (RLS ENABLE + FORCE), `workflow_queue` (global: ids and times) | internal | scope id in, node id / type / path / status out, actor user id; outbox holds `scope-changed` + live notices (no personal data); runs view shows names, states and codes only |
| Organisation website hub: address label, switch, listed academies (tenant ids), who saved it | `org_site_hubs` (migration 58, RLS ENABLE + FORCE; account-owned like `business_entities`) | internal / public (the address) | the organisation's owners / admins; the policy is account-wide (one row per organisation, written from one of its academies) and two read-only lookups cross organisations: the published hub by address (`app.hub_lookup`) and the address question (`app.hub_slug_lookup`, migration 49); the hub page shows listed academies' names, crests and public site addresses only; no person data; on the saving academy's erasure the row and the hub's domains move to another `active` academy of the organisation, with `created_by_name` cleared and one `org_site_hub.kept_after_erasure` audit line (ids and counts), or are deleted when none is left (`keepOrganisationHub`, apps/academorix/docs/src/internal/policies/tenant-erasure.md) |
| Add-ons an academy runs (id, source, start and end, who started it) | `tenant_add_ons` (migration 48, RLS ENABLE + FORCE) | internal | ids, a source word and times; the core's entitlement record (ADR 0047); started by billing or an operator through the internal `startAddOn`, tenant from the caller's own rows, never from client input |
| Ops stacking exceptions per academy (ACA-2492): the operator's reason, when it ends, the operator's usr_… id, when it was set | `add_on_stacking_exceptions` (migration 73, RLS ENABLE + FORCE) | internal | written only by the internal `opsSetStackingException` behind the Support Service's operator gate (roster `billing` + second factor; audited `billing.stacking_exception_set` / `_cleared` in the academy's log and the operator trail); read by Ops (with the operator's name, resolved per request) and by `GET /tenancy/add-ons/stacking`, which answers no comparison while one runs; display only, nothing is charged or refused; lapses after 1–365 days; deleted with the academy |
| Apps store install requests (ACA-2606): the requesting staff member's `usr_…` id, the add-on, the plan and the price quoted when they asked (integer minor units), state, who answered and when | `add_on_requests` (migration 77, RLS ENABLE + FORCE) | internal | the requester sees their own pending request in the install quote; owners (`settings.billing.manage`) list and answer them, with the requester's name read from identity per request (never stored); ids, a plan word, amounts and times only |
| Queued background-job input (ACA-2467): a team import's CSV rows and options, the starter's AuthData | `job_inputs` (migration 66, RLS ENABLE + FORCE, tenant from `app.tenant_id`) | pii | the owning job's academy only (its worker runs as the starter); never returned, logged or audited (ids and counts only); deleted when the job completes; after a failure kept (resumable) up to 24 h for \"Try again\", then deleted on a successful retry, the member's Discard or the 24 h purge (hourly `tenancy-job-inputs-sweep`, which also takes orphans; `lib/job-inputs.ts`) |
