import { describe, expect, it } from "vitest";

import { workflowRuntimeErrors } from "../runtime-policy.mjs";

const fingerprint = `jobs:\n  fp:\n    type: fingerprint\n  get:\n    type: get-build\n    params:\n      fingerprint_hash: x\n  up:\n    type: update\n`;
const byRuntime = `jobs:\n  get:\n    type: get-build\n    params:\n      runtime_version: 1.0.0\n  up:\n    type: update\n`;
const noFilter = `jobs:\n  get:\n    type: get-build\n  up:\n    type: update\n`;
const buildOnly = `# type: fingerprint (a comment)\njobs:\n  b:\n    type: build\n`;

describe("workflowRuntimeErrors", () => {
  it("flags fingerprint matching under appVersion (and the missing runtime_version filter)", () => {
    // The fixture breaks both rules: it matches by fingerprint and never filters on runtime_version.
    expect(workflowRuntimeErrors("appVersion", { "staging.yml": fingerprint })).toHaveLength(2);
    expect(workflowRuntimeErrors("fingerprint", { "staging.yml": fingerprint })).toEqual([]);
  });

  it("accepts runtime_version matching and requires it when choosing build vs update", () => {
    expect(workflowRuntimeErrors("appVersion", { "staging.yml": byRuntime })).toEqual([]);
    expect(workflowRuntimeErrors("appVersion", { "staging.yml": noFilter })).toHaveLength(1);
  });

  it("ignores comments and build-only workflows", () => {
    expect(workflowRuntimeErrors("appVersion", { "preview.yml": buildOnly })).toEqual([]);
  });
});
