-- ACA-1346 (W9): the hourly pay model. A pay profile's rate per approved hour, integer minor units in
-- the profile's currency; 0 = not paid by the hour. Approved hours come from the workforce timesheets
-- and are split into regular, overtime, night overtime and rest-day hours by the academy's
-- `finance.payroll.hours.*` settings (UAE defaults); nothing about the hours is stored here.
ALTER TABLE pay_profiles
  ADD COLUMN hourly_rate_minor bigint NOT NULL DEFAULT 0
  CONSTRAINT pay_profiles_hourly_rate_minor_check CHECK (hourly_rate_minor >= 0);
