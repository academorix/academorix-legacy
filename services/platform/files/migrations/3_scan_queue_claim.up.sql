-- files: the scan sweeper claims the rows it works on (S.62), so an overlapping run — a slow
-- GuardDuty submission can outlast the 1-minute schedule — skips them instead of re-copying the
-- same objects. Released per row; a claim older than a few minutes (a crashed run) lapses.
ALTER TABLE scan_queue ADD COLUMN claimed_at timestamptz NULL;
