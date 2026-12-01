/**
 * The simulators workflow keeps the Expo Starter caps (ACA-288): no per-change trigger, one run
 * at a time, a session cap under 115 minutes with its watchdog, the minutes printed, flows that
 * exist. Reads the repository's file; starts nothing.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  simulatorsWorkflowProblems,
  workflowJobs,
  workflowTriggers,
} from "../simulators-workflow.mjs";

const app = fileURLToPath(new URL("../../../", import.meta.url));
const workflow = readFileSync(join(app, ".eas/workflows/simulators.yml"), "utf8");
const exists = (path: string) => existsSync(join(app, path));

describe("the repository's simulators workflow", () => {
  it("keeps every cap", () => {
    expect(simulatorsWorkflowProblems(workflow, exists)).toEqual([]);
  });

  it("runs after a preview build, nightly and by hand only", () => {
    expect(workflowTriggers(workflow).sort()).toEqual([
      "schedule",
      "workflow_call",
      "workflow_dispatch",
    ]);
    const preview = readFileSync(join(app, ".eas/workflows/preview.yml"), "utf8");
    expect(preview).toContain("uses: ./.eas/workflows/simulators.yml");
  });

  it("has one iPhone and one Android session", () => {
    const sessions = workflowJobs(workflow).filter((job) => job.text.includes("type: maestro"));
    expect(sessions.map((job) => job.id)).toEqual(["ios_simulator", "android_emulator"]);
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

  it("refuses the paid macOS class", () => {
    const broken = capped.replaceAll("runs_on: macos-medium", "runs_on: macos-large");
    expect(simulatorsWorkflowProblems(broken, exists)).toContain(
      "ios_simulator: macos-large is a paid resource class; use macos-medium",
    );
  });
});
