-- Multi-currency reporting (row 2.48, decision D-2): the reporting-currency amounts commerce
-- froze on each invoice / payment / refund at transaction time (invoice-changed /
-- refund-changed `reporting`). NULL = none frozen (older events, or no rate then): that money
-- stays in its own currency and is listed apart, never added to the reporting-currency totals.
ALTER TABLE rpt_invoices
  ADD COLUMN reporting_currency          text NULL,
  ADD COLUMN reporting_total_minor       int NULL,
  ADD COLUMN reporting_amount_due_minor  int NULL;

ALTER TABLE rpt_collections
  ADD COLUMN reporting_currency     text NULL,
  ADD COLUMN reporting_amount_minor int NULL;

ALTER TABLE rpt_refunds
  ADD COLUMN reporting_currency     text NULL,
  ADD COLUMN reporting_amount_minor int NULL;
