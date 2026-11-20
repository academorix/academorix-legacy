UPDATE reports SET status = 'open' WHERE status IS NULL;
CREATE INDEX reports_status_idx ON reports (status);
UPDATE old_reports SET status = 'open';
