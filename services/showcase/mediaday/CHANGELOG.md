# showcase/mediaday

## Unreleased

- ACA-867 slice 1 (Media day sets, server foundation, flag `mediaday` off, no endpoints): migration 4
  with six tenant-owned tables (RLS ENABLE + FORCE) and `portrait_jobs.set_id`; entities and field
  classes; account erasure clears the new author links; the athlete purge drops reference photo rows
  and leaves the athlete out of live sets; table-level isolation test (`sets-isolation.test.ts`).

- File added (repo layout, Window B)
