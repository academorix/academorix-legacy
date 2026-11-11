-- support (backlog I3): the ops dashboard's health history. One row per hour with COUNTS only
-- (failed deliveries and jobs in the last 24 h, overdue queue, open tickets) and the platform
-- state word: no academy, person, recipient or message. Global, read by operators only
-- (`operatorFor`, code-enforced, like the operator roster); kept 30 days.
CREATE TABLE health_samples (
  sampled_at        timestamptz PRIMARY KEY,
  platform_state    text NULL,
  failed_deliveries int NULL,
  overdue_queued    int NULL,
  failed_jobs       int NULL,
  open_tickets      int NULL
);
