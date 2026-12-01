/**
 * The simulators workflow keeps the Expo Starter caps (ACA-288): no per-change trigger, a weekly
 * schedule (no nightly run), one run at a time, a session cap under 115 minutes with its watchdog,
 * the minutes printed, an end-of-run estimate of the minutes and cost, flows that exist. Reads the
 * repository's file and runs the estimate's shell with fixed times; starts nothing.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  isWeeklyCron,
  scheduleCrons,
  simulatorsWorkflowProblems,
  workflowJobs,
  workflowTriggers,
} from "../simulators-workflow.function.mjs";

const app = fileURLToPath(new URL("../../../", import.meta.url));
const workflow = readFileSync(join(app, ".eas/workflows/simulators.yml"), "utf8");
const exists = (path: string) => existsSync(join(app, path));

/** The estimate job's `run: |` script, as the runner would execute it. */
function estimateScript(text: string): string {
  const job = workflowJobs(text).find((j) => j.id === "cost_estimate");
  const body = job?.text.split(/^ {8}run: \|\n/m)[1] ?? "";
  return body
    .split("\n")
    .filter((line) => line.startsWith(" ".repeat(10)) || line === "")
    .map((line) => line.slice(10))
    .join("\n");
}

/** Runs the estimate with a fixed clock (NOW) and the sessions' start times and statuses. */
function runEstimate(env: Record<string, string>): string {
  return execFileSync("sh", ["-c", estimateScript(workflow)], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
}

describe("the repository's simulators workflow", () => {
  it("keeps every cap", () => {
    expect(simulatorsWorkflowProblems(workflow, exists)).toEqual([]);
  });

  it("runs after a preview build, weekly (Monday 01:30 GMT) and by hand only", () => {
    expect(workflowTriggers(workflow).sort()).toEqual([
      "schedule",
      "workflow_call",
      "workflow_dispatch",
    ]);
    expect(scheduleCrons(workflow)).toEqual(["30 1 * * 1"]);
    const preview = readFileSync(join(app, ".eas/workflows/preview.yml"), "utf8");
    expect(preview).toContain("uses: ./.eas/workflows/simulators.yml");
  });

  it("has one iPhone and one Android session", () => {
    const sessions = workflowJobs(workflow).filter((job) => job.text.includes("type: maestro"));
    expect(sessions.map((job) => job.id)).toEqual(["ios_simulator", "android_emulator"]);
  });

  it("ends each run with the sessions' minutes added up and minutes x USD 0.10", () => {
    const out = runEstimate({
      NOW: "10000",
      IOS_STARTED_AT: "9400",
      IOS_STATUS: "success",
      ANDROID_STARTED_AT: "8800",
      ANDROID_STATUS: "failure",
    });
    expect(out).toContain("[simulators] estimated run: 30 min (iPhone ~10 min, Android ~20 min;");
    expect(out).toContain("[simulators] estimated cost: up to USD 3.00 (30 min x USD 0.10)");
    expect(out).toContain("the first 60 min a month are free");
  });

  it("counts a skipped session as zero minutes", () => {
    const out = runEstimate({
      NOW: "10000",
      IOS_STARTED_AT: "9050",
      IOS_STATUS: "success",
      ANDROID_STARTED_AT: "",
      ANDROID_STATUS: "skipped",
    });
    expect(out).toContain("estimated run: 16 min (iPhone ~16 min, Android ~0 min;");
    expect(out).toContain("up to USD 1.60 (16 min x USD 0.10)");
  });
});

describe("isWeeklyCron", () => {
  it("takes one fixed time on one day of the week", () => {
    expect(isWeeklyCron("30 1 * * 1")).toBe(true);
    expect(isWeeklyCron("0 3 * * sun")).toBe(true);
  });

  it("refuses nightly, every-day and malformed crons", () => {
    for (const cron of [
      "30 1 * * 1-5",
      "30 1 * * *",
      "30 1 * * 1,3",
      "*/30 1 * * 1",
      "30 1 1 * 1",
    ]) {
      expect(isWeeklyCron(cron)).toBe(false);
    }
    expect(isWeeklyCron("30 1 * *")).toBe(false);
  });
});

describe("simulatorsWorkflowProblems", () => {
  const capped = workflow;

  it("refuses a push trigger, a cap at or over 115 minutes and a missing flow", () => {
    const broken = capped
      .replace("on:\n", "on:\n  push:\n    branches: [main]\n")
      .replaceAll('SIM_SESSION_CAP_MINUTES: "60"', 'SIM_SESSION_CAP_MINUTES: "120"');
    const problems = simulatorsWorkflowProblems(broken, () => false);
    expect(problems).toContain("on.push: the simulators must not run on every change");
    expect(problems).toContain("ios_simulator: SIM_SESSION_CAP_MINUTES must be set under 115");
    expect(problems).toContain("android_emulator: SIM_SESSION_CAP_MINUTES must be set under 115");
    expect(problems).toContain("ios_simulator: flow_path __tests__/maestro/simulators is missing");
  });

  it("refuses a session without its minute log or a cancelling concurrency group", () => {
    const broken = capped
      .replace("cancel_in_progress: false", "cancel_in_progress: true")
      .replaceAll("- name: Minutes used", "- name: Something else");
    const problems = simulatorsWorkflowProblems(broken, exists);
    expect(problems).toContain(
      "concurrency: one run at a time (a fixed group, cancel_in_progress: false)",
    );
    expect(problems).toContain('ios_simulator: no "Minutes used" step that always runs');
    expect(problems).toContain('android_emulator: no "Minutes used" step that always runs');
  });

  it("refuses the old nightly schedule and a missing schedule", () => {
    const nightly = capped.replace('cron: "30 1 * * 1"', 'cron: "30 1 * * 1-5"');
    expect(simulatorsWorkflowProblems(nightly, exists)).toContain(
      "on.schedule: one weekly cron only (30 1 * * 1-5); no nightly run",
    );
    const none = capped.replace(/^ {2}schedule:\n {4}- cron: .*\n/m, "");
    expect(simulatorsWorkflowProblems(none, exists)).toContain(
      "on.schedule: the weekly run is missing",
    );
  });

  it("refuses a run without its end-of-run estimate, or one that does not wait for a session", () => {
    const missing = capped.replaceAll("[simulators] estimated cost:", "[simulators] cost:");
    expect(simulatorsWorkflowProblems(missing, exists)).toContain(
      "jobs: no end-of-run estimate of the minutes and cost",
    );
    const early = capped.replace(
      "after: [ios_simulator, android_emulator]",
      "after: [ios_simulator]",
    );
    expect(simulatorsWorkflowProblems(early, exists)).toContain(
      "cost_estimate: does not wait for android_emulator (after:), so its minutes are missed",
    );
  });

  it("refuses the paid macOS class", () => {
    const broken = capped.replaceAll("runs_on: macos-medium", "runs_on: macos-large");
    expect(simulatorsWorkflowProblems(broken, exists)).toContain(
      "ios_simulator: macos-large is a paid resource class; use macos-medium",
    );
  });
});
