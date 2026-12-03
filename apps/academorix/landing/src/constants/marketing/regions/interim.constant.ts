/**
 * The interim hosting entry this landing build names (ACA-3137, owner via the CTO, FIG-88, 3 Dec 2026):
 * `NEXT_PUBLIC_ACADEMORIX_RESIDENCY_INTERIM`, set to `eu-milan` for the production build while the
 * production backend runs on AWS EU Milan (eu-south-1), or `eu-paris` while it runs in Paris
 * (eu-west-3), the fallback (infra/selfhost RUNBOOK-PROD.md section 11). Read once, at build time.
 * Unset or any other value: empty, and every /trust reader shows the registry exactly as before
 * (`hostedDataRegion` returns `dataRegion` itself, no region display).
 */
export const RESIDENCY_INTERIM_KEY: string =
  process.env.NEXT_PUBLIC_ACADEMORIX_RESIDENCY_INTERIM?.trim() ?? "";
