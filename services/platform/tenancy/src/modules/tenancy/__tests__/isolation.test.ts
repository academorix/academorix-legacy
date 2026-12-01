import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { postgresStore } from "@academorix/workflows";
import { describe, expect, it, beforeAll } from "vitest";
import { files, iam, identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import { FileRow } from "../../../../../files/src/database/entities/entities";
import { getOrm as filesOrm } from "../../../../../files/src/database/orm";
import { AcademyRollupRow, AccountMemberRow, ScopeRow } from "../../../database/entities/entities";
import { markRollupDirty, recordConcern } from "../actions/rollups.action";
import { getOrm } from "../../../database/orm";
import { tenantById } from "../services/tree.service";
import { provisionRunId } from "../services/workflows.service";

/*
 * Tenant isolation, both layers: tenant B gets zero rows / not_found for tenant A's data on
 * list / get / update, and a query outside withTenant sees nothing (RLS fail-closed) or is
 * refused by the ORM tenant filter.
 */

async function provision(label: string) {
  const slug = testSlug(label);
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug,
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  return { ...t, owner };
}

describe("tenancy isolation", () => {
  let A: Awaited<ReturnType<typeof provision>>;
  let B: Awaited<ReturnType<typeof provision>>;
  let branchA: { id: string; path: string };

  beforeAll(async () => {
    A = await provision("a");
    B = await provision("b");
    const n = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "branch", parentId: A.rootScopeId, name: "North Campus" },
      { authData: A.owner },
    );
    branchA = { id: n.id, path: n.path };
  });

  it("creates a node provisioning → active under the parent path", async () => {
    expect(branchA.path).toBe(`${A.rootPath}.north_campus`);
    const r = await tenancy.resolveScope({ scopeId: branchA.id }, { authData: A.owner });
    expect(r.status).toBe("active");
  });

  it("list: B's snapshot holds none of A's nodes", async () => {
    const orm = await getOrm();
    const bNodes = await withTenant(orm, { tenantID: B.tenantId }, (em) => em.find(ScopeRow, {}));
    expect(bNodes.map((n) => n.id)).not.toContain(branchA.id);
    expect(bNodes.every((n) => n.tenantId === B.tenantId)).toBe(true);
  });

  it("get: B resolving A's node is not_found", async () => {
    await expect(
      tenancy.resolveScope({ scopeId: branchA.id }, { authData: B.owner }),
    ).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("update: B renaming A's node is not_found", async () => {
    await expect(
      tenancy.saveScopeNode(
        {
          idempotencyKey: idem(),
          id: branchA.id,
          type: "branch",
          parentId: A.rootScopeId,
          name: "Hijacked",
        },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("move / archive: B cannot re-parent A's node under its own root", async () => {
    await expect(
      tenancy.saveScopeNode(
        {
          idempotencyKey: idem(),
          id: branchA.id,
          type: "branch",
          parentId: B.rootScopeId,
          name: "North Campus",
        },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute("SELECT count(*)::int AS n FROM scopes");
    expect(rows[0]?.n).toBe(0);
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(ScopeRow, {})).rejects.toThrow(/filter 'tenant'/);
  });

  it("authorisation: a coach cannot change the structure", async () => {
    const coach = authAs({ tenantID: A.tenantId, grants: [grant("coach", branchA.path)] });
    await expect(
      tenancy.saveScopeNode(
        { idempotencyKey: idem(), type: "team", parentId: branchA.id, name: "U10" },
        { authData: coach },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("level migration preview runs as a dry run", async () => {
    const r = await tenancy.setScopeLevels(
      { idempotencyKey: idem(), config: { enabled: ["academy", "team"] }, dryRun: true },
      { authData: A.owner },
    );
    expect(r.applied).toBe(false);
    expect(r.preview.removed.map((x) => x.node.id)).toContain(branchA.id);
  });
});

/*
 * Organization roll-up read model (BL 2.12): `academy_rollups` and `rollup_concerns` are
 * tenant-owned. Tenant B can't list, read, update or delete A's rows; an unwrapped query sees
 * nothing (RLS fail-closed); a tenant id in a payload never widens what a context sees.
 */
describe("tenancy isolation — organization roll-ups", () => {
  let A: Awaited<ReturnType<typeof provision>>;
  let B: Awaited<ReturnType<typeof provision>>;

  beforeAll(async () => {
    A = await provision("ra");
    B = await provision("rb");
    await markRollupDirty(A.tenantId);
    await recordConcern({
      version: 1,
      dedupeKey: `iso:${testSlug("k")}`,
      tenantId: A.tenantId,
      kind: "concern_raised",
      refId: "ref",
      athleteId: null,
      eventId: null,
      staffId: null,
      severity: "low",
      recipientUserIds: [],
      occurredAt: new Date().toISOString(),
    });
  });

  it("list / read: B's context sees none of A's roll-up or concerns", async () => {
    const orm = await getOrm();
    const rows = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.find(AcademyRollupRow, {}),
    );
    expect(rows.map((r) => r.tenantId)).not.toContain(A.tenantId);
    const one = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.findOne(AcademyRollupRow, { tenantId: A.tenantId as never }, { filters: false }),
    );
    expect(one).toBeNull();
    const concerns = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.execute<{ n: number }[]>("SELECT count(*)::int AS n FROM rollup_concerns"),
    );
    expect(concerns[0]?.n).toBe(0);
  });

  it("update / delete: B's context changes none of A's rows", async () => {
    const orm = await getOrm();
    const updated = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.execute<{ tenant_id: string }[]>(
        "UPDATE academy_rollups SET active_athletes = 999 RETURNING tenant_id",
      ),
    );
    expect(updated).toEqual([]);
    const deleted = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.execute<{ tenant_id: string }[]>("DELETE FROM rollup_concerns RETURNING tenant_id"),
    );
    expect(deleted).toEqual([]);
    const mine = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.findOneOrFail(AcademyRollupRow, { tenantId: A.tenantId as never }),
    );
    expect(mine.activeAthletes).not.toBe(999);
  });

  it("a payload naming another tenant only reaches that tenant's own context", async () => {
    // markRollupDirty binds the RLS context to the id it is given (an event's own tenant): the
    // row it writes is that tenant's, never the caller's or anyone else's.
    await markRollupDirty(B.tenantId);
    const orm = await getOrm();
    const inA = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.find(AcademyRollupRow, {}),
    );
    expect(inA.map((r) => r.tenantId)).toEqual([A.tenantId]);
  });

  it("RLS fail-closed: unwrapped queries see zero rows", async () => {
    const orm = await getOrm();
    const conn = orm.em.fork().getConnection();
    expect((await conn.execute("SELECT count(*)::int AS n FROM academy_rollups"))[0]?.n).toBe(0);
    expect((await conn.execute("SELECT count(*)::int AS n FROM rollup_concerns"))[0]?.n).toBe(0);
  });
});

/*
 * Workflow runs (BL 14.15, migration 31): `workflow_runs`, `workflow_steps` and
 * `workflow_outbox` are tenant-owned with system rows (`tenant_id NULL`) behind their own
 * policy. Tenant B can't list, read, cancel, update or delete A's run through the runs view or
 * its own database context; a `system` flag from a member is refused as not_found; an unwrapped
 * query sees nothing, system rows included. `workflow_queue` is global by design (ids and times).
 */
describe("tenancy isolation — workflow runs", () => {
  let A: Awaited<ReturnType<typeof provision>>;
  let B: Awaited<ReturnType<typeof provision>>;
  let runId: string;
  let systemRunId: string;
  const operator = { ...authAs({ tenantID: null, operator: true }), secondFactor: "totp" as const };

  beforeAll(async () => {
    A = await provision("wa");
    B = await provision("wb");
    const n = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "branch", parentId: A.rootScopeId, name: "West Campus" },
      { authData: A.owner },
    );
    runId = provisionRunId(n.id);
    systemRunId = `iso-system:${testSlug("s")}`;
    const at = new Date();
    await postgresStore(await getOrm()).inTenant(null, (tx) =>
      tx.insertRun({
        id: systemRunId,
        workflow: "provision-scope-node",
        tenantId: null,
        parentRunId: null,
        actor: "system",
        state: "done",
        input: {},
        result: null,
        error: null,
        createdAt: at,
        updatedAt: at,
      }),
    );
  });

  it("A's owner reads its own run and step timeline", async () => {
    const d = await tenancy.workflowRun({ id: runId }, { authData: A.owner });
    expect(d.run).toMatchObject({ id: runId, service: "tenancy", state: "done", system: false });
    expect(d.steps.map((s) => [s.step, s.state])).toEqual([
      ["announce-created", "done"],
      ["activate", "done"],
    ]);
    const mine = await tenancy.workflowRuns({ view: "recent" }, { authData: A.owner });
    expect(mine.items.map((r) => r.id)).toContain(runId);
    expect(mine.items.every((r) => !r.system)).toBe(true);
  });

  it("list: B's runs view holds none of A's runs", async () => {
    for (const view of ["recent", "stuck"] as const) {
      const r = await tenancy.workflowRuns({ view }, { authData: B.owner });
      expect(r.items.map((x) => x.id)).not.toContain(runId);
      expect(r.items.map((x) => x.id)).not.toContain(systemRunId);
    }
  });

  it("get: B reading A's run is not_found", async () => {
    await expect(tenancy.workflowRun({ id: runId }, { authData: B.owner })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("cancel: B cancelling A's run is not_found and A's run is untouched", async () => {
    await expect(
      tenancy.cancelWorkflowRun({ idempotencyKey: idem(), id: runId }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    const d = await tenancy.workflowRun({ id: runId }, { authData: A.owner });
    expect(d.run.state).toBe("done");
  });

  it("update / delete: B's database context changes none of A's run, steps or events", async () => {
    const orm = await getOrm();
    const touched = await withTenant(orm, { tenantID: B.tenantId }, async (em) => [
      ...(await em.execute<{ id: string }[]>(
        "UPDATE workflow_runs SET state = 'cancelled' WHERE id = ? RETURNING id",
        [runId],
      )),
      ...(await em.execute<{ id: string }[]>(
        "DELETE FROM workflow_steps WHERE run_id = ? RETURNING run_id AS id",
        [runId],
      )),
      ...(await em.execute<{ id: string }[]>(
        "DELETE FROM workflow_outbox WHERE run_id = ? RETURNING id",
        [runId],
      )),
    ]);
    expect(touched).toEqual([]);
    const counts = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.execute<{ runs: number; steps: number; events: number }[]>(
        `SELECT (SELECT count(*)::int FROM workflow_runs WHERE id = ? AND state = 'done') AS runs,
                (SELECT count(*)::int FROM workflow_steps WHERE run_id = ?) AS steps,
                (SELECT count(*)::int FROM workflow_outbox WHERE run_id = ?) AS events`,
        [runId, runId, runId],
      ),
    );
    expect(counts[0]).toEqual({ runs: 1, steps: 2, events: 4 });
  });

  it("a row naming another tenant can't be written from B's context", async () => {
    const orm = await getOrm();
    await expect(
      withTenant(orm, { tenantID: B.tenantId }, (em) =>
        em.execute(
          `INSERT INTO workflow_runs (id, workflow, tenant_id, actor, state, input, created_at, updated_at)
           VALUES (?, 'provision-scope-node', ?::uuid, 'system', 'running', '{}'::jsonb, now(), now())`,
          [`iso-forged:${testSlug("f")}`, fromPublicId("tenant", A.tenantId)],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("system runs: invisible to an academy, a member's system flag is not_found, operators only", async () => {
    const orm = await getOrm();
    const seen = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.execute<{ n: number }[]>("SELECT count(*)::int AS n FROM workflow_runs WHERE id = ?", [
        systemRunId,
      ]),
    );
    expect(seen[0]?.n).toBe(0);
    await expect(
      tenancy.workflowRun({ id: systemRunId }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      tenancy.workflowRuns({ view: "recent", system: true }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    const noFactor = authAs({ tenantID: null, operator: true });
    await expect(
      tenancy.workflowRun({ id: systemRunId, system: true }, { authData: noFactor }),
    ).rejects.toMatchObject({ code: "not_found" });
    const d = await tenancy.workflowRun({ id: systemRunId, system: true }, { authData: operator });
    expect(d.run).toMatchObject({ id: systemRunId, system: true, actor: "system" });
    // System scope is not a tenant bypass: the operator's system view holds no academy run.
    const sys = await tenancy.workflowRuns(
      { view: "recent", system: true },
      { authData: operator },
    );
    expect(sys.items.map((r) => r.id)).not.toContain(runId);
    await expect(
      tenancy.workflowRun({ id: runId, system: true }, { authData: operator }),
    ).rejects.toMatchObject({ code: "not_found" });
    // The operator-system tag opens the system view only: an operator who is also A's owner
    // still gets not_found for A's runs outside an impersonation session (spec 046, 3.5).
    const operatorInA = { ...A.owner, operator: true, secondFactor: "totp" as const };
    await expect(
      tenancy.workflowRun({ id: runId }, { authData: operatorInA }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(tenancy.workflowRuns({}, { authData: operatorInA })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("authorisation: a coach can't see or cancel the academy's runs", async () => {
    const coach = authAs({ tenantID: A.tenantId, grants: [grant("coach", A.rootPath)] });
    await expect(tenancy.workflowRuns({}, { authData: coach })).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(
      tenancy.cancelWorkflowRun({ idempotencyKey: idem(), id: runId }, { authData: coach }),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("RLS fail-closed: unwrapped queries see zero runs, steps and events", async () => {
    const orm = await getOrm();
    const conn = orm.em.fork().getConnection();
    for (const table of ["workflow_runs", "workflow_steps", "workflow_outbox"])
      expect((await conn.execute(`SELECT count(*)::int AS n FROM ${table}`))[0]?.n).toBe(0);
  });
});

/*
 * Staff official photos (2026-11-14, migration 44): `staff_official_photos` is tenant-owned (RLS
 * ENABLE + FORCE). Academy B's reviewer lists none of A's photos, can't review or remove A's staff
 * member's photo (not_found), gets no links for A's staff, and a B staff member can't submit a
 * file uploaded in A; B's own database context changes none of A's rows; an unwrapped query sees
 * nothing. `staff_photo_purge_schedule` is global by design (tenant ids + due dates), as is
 * `staff_photo_erased_users` (erased accounts' user ids only).
 */
describe("tenancy isolation — staff official photos", () => {
  let A: Awaited<ReturnType<typeof provision>>;
  let B: Awaited<ReturnType<typeof provision>>;
  let deskA: ReturnType<typeof authAs>;
  let staffA: string;
  let fileA: string;

  async function cleanPhoto(who: ReturnType<typeof authAs>) {
    const r = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "staff_official_photo",
        name: "me.png",
        mime: "image/png",
        sizeBytes: 4,
      },
      { authData: who },
    );
    await withTenant(await filesOrm(), who, async (em) => {
      const row = await em.findOneOrFail(FileRow, { id: r.file.id as never });
      row.status = "clean";
      row.variants = ["256", "1024"];
    });
    return r.file.id;
  }

  /** A real front-desk grant in `t` (iam decides who is staff), and the AuthData to match. */
  async function deskIn(t: Awaited<ReturnType<typeof provision>>, userID?: string) {
    const who = authAs({ tenantID: t.tenantId, userID, grants: [grant("front_desk", t.rootPath)] });
    await identity.addMembership({
      userId: who.userID,
      tenantId: t.tenantId,
      personas: [],
      requireVerified: false,
    });
    await iam.createGrant(
      {
        idempotencyKey: idem(),
        subjectUserId: who.userID,
        role: "front_desk",
        scopeId: t.rootScopeId,
      },
      { authData: t.owner },
    );
    return who;
  }

  beforeAll(async () => {
    A = await provision("spia");
    B = await provision("spib");
    deskA = await deskIn(A);
    fileA = await cleanPhoto(deskA);
    staffA = (
      await tenancy.submitMyStaffPhoto(
        { idempotencyKey: idem(), fileId: fileA },
        { authData: deskA },
      )
    ).staffId!;
    await tenancy.reviewStaffPhoto(
      { idempotencyKey: idem(), staffId: staffA, pendingFileId: fileA, decision: "approve" },
      { authData: A.owner },
    );
  });

  it("A's own reviewer sees A's photo (the control)", async () => {
    const q = await tenancy.staffPhotoQueue({ status: "all" }, { authData: A.owner });
    expect(q.rows.map((r) => r.staffId)).toContain(staffA);
    const l = await tenancy.staffPhotoLinks({ userIds: [deskA.userID] }, { authData: A.owner });
    expect(l.links).toHaveLength(1);
  });

  it("list: B's queue holds none of A's photos", async () => {
    const q = await tenancy.staffPhotoQueue({ status: "all" }, { authData: B.owner });
    expect(q.counts.staff).toBe(0);
    expect(q.rows).toEqual([]);
  });

  it("read: B gets no links for A's staff", async () => {
    const l = await tenancy.staffPhotoLinks({ userIds: [deskA.userID] }, { authData: B.owner });
    expect(l.links).toEqual([]);
  });

  it("update / delete: B reviewing or removing A's staff member's photo is not_found", async () => {
    await expect(
      tenancy.reviewStaffPhoto(
        {
          idempotencyKey: idem(),
          staffId: staffA,
          pendingFileId: fileA,
          decision: "reject",
          reason: "Nope nope",
        },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      tenancy.setStaffPhoto(
        { idempotencyKey: idem(), staffId: staffA, fileId: null },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    // Adding a photo on A's staff member's behalf from B: not_found too.
    const fromB = await cleanPhoto(B.owner);
    await expect(
      tenancy.setStaffPhoto(
        { idempotencyKey: idem(), staffId: staffA, fileId: fromB },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    const still = await tenancy.staffPhotoLinks({ userIds: [deskA.userID] }, { authData: A.owner });
    expect(still.links).toHaveLength(1);
  });

  it("a B staff member can't submit a file uploaded in A", async () => {
    const deskB = await deskIn(B, deskA.userID);
    const another = await cleanPhoto(deskA);
    await expect(
      tenancy.submitMyStaffPhoto({ idempotencyKey: idem(), fileId: another }, { authData: deskB }),
    ).rejects.toMatchObject({ code: "not_found" });
    expect((await tenancy.myStaffPhoto({ authData: deskB })).status).toBe("missing");
  });

  it("B's database context updates and deletes none of A's rows", async () => {
    const orm = await getOrm();
    const touched = await withTenant(orm, { tenantID: B.tenantId }, async (em) => {
      const u = await em.execute<{ staff_id: string }[]>(
        `UPDATE staff_official_photos SET left_at = now() RETURNING staff_id::text`,
      );
      const d = await em.execute<{ staff_id: string }[]>(
        `DELETE FROM staff_official_photos RETURNING staff_id::text`,
      );
      return u.length + d.length;
    });
    expect(touched).toBe(0);
    await expect(
      withTenant(orm, { tenantID: B.tenantId }, (em) =>
        em.execute(
          `INSERT INTO staff_official_photos (tenant_id, staff_id, user_id) VALUES (?::uuid, ?::uuid, ?::uuid)`,
          [
            fromPublicId("tenant", A.tenantId),
            fromPublicId("staff", staffA),
            fromPublicId("user", deskA.userID),
          ],
        ),
      ),
    ).rejects.toThrow();
  });

  it("RLS fail-closed: an unwrapped query sees zero rows", async () => {
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute("SELECT count(*)::int AS n FROM staff_official_photos");
    expect(rows[0]?.n).toBe(0);
  });
});

describe("tenancy isolation — add-ons", () => {
  let A: Awaited<ReturnType<typeof provision>>;
  let B: Awaited<ReturnType<typeof provision>>;

  beforeAll(async () => {
    A = await provision("aa");
    B = await provision("ab");
    await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "own_domain", source: "purchase" });
  });

  it("add-ons: B's own list never shows A's add-on, and B can't read, end or write one for A", async () => {
    const mine = (w: typeof A) => tenancy.academyAddOns({ authData: w.owner });
    expect((await mine(A)).addOns.find((x) => x.id === "own_domain")?.active).toBe(true);
    expect((await mine(B)).addOns.find((x) => x.id === "own_domain")?.active).toBe(false);
    const orm = await getOrm();
    const count = (tenant: string) =>
      withTenant(orm, { tenantID: tenant }, async (em) => {
        const [c] = await em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM tenant_add_ons WHERE add_on = 'own_domain'`,
        );
        return c!.n;
      });
    expect(await count(A.tenantId)).toBe(1);
    expect(await count(B.tenantId)).toBe(0);
    // B's transaction changes none of A's rows (counted from RETURNING: a count that is never read
    // cannot hide a leak) ...
    const touched = await withTenant(orm, { tenantID: B.tenantId }, async (em) => {
      const u = await em.execute<unknown[]>(
        `UPDATE tenant_add_ons SET source = 'operator' RETURNING 1 AS x`,
      );
      const d = await em.execute<unknown[]>(`DELETE FROM tenant_add_ons RETURNING 1 AS x`);
      return u.length + d.length;
    });
    expect(touched).toBe(0);
    // Control: A's own UPDATE does touch its row (the statement is not vacuous).
    const own = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.execute<unknown[]>(`UPDATE tenant_add_ons SET source = 'purchase' RETURNING 1 AS x`),
    );
    expect(own.length).toBe(1);
    // ... and can't write a row naming A (the policy's WITH CHECK).
    await expect(
      withTenant(orm, { tenantID: B.tenantId }, (em) =>
        em.execute(
          `INSERT INTO tenant_add_ons (tenant_id, add_on, source, active_since) VALUES (?::uuid, 'white_label', 'purchase', now())`,
          [fromPublicId("tenant", A.tenantId)],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
    expect(await count(A.tenantId)).toBe(1);
  });
});

describe("tenancy isolation — Ops stacking exceptions (ACA-2492)", () => {
  let A: Awaited<ReturnType<typeof provision>>;
  let B: Awaited<ReturnType<typeof provision>>;

  beforeAll(async () => {
    A = await provision("sa");
    B = await provision("sb");
    await tenancy.opsSetStackingException({
      tenantId: A.tenantId,
      days: 30,
      reason: "Isolation check: only academy A",
      operatorId: "usr_ops_isolation",
    });
  });

  it("B sees, changes and writes none of A's exception (RLS, both ways)", async () => {
    const orm = await getOrm();
    const count = (tenant: string) =>
      withTenant(orm, { tenantID: tenant }, async (em) => {
        const rows = await em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM add_on_stacking_exceptions`,
        );
        return rows[0]?.n ?? -1;
      });
    expect(await count(A.tenantId)).toBe(1);
    expect(await count(B.tenantId)).toBe(0);
    const touched = await withTenant(orm, { tenantID: B.tenantId }, async (em) => {
      const u = await em.execute<unknown[]>(
        `UPDATE add_on_stacking_exceptions SET reason = 'changed by B' RETURNING 1 AS x`,
      );
      const d = await em.execute<unknown[]>(
        `DELETE FROM add_on_stacking_exceptions RETURNING 1 AS x`,
      );
      return u.length + d.length;
    });
    expect(touched).toBe(0);
    // Control: A's own UPDATE does touch its row (the statement is not vacuous).
    const own = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.execute<unknown[]>(
        `UPDATE add_on_stacking_exceptions SET reason = reason RETURNING 1 AS x`,
      ),
    );
    expect(own.length).toBe(1);
    await expect(
      withTenant(orm, { tenantID: B.tenantId }, (em) =>
        em.execute(
          `INSERT INTO add_on_stacking_exceptions (tenant_id, reason, ends_at, set_by)
             VALUES (?::uuid, 'B writes for A', now() + interval '1 day', 'usr_b')`,
          [fromPublicId("tenant", A.tenantId)],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
    // Outside any tenant the table answers nothing (RLS fails closed).
    const outside = await orm.em
      .fork()
      .getConnection()
      .execute("SELECT count(*)::int AS n FROM add_on_stacking_exceptions");
    expect(outside[0]?.n).toBe(0);
    // B's own read never shows A's exception; A's comparison is hidden, B's is not touched.
    expect(
      (await tenancy.academyAddOnStackingInternal({ tenantId: B.tenantId })).exception,
    ).toBeNull();
    expect(
      (await tenancy.academyAddOnStackingInternal({ tenantId: A.tenantId })).exception?.reason,
    ).toBe("Isolation check: only academy A");
  });
});

describe("tenancy isolation — organization map", () => {
  let A: Awaited<ReturnType<typeof provision>>;
  let B: Awaited<ReturnType<typeof provision>>;
  let branchA: { id: string };
  const ownerA = newPublicId("user");
  const ownerB = newPublicId("user");

  /** Organization ownership of the academy's account (account_members, global, code-enforced). */
  const ownOrganization = async (tenantId: string, userId: string) =>
    withGlobal(await getOrm(), async (em) => {
      const t = await tenantById(em, tenantId);
      em.create(AccountMemberRow, {
        accountId: t.accountId,
        userId,
        role: "owner",
        academyIds: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await em.flush();
    });

  beforeAll(async () => {
    A = await provision("ma");
    B = await provision("mb");
    branchA = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "branch", parentId: A.rootScopeId, name: "Pinned Campus" },
      { authData: A.owner },
    );
    await withTenant(await getOrm(), A.owner, (em) =>
      em.execute(
        `INSERT INTO structure_nodes (tenant_id, scope_id, kind, profile, updated_at)
         VALUES (?::uuid, ?::uuid, 'branch', ?::jsonb, now())`,
        [
          fromPublicId("tenant", A.tenantId),
          fromPublicId("scope", branchA.id),
          JSON.stringify({ city: "Dubai", location: { lat: 25.2, lng: 55.27 } }),
        ],
      ),
    );
    await ownOrganization(A.tenantId, ownerA);
    await ownOrganization(B.tenantId, ownerB);
  });

  const as = (w: typeof A, userID: string) =>
    authAs({ tenantID: w.tenantId, userID, grants: [grant("owner", w.rootPath)] });

  it("A's organization owner sees A's branch pin (the control)", async () => {
    const map = await tenancy.organizationMap({ authData: as(A, ownerA) });
    expect(map.academies.flatMap((a) => a.branches.map((b) => b.scopeId))).toContain(branchA.id);
  });

  it("list / read: B's organization map holds none of A's academies, branches or pins", async () => {
    const map = await tenancy.organizationMap({ authData: as(B, ownerB) });
    expect(map.academies.map((a) => a.tenantId)).toEqual([B.tenantId]);
    const text = JSON.stringify(map);
    expect(text).not.toContain(A.tenantId);
    expect(text).not.toContain(branchA.id);
    expect(text).not.toContain("Pinned Campus");
  });

  it("B's owner acting with a session in A (no membership of A's organization) is refused", async () => {
    await expect(tenancy.organizationMap({ authData: as(A, ownerB) })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("RLS fail-closed: B's context reads none of A's branch profiles", async () => {
    const rows = await withTenant(await getOrm(), { tenantID: B.tenantId }, (em) =>
      em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM structure_nodes WHERE scope_id = ?::uuid`,
        [fromPublicId("scope", branchA.id)],
      ),
    );
    expect(rows[0]?.n).toBe(0);
  });
});
