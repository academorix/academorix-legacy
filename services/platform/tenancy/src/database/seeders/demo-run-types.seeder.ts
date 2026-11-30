/*
 * Wire / store shapes of a demo-world run (tenancy/demo-run.ts, tenancy/demo-ops.ts, the
 * `demo_seed_runs` row in tenancy/demo-run-store.ts). Plain strings, numbers and arrays:
 * Encore parses them, and the store keeps the result as jsonb.
 */

/**
 * `review` = the App Store review academy only (tenancy/review-run.ts), the one production run.
 * `top-up` = fills only the services added after the world was loaded, for the academies that exist
 * (tenancy/demo-topup.ts, platform/service-kit/seed/top-up.ts): never a wipe, never production.
 */
export type DemoRunMode = "seed" | "reset" | "review" | "top-up";

export interface DemoRunStep {
  /** e.g. `tenancy`, `development.goals`, `commerce`, `coverage`. */
  name: string;
  ok: boolean;
  /** A short summary (counts, or the error message). Never a credential or personal data. */
  detail: string;
}

export interface DemoCoverageSummary {
  /** Tenant-owned tables across every service. */
  tables: number;
  /** Of those, tables with at least one row in a demo tenant. */
  withRows: number;
  /** Rows across those tables in the demo tenants. */
  rows: number;
  /** `service.table` of every tenant-owned table still empty. */
  empty: string[];
  /** Services whose count could not be read (the error, by service). */
  unreadable: string[];
}

export interface DemoPurgeSummary {
  /** Services whose database was emptied. */
  services: number;
  /** Tenants (every academy, demo or not) whose rows were deleted. */
  tenants: number;
  /** Rows deleted across every service. */
  deleted: number;
  /** `service.table` left with rows: append-only by design (ledger, audit, signatures …). */
  retained: string[];
}

export interface DemoRunResult {
  mode: DemoRunMode;
  purge: DemoPurgeSummary | null;
  tenants: { slug: string; tenantId: string; created: boolean }[];
  /** Demo-world people (sign-in accounts and generated guardians). */
  users: number;
  /** Sign-in accounts given an email + password credential on this run. */
  passwordAccounts: number;
  steps: DemoRunStep[];
  coverage: DemoCoverageSummary;
}

export type DemoRunStatus = "queued" | "running" | "succeeded" | "failed";

export interface DemoSeedRunRecord {
  runId: string;
  mode: DemoRunMode;
  status: DemoRunStatus;
  requestedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  result: DemoRunResult | null;
  /** A failed run's message (never a credential); a failed step is named in it. */
  error: string | null;
  /** The step last begun (`tenancy.elite`, `area.money`, `coverage` …); null while queued. */
  currentStep: string | null;
  /** Steps finished so far, of `stepsTotal` (null while queued). */
  stepsDone: number;
  stepsTotal: number | null;
  /** Every step start and end; a run with no heartbeat for 10 minutes is "interrupted". */
  heartbeatAt: string | null;
  /** Every step finished so far, with its short summary (no credential, no personal data). */
  steps: DemoRunStep[];
}

/** What a run carries from one step to the next (`demo_seed_runs.state`; never returned). */
export interface DemoRunState {
  purge: DemoPurgeSummary | null;
  tenants: DemoRunResult["tenants"];
  /** Demo-world people by sign-in email (fake accounts), for the area seeds' callers. */
  users: { email: string; userId: string }[];
  passwordAccounts: number;
  steps: DemoRunStep[];
  coverage: DemoCoverageSummary | null;
}
