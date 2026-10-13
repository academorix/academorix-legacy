-- identity: the erase cron (account-erase-job.ts) stamps erased_at in the same transaction that
-- anonymises the account, so a past deletion is never erased or announced (account-erased) again.

alter table "user" add column "erased_at" timestamptz;
