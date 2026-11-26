-- ACA-2135 (owner "founding yes", 23 Nov 2026): Founding Academies get the offer's free months from
-- their start date (`offer_granted_at`), then the plan's list price with notice before the first
-- charge (`foundingOffer.noticeDays`, an Ops-global setting, default 30). The hourly founding notice
-- sweep stamps when that notice went out, so it is sent once and the first charge never falls sooner
-- than the notice period after it. A time only; no personal data.
ALTER TABLE tenant_plans ADD COLUMN offer_notice_sent_at timestamptz NULL;
