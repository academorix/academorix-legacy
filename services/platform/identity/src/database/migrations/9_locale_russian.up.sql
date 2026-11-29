-- identity: extend user.locale to include Russian

-- This migration is a NO-OP because the locale column was created without a CHECK constraint
-- in migration 3. The application code already supports "ru" (updated 2026-10-04).
-- This migration exists only for documentation purposes and to maintain the migration number sequence.
