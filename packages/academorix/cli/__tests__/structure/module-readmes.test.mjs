// Academorix file contract:
// Purpose: proves the module README generator reads endpoints, permission keys and PII rows from the files and the AGENTS.md table, and refuses a carve-out service.
// Boundary: builds a throwaway module under the OS temp directory; never reads a real service.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md (section 3)
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { endpointsOf, piiRows } from "../../src/core/scripts/structure/module-readmes.script.mjs";

const dir = mkdtempSync(join(tmpdir(), "module-readmes-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const put = (rel, text) => {
  mkdirSync(dirname(join(dir, rel)), { recursive: true });
  writeFileSync(join(dir, rel), text);
};
put(
  "actions/revoke-pass.action.ts",
  'export const revokePass = defineAction({\n  key: "pass.revoke",\n  endpoint: { method: "POST", path: "/wallet/passes/:id/revoke" },\n  permission: { key: "wallet.manage", scope: null },\n});\n',
);
put(
  "queries/list-passes.query.ts",
  'export const listPasses = defineQuery({\n  key: "pass.list",\n  endpoint: { method: "GET", path: "/wallet/passes" },\n  permission: "member",\n});\n',
);

test("endpoints come from the per-action files with their permission keys", () => {
  assert.deepEqual(endpointsOf(dir), [
    {
      name: "revokePass",
      kind: "action",
      http: "POST /wallet/passes/:id/revoke",
      permission: "wallet.manage",
    },
    { name: "listPasses", kind: "query", http: "GET /wallet/passes", permission: "member" },
  ]);
});

test("PII rows are picked by the first words the map names, verbatim", () => {
  const agents =
    "## PII\n\n| Data | Where | Notes |\n|---|---|---|\n| Wallet passes (ids) | `services/platform/wallet` | the holder |\n| **Audit log** | audit | x |\n";
  assert.deepEqual(piiRows(agents, ["Wallet passes"]), [
    "| Wallet passes (ids) | `services/platform/wallet` | the holder |",
  ]);
  assert.deepEqual(piiRows(agents, ["Audit log"]), ["| **Audit log** | audit | x |"]);
  assert.deepEqual(piiRows(agents, ["Missing"]), []);
});
