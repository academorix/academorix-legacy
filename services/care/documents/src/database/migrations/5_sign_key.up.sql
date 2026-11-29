-- signatures: the Idempotency-Key of the signDocument call that made the row. The cache replay is
-- best effort (allkeys-lru, or a cache blip), so a retried sign by the same person finds its
-- signature here and gets the same answer instead of "already signed". RLS on `signatures` is unchanged.
ALTER TABLE signatures ADD COLUMN sign_key text;
