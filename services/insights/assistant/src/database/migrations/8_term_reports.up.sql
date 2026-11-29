-- Term report drafts (plan ai-full-scope §11, phase 4; flag ai.workflows.termReports, off): an
-- operator-triggered run claims one row per (academy, term report, athlete, term + coach), so a
-- second run for the same term writes nothing. subject_id is the athlete (ath_…) for this kind;
-- period_key is "<term key>:<coach user uuid>". No new personal data: the draft text lives in
-- ai_drafts for the coach only (90 days), like every other AI draft.
ALTER TABLE assistant_workflow_runs DROP CONSTRAINT assistant_workflow_runs_kind_chk;
ALTER TABLE assistant_workflow_runs
  ADD CONSTRAINT assistant_workflow_runs_kind_chk
  CHECK (kind IN ('coach_brief', 'family_weekly', 'term_report'));
