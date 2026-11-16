-- Approved match reports are kept like messages (owner decision 2026-11-15): 7 years from the
-- approval when the report concerns an under-18, 2 years otherwise. The period is fixed when the
-- report is approved (`decide` in match-reports.ts sets `retain_until`); the daily purge deletes an
-- approved row once `retain_until` has passed. Drafts and discarded reports keep their 90 days.
--
-- Backfill: approved rows that exist now get approved_at + 7 years, the longer period. Ages cannot
-- be known retroactively without asking another service, and nothing is live yet.
ALTER TABLE match_report_drafts ADD COLUMN retain_until timestamptz NULL;

UPDATE match_report_drafts
   SET retain_until = approved_at + interval '7 years'
 WHERE status = 'approved' AND approved_at IS NOT NULL;

CREATE INDEX match_report_drafts_retain_idx
  ON match_report_drafts (tenant_id, retain_until)
  WHERE status = 'approved';
