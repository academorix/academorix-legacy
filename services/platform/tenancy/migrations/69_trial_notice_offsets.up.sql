-- Legal v2.2 T11: the trial sweep tells an academy's billing managers at fixed offsets from the
-- trial's end (-7, -1, 0, +30, +60, +83, +89 days; `@academorix/domain` TRIAL_NOTICE_OFFSETS).
-- `trial_reminder_day` now keeps the last offset sent (entity property `trialNoticeOffset`).
-- A running trial that got its day-10 reminder counts as told at -7, one that got the day before
-- its end (day 14 of 15) as told at -1; an expired trial was told on its expiry day (0).

update tenant_plans
   set trial_reminder_day = case
         when trial_reminder_day >= coalesce(trial_days, 15) - 1 then -1
         else -7
       end
 where status = 'trialing' and trial_reminder_day is not null;

update tenant_plans
   set trial_reminder_day = 0
 where status = 'read_only' and trial_ends_at is not null;
