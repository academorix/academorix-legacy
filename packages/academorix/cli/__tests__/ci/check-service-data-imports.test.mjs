// Academorix file contract:
// Purpose: proves `academorix check service-data-imports` fails on a service's non-test import of another service's
//          database code or generated audit publisher (the ACA-2958 C2 plant: workforce on calendar-sync's `getOrm`,
//          iam on scheduling's `recordAudit`), lets a service's own imports, tests and other cross-service imports
//          through, and that the repository has none.
// Boundary: writes scratch trees under the OS temp folder; reads services/ of the repository.
// Runtime: node
// Governing contract: packages/academorix/cli/src/core/scripts/check/check-service-data-imports.script.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  dataPart,
  isTestPath,
  scan,
  specifiers,
} from "../../src/core/scripts/check/check-service-data-imports.script.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../..");

const ORM = `import { db } from "../infra/database";\nexport const getOrm = () => db;\n`;
const AUDIT = `export const recordAudit = () => undefined;\n`;

/** Two services (workforce, calendar-sync) with their own database and audit publisher, plus `files`. */
function tree(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "service-data-imports-"));
  const base = {
    "services/workforce/workforce/encore.service.ts": `export default 1;\n`,
    "services/workforce/workforce/src/database/orm.ts": ORM,
    "services/workforce/workforce/src/infra/database.ts": `export const db = 1;\n`,
    "services/workforce/workforce/src/modules/workforce/functions/audit-publish.function.ts": AUDIT,
    "services/academorix/calendar-sync/encore.service.ts": `export default 1;\n`,
    "services/academorix/calendar-sync/src/database/orm.ts": ORM,
    "services/academorix/calendar-sync/src/infra/database.ts": `export const db = 1;\n`,
    "services/academorix/calendar-sync/src/infra/topics.ts": `export const synced = 1;\n`,
    "services/academorix/calendar-sync/src/modules/calendar_sync/functions/audit-publish.function.ts":
      AUDIT,
    ...files,
  };
  for (const [rel, body] of Object.entries(base)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  }
  return root;
}

const found = (root) => scan(root).map((f) => `${f.file}:${f.line} ${f.owner} ${f.part}`);

const W = "services/workforce/workforce/src/modules/workforce";

test("the parts of a service that own its data", () => {
  assert.equal(dataPart("src/database/orm.ts"), "database");
  assert.equal(dataPart("src/database/entities/entities.ts"), "database");
  assert.equal(dataPart("src/infra/database.ts"), "database");
  assert.equal(dataPart("src/modules/x/functions/audit-publish.function.ts"), "audit-publish");
  assert.equal(dataPart("audit-publish.ts"), "audit-publish");
  assert.equal(dataPart("src/infra/topics.ts"), null);
  assert.equal(dataPart("src/modules/x/functions/sync.function.ts"), null);
  assert.ok(isTestPath(`${W}/__tests__/plan.test.ts`));
  assert.ok(isTestPath("services/academorix/scheduling/src/__tests__/test-world.ts"));
  assert.ok(isTestPath("services/platform/support/src/contracts/testing/test-world.ts"));
  assert.ok(!isTestPath(`${W}/functions/api-plan.ts`));
});

test("reads every way a module is named: import, type import, re-export, import(), vi.mock, require; not comments", () => {
  const src = [
    `import { getOrm } from "./a";`,
    `import type { Row } from "./b";`,
    `export { x } from "../c";`,
    `const d = await import("./d");`,
    `vi.mock("../e", () => ({}));`,
    `const f = require("./f");`,
    `import "./g";`,
    `// import { no } from "./comment";`,
    `/* import { no } from "./block"; */`,
    `import { pkg } from "encore.dev/api";`,
  ].join("\n");
  assert.deepEqual(
    specifiers(src).map((s) => `${s.line}:${s.spec}`),
    ["1:./a", "2:./b", "3:../c", "4:./d", "5:../e", "6:./f", "7:./g"],
  );
});

test("plant (ACA-2958 C2): workforce on calendar-sync's getOrm and audit publisher is caught; its own are not", () => {
  const root = tree({
    [`${W}/functions/api-plan.ts`]: [
      `import { getOrm } from "../../../../../../academorix/calendar-sync/src/database/orm";`,
      `import { recordAudit } from "../../../../../../academorix/calendar-sync/src/modules/calendar_sync/functions/audit-publish.function";`,
      `import { db } from "../../../../../../academorix/calendar-sync/src/infra/database";`,
      `export const plan = [getOrm, recordAudit, db];`,
    ].join("\n"),
    [`${W}/functions/api-status.ts`]: [
      `import { getOrm } from "../../../database/orm";`,
      `import { recordAudit } from "./audit-publish.function";`,
      `export const status = [getOrm, recordAudit];`,
    ].join("\n"),
  });
  assert.deepEqual(found(root), [
    `${W}/functions/api-plan.ts:1 services/academorix/calendar-sync database`,
    `${W}/functions/api-plan.ts:2 services/academorix/calendar-sync audit-publish`,
    `${W}/functions/api-plan.ts:3 services/academorix/calendar-sync database`,
  ]);
});

test("a test, another service's topic, and a file outside every service on its own code pass; that file on a service's ORM does not", () => {
  const root = tree({
    [`${W}/__tests__/plan.test.ts`]: `import { getOrm } from "../../../../../../academorix/calendar-sync/src/database/orm";\n`,
    [`${W}/listeners/synced.listener.ts`]: `import { synced } from "../../../../../../academorix/calendar-sync/src/infra/topics";\n`,
    "services/scripts/helper.ts": `export const h = 1;\n`,
    "services/scripts/gen.ts": `import { h } from "./helper";\n`,
    "services/scripts/seed.ts": `import { getOrm } from "../workforce/workforce/src/database/orm";\n`,
  });
  assert.deepEqual(found(root), [
    "services/scripts/seed.ts:1 services/workforce/workforce database",
  ]);
});

test("the repository: no service imports another service's database or audit publisher", () => {
  assert.deepEqual(
    scan(repoRoot).map((f) => `${f.file}:${f.line} -> ${f.target}`),
    [],
  );
});
