import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { assertPureMappers, assertWorkflowMigration } from "@academorix/workflows/testing";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { ScopeRow } from "./entities";
import { getOrm } from "./orm";
import { adoptStuckNodes, engine, provisionScopeNode } from "./workflows";

/*
 * Backlog 14.15 adopter 2: a new scope node's set-up is the durable `provision-scope-node`
 * workflow — announce created → activate → announce activated, both through the outbox; a node
 * left in `provisioning` without a run is adopted; tenant B never sees tenant A's runs.
 */

async function provision(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const guardian = authAs({ tenantID: t.tenantId, grants: [grant("guardian", t.rootPath)] });
  return { ...t, owner, guardian };
}

describe("provision-scope-node", () => {
  let A: Awaited<ReturnType<typeof provision>>;
  let B: Awaited<ReturnType<typeof provision>>;
  let nodeId: string;

  beforeAll(async () => {
    A = await provision("wfa");
    B = await provision("wfb");
    nodeId = (
      await tenancy.saveScopeNode(
        { idempotencyKey: idem(), type: "branch", parentId: A.rootScopeId, name: "East Campus" },
        { authData: A.owner },
      )
    ).id;
  });

  it("a created node is active and its set-up run finished, every step once", async () => {
    const r = await tenancy.resolveScope({ scopeId: nodeId }, { authData: A.owner });
    expect(r.status).toBe("active");
    const page = await tenancy.workflowRuns(
      { workflow: "provision-scope-node" },
      { authData: A.owner },
    );
    const run = page.items.find((x) => x.key === `provision:${nodeId}`);
    expect(run).toMatchObject({ state: "done", service: "tenancy", title: "Scope node set-up" });
    const detail = await tenancy.workflowRun({ id: run!.id }, { authData: A.owner });
    expect(detail.steps.map((s) => [s.name, s.state, s.attempts])).toEqual([
      ["announce-created", "done", 1],
      ["activate", "done", 1],
    ]);
    expect(detail.facts).toEqual([{ key: "scope", value: nodeId }]);
    expect(detail.canRetry).toBe(false);
    expect(detail.canCancel).toBe(false);
  });

  it("a node stuck in provisioning without a run is adopted and activated", async () => {
    const orm = await getOrm();
    const id = newPublicId("scope");
    await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.execute(
        `INSERT INTO scopes (id, tenant_id, type, name, path, parent_id, status, created_at, updated_at)
         VALUES (?::uuid, ?::uuid, 'branch', 'Stuck', ?::ltree, ?::uuid, 'provisioning',
                 now() - interval '10 minutes', now() - interval '10 minutes')`,
        [
          fromPublicId("scope", id),
          fromPublicId("tenant", A.tenantId),
          `${A.rootPath}.stuck_${Math.random().toString(36).slice(2, 8)}`,
          fromPublicId("scope", A.rootScopeId),
        ],
      ),
    );
    expect(await adoptStuckNodes()).toBeGreaterThanOrEqual(1);
    const n = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.findOne(ScopeRow, { id: id as never }),
    );
    expect(n?.status).toBe("active");
    // Adopting again changes nothing: the run is keyed by the node.
    const before = (await engine.listRuns(A.tenantId, { workflow: provisionScopeNode.name })).items
      .length;
    await adoptStuckNodes();
    expect(
      (await engine.listRuns(A.tenantId, { workflow: provisionScopeNode.name })).items.length,
    ).toBe(before);
  });

  it("isolation: B can't list, open, retry or cancel A's runs; a guardian can't read them", async () => {
    const runA = (await engine.listRuns(A.tenantId, {})).items[0]!;
    const listB = await tenancy.workflowRuns({}, { authData: B.owner });
    expect(listB.items.map((r) => r.id)).not.toContain(runA.id);
    await expect(tenancy.workflowRun({ id: runA.id }, { authData: B.owner })).rejects.toMatchObject(
      {
        code: "not_found",
      },
    );
    await expect(
      tenancy.retryWorkflow({ id: runA.id, idempotencyKey: idem() }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      tenancy.cancelWorkflow({ id: runA.id, idempotencyKey: idem() }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(tenancy.workflowRuns({}, { authData: A.guardian })).rejects.toMatchObject({
      code: "permission_denied",
    });
    // A finished run can't be cancelled, even by its owner.
    await expect(
      tenancy.cancelWorkflow({ id: runA.id, idempotencyKey: idem() }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("RLS fail-closed: workflow tables answer zero rows outside withTenant", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    for (const t of ["workflow_runs", "workflow_steps", "workflow_outbox"])
      expect((await conn.execute(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n, t).toBe(0);
  });

  it("the migration is the generator's output; mappers are pure", () => {
    expect(() =>
      assertWorkflowMigration(
        readFileSync(join(import.meta.dirname, "migrations/18_workflows.up.sql"), "utf8"),
      ),
    ).not.toThrow();
    expect(() =>
      assertPureMappers(provisionScopeNode as never, {
        input: { scopeId: "scp_x" },
        "announce-created": { scopeId: "scp_x" },
      }),
    ).not.toThrow();
  });
});
