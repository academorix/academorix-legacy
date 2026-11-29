import {
  createEngine,
  createStep,
  createWorkflow,
  postgresStore,
  StepResponse,
  type Engine,
} from "@academorix/workflows";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";

import { announce } from "../../../../../../lib/realtime/changes";
import { recordChanged, type RecordChangedV1 } from "../../../../../live/src/infra/topics";
import { ScopeRow } from "../../../database/entities/entities";
import { scopeChanged, workflowTick, type ScopeChangedV1 } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { activateNode, scopeChangedEvent, scopeRecordChange } from "./tree";

/*
 * Durable workflows in tenancy (BL 14.15 adopter 2): scope-node provisioning.
 *
 * A created node is `provisioning` until its `provision-scope-node` run (id
 * `scope-provision:<scopeId>`) has
 *   1. `announce-created` — emitted `scope-changed` (created) + the live-tables notice;
 *   2. `activate`         — provisioning → active (idempotent), then `activated` + notice.
 * The run is started in the transaction that created the node (`startProvisionIn`), so the node
 * exists iff its run does; events go through the workflow outbox and are published after each
 * step commits (at-least-once; subscribers already dedupe on scope id + kind). The request
 * drives the run inline after its commit (`driveProvision`), so callers still see an active
 * node; a crash in between is finished by the tick — the `tenancy-workflow-tick` subscription
 * and the one-minute `tenancy-workflows` cron in jobs.ts — which replaces the hand-written
 * `reconcile-provisioning` sweeper.
 */

export interface ProvisionInput {
  scopeId: string;
}

interface NodeFacts {
  id: string;
  type: string;
  path: string;
}

const SCOPE_CHANGED = "scope-changed";
const RECORD_CHANGED = "record-changed";

async function liveNode(em: EntityManager, scopeId: string) {
  return em.findOne(ScopeRow, { id: scopeId as never });
}

const announceCreated = createStep<"announce-created", ProvisionInput, NodeFacts>(
  "announce-created",
  async (input, ctx) => {
    const tenantId = ctx.run.tenantID;
    if (!tenantId) return StepResponse.permanentFailure("scope provisioning runs in an academy");
    const node = await liveNode(ctx.tx, input.scopeId);
    // Gone, or archived before it was provisioned: nothing to announce or activate.
    if (!node || node.status === "archived") return StepResponse.permanentFailure("node is gone");
    await ctx.emit(SCOPE_CHANGED, scopeChangedEvent(tenantId, node, "created"));
    await ctx.emit(RECORD_CHANGED, scopeRecordChange(tenantId, node, "created"));
    return new StepResponse({ id: node.id, type: node.type, path: node.path });
  },
);

const activate = createStep<"activate", ProvisionInput, NodeFacts & { status: string }>(
  "activate",
  async (input, ctx) => {
    const tenantId = ctx.run.tenantID;
    if (!tenantId) return StepResponse.permanentFailure("scope provisioning runs in an academy");
    const node = await activateNode(ctx.tx, input.scopeId);
    if (!node || node.status === "archived") return StepResponse.permanentFailure("node is gone");
    // The path as it is now: a move between the two steps announces the new one.
    await ctx.emit(SCOPE_CHANGED, scopeChangedEvent(tenantId, node, "activated"));
    await ctx.emit(RECORD_CHANGED, scopeRecordChange(tenantId, node, "activated"));
    return new StepResponse({ id: node.id, type: node.type, path: node.path, status: node.status });
  },
);

export const provisionScopeNode = createWorkflow<ProvisionInput>("provision-scope-node")
  .step(announceCreated, ({ input }) => input)
  .step(activate, ({ input }) => input)
  .returns(({ activate: done }) => ({ scopeId: done?.id ?? null, status: done?.status ?? null }));

let engineP: Promise<Engine> | null = null;

/** This service's engine over its own database. Outbox topics map to the literal Topics here. */
export function workflows(): Promise<Engine> {
  engineP ??= getOrm().then((orm) =>
    createEngine({
      store: postgresStore(orm),
      workflows: [provisionScopeNode],
      publish: async (topic, payload) => {
        if (topic === SCOPE_CHANGED) await scopeChanged.publish(payload as ScopeChangedV1);
        else if (topic === RECORD_CHANGED)
          await announce(recordChanged.publish(payload as RecordChangedV1));
        else throw new Error(`tenancy workflows publish no topic "${topic}"`);
      },
      poke: async () => {
        await workflowTick.publish({ version: 1, at: new Date().toISOString() });
      },
    }),
  );
  return engineP;
}

export const provisionRunId = (scopeId: string) => `scope-provision:${scopeId}`;

/**
 * Inside the transaction that created `scopeId` (withTenant for `tenantId`): start its
 * provisioning run. Idempotent per node. Call `driveProvision` after the commit.
 */
export async function startProvisionIn(
  em: EntityManager,
  tenantId: string,
  actor: string,
  scopeId: string,
): Promise<void> {
  const engine = await workflows();
  await engine.startIn(
    em,
    provisionScopeNode,
    { scopeId },
    { tenantID: tenantId, actor, runId: provisionRunId(scopeId) },
  );
}

/**
 * After the commit: run the node's provisioning now, in this request, so the caller answers
 * with an active node. A failure leaves it to the tick (poke + cron). Never throws.
 */
export async function driveProvision(scopeId: string): Promise<void> {
  try {
    await (await workflows()).drive(provisionRunId(scopeId));
  } catch (e) {
    warn("scope provisioning left to the workflow tick", {
      error: e instanceof Error ? e.message.slice(0, 120) : "error",
    });
    await (await workflows()).poke();
  }
}
