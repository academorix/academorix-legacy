-- tenancy: a trial keeps the length it was made with. The trial's start used to be worked out from the
-- current catalogue length (`trial_ends_at` minus the length), so an operator changing the trial
-- length (Ops, billing catalogue) made every running trial read the wrong day and send its reminders
-- on the wrong days. The length is now stored with the trial (`trial_days`); the reminder sweep reads it.
-- Trials running today were made with the code's 15 days (TRIAL_DAYS).

alter table tenant_plans add column trial_days integer null;

update tenant_plans set trial_days = 15 where trial_ends_at is not null;
