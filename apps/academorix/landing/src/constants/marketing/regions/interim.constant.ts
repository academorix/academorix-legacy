/**
 * The interim hosting entry this landing build names (ACA-3137, owner via the CTO, FIG-88, 3 Dec 2026):
 * `NEXT_PUBLIC_ACADEMORIX_RESIDENCY_INTERIM`, set to `eu-interim` for the production build while the
 * production backend runs on AWS EU (Paris, eu-west-3) (infra/selfhost RUNBOOK-PROD.md "Interim EU
 * hosting"). Read once, at build time. Unset or any other value: empty, and every /trust reader shows
 * the registry exactly as before (`hostedDataRegion` returns `dataRegion` itself).
 */
export const RESIDENCY_INTERIM_KEY: string =
  process.env.NEXT_PUBLIC_ACADEMORIX_RESIDENCY_INTERIM?.trim() ?? "";
