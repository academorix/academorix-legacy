/**
 * @file dsl-rota-drift.ts
 * @description The pure half of safety's safeguarding lead rota check (ACA-2929): how the rota
 * (`dsl_rota`) differs from iam's `dsl` grants in force, and the Ops alert a repair raises.
 *
 * Purpose: a rota that is always right, whatever happened to an event: anyone holding `dsl` in
 * iam is on it, nobody else is.
 * Boundary: pure (no I/O, no Encore import), so it runs as a plain unit test; ids and counts only,
 * never a name, a case or a child.
 * Runtime: any (imported by dsl-rota-check.ts and wiring.ts).
 * Governing contract: Linear ACA-2929.
 */
import { SAFEGUARDING_LEAD_ROLE } from "@academorix/iam";

import type { AuditInput } from "../../../../../../platform/service-kit/audit";

/** The iam role whose holders make up the rota (the shared lead rule's role, ACA-3088). */
export const DSL_ROLE = SAFEGUARDING_LEAD_ROLE;

/** The check's name: the Ops alert's target id and the cron's name. */
export const DSL_ROTA_CHECK = "safety-dsl-rota-check";

/** The audit action (routed to Ops) a repair records. */
export const DSL_ROTA_REPAIRED = "consistency.dsl_rota_repaired";

/** How the rota differs from iam: who must join it and who must leave it. Sorted, no repeats. */
export interface RotaDrift {
  /** Holding `dsl` in iam, missing from the rota. */
  add: string[];
  /** On the rota, holding no `dsl` grant in iam. */
  remove: string[];
}

/**
 * Compare iam's `dsl` holders with the rota (pure).
 *
 * @param holders - user ids holding a `dsl` grant in force (iam's answer).
 * @param rota - user ids on safety's rota now.
 * @returns who to add and who to remove; both empty when they agree.
 */
export function rotaDrift(holders: readonly string[], rota: readonly string[]): RotaDrift {
  const h = new Set(holders);
  const r = new Set(rota);
  return {
    add: [...h].filter((u) => !r.has(u)).sort(),
    remove: [...r].filter((u) => !h.has(u)).sort(),
  };
}

/** Whether the rota and iam disagree. */
export const hasDrift = (d: RotaDrift): boolean => d.add.length > 0 || d.remove.length > 0;

/**
 * The audit line (routed to Ops, #acx-alerts-prod) for a repair that changed the rota (pure).
 * Counts only: no user id, no name, no case, no child.
 *
 * @param applied - who was really added and removed after the re-check.
 * @returns the system audit input.
 */
export function rotaRepairAudit(applied: RotaDrift): AuditInput {
  return {
    action: DSL_ROTA_REPAIRED,
    scopePath: "",
    target: { type: "consistency_check", id: DSL_ROTA_CHECK, label: null },
    changes: [
      { field: "added", after: applied.add.length, class: "internal" },
      { field: "removed", after: applied.remove.length, class: "internal" },
    ],
    reason: "The safeguarding lead rota was out of step with iam's dsl grants",
  };
}
