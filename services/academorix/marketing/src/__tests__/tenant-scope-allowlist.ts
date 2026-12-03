/*
 * The one exception to the marketing source guard ("every statement on a tenant table binds
 * tenant_id", isolation.test.ts). The guard refuses a SQL literal that reads the tenant back from
 * the database session (`current_setting`), because a tenant must come from AuthData or the job's
 * own tenant, never from request input. One literal does it on purpose, through a shared constant:
 * the account-merge subscriber's `${TENANT_SCOPE}`. This file holds the allow-list and the check;
 * tenant-scope-allowlist.test.ts re-proves, from the source text, every claim the reason makes, so
 * the exception cannot outlive its proof (ACA-3034, CTO ruling 7).
 */

export interface TenantScopeAllowance {
  /** The source file (any path ending like this) whose literal may carry `${TENANT_SCOPE}`. */
  file: RegExp;
  /** Why the exception holds, with the file:line proof (lines at development a1fb875006). */
  reason: string;
}

/** The predicate form that is allowed: `WHERE ${TENANT_SCOPE} AND …`, nothing computed around it. */
export const TENANT_SCOPE_PREDICATE = /\bWHERE\s+\$\{TENANT_SCOPE\}\s+AND\b/;

/** What a file must also hold: its only way in is the common subscriber, which wraps every academy in `withTenant`. */
export const MERGE_ENTRY = "mergeAcademies(";

export const TENANT_SCOPE_ALLOWED: readonly TenantScopeAllowance[] = [
  {
    file: /[\\/]modules[\\/]site[\\/]actions[\\/]account-merge\.ts$/,
    reason: [
      "TENANT_SCOPE is the transaction's tenant, not request input.",
      "services/platform/service-kit/account-merge.ts:284 `TENANT_SCOPE = TENANT(null)`, built at :72-73 as",
      "`tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid` (unset or empty -> NULL -> no row matches: fails closed).",
      "`app.tenant_id` is set only by packages/figentra/db/src/core/rls/context.ts:61-65 (`set_config(..., true)`, transaction-local) inside",
      "`enterTenant`, which `withTenant` calls at :86 with `ctx.tenantID` after `decodePublicId` (:57) accepts it as a tenant id.",
      "The marketing literal (services/academorix/marketing/src/modules/site/actions/account-merge.ts:32) runs only in `mergeIn`, handed to",
      "`mergeAcademies` (same file :41-45), which opens `withTenant(run.orm, { tenantID }, ...)` for each academy",
      "(service-kit/account-merge.ts:248); the ids come from `mergeTenantsOf` (:173), i.e. the identity event built from the merged",
      "account's own memberships (services/id/identity/src/modules/identity/actions/account-merge-store.ts:283, :468-477), published in-process.",
      "A subscriber has no caller, so there is no AuthData: the job's tenant is the message's, as the guard's own comment allows.",
      "RLS (ENABLE + FORCE) keys on the same setting, so the database repeats the check.",
    ].join(" "),
  },
];

/**
 * Whether the guard may let this SQL literal through although it takes its tenant from `${TENANT_SCOPE}`:
 * the file is on the allow-list, the predicate has the exact allowed form, the literal does not read
 * the session itself, and the file reaches its SQL only through `mergeAcademies(` (a tenant per transaction).
 */
export function allowsTenantScope(file: string, sql: string, src: string): boolean {
  if (/current_setting/.test(sql)) return false;
  if (!TENANT_SCOPE_PREDICATE.test(sql)) return false;
  if (!src.includes(MERGE_ENTRY)) return false;
  return TENANT_SCOPE_ALLOWED.some((a) => a.file.test(file));
}
