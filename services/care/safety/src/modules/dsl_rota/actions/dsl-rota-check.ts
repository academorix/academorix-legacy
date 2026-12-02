/**
 * @file dsl-rota-check.ts
 * @description Safety's safeguarding lead rota, kept right from iam (ACA-2929). The rota
 * (`dsl_rota`) is who a raised concern routes to; it follows iam's `dsl` grants through
 * `iam.grant-changed` (wiring.ts). This file holds the two ways it is set:
 *
 *   - `syncRotaMember`: one person, from iam's answer NOW (never from the message alone), so a
 *     redelivered or late "given" never puts back a lead who was replaced, and a revoke that leaves
 *     another `dsl` grant keeps them. The event handler uses it.
 *   - `checkRotaFor` / the `safety-dsl-rota-check` cron (every 15 minutes): the whole academy against
 *     `iam.safeguardingLeadHolders`. Anyone holding `dsl` but missing from the rota is added; anyone
 *     on it without a `dsl` grant is removed. Each candidate is re-checked with iam just before it
 *     is applied (an accept or a revoke racing the check is never undone), and a repair that changed
 *     anything raises an Ops alert (`consistency.dsl_rota_repaired` → #acx-alerts-prod) with counts
 *     only. A rota the repair left empty while cases are open tells the owners at once.
 *
 * ACA-3088 (one source of truth; CTO rework ruling 2 Dec, grants ∩ scope): this rota lists the
 * academy's safeguarding leads, and case access and routing follow the same rule. `holdsDslNow`
 * decides each person with the shared lead rule (@academorix/iam): a `dsl` grant in force leads the
 * cases inside its scope subtree, so a root lead and a branch lead are both on the rota (each decided
 * at their grant's own node); which cases each reads and hears of is decided per case at the case's
 * node (`leadsCaseAt`, case-routing.function.ts). iam's `safeguardingLeadHolders` lists with the very
 * same function. A conditioned grant is not on the rota: with no case, its conditions can't hold.
 *
 * Purpose: the rota can't fail silently: a lost, late or reordered event is repaired within 15
 * minutes and Ops hears of it.
 * Boundary: ids and counts only; never a name in a log or an alert, never a case or a child.
 * Runtime: Encore (safety service).
 * Governing contract: Linear ACA-2929 (CTO freeze promotion #1, safeguarding); ACA-3088 (one rule).
 */
import { withTenant } from "@academorix/db";
import {
  holdsSafeguardingLead,
  holdsSafeguardingLeadSomewhere,
  type SafeguardingScopeNode,
} from "@academorix/iam";
import { retryOnConflict } from "@academorix/backend-kit/retry";
import { api } from "encore.dev/api";
import { error, warn } from "encore.dev/log";
import { iam, tenancy } from "~encore/clients";

import { guard } from "../../../../../../platform/service-kit/errors";
import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";
import { recordSystemAudit } from "../../safety/functions/audit-publish.function";
import { rememberTenant, type Em } from "../../read_model/services/core.service";
import { hasDrift, rotaDrift, rotaRepairAudit, type RotaDrift } from "../functions/dsl-rota-drift";
import { DirectoryRow, DslRow } from "../../../database/entities/entities";
import { knownTenants } from "../../read_model/actions/internal.action";
import { tellOwnersNoLead } from "../../safeguarding/actions/no-lead.action";
import { getOrm } from "../../../database/orm";

const SYSTEM = "Safeguarding lead rota check";
const system = (tenantId: string) => authAs({ tenantID: tenantId, name: SYSTEM });

/** One transaction in the academy, retried on a write conflict (as the event handlers do). */
const inTenant = async <T>(tenantId: string, fn: (em: Em) => Promise<T>): Promise<T> =>
  retryOnConflict(async () => withTenant(await getOrm(), { tenantID: tenantId }, fn));

/**
 * The academy root's path, from tenancy (the node academy-wide lead questions are asked on). Throws
 * when tenancy can't answer, so an event handler is retried.
 */
export async function academyRootPath(tenantId: string): Promise<string> {
  return (await tenancy.rootScope({ authData: system(tenantId) })).path;
}

/**
 * Whether the person is a safeguarding lead now, by the shared lead rule over iam's own resolve of
 * their grants (revoked ones left out), exactly as iam's `safeguardingLeadHolders` and the drawer
 * decide. With `node` (a case's node, or the academy root for an academy-wide question): a lead for
 * that node (a root grant leads everything, a branch grant its branch, a conditioned grant only while
 * iam's evaluator says its conditions hold). Without: a lead of some node (rota membership). Throws
 * when iam can't answer, so an event handler is retried.
 *
 * @param node - the node asked about; absent = any node (the rota).
 */
export async function holdsDslNow(
  tenantId: string,
  userId: string,
  node?: SafeguardingScopeNode | null,
): Promise<boolean> {
  const r = await iam.resolve({ userID: userId, tenantID: tenantId });
  const now = new Date();
  const who = { id: userId };
  return node
    ? holdsSafeguardingLead(r.grants, node, now, who)
    : holdsSafeguardingLeadSomewhere(r.grants, now, who);
}

/**
 * Put the person on the rota or take them off, as `holds` says. Idempotent: a second call with
 * the same answer changes nothing. Answers what it changed.
 */
async function setRotaMember(
  em: Em,
  tenantId: string,
  userId: string,
  holds: boolean,
): Promise<"added" | "removed" | null> {
  const cur = await em.findOne(DslRow, { userId: userId as never });
  if (holds && !cur) {
    const dir = await em.findOne(DirectoryRow, { userId: userId as never });
    em.create(DslRow, {
      tenantId: tenantId as never,
      userId: userId as never,
      name: dir?.name ?? "Designated safeguarding lead",
      updatedAt: new Date(),
    });
    await em.flush();
    return "added";
  }
  if (!holds && cur) {
    em.remove(cur);
    await em.flush();
    return "removed";
  }
  return null;
}

/**
 * One person's rota membership from iam's answer now (the `safety-dsl-rota` handler's body).
 * Idempotent and order-safe; throws on any real failure (iam or the database) so Pub/Sub retries.
 *
 * @returns whether they hold `dsl` now.
 */
export async function syncRotaMember(tenantId: string, userId: string): Promise<boolean> {
  const holds = await holdsDslNow(tenantId, userId);
  await rememberTenant(tenantId);
  await inTenant(tenantId, (em) => setRotaMember(em, tenantId, userId, holds));
  return holds;
}

/** The user ids on the academy's rota now. */
async function rotaUserIds(tenantId: string): Promise<string[]> {
  return inTenant(tenantId, async (em) =>
    (await em.find(DslRow, {})).map((r) => r.userId as string),
  );
}

/**
 * Check one academy's rota against iam and repair it (the cron's per-academy step; exported for
 * tests). Every candidate is re-checked with iam just before it is applied, so only real drift is
 * repaired; a repair raises the Ops alert. Throws when iam or the database can't answer.
 *
 * @returns who was really added and removed (empty when the rota was right).
 */
export async function checkRotaFor(tenantId: string): Promise<RotaDrift> {
  const rota = await rotaUserIds(tenantId);
  const { userIds } = await iam.safeguardingLeadHolders({ authData: system(tenantId) });
  const drift = rotaDrift(userIds, rota);
  const applied: RotaDrift = { add: [], remove: [] };
  if (!hasDrift(drift)) return applied;
  for (const userId of [...drift.add, ...drift.remove]) {
    // An accept or a revoke may have landed since the two reads: iam's answer now decides.
    const holds = await holdsDslNow(tenantId, userId);
    const did = await inTenant(tenantId, (em) => setRotaMember(em, tenantId, userId, holds));
    if (did === "added") applied.add.push(userId);
    if (did === "removed") applied.remove.push(userId);
  }
  if (!hasDrift(applied)) return applied;
  // Ids and counts only in the log; the alert carries counts only.
  warn("safety: the safeguarding lead rota was out of step with iam and was repaired", {
    tenant: tenantId,
    added: applied.add.length,
    removed: applied.remove.length,
  });
  await recordSystemAudit(tenantId, SYSTEM, rotaRepairAudit(applied));
  if (applied.remove.length) await tellOwnersNoLead(tenantId);
  return applied;
}

/** The sweep over academies (exported for tests; `tenantIds` narrows it). */
export async function runRotaCheck(only: { tenantIds?: string[] } = {}): Promise<{
  academies: number;
  repaired: number;
  added: number;
  removed: number;
  failed: number;
}> {
  const out = { academies: 0, repaired: 0, added: 0, removed: 0, failed: 0 };
  for (const tenantId of only.tenantIds ?? (await knownTenants())) {
    out.academies += 1;
    try {
      const d = await checkRotaFor(tenantId);
      if (hasDrift(d)) {
        out.repaired += 1;
        out.added += d.add.length;
        out.removed += d.remove.length;
      }
    } catch (e) {
      out.failed += 1;
      error("safety: the safeguarding lead rota check failed for an academy", {
        tenant: tenantId,
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  }
  return out;
}

/** Internal: run the rota check now (tests and operators; `tenantIds` narrows it). */
export const dslRotaCheck = api(
  { expose: false, method: "POST", path: "/internal/safety/dsl-rota/check" },
  async (req: {
    tenantIds?: string[];
  }): Promise<{
    academies: number;
    repaired: number;
    added: number;
    removed: number;
    failed: number;
  }> => guard(() => runRotaCheck({ tenantIds: req.tenantIds })),
);

/** Internal: the cron's target (no parameters). */
export const dslRotaCheckCron = api(
  { expose: false, method: "POST", path: "/internal/safety/dsl-rota/check/cron" },
  async (): Promise<{
    academies: number;
    repaired: number;
    added: number;
    removed: number;
    failed: number;
  }> => guard(() => runRotaCheck()),
);
