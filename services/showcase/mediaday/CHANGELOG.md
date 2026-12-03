# showcase/mediaday

## Unreleased

- ACA-867 slice 2 follow-up (CTO rulings of 2 Dec, flag `mediaday` off): `portrait_reference` and
  `portrait_kit` are strict removal purposes in platform/files (a failed bucket delete keeps the
  row until the object is really gone); the retention sweep tries each due photo five times with
  backoff, keeps the row on failure and raises one ops alert per academy
  (`media_day_reference_photo.removal_failed`, routed to the alerts channel: the photo id and
  counts only). A scheduled set holds its members' photos only while its start day
  (`team_sets.starts_on`, optional on create) is at most 60 days away, or for 60 days after it was
  created without one; then the 30-day rule applies. The retention migration is now 6 (land order
  4 = slice 1, 5 = ACA-1969, 6 = this; the write-freeze journal takes the next free number). A
  photo "no" reads Declined (`photo_consent_refused`, icon and word), from safety's existing
  photo read, which now also names the declined ids.

- ACA-867 slice 2 (Media day sets, endpoints, flag `mediaday` off): overview, processing acceptance
  (step-up), the academy look (versioned; a refused version never replaces the one in use), team
  sets (create, list, get, include or leave out, ask families once, start, stop, send to families,
  download), reference photos (staff at training with both consents, family add and delete).
  Readiness and both consents are read at job time; the AI portrait answer fails closed until
  ACA-1969 lands. Reference photo retention (CTO 2 Dec): the daily sweep `mediaday-reference-retention`
  deletes a photo 30 days after upload unless a scheduled or live set holds it, 30 days after its
  last set ended, at once when the athlete left; object and row together, audited counts only,
  idempotent. Migration 6 adds `mediaday_reference_photo_tenants()` (and `team_sets.starts_on`).
  Cleanup skips set jobs.

- ACA-867 slice 1 (Media day sets, server foundation, flag `mediaday` off, no endpoints): migration 4
  with six tenant-owned tables (RLS ENABLE + FORCE) and `portrait_jobs.set_id`; entities and field
  classes; account erasure clears the new author links; the athlete purge drops reference photo rows
  and leaves the athlete out of live sets; table-level isolation test (`sets-isolation.test.ts`).

- File added (repo layout, Window B)
