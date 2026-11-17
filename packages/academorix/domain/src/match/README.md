# Match Day

Match Day rules (plan ai-full-scope section 16). One offline-first event log is the source of truth
(`events.ts`); the score is computed from it on every read, never stored while the match runs
(`score.ts`), so voiding a goal corrects everything. Also minutes per player (`minutes.ts`), fair-
minutes suggestions (`fair-minutes.ts`), milestones that become awards (`milestones.ts`), the coach
device's offline queue, idempotent on `clientEventId` (`offline-queue.ts`), the notices for each
event (`notices.ts`), and the allow-listed facts an AI match text may know (`report-facts.ts`). All
pure.
