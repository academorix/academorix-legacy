import { SQLDatabase } from "encore.dev/storage/sqldb";

/**
 * Safety service database. Owns:
 *   - pickup_authorisations, pickup_codes (HMAC hashes only), pickup_events
 *   - safeguarding_cases (restrictive RLS)
 *   - staff_credentials
 *   - ratio_rules
 *   - emergency_broadcasts, emergency_acknowledgements
 *   - access_log (record.viewed for medical reads)
 *   - incident_reports
 *
 * Medical profile/card data lives in medical's own database (compliance requirement).
 */
export const db = new SQLDatabase("safety", { migrations: "../database/migrations" });
