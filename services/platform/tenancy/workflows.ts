import { withGlobal, withTenant } from "@academorix/db";
import {
  createStep,
  createWorkflowEngine,
  defineWorkflow,
  StepResponse,
  type Json,
  type WorkflowActor,
} from "@academorix/workflows";
import type { EntityManager } from "@mikro-orm/postgresql";

import type { AuthData } from "../../lib/auth-data";
import { workflowLogging } from "../../lib/workflows";
import { ScopeRow, TenantRow } from "./entities";
import type { ScopeChangedV1 } from "./events";
import { getOrm } from "./orm";
import { activateNode, publishScopeMessage, scopeMessage } from "./tree";

/*
 * tenancy's durable workflows (@academorix/workflows, backlog 14.15 adopter 2).
 *
 *   provision-scope-node   A new scope node is created `provisioning` (saveNode). In the SAME
 *                          transaction the run starts; then: announce `scope-changed created`
 *                          → activate → announce `activated`. Both events go through the
 *                          workflow outbox, so they are published only after their step commits
 *                          and never lost (the old "publish after commit, sweeper reconciles"
 *                          gap). If activation keeps failing, the compensation withdraws the node
 *                          (archived + `scope-changed archived`), and the run shows in Settings →
 *                          Background processes.
 *
 * `adoptStuckNodes` replaces the old `tenancy-reconcile-provisioning` sweeper: a node left in
 * `provisioning` with no run (created before runs existed) gets one, keyed by its id.
 */

export interface ProvisionInput {
  scopeId: string;
}

const announce = (m: ScopeChangedV1) => m as unknown as Json;

const announceCreated = createStep(
  "announce-created",
  async (i: ProvisionInput, ctx) => {
    const n = await ctx.tx.findOne(ScopeRow, { id: i.scopeId as never });
    if (!n) return StepResponse.permanentFailure("the scope node no longer exists");
    // Archived before it was ever announced: nothing to tell anyone, nothing to activate.
    if (n.status === "archived") return StepResponse.skip<{ scopeId: string }>();
    await ctx.emit(
      "scope-changed",
      announce(scopeMessage(ctx.run.tenantId, n, "created", null, ctx.now)),
    );
    return { scopeId: n.id as string };
  },
  // Withdraw a node that never became active: archived, and everyone who heard "created" hears it.
  async ({ scopeId }, ctx) => {
    const n = await ctx.tx.findOne(ScopeRow, { id: scopeId as never });
    if (!n || n.status !== "provisioning") return;
    await ctx.tx.nativeUpdate(
      ScopeRow,
      { id: scopeId as never, status: "provisioning" },
      { status: "archived", updatedAt: ctx.now },
    );
    await ctx.emit(
      "scope-changed",
      announce(scopeMessage(ctx.run.tenantId, n, "archived", null, ctx.now)),
    );
  },
  { maxRetries: 5, retryInterval: "10s" },
);

const activate = createStep(
  "activate",
  async (i: ProvisionInput, ctx) => {
    // Idempotent: a node the caller already activated in its own transaction stays active.
    const n = await activateNode(ctx.tx, i.scopeId);
    if (!n) return StepResponse.permanentFailure("the scope node no longer exists");
    if (n.status !== "active")
      return StepResponse.permanentFailure(`the scope node is ${n.status}`);
    await ctx.emit(
      "scope-changed",
      announce(scopeMessage(ctx.run.tenantId, n, "activated", null, ctx.now)),
    );
    return { scopeId: n.id as string, path: n.path };
  },
  null,
  { maxRetries: 5, retryInterval: "10s" },
);

export const provisionScopeNode = defineWorkflow<ProvisionInput>("provision-scope-node", {
  title: "Scope node set-up",
  facts: (i) => ({ scope: i.scopeId }),
})
  .step(announceCreated, ({ input }) => input)
  .when(
    (acc) => acc["announce-created"] !== undefined && acc["announce-created"] !== null,
    (b) => b.step(activate, ({ input }) => input),
  )
  .build();

export const engine = createWorkflowEngine({
  service: "tenancy",
  orm: getOrm,
  workflows: [provisionScopeNode],
  publish: async (topic, payload) => {
    if (topic === "scope-changed") await publishScopeMessage(payload as unknown as ScopeChangedV1);
    else throw new Error(`tenancy has no outbox topic "${topic}"`);
  },
  ...workflowLogging("tenancy"),
});

export const actorOf = (a: Pick<AuthData, "userID" | "displayName">): WorkflowActor => ({
  userId: a.userID ?? null,
  name: a.displayName || "Academy",
});

/**
 * Start a node's set-up inside the transaction that created it (after `saveNode` returned
 * `created`). Call `engine.kick(tenantId, [runId])` once that transaction has committed.
 */
export async function startProvisioning(
  em: EntityManager,
  tenantId: string,
  scopeId: string,
  actor: WorkflowActor,
): Promise<string> {
  return (
    await engine.start(provisionScopeNode, {
      tenantId,
      actor,
      input: { scopeId },
      key: `provision:${scopeId}`,
      em,
    })
  ).runId;
}

/** Nodes stuck in `provisioning` longer than this with no run get one. */
const STUCK_MS = 2 * 60 * 1000;

/** Give every node left in `provisioning` (no run yet) a set-up run; returns how many. */
export async function adoptStuckNodes(now = new Date()): Promise<number> {
  const orm = await getOrm();
  const tenantIds = await withGlobal(orm, async (em) =>
    (await em.find(TenantRow, {}, { fields: ["id"] })).map((t) => t.id as string),
  );
  let adopted = 0;
  for (const tenantId of tenantIds) {
    const runs = await withTenant(orm, { tenantID: tenantId }, async (em) => {
      const stuck = await em.find(ScopeRow, {
        status: "provisioning",
        createdAt: { $lt: new Date(now.getTime() - STUCK_MS) },
      });
      const out: string[] = [];
      for (const n of stuck)
        out.push(
          await startProvisioning(em, tenantId, n.id as string, { userId: null, name: "Tenancy" }),
        );
      return out;
    });
    if (runs.length) {
      await engine.kick(tenantId, runs);
      adopted += runs.length;
    }
  }
  return adopted;
}
