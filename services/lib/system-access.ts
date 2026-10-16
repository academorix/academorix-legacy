import { withSystem } from "@academorix/db";
import type { EntityManager, MikroORM } from "@mikro-orm/postgresql";
import { APIError } from "encore.dev/api";

import type { AuthData } from "./auth-data";
import { OPERATOR_FACTOR_REQUIRED, operatorFactorSatisfied } from "./support-access";

/*
 * System rows (ADR 0027): rows with `tenant_id NULL` — platform workflow runs, a cron's own
 * bookkeeping — that belong to no academy. RLS admits them only inside `withSystem`
 * (@academorix/db), which sets no tenant, so a system session never sees an academy's row.
 *
 * Two callers may open it:
 *   - platform code with no request (a CronJob handler, the workflow engine's tick): it calls
 *     `withSystem` directly;
 *   - an operator-only endpoint (list a system run, retry a step, cancel): it calls
 *     `withSystemForOperator`, which first requires the Operator Flag outside any support
 *     session and a second factor on this sign-in (criterion 5.3, spec 046).
 *
 * Everyone else — an academy owner or admin included — gets `not_found`: to a member a
 * system run does not exist (no existence leak, AGENTS.md rule 10).
 */

/** Stable message for a non-operator; the same as any record outside the caller's reach. */
export const SYSTEM_NOT_FOUND = "not found";

/**
 * The caller may read and act on system rows: an Operator (roster, not a tenant role)
 * outside any Impersonation Session, signed in with a second factor.
 */
export function requireSystemOperator(
  a: Pick<AuthData, "operator" | "actingFor" | "secondFactor"> | null | undefined,
): void {
  if (!a || a.operator !== true || a.actingFor) throw APIError.notFound(SYSTEM_NOT_FOUND);
  if (!operatorFactorSatisfied(a)) throw APIError.permissionDenied(OPERATOR_FACTOR_REQUIRED);
}

/** `withSystem` behind the operator check — the only way a request reaches system rows. */
export function withSystemForOperator<T>(
  orm: MikroORM,
  a: Pick<AuthData, "operator" | "actingFor" | "secondFactor"> | null | undefined,
  fn: (em: EntityManager) => Promise<T>,
): Promise<T> {
  requireSystemOperator(a);
  return withSystem(orm, fn);
}
