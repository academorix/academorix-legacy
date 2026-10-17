// node apps/mobile/scripts/runtime-policy.test.mjs
import assert from "node:assert/strict";
import { workflowRuntimeErrors } from "./runtime-policy.mjs";

const fingerprint = `jobs:\n  fp:\n    type: fingerprint\n  get:\n    type: get-build\n    params:\n      fingerprint_hash: x\n  up:\n    type: update\n`;
const byRuntime = `jobs:\n  get:\n    type: get-build\n    params:\n      runtime_version: 1.0.0\n  up:\n    type: update\n`;
const noFilter = `jobs:\n  get:\n    type: get-build\n  up:\n    type: update\n`;
const buildOnly = `# type: fingerprint (a comment)\njobs:\n  b:\n    type: build\n`;

assert.equal(workflowRuntimeErrors("appVersion", { "staging.yml": fingerprint }).length, 1);
assert.deepEqual(workflowRuntimeErrors("fingerprint", { "staging.yml": fingerprint }), []);
assert.deepEqual(workflowRuntimeErrors("appVersion", { "staging.yml": byRuntime }), []);
assert.equal(workflowRuntimeErrors("appVersion", { "staging.yml": noFilter }).length, 1);
assert.deepEqual(workflowRuntimeErrors("appVersion", { "preview.yml": buildOnly }), []);
console.log("runtime-policy: ok");
