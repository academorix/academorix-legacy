# Legal v2.2 product gates: clinical notes and under-13 profiles

The approved Legal & Compliance Framework v2.2 keeps two kinds of processing **off in production
until legal clears them**: restricted clinical processing (technical item T02, legal gate L04, UAE
Federal Law 2/2019 on health ICT) and new profiles for children under 13 (legal gate L03, the UAE
child digital safety decree-law 26/2025; technical item T04). Nothing is deleted while a gate is
off. Names and settings only; no secret values.

Related: `apps/academorix/help/src/internal/policies/tenant-erasure.md`, `apps/academorix/help/src/internal/runbooks/privacy-lead.md`,
`packages/academorix/domain/src/core/platform/legal-gates.ts` (the rules), `services/platform/service-kit/legal-gate.ts` (the
reader every service uses).

## 1. The settings

Two platform settings, operators only (`operatorOnly`, platform scope). Each write needs the
roster's `platform_config`, a fresh second factor and a reason, and lands in the Settings Service
history and the operator trail (who, when, before / after, reason).

| Setting | Values | What it gates |
| --- | --- | --- |
| `legal.gates.clinicalNotes` | `default` · `on` · `off` | Clinical notes and clinical injury entries (diagnosis, treatment, scans) in `services/academorix/care/medical` |
| `legal.gates.under13Accounts` | `default` · `on` · `off` | New athlete profiles for children under 13, every way one is added (`placeChild`: console, approved registration, placed lead, import) |

`default` follows the environment: **closed in production** (an Encore environment name containing
`prod`), open in development, staging, previews and `encore test`. `on` and `off` win everywhere.
Any other stored value follows the environment, so a typo never opens a gate in production. Each
service caches the values for 60 seconds; if the Settings Service cannot answer, the last known
value applies, else the environment default (closed in production).

## 2. What a closed gate does

**Clinical notes (`medical_clinical_notes_paused`).**

- The medical profile answers without clinical notes and without the clinical injury entries
  (`access.clinical` is false), for every reader, medical staff included.
- Saving a profile leaves the stored notes as they are. A save that carries new clinical notes is
  refused with `failed_precondition` `medical_clinical_notes_paused` before anything is written, and
  the audit entry records no clinical change.
- A new clinical injury entry is refused the same way. Status words and coach-safe restriction text
  (available · injured · cleared) are not clinical and keep working.
- Stored rows are untouched: no update, no deletion. Academy erasure still removes them.

**Under-13 profiles (`people_under_13_paused`).**

- A new profile for a child under 13 on the day it is added (an unreadable date of birth counts as
  under 13) is refused with `failed_precondition` `people_under_13_paused`, on every path.
- Existing profiles, their guardians and their history are untouched and keep working.
- An own login under 13 stays refused whatever the gate says (G-1, `lib/own-login.ts`); a guardian
  uses the app on the child's behalf.

## 3. Assessment before opening a gate (record it on the Linear issue)

Opening a gate in production is a legal decision, not an engineering one. Before an operator sets
`on` in production:

**Clinical notes (T02 / L04).**

1. Legal classifies the academy's use: sports health (status, availability, emergency plan) versus
   clinical services (diagnosis, treatment, scans), and confirms residency and any lawful exception.
2. Assess the existing records: how many academies and athletes hold clinical notes or clinical
   injury entries created before the gate (a count per academy by an operator with database read
   access, never the content), where they are stored, and whether they must be kept, restricted
   further or deleted. Record the outcome; a deletion is a separate, reviewed change.
3. Confirm restricted access still holds: `medical.profile.read` is restricted and never implied by
   owner / admin, clinical notes sit behind their RLS policy, every read is audited as
   `record.viewed` and reaches the family's access log.
4. Confirm no egress: no clinical field reaches AI prompts, analytics, notifications or logs.
5. A DPIA covering medical processing is signed off (L07).

**Under-13 profiles (L03 / T04).**

1. Legal confirms the decree-law's scope and commencement, the conditions for under-13 users,
   guardian verification and age assurance. Do not assume an academy is exempt.
2. Guardian authority verification, 13–17 access rules, age transition and multi-guardian isolation
   are tested (T04 role matrix).
3. A DPIA covering child processing is signed off (L07).

Then the operator sets the gate to `on` with the reason naming the Linear issue and the legal sign-off.
To close it again, set `off` (or `default` in production); nothing stored is lost either way.

## 4. Checking a gate

- The platform settings (group Legal, edited at the platform scope by an operator) show the current
  value; `GET /settings/history/<key>` holds every change with its reason.
- A closed clinical gate: a medical staff member's profile view shows no clinical notes section.
- A closed under-13 gate: adding a child born 12 years ago answers "New profiles for children
  under 13 are paused on this platform until our legal review clears them".
