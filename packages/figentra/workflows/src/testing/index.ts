/**
 * Test helpers for services that host workflows (`@academorix/workflows/testing`). No test
 * framework import: each assertion throws an Error with a readable message.
 */
import type { Json, RunState, StepState, WorkflowRunDetail } from "../contracts";

import { toMs } from "../core/duration";
import type { WorkflowEngine } from "../core/engine";
import { workflowMigrationSql } from "../core/schema";
import type { Workflow } from "../core/workflow";

/** A clock the engine reads (`now: clock.now`) that a test moves forward by hand. */
export function fakeClock(start = new Date("2026-10-16T09:00:00Z")) {
  let t = start.getTime();
  return {
    now: () => new Date(t),
    advance(by: number | `${number}${"ms" | "s" | "m" | "h" | "d"}`) {
      t += toMs(by);
    },
    set(at: Date) {
      t = at.getTime();
    },
  };
}

/** Collects what the outbox published (`publish: rec.publish`). */
export function recordingPublisher(opts: { failTopics?: readonly string[] } = {}) {
  const sent: { topic: string; payload: Json }[] = [];
  return {
    sent,
    async publish(topic: string, payload: Json) {
      if (opts.failTopics?.includes(topic)) throw new Error(`publish to ${topic} failed`);
      sent.push({ topic, payload });
    },
    topics: () => sent.map((s) => s.topic),
  };
}

const FINAL: readonly RunState[] = ["done", "failed", "reverted", "cancelled"];

/**
 * Drive a run until it ends or waits for an outside completion, jumping the fake clock over
 * retry intervals and timers (Medusa's `waitWorkflowExecutions`). Returns the run's detail.
 */
export async function runWorkflowToEnd(
  engine: WorkflowEngine,
  tenantId: string,
  runId: string,
  clock?: ReturnType<typeof fakeClock>,
  maxRounds = 200,
): Promise<WorkflowRunDetail> {
  for (let i = 0; i < maxRounds; i++) {
    await engine.drive(tenantId, runId, { steps: 100 });
    const run = await engine.getRun(tenantId, runId);
    if (FINAL.includes(run.state)) return run;
    const next = run.steps
      .filter(
        (s) =>
          s.dueAt && (s.state === "due" || s.state === "compensate_due" || s.state === "waiting"),
      )
      .map((s) => Date.parse(s.dueAt!))
      .sort((a, b) => a - b)[0];
    if (next === undefined || !clock) return run; // waiting for completeStep / failStep
    if (next > clock.now().getTime()) clock.set(new Date(next));
  }
  throw new Error(`run ${runId} did not settle in ${maxRounds} rounds`);
}

/** The run's steps are exactly `names`, compensated (in any order). */
export async function assertCompensated(
  engine: WorkflowEngine,
  tenantId: string,
  runId: string,
  names: readonly string[],
): Promise<void> {
  const run = await engine.getRun(tenantId, runId);
  const got = run.steps
    .filter((s) => s.state === "compensated")
    .map((s) => s.name)
    .sort();
  const want = [...names].sort();
  if (JSON.stringify(got) !== JSON.stringify(want))
    throw new Error(
      `compensated steps: expected ${want.join(", ") || "none"}, got ${got.join(", ") || "none"}`,
    );
}

export async function assertStepAttempts(
  engine: WorkflowEngine,
  tenantId: string,
  runId: string,
  step: string,
  attempts: number,
): Promise<void> {
  const s = (await engine.getRun(tenantId, runId)).steps.find((x) => x.name === step);
  if (!s) throw new Error(`step ${step} was never reached`);
  if (s.attempts !== attempts)
    throw new Error(`step ${step}: expected ${attempts} attempts, got ${s.attempts}`);
}

export async function assertStepState(
  engine: WorkflowEngine,
  tenantId: string,
  runId: string,
  step: string,
  state: StepState,
): Promise<void> {
  const s = (await engine.getRun(tenantId, runId)).steps.find((x) => x.name === step);
  if (s?.state !== state)
    throw new Error(`step ${step}: expected ${state}, got ${s?.state ?? "not reached"}`);
}

/**
 * Every mapping function, condition and timer of `wf` gives the same answer twice for `acc`
 * (they are re-run whenever the engine rebuilds the accumulator, so they must be pure).
 */
export function assertPureMappers(
  wf: Workflow<never, unknown>,
  acc: Record<string, unknown>,
): void {
  for (const n of wf.nodes) {
    const twice = <T>(f: () => T) => {
      const a = JSON.stringify(f());
      const b = JSON.stringify(f());
      if (a !== b) throw new Error(`${wf.name}/${n.name}: not pure (${a} ≠ ${b})`);
    };
    if (n.when) twice(() => n.when!(acc));
    if (n.when && !n.when(acc)) continue;
    if (n.kind === "step") twice(() => n.map(acc));
    else twice(() => n.duration(acc));
  }
}

/** A service's workflow migration file is the generator's output, byte for byte (modulo CRLF). */
export function assertWorkflowMigration(fileText: string): void {
  const want = workflowMigrationSql().trim();
  if (fileText.replace(/\r\n/g, "\n").trim() !== want)
    throw new Error(
      "the workflow migration differs from workflowMigrationSql(); never edit an applied migration — add a new one",
    );
}
