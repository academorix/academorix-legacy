-- Row 2.69 (§10.13): the ⌘K search contract runs ILIKE on invoice and order numbers
-- (`commerce/search.ts`); trigram GIN indexes keep that off a sequential scan.
--
-- RLS: invoices and orders keep ENABLE + FORCE and their tenant policies; indexes only.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS invoices_number_trgm ON invoices USING gin (number gin_trgm_ops);
CREATE INDEX IF NOT EXISTS orders_number_trgm ON orders USING gin (number gin_trgm_ops);
