# 0027 — Tenant form builder: `services/platform/forms` stores academy-authored, versioned forms

- Status: Proposed
- Date: 2026-10-18
- Deciders: the owner (decision D-5, `apps/academorix/docs/src/internal/runbooks/owner-decisions-2026-10-18.md`; REMAINING-TASKS 12.37)
- Builds on: ADR 0010 (placement), spec 056 §15 (D2), row 12.21 (`@academorix/forms`)

## Context

`@academorix/forms` declares every form in code (`defineForm`) and draws it on web (HeroUI) and
native (HeroUI Native). Academies want their own registration and enrolment questions without a
release. Row 12.37 slice 1 added the document format: `storedFormSchema` validates a closed,
versioned JSON form (sections, field kinds, simple validation, one-comparison visibility rules, a
submission target) and `formFromStored` compiles it into an ordinary `defineForm` definition, so
both renderers draw it unchanged. Nothing stores the document yet.

Decision D-5 names the owner: a new small `services/platform/forms`, reusable by other products,
with people and enrolment as the first submission targets.

## Decision

1. **Placement.** One Encore service, `services/platform/forms` (os tier: a second product needs
   academy-authored forms verbatim), own database `forms`, in the one Encore app. The document
   format and compiler stay in `@academorix/forms` (`/stored` subpath, no React), used by the
   service, the console editor and the mobile renderer.
2. **Storage.** `form_definitions`, one row per version of a form key: `draft` or `published`,
   the validated document as `jsonb`, the submission target, who and when. `tenant_id` with RLS
   ENABLE + FORCE, every query under `withTenant`. At most one draft per key (partial unique
   index); `(tenant, key, version)` is unique. A published row is never changed again.
3. **Versions.** Saving a draft gives it the next version (highest published + 1); publishing
   turns that draft into the published version. A submission records the key and version it was
   made against, and the version stays readable after a newer one is published, so a v1
   submission is always described with v1's labels (`describeSubmission`).
4. **Who sees what.** Listing forms and reading a draft needs `settings.tenant.view`; saving and
   publishing need `settings.tenant.edit`, both at the academy root. The renderer endpoint returns
   only a **published** version to any member of the academy, so a draft never reaches a family.
   Every miss, including another academy's form, is `not_found`.
5. **Submission targets** are a closed list owned by this service (`people.registration`,
   `enrollment.application` first). The owning service checks the target again when a submission
   arrives; forms never writes a person or an enrolment.
6. **Writes** carry `Idempotency-Key` (cache keyspace `forms/idem/…`, 24 h). Saving and publishing
   are audited (`form_definition.draft_saved`, `form_definition.published`) with key, version and
   counts, never an answer.
7. **No submissions here yet.** Answers are stored by the target's owner (people, enrolment)
   together with the form key and version. If a later product needs generic submissions, they get
   their own table in this service and a superseding ADR.

## Consequences

- One more small database. The editor (console Settings → Forms, HeroUI Pro + dnd-kit), the
  renderers loading a published form, and registration / enrolment picking a form are follow-up
  slices of row 12.37.
- Academy settings, not code, decide which form registration and enrolment use (owner principle:
  every policy value is an academy setting).

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Form definitions (labels, options, rules) | `form_definitions` | academy-authored content, no personal data expected; editors only see drafts |
| Editor / publisher user ids | `form_definitions.created_by`, `published_by` | ids only |
