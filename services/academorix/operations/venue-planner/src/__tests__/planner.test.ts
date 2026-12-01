import { CONCEPT_LINE } from "@academorix/venue-geometry";
import { newPublicId, withTenant } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { venue_planner as planner } from "~encore/clients";

import { idem } from "#lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../scheduling/src/__tests__/test-world";
import { PlanOptionRow, PlanRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { plannerWorld, SAMPLE, type PlannerWorld } from "./test-world";

/*
 * Planner rows P3 (a plan for a new venue or a change, as a draft: plot, options A / B / C) and P13 (`canPlan`): the
 * endpoints end to end, as the real caller sees them. The checks of what a plan may hold are in plan-input.test.ts,
 * who may plan in access.test.ts, tenant isolation in isolation.test.ts.
 */

/** `[status code, stable code]` of the error a call throws, or ["ok", ""]. */
const outcome = async (p: Promise<unknown>): Promise<[string, string]> => {
  try {
    await p;
    return ["ok", ""];
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return [err.code ?? String(e), errorCodeOf(err.details) ?? ""];
  }
};

const create = (w: PlannerWorld, over: Record<string, unknown> = {}) =>
  planner.createPlan(
    {
      idempotencyKey: idem(),
      name: SAMPLE.name,
      plot: SAMPLE.plot,
      assumptions: SAMPLE.assumptions,
      evidence: SAMPLE.evidence,
      options: SAMPLE.options,
      ...over,
    },
    { authData: w.owner },
  );

let w: PlannerWorld;
beforeAll(() => {
  w = plannerWorld("plw");
});

describe("can-plan (P13)", () => {
  it("answers from the server's own rule for each kind of caller", async () => {
    expect(await planner.canPlanNow({ authData: w.owner })).toEqual({
      canPlan: true,
      canView: true,
    });
    expect(await planner.canPlanNow({ authData: w.admin })).toEqual({
      canPlan: true,
      canView: true,
    });
    expect(await planner.canPlanNow({ authData: w.branchManager })).toEqual({
      canPlan: false,
      canView: true,
    });
    expect(await planner.canPlanNow({ authData: w.coach })).toEqual({
      canPlan: false,
      canView: false,
    });
  });
});

describe("create, read, list (P3)", () => {
  it("makes a draft with the plot, assumptions, evidence and options, and reads it back", async () => {
    const made = await create(w);
    expect(made).toMatchObject({
      name: SAMPLE.name,
      status: "draft",
      venueId: null,
      plot: { w: 100, d: 60, bearingDeg: 90 },
      version: 1,
      canPlan: true,
      conceptLine: CONCEPT_LINE,
    });
    expect(made.options.map((o) => o.key)).toEqual(["A", "B"]);
    expect(made.options[0]!.spaces).toHaveLength(2);
    // The engine's findings travel with each option, and never call a layout approved, certified or safe.
    expect(made.options[0]!.findings.length).toBeGreaterThan(0);
    for (const o of made.options)
      for (const f of o.findings) expect(f.message).not.toMatch(/\b(approved|certified|safe)\b/i);
    expect(made.evidence).toEqual(SAMPLE.evidence);
    expect(made.assumptions).toEqual(SAMPLE.assumptions);

    const got = await planner.plan({ id: made.id }, { authData: w.owner });
    expect(got).toEqual(made);
  });

  it("a plot alone is a plan: no options, no evidence yet", async () => {
    const made = await planner.createPlan(
      { idempotencyKey: idem(), name: "Plot only", plot: { w: 80, d: 50 } },
      { authData: w.admin },
    );
    expect(made.options).toEqual([]);
    expect(made.evidence).toEqual({ waitingList: 0, enquiries: 0, hireRequests: 0 });
    expect(made.assumptions).toEqual({});
  });

  it("the same key twice makes one plan", async () => {
    const key = idem();
    const body = { idempotencyKey: key, name: "Once", plot: SAMPLE.plot };
    const a = await planner.createPlan(body, { authData: w.owner });
    const b = await planner.createPlan(body, { authData: w.owner });
    expect(b.id).toBe(a.id);
    const orm = await getOrm();
    const n = await withTenant(orm, w.owner, (em) => em.count(PlanRow, { name: "Once" }));
    expect(n).toBe(1);
  });

  it("lists plans newest first, hides archived ones unless asked, and a branch manager can read", async () => {
    const one = await create(w, { name: "To archive" });
    await planner.archivePlan(
      { idempotencyKey: idem(), id: one.id, version: one.version },
      { authData: w.owner },
    );
    const list = await planner.plans({}, { authData: w.branchManager });
    expect(list.plans.map((p) => p.id)).not.toContain(one.id);
    expect(list.plans.length).toBeGreaterThan(0);
    for (const p of list.plans)
      expect(p).toMatchObject({ canPlan: false, conceptLine: CONCEPT_LINE });
    const all = await planner.plans({ includeArchived: true }, { authData: w.owner });
    expect(all.plans.find((p) => p.id === one.id)).toMatchObject({ status: "archived" });
  });

  it("refuses a plot that is not a real size, a fourth option and a person in the name", async () => {
    expect(await outcome(create(w, { plot: { w: 0, d: 60 } }))).toEqual([
      "invalid_argument",
      "planner_invalid_input",
    ]);
    // JSON has no NaN: a client's NaN arrives as null over HTTP (and the in-process client cannot encode
    // NaN at all: it fails with "InvalidArg" before the handler runs). NaN itself is refused in plan-input.test.ts.
    expect(await outcome(create(w, { plot: { w: null, d: 60 } }))).toEqual([
      "invalid_argument",
      "planner_invalid_input",
    ]);
    const o = (key: string) => ({ key, label: "x", spaces: [] });
    expect(await outcome(create(w, { options: [o("A"), o("B"), o("C"), o("A")] }))).toEqual([
      "invalid_argument",
      "planner_invalid_input",
    ]);
    expect(await outcome(create(w, { name: "Plan for layla@example.com" }))).toEqual([
      "invalid_argument",
      "planner_person_in_text",
    ]);
    expect(await outcome(create(w, { assumptions: { membershipPerMonth: 350.5 } }))).toEqual([
      "invalid_argument",
      "planner_invalid_input",
    ]);
  });
});

describe("who may do what (P13)", () => {
  it("a branch manager reads but cannot create, change or archive", async () => {
    const made = await create(w, { name: "Read only" });
    const denied: [string, string] = ["permission_denied", "planner_missing_permission"];
    expect(
      await outcome(
        planner.createPlan(
          { idempotencyKey: idem(), name: "x", plot: SAMPLE.plot },
          { authData: w.branchManager },
        ),
      ),
    ).toEqual(denied);
    expect(
      await outcome(
        planner.updatePlan(
          { idempotencyKey: idem(), id: made.id, version: made.version, name: "y" },
          { authData: w.branchManager },
        ),
      ),
    ).toEqual(denied);
    expect(
      await outcome(
        planner.archivePlan(
          { idempotencyKey: idem(), id: made.id, version: made.version },
          { authData: w.branchManager },
        ),
      ),
    ).toEqual(denied);
    expect((await planner.plan({ id: made.id }, { authData: w.branchManager })).canPlan).toBe(
      false,
    );
  });

  it("a caller who cannot even read gets not_found, the same answer as for a plan that is not there", async () => {
    const made = await create(w, { name: "Hidden" });
    const gone = ["not_found", "planner_plan_not_found"];
    expect(await outcome(planner.plan({ id: made.id }, { authData: w.coach }))).toEqual(gone);
    expect(await outcome(planner.plans({}, { authData: w.coach }))).toEqual(gone);
    expect(
      await outcome(
        planner.createPlan(
          { idempotencyKey: idem(), name: "x", plot: SAMPLE.plot },
          { authData: w.coach },
        ),
      ),
    ).toEqual(gone);
    expect(
      await outcome(planner.plan({ id: newPublicId("venuePlan") }, { authData: w.owner })),
    ).toEqual(gone);
  });
});

describe("change and archive (P3)", () => {
  it("a change on the current version makes the next version and replaces the options", async () => {
    const made = await create(w, { name: "Changing" });
    const next = await planner.updatePlan(
      {
        idempotencyKey: idem(),
        id: made.id,
        version: made.version,
        name: "Changed",
        plot: { w: 120, d: 70 },
        options: [SAMPLE.options[1]],
      },
      { authData: w.admin },
    );
    expect(next).toMatchObject({
      name: "Changed",
      version: made.version + 1,
      plot: { w: 120, d: 70, bearingDeg: null },
      updatedByUserId: w.admin.userID,
      createdByUserId: w.owner.userID,
    });
    expect(next.options.map((o) => o.key)).toEqual(["B"]);
    // what was not named is untouched
    expect(next.assumptions).toEqual(SAMPLE.assumptions);
    expect(next.evidence).toEqual(SAMPLE.evidence);
  });

  it("a change on an old version is aborted and changes nothing", async () => {
    const made = await create(w, { name: "Racing" });
    await planner.updatePlan(
      { idempotencyKey: idem(), id: made.id, version: made.version, name: "First" },
      { authData: w.owner },
    );
    expect(
      await outcome(
        planner.updatePlan(
          { idempotencyKey: idem(), id: made.id, version: made.version, name: "Second" },
          { authData: w.admin },
        ),
      ),
    ).toEqual(["aborted", "planner_plan_changed_while_you_were_editing"]);
    expect((await planner.plan({ id: made.id }, { authData: w.owner })).name).toBe("First");
  });

  it("a bad change is refused before the plan is touched", async () => {
    const made = await create(w, { name: "Untouched" });
    expect(
      await outcome(
        planner.updatePlan(
          {
            idempotencyKey: idem(),
            id: made.id,
            version: made.version,
            name: "Better name",
            plot: { w: -1, d: 10 },
          },
          { authData: w.owner },
        ),
      ),
    ).toEqual(["invalid_argument", "planner_invalid_input"]);
    const after = await planner.plan({ id: made.id }, { authData: w.owner });
    expect(after).toMatchObject({ name: "Untouched", version: made.version });
  });

  it("archives once; a second archive changes nothing; an archived plan cannot be changed", async () => {
    const made = await create(w, { name: "Archiving" });
    const a1 = await planner.archivePlan(
      { idempotencyKey: idem(), id: made.id, version: made.version },
      { authData: w.owner },
    );
    expect(a1).toMatchObject({ status: "archived", version: made.version + 1 });
    const a2 = await planner.archivePlan(
      { idempotencyKey: idem(), id: made.id, version: a1.version },
      { authData: w.owner },
    );
    expect(a2.version).toBe(a1.version);
    expect(
      await outcome(
        planner.updatePlan(
          { idempotencyKey: idem(), id: made.id, version: a1.version, name: "Again" },
          { authData: w.owner },
        ),
      ),
    ).toEqual(["failed_precondition", "planner_plan_is_not_a_draft"]);
  });
});

describe("what is stored holds places and numbers only", () => {
  it("the stored rows carry no key beyond the plan's own, and the options only spaces", async () => {
    const made = await create(w, { name: "Shape" });
    const orm = await getOrm();
    await withTenant(orm, w.owner, async (em) => {
      const row = await em.findOneOrFail(PlanRow, { id: made.id as never });
      expect(Object.keys(row.plot).sort()).toEqual(["bearingDeg", "d", "w"]);
      expect(Object.keys(row.evidence).sort()).toEqual(
        ["enquiries", "hireRequests", "period", "waitingList"].sort(),
      );
      const opts = await em.find(PlanOptionRow, { planId: made.id as never });
      for (const o of opts)
        for (const s of o.spaces)
          expect(Object.keys(s).every((k) => ["kind", "name", "w", "d", "parts"].includes(k))).toBe(
            true,
          );
    });
  });
});

describe("a plan that changes a live venue (P3, venue link)", () => {
  let ops: OpsWorld;
  beforeAll(async () => {
    ops = await opsWorld("plv");
  });

  it("names the venue it changes when the caller can see it", async () => {
    const made = await planner.createPlan(
      {
        idempotencyKey: idem(),
        name: "Extend the venue",
        plot: SAMPLE.plot,
        venueId: ops.resources.venue,
      },
      { authData: ops.owner },
    );
    expect(made.venueId).toBe(ops.resources.venue);
    const off = await planner.updatePlan(
      { idempotencyKey: idem(), id: made.id, version: made.version, venueId: null },
      { authData: ops.owner },
    );
    expect(off.venueId).toBeNull();
  });

  it("a venue in another academy, or none, is not_found", async () => {
    const gone = ["not_found", "planner_venue_not_found"];
    expect(
      await outcome(
        planner.createPlan(
          { idempotencyKey: idem(), name: "x", plot: SAMPLE.plot, venueId: ops.resources.venue },
          { authData: w.owner },
        ),
      ),
    ).toEqual(gone);
    expect(
      await outcome(
        planner.createPlan(
          { idempotencyKey: idem(), name: "x", plot: SAMPLE.plot, venueId: ops.resources.pitch1 },
          { authData: ops.owner },
        ),
      ),
    ).toEqual(gone);
  });
});
