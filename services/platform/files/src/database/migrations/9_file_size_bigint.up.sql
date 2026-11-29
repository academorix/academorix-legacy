-- A stored file can be larger than 2 GB (a full 1080p match recording is about 3 GB; the upload cap is
-- 8 GB). `size_bytes` was a 32-bit integer, which refused anything above 2,147,483,647 bytes.
-- Widening is lossless: every existing value fits, no row changes, the tenant policy and the other
-- columns are untouched. The table is rewritten once; run it before real files exist (production
-- has none yet).
ALTER TABLE files ALTER COLUMN size_bytes TYPE bigint;
