# medical — agent notes

- This database is isolated by design. Never add `SQLDatabase.named("medical")` elsewhere and
  never copy card / profile values into another service or the audit chain (counts and the fact
  of a change only).
- Clinical notes are read / written only inside `withClinical`, after the permission check.
- Every read path must call `auditRead`.
- The on-duty coach path needs the session window **and** the guardian's `medical_sharing` consent (`CareAthlete.medicalSharing`, never cached here). Any new read path for coaches must go through `decide` so both apply.

## PII

| Data                                                         | Table                    | Class       | Notes                                                               |
| ------------------------------------------------------------ | ------------------------ | ----------- | ------------------------------------------------------------------- |
| Allergies, conditions, medication, blood type                | `cards`                  | **special** | guardian, medical staff, on-duty coach (window + `medical_sharing` consent)                     |
| Emergency contacts (name, phone)                             | `cards`                  | pii         |                                                                     |
| Immunisations, emergency plan                                | `profiles`               | **special** |                                                                     |
| Clinical notes                                               | `clinical_notes`         | **special** | medical staff only; restrictive RLS                                 |
| Injuries (coach-safe label), clearances (+ clinic reference) | `injuries`, `clearances` | **special** | references hidden from status-level viewers; clearances append-only |
