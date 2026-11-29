-- Term report drafts need the coach's own opt-in (DPIA addendum row 6: each recipient opts in,
-- default off; nothing runs for a recipient who has not). The opt-in is a row of kind
-- 'term_report' in assistant_workflow_optins (PUT /assistant/workflows/term_report), read by
-- runTermReports before it drafts anything for a coach.
ALTER TABLE assistant_workflow_optins DROP CONSTRAINT assistant_workflow_optins_kind_chk;
ALTER TABLE assistant_workflow_optins
  ADD CONSTRAINT assistant_workflow_optins_kind_chk
  CHECK (kind IN ('coach_brief', 'family_weekly', 'term_report'));
