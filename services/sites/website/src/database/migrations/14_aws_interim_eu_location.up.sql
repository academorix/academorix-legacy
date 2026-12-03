-- The interim EU hosting (ACA-3137; the owner-signed interim EU hosting package, 3 Dec 2026, FIG-88).
-- AWS reported that its UAE region (me-central-1) cannot reliably run customer services and its Bahrain
-- region (me-south-1) could not be reached, so Academorix and its data are hosted with AWS in Milan, Italy
-- (eu-south-1), for now; the data returns to the Gulf when service there resumes. Migration 2 seeded the
-- AWS provider row with 'UAE (AWS me-central-1)', which academy sites and Ops show; migration 2 is frozen,
-- so this one updates the row.
--
-- Only the seeded row is changed: a row an operator edited (`changed_by` set) or one whose location is no
-- longer the seeded text is left alone, as migrations 5, 7 and 10 do. Idempotent: a second run changes
-- nothing. It writes no `website_changes` row (no operator made it) and leaves `changed_by` NULL.
UPDATE website_providers
   SET processing_location = 'EU: Milan, Italy (AWS eu-south-1), for now; the UAE, Bahrain and Saudi Arabia are paused due to current circumstances'
 WHERE key = 'aws' AND changed_by IS NULL AND processing_location = 'UAE (AWS me-central-1)';
