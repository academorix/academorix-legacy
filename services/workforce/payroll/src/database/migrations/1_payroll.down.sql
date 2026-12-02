-- payroll (ACA-2800) down: drops the carved service's tables. Finance's own pay_profiles and
-- pay_runs are untouched by the carve, so rolling back serves the rows finance still holds.
-- Anything written while carve.payroll.enabled was on (a profile saved, a run prepared, approved,
-- exported or paid) exists only here and is lost with these tables: turn the flag off and copy
-- those rows back to finance BEFORE running this down. Never run it in production once the flag
-- has been on.
DROP TABLE IF EXISTS payroll_copies;
DROP TABLE IF EXISTS pay_runs;
DROP TABLE IF EXISTS pay_profiles;
DROP TABLE IF EXISTS ledger_postings;
DROP TABLE IF EXISTS event_outbox;
DROP TABLE IF EXISTS payroll_idempotency;
DROP TABLE IF EXISTS known_tenants;
