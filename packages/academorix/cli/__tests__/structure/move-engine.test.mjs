// Academorix file contract:
// Purpose: proves the move engine keeps every import working across a move, reports what it may not edit, adds headers only where they belong, and refuses a map that is incomplete or collides.
// Boundary: builds a throwaway repository under the OS temp directory; never touches a real service.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md (section 5)
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, beforeEach, test } from "node:test";
import {
  applyPlan,
  applyStringPaths,
  planMove,
  relativeSpecifiers,
  verifyResolves,
} from "../../src/core/structure/functions/move-engine.function.mjs";

const base = mkdtempSync(join(tmpdir(), "move-engine-"));
after(() => rmSync(base, { recursive: true, force: true }));
let repo;
let n = 0;

const put = (path, text) => {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
};
const read = (path) => readFileSync(join(repo, path), "utf8");

const MAP = {
  moves: [
    { from: "api.ts", to: "src/modules/demo/actions/demo.action.ts" },
    { from: "entities.ts", to: "src/modules/demo/models/demo.model.ts" },
    {
      from: "events.ts",
      to: "src/modules/demo/events/demo.event.ts",
      purpose: "The demo topic other services subscribe to.",
    },
    { from: "helpers.ts", to: "src/modules/demo/functions/helpers.function.ts" },
    { from: "util/index.ts", to: "src/modules/demo/functions/util.function.ts" },
    { from: "api.test.ts", to: "src/modules/demo/actions/__tests__/demo.action.test.ts" },
    { from: "migrations/1_init.up.sql", to: "src/database/migrations/1_init.up.sql" },
  ],
  keep: ["encore.service.ts", "db.ts"],
};
const D = "services/care/demo";

beforeEach(() => {
  repo = join(base, `r${(n += 1)}`);
  put(`${D}/encore.service.ts`, "export default {};\n");
  put(`${D}/db.ts`, 'import { Demo } from "./entities";\nexport const db = Demo;\n');
  put(`${D}/entities.ts`, "export class Demo {}\n");
  put(`${D}/events.ts`, "export const topic = 1;\n");
  put(`${D}/helpers.ts`, 'import { topic } from "./events";\nexport const helper = topic;\n');
  put(`${D}/util/index.ts`, "export const util = 1;\n");
  put(
    `${D}/api.ts`,
    '// the endpoints\nimport { db } from "./db";\nimport { Demo } from "./entities";\nimport { helper } from "./helpers";\nimport { util } from "./util";\nimport { fx } from "../../lib/fx";\nexport const x = [db, Demo, helper, util, fx];\nexport const lazy = () => import("./helpers");\n',
  );
  put(
    `${D}/api.test.ts`,
    'import { x } from "./api";\nvi.mock("./events", () => ({}));\nvi.mock("../../lib/fx");\nexport { x };\n',
  );
  put(`${D}/migrations/1_init.up.sql`, "create table t ();\n");
  put("services/lib/fx.ts", "export const fx = 1;\n");
  put("services/care/other/encore.service.ts", "export default {};\n");
  put(
    "services/care/other/subs.ts",
    'import { topic } from "../demo/events";\nexport const s = topic;\n',
  );
  put(
    "apps/console/kiosk.ts",
    'import { topic } from "../../services/care/demo/events";\nexport const k = topic;\n',
  );
  put(
    "apps/operator/pay.ts",
    'import { topic } from "../../services/care/demo/events";\nexport const p = topic;\n',
  );
});

test("the specifier scanner sees imports, re-exports, dynamic imports and vi.mock", () => {
  const found = relativeSpecifiers(
    'import a from "./a";\nexport * from "../b";\nawait import("./c");\nvi.mock("./d", () => 1);\nimport e from "pkg";',
  );
  assert.deepEqual(found.map((f) => f.spec).sort(), ["../b", "./a", "./c", "./d"]);
});

test("a plan changes nothing on disk", () => {
  const before = read(`${D}/api.ts`);
  const plan = planMove({ repo, unit: D, map: MAP, scan: ["services", "apps"] });
  assert.equal(plan.summary.moved, 7);
  assert.equal(read(`${D}/api.ts`), before);
  assert.ok(existsSync(join(repo, D, "api.ts")));
});

test("applying keeps every import of the moved files and of their importers working", () => {
  const plan = planMove({ repo, unit: D, map: MAP, scan: ["services", "apps"] });
  applyPlan(plan, { repo, git: false });
  const action = read(`${D}/src/modules/demo/actions/demo.action.ts`);
  assert.match(action, /from "\.\.\/\.\.\/\.\.\/\.\.\/db"/); // kept file db.ts, four folders up
  assert.match(action, /from "\.\.\/models\/demo\.model"/);
  assert.match(action, /from "\.\.\/functions\/helpers\.function"/);
  assert.match(action, /from "\.\.\/functions\/util\.function"/); // was reached through the folder index
  assert.match(action, /from "\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/lib\/fx"/);
  assert.match(action, /import\("\.\.\/functions\/helpers\.function"\)/);
  assert.match(read(`${D}/db.ts`), /from "\.\/src\/modules\/demo\/models\/demo\.model"/); // a file that stayed
  assert.match(
    read("services/care/other/subs.ts"),
    /from "\.\.\/demo\/src\/modules\/demo\/events\/demo\.event"/,
  ); // another service
  // outside services/ a reader is reported and never edited
  assert.equal(
    read("apps/operator/pay.ts"),
    'import { topic } from "../../services/care/demo/events";\nexport const p = topic;\n',
  );
  const moved = read(`${D}/src/modules/demo/actions/__tests__/demo.action.test.ts`);
  assert.match(moved, /from "\.\.\/demo\.action"/);
  assert.match(moved, /vi\.mock\("\.\.\/\.\.\/events\/demo\.event"/);
  assert.ok(existsSync(join(repo, D, "src/database/migrations/1_init.up.sql")));
  assert.ok(!existsSync(join(repo, D, "api.ts")));
  const touched = [
    ...new Set([...plan.edits.map((e) => e.file), ...plan.moves.map((m) => m.to)]),
  ].filter((f) => /\.tsx?$/.test(f) && existsSync(f));
  assert.deepEqual(verifyResolves(repo, touched), []);
});

test("a reference in a protected path is reported and left alone", () => {
  const before = read("apps/console/kiosk.ts");
  const plan = planMove({ repo, unit: D, map: MAP, scan: ["services", "apps"] });
  applyPlan(plan, { repo, git: false });
  assert.equal(read("apps/console/kiosk.ts"), before);
  assert.deepEqual(plan.blocked.map((b) => b.file).sort(), [
    "apps/console/kiosk.ts",
    "apps/operator/pay.ts",
  ]);
});

test("headers are added to moved source files that lack one, never to tests, and the map's purpose is used", () => {
  const plan = planMove({ repo, unit: D, map: MAP, scan: ["services"] });
  applyPlan(plan, { repo, git: false });
  assert.match(
    read(`${D}/src/modules/demo/events/demo.event.ts`),
    /^\/\/ Academorix file contract:\n\/\/ Purpose: The demo topic other services subscribe to\.\n/,
  );
  assert.match(
    read(`${D}/src/modules/demo/models/demo.model.ts`),
    /^\/\/ Academorix file contract:\n\/\/ Purpose: demo model, part of the demo module\./,
  );
  assert.ok(
    !read(`${D}/src/modules/demo/actions/__tests__/demo.action.test.ts`).includes("file contract"),
  );
  assert.equal(plan.summary.headersAdded, 5);
});

test("a file with a header keeps exactly one", () => {
  put(`${D}/helpers.ts`, "// Academorix file contract:\n// Purpose: x\nexport const helper = 1;\n");
  const plan = planMove({ repo, unit: D, map: MAP, scan: ["services"] });
  applyPlan(plan, { repo, git: false });
  assert.equal(
    read(`${D}/src/modules/demo/functions/helpers.function.ts`).split("file contract").length,
    2,
  );
});

test("a map that leaves a file out is refused", () => {
  put(`${D}/forgotten.ts`, "export {};\n");
  assert.throws(
    () => planMove({ repo, unit: D, map: MAP, scan: ["services"] }),
    /unmapped file: forgotten\.ts/,
  );
});

test("two files mapped to one target, a missing source and a target outside the unit are refused", () => {
  const dup = {
    ...MAP,
    moves: [...MAP.moves, { from: "db.ts", to: "src/modules/demo/events/demo.event.ts" }],
    keep: ["encore.service.ts"],
  };
  assert.throws(
    () => planMove({ repo, unit: D, map: dup, scan: ["services"] }),
    /two files move to/,
  );
  const gone = { ...MAP, moves: [...MAP.moves, { from: "nope.ts", to: "src/x.ts" }] };
  assert.throws(
    () => planMove({ repo, unit: D, map: gone, scan: ["services"] }),
    /missing source: nope\.ts/,
  );
  const out = { ...MAP, moves: [{ from: "api.ts", to: "../escape.ts" }, ...MAP.moves.slice(1)] };
  assert.throws(
    () => planMove({ repo, unit: D, map: out, scan: ["services"] }),
    /target leaves the unit/,
  );
});

test("an import that already pointed nowhere is reported, not rewritten", () => {
  put(`${D}/helpers.ts`, 'import { gone } from "./not-there";\nexport const helper = gone;\n');
  const plan = planMove({ repo, unit: D, map: MAP, scan: ["services"] });
  assert.deepEqual(
    plan.unresolved.map((u) => u.spec),
    ["./not-there"],
  );
});

test("a stub keeps an outside reader of a protected path working without editing it", () => {
  const map = { ...MAP, stubs: ["events.ts"] };
  const before = read("apps/console/kiosk.ts");
  const plan = planMove({ repo, unit: D, map, scan: ["services", "apps"] });
  assert.equal(plan.blocked.length, 0);
  assert.equal(plan.summary.stubsLeft, 1);
  applyPlan(plan, { repo, git: false });
  assert.equal(read("apps/console/kiosk.ts"), before);
  assert.match(
    read(`${D}/events.ts`),
    /export \* from "\.\/src\/modules\/demo\/events\/demo\.event";/,
  );
  assert.deepEqual(
    verifyResolves(repo, [join(repo, "apps/console/kiosk.ts"), join(repo, D, "events.ts")]),
    [],
  );
});

test("a stub for a file that does not move is refused", () => {
  assert.throws(
    () => planMove({ repo, unit: D, map: { ...MAP, stubs: ["db.ts"] }, scan: ["services"] }),
    /stub for a file that does not move: db\.ts/,
  );
});

test("a specifier that neither moves nor points at a moved file is left exactly as written", () => {
  put(
    "services/care/other/erasure.ts",
    'import { a } from "../../care/demo/../other/subs";\nimport { fx } from "../../lib/./fx";\nexport const e = [a, fx];\n',
  );
  const before = read("services/care/other/erasure.ts");
  const plan = planMove({ repo, unit: D, map: MAP, scan: ["services"] });
  applyPlan(plan, { repo, git: false });
  assert.equal(read("services/care/other/erasure.ts"), before);
  assert.ok(!plan.edits.some((e) => e.file.endsWith("other/erasure.ts")));
});

test("an old file path that appears as a string under services/ is found, and rewritten on request", () => {
  put(
    "services/lib/labels.test.ts",
    'export const label = "care/demo/api.ts listThings";\nexport const full = "services/care/demo/events.ts";\nexport const other = "care/demo/api.tsx";\nexport const longer = "x/care/demo/api.ts";\n',
  );
  const plan = planMove({ repo, unit: D, map: MAP, scan: ["services"] });
  const found = plan.stringPaths.filter((f) => f.file.endsWith("labels.test.ts"));
  assert.deepEqual(found.map((f) => [f.old, f.count]).sort(), [
    ["care/demo/api.ts", 1],
    ["care/demo/events.ts", 1],
  ]);
  applyPlan(plan, { repo, git: false });
  applyStringPaths(plan.stringPaths, new Map(plan.moves.map((m) => [m.from, m.to])));
  const text = read("services/lib/labels.test.ts");
  assert.match(text, /"care\/demo\/src\/modules\/demo\/actions\/demo\.action\.ts listThings"/);
  assert.match(text, /"services\/care\/demo\/src\/modules\/demo\/events\/demo\.event\.ts"/);
  assert.match(text, /"care\/demo\/api\.tsx"/); // a longer name is not the same path
  assert.match(text, /"x\/care\/demo\/api\.ts"/); // part of a longer path
});

test("the hand-written files a service declaration names by string are rewritten with the move", () => {
  put(
    `${D}/service.declaration.ts`,
    'export const declaration = defineService({\n  resources: { topics: [{ name: "t", export: "topic", file: "./events" }] },\n  endpoints: [{ typeImports: [{ from: "./entities", names: ["Demo"] }], handler: { file: "./helpers", export: "h" } }],\n  database: { migrations: "./migrations" },\n});\n',
  );
  const map = { ...MAP, keep: [...MAP.keep, "service.declaration.ts"] };
  const plan = planMove({ repo, unit: D, map, scan: ["services"] });
  applyPlan(plan, { repo, git: false });
  const text = read(`${D}/service.declaration.ts`);
  assert.match(text, /file: "\.\/src\/modules\/demo\/events\/demo\.event"/);
  assert.match(text, /from: "\.\/src\/modules\/demo\/models\/demo\.model"/);
  assert.match(text, /file: "\.\/src\/modules\/demo\/functions\/helpers\.function"/);
  assert.match(text, /migrations: "\.\/migrations"/); // a folder that stays is not a file specifier
});

test("the strings in a one-endpoint action or query declaration are rewritten like a service declaration's", () => {
  put(
    `${D}/actions/make.action.ts`,
    'export default defineAction({ key: "make", handler: { file: "../helpers", export: "h" }, typeImports: [{ from: "../entities", names: ["Demo"] }] });\n',
  );
  put(
    `${D}/queries/list.query.ts`,
    'export default defineQuery({ key: "list", handler: { file: "../helpers", export: "l" } });\n',
  );
  const map = { ...MAP, keep: [...MAP.keep, "actions/make.action.ts", "queries/list.query.ts"] };
  const plan = planMove({ repo, unit: D, map, scan: ["services"] });
  applyPlan(plan, { repo, git: false });
  assert.match(
    read(`${D}/actions/make.action.ts`),
    /file: "\.\.\/src\/modules\/demo\/functions\/helpers\.function"/,
  );
  assert.match(
    read(`${D}/actions/make.action.ts`),
    /from: "\.\.\/src\/modules\/demo\/models\/demo\.model"/,
  );
  assert.match(
    read(`${D}/queries/list.query.ts`),
    /file: "\.\.\/src\/modules\/demo\/functions\/helpers\.function"/,
  );
});

test("an app: alias imports, the app's own config and keep patterns are handled, and a file of another app is not edited", () => {
  const app = "apps/demo";
  put(`${app}/lib/a.ts`, "export const a = 1;\n");
  put(`${app}/lib/edge.mjs`, "export const edge = 1;\n");
  put(`${app}/components/b.tsx`, 'import { a } from "@/lib/a";\nexport const b = a;\n');
  put(
    `${app}/app/page.tsx`,
    '"use client";\nimport { b } from "@/components/b";\nimport { a } from "../lib/a";\nexport default () => [a, b];\n',
  );
  put(
    `${app}/next.config.mjs`,
    'import { edge } from "./lib/edge.mjs";\nimport { a } from "./lib/a.ts";\nexport default { edge, a };\n',
  );
  put(`${app}/content/x.mdx`, "# x\n");
  put(`${app}/package.json`, "{}");
  put("apps/other/uses.ts", 'import { a } from "../demo/lib/a";\nexport const u = a;\n');
  const map = {
    moves: [
      { from: "lib/a.ts", to: "src/modules/m/functions/a.function.ts" },
      { from: "components/b.tsx", to: "src/modules/m/components/b.tsx" },
    ],
    keep: ["lib/edge.mjs", "app/page.tsx", "next.config.mjs"],
    keepPatterns: ["content/**"],
    aliases: [{ prefix: "@/", root: "." }],
  };
  const plan = planMove({ repo, unit: app, map, scan: ["apps"] });
  applyPlan(plan, { repo, git: false });
  assert.match(
    read(`${app}/src/modules/m/components/b.tsx`),
    /from "@\/src\/modules\/m\/functions\/a\.function"/,
  );
  assert.match(read(`${app}/app/page.tsx`), /from "@\/src\/modules\/m\/components\/b"/);
  assert.match(read(`${app}/app/page.tsx`), /from "\.\.\/src\/modules\/m\/functions\/a\.function"/);
  assert.match(
    read(`${app}/next.config.mjs`),
    /from "\.\/src\/modules\/m\/functions\/a\.function\.ts"/,
  ); // its own config, ext kept
  assert.match(read(`${app}/next.config.mjs`), /from "\.\/lib\/edge\.mjs"/); // a kept file is untouched
  assert.equal(
    read("apps/other/uses.ts"),
    'import { a } from "../demo/lib/a";\nexport const u = a;\n',
  ); // another app: reported, not edited
  assert.deepEqual(
    plan.blocked.map((b) => b.file),
    ["apps/other/uses.ts"],
  );
});
