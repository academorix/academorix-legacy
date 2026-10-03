-- frontDeskToday (GET /front-desk/today): the desk's open-invoice read model gains the due date
-- (from `invoice-changed` v1 `dueOn`) so "payments due today / overdue" is one local read.
-- Rows written before this migration stay NULL until their next invoice-changed event.
ALTER TABLE desk_invoices ADD COLUMN due_on text NULL;   -- YYYY-MM-DD
CREATE INDEX desk_invoices_due_idx ON desk_invoices (tenant_id, due_on) WHERE open;
