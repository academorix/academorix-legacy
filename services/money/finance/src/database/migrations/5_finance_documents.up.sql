-- Row 15.30: a vendor's papers (contract, trade licence) and a recurring expense's contract /
-- lease, as `finance_document` file ids in platform/files (owned by the record). Finance staff
-- with expenses.view read them; the bytes never live here.
ALTER TABLE vendors ADD COLUMN document_file_ids text[] NOT NULL DEFAULT '{}';
ALTER TABLE recurring_expenses ADD COLUMN document_file_ids text[] NOT NULL DEFAULT '{}';
