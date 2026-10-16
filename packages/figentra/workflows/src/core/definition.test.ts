import { describe, expect, it } from "vitest";

import { assertPureMappers, assertWorkflowMigration, fakeClock } from "../testing";
import { retryDelay, toMs } from "./duration";
import { workflowMigrationSql, WORKFLOW_TABLES } from "./schema";
import { createStep, PermanentFailure, StepResponse } from "./step";
import { defineWorkflow } from "./workflow";

describe("durations and backoff", () => {
  it("parses the duration forms", () => {
    expect(toMs("500ms")).toBe(500);
    expect(toMs("30s")).toBe(30_000);
    expect(toMs("10m")).toBe(600_000);
    expect(toMs("2h")).toBe(7_200_000);
    expect(toMs("1d")).toBe(86_400_000);
    expect(toMs(1234)).toBe(1234);
    expect(() => toMs("10 minutes" as never)).toThrow(/bad duration/);
    expect(() => toMs(-1)).toThrow(/bad duration/);
  });

  it("exponential backoff doubles and is capped; fixed stays put", () => {
    const exp = { interval: "30s", backoff: "exponential", max: "5m" } as const;
    expect([1, 2, 3, 4, 5].map((n) => retryDelay(n, exp))).toEqual([
      30_000, 60_000, 120_000, 240_000, 300_000,
    ]);
    expect(retryDelay(100, exp)).toBe(300_000);
    expect(retryDelay(3, { interval: "10s", backoff: "fixed", max: "1h" })).toBe(10_000);
  });
});

describe("steps", () => {
  it("StepResponse keeps output and compensate input apart", () => {
    const r = new StepResponse({ id: "x", big: [1, 2, 3] }, { id: "x" });
    expect(r.output).toEqual({ id: "x", big: [1, 2, 3] });
    expect(r.compensateInput).toEqual({ id: "x" });
    expect(new StepResponse(5).compensateInput).toBe(5);
    expect(StepResponse.skip().skipped).toBe(true);
    expect(() => StepResponse.permanentFailure("no")).toThrow(PermanentFailure);
  });

  it("names are kebab-case and retries whole numbers", () => {
    expect(() => createStep("Bad Name", async () => 1)).toThrow(/kebab-case/);
    expect(() => createStep("ok", async () => 1, null, { maxRetries: -1 })).toThrow(/maxRetries/);
  });
});

describe("defineWorkflow", () => {
  const a = createStep("a", async (i: { n: number }) => ({ doubled: i.n * 2 }));
  const b = createStep("b", async (i: { d: number }) => ({ plus: i.d + 1 }));

  it("records nodes in order, with sleeps and conditional blocks", () => {
    const wf = defineWorkflow<{ n: number; extra: boolean }>("demo", { title: "Demo" })
      .step(a, ({ input }) => ({ n: input.n }))
      .sleep("pause", "10m")
      .when(
        ({ input }) => input.extra,
        (x) => x.step(b, ({ a: out }) => ({ d: out.doubled })),
      )
      .returns((acc) => ({ doubled: acc.a.doubled, plus: acc.b?.plus ?? null }));
    expect(wf.nodes.map((n) => `${n.kind}:${n.name}`)).toEqual(["step:a", "sleep:pause", "step:b"]);
    expect(wf.nodes[0]!.when).toBeNull();
    expect(wf.nodes[2]!.when!({ input: { n: 1, extra: false } })).toBe(false);
    expect(wf.nodes[2]!.when!({ input: { n: 1, extra: true } })).toBe(true);
    const pause = wf.nodes[1]!;
    expect(pause.kind === "sleep" ? pause.duration({}) : null).toBe(600_000);
    expect(wf.returns!({ input: {}, a: { doubled: 4 } })).toEqual({ doubled: 4, plus: null });
  });

  it("rejects duplicate names, empty workflows, bad timers and a missing title", () => {
    expect(() =>
      defineWorkflow<{ n: number }>("dup", { title: "Dup" })
        .step(a, ({ input }) => ({ n: input.n }))
        .step(a, ({ input }) => ({ n: input.n }))
        .build(),
    ).toThrow(/twice/);
    expect(() => defineWorkflow("empty", { title: "Empty" }).build()).toThrow(/no steps/);
    expect(() => defineWorkflow("t", { title: "T" }).sleep("s", "soon" as never)).toThrow(
      /bad duration/,
    );
    expect(() => defineWorkflow("t", { title: " " })).toThrow(/title/);
    expect(() => defineWorkflow("Bad", { title: "x" })).toThrow(/kebab-case/);
  });

  it("assertPureMappers catches a mapper that is not pure", () => {
    let calls = 0;
    const pure = defineWorkflow<{ n: number }>("pure", { title: "Pure" })
      .step(a, ({ input }) => ({ n: input.n }))
      .build();
    expect(() => assertPureMappers(pure as never, { input: { n: 2 } })).not.toThrow();
    const impure = defineWorkflow<{ n: number }>("impure", { title: "Impure" })
      .step(a, ({ input }) => ({ n: input.n + calls++ }))
      .build();
    expect(() => assertPureMappers(impure as never, { input: { n: 2 } })).toThrow(/not pure/);
  });
});

describe("migration template", () => {
  const sql = workflowMigrationSql();

  it("every tenant table gets RLS ENABLE + FORCE and a tenant policy", () => {
    for (const t of WORKFLOW_TABLES) {
      expect(sql).toContain(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;`);
      expect(sql).toContain(`ALTER TABLE ${t} FORCE ROW LEVEL SECURITY;`);
      expect(sql).toContain(`CREATE POLICY ${t}_tenant_isolation ON ${t}`);
    }
    expect(sql).not.toContain("ALTER TABLE workflow_tenants ENABLE");
  });

  it("idempotent start and one row per step are keys", () => {
    expect(sql).toContain("UNIQUE (tenant_id, workflow, run_key)");
    expect(sql).toContain("PRIMARY KEY (run_id, idx)");
  });

  it("assertWorkflowMigration accepts the generator's text only", () => {
    expect(() => assertWorkflowMigration(`${sql}\n`)).not.toThrow();
    expect(() => assertWorkflowMigration(sql.replace("jsonb", "json"))).toThrow(/differs/);
  });

  it("the fake clock moves only when told", () => {
    const c = fakeClock(new Date("2026-01-01T00:00:00Z"));
    c.advance("10m");
    expect(c.now().toISOString()).toBe("2026-01-01T00:10:00.000Z");
  });
});
