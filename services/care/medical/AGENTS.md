# medical — agent notes

- This database is isolated by design. Never add `SQLDatabase.named("medical")` elsewhere and
  never copy card / profile values into another service or the audit chain (counts and the fact
  of a change only).
- An audit `target.label` is never clinical (ACA-4003): an injury or a clearance is labelled
  `NEUTRAL_AUDIT_LABEL` ("Injury record", "Clearance record") with the record id as the target id;
  the injury's own label (its diagnosis) and the clearance kind go only in the special-category diff.
- Clinical notes are read / written only inside `withClinical`, after the permission check.
- Every read path must call `auditRead`.
- Read-only academy: reads are GETs and never refused; `updateMedicalCard`, `updateMedicalProfile`
  (immunisations, the emergency plan, clinical notes — medical staff only, inside `withClinical` —
  and, when sent, the card), `recordInjury`, `addInjuryEntry` and `recordClearance` carry
  `tags: ["safety-always"]` (`lib/read-only.ts` SAFETY_ALWAYS, owner rule). The card prompt's
  "later" stays refused. A suspended academy refuses every call, reads too.
- Injury timeline (`injury_entries`): diagnosis / treatment / media kinds are clinical — written
  inside `withClinical`, hidden by a restrictive RLS policy otherwise. An injury links to safety's
  incident by `incident_id`; the two records are never merged.

## PII

| Data                                                                               | Table                                                         | Class                   | Notes                                                                                                                                                                          |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Allergies, conditions, medication, blood type                                      | `cards`                                                       | **special**             | guardian, medical staff, on-duty coach (window)                                                                                                                                |
| Emergency contacts (name, phone)                                                   | `cards`                                                       | pii                     |                                                                                                                                                                                |
| Immunisations, emergency plan                                                      | `profiles`                                                    | **special**             |                                                                                                                                                                                |
| Clinical notes                                                                     | `clinical_notes`                                              | **special**             | medical staff only; restrictive RLS                                                                                                                                            |
| Injuries (coach-safe label), clearances (+ clinic reference)                       | `injuries`, `clearances`                                      | **special**             | references hidden from status-level viewers; clearances append-only                                                                                                            |
| Clearance cron marks (clearance id, step, time)                                    | `clearance_reminders`                                         | none (ids only)         | tenant-owned, RLS ENABLE + FORCE; the reminder intents carry ids and the date, never an outcome, restriction or child's name                                                   |
| Injury timeline: diagnosis, treatment, scan / photo file refs                      | `injury_entries`                                              | **special**             | medical staff only; restrictive RLS; the scan is the medic's own `medical_media` upload, attached to the entry and opened only inside the reason-gated, audited, family-logged profile read (ACA-3992 f5), never with `medical.profile.read` alone |
| Injury timeline: restrictions, recovery updates                                    | `injury_entries`                                              | **special**             | coach-safe words; whoever sees the injury history                                                                                                                              |
| Medical-card prompt answer (child id, confirmed / later, who, when, reminder date) | `card_prompts`                                                | none (ids + times only) | tenant-owned, RLS ENABLE + FORCE; J3 first-sign-in prompt, no card value stored; the guardian enters the card themselves, never an import; never in notifications or analytics |
| Account data export part (spec 057 V.30)                                           | `account-export.ts` (`POST /internal/medical/account-export`) | **special**             | identity job only; card + profile of the member's guarded athletes, never clinical notes, injuries or clearances; each athlete audited `record.exported`; nothing stored       |
| Account erasure (ACA-2018, `member-erasure.ts`, subscription on `identity.account-erased`) | `cards`, `profiles`, `card_prompts` (+ held rows in `clinical_notes`, `injuries`, `injury_entries`, `clearances`) | **special** | a guardian: the child's card and profile stay, only the guardian's own user id on them (`updated_by`, `answered_by`) becomes the tombstone id; an adult athlete (told apart through safety's `memberErasureLinks`, never the message): their own card, profile and prompt are deleted and the clinical notes, injuries and clearances stay under the recorded legal hold `LEGAL_HOLD_CLINICAL`; audit `medical_member.erased` carries ids and counts only; clinical authorship is never rewritten; the restrictive clinical policies are never loosened |
