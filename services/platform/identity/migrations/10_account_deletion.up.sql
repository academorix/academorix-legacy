-- identity: account deletion (App Store guideline 5.1.1(v)).
-- A user can delete their own account: POST /identity/me/deletion sets deletion_requested_at,
-- revokes all sessions, and a daily cron erases PII after 30 days.

alter table "user" add column "deletion_requested_at" timestamptz;
create index "user_deletion_requested_at_idx" on "user" ("deletion_requested_at") where "deletion_requested_at" is not null;
