import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import {
  applyLibAlias,
  libAliasEdits,
} from "../../src/core/structure/functions/services-lib-alias.function.mjs";
import {
  applyServicesMove,
  pendingServiceMoves,
  readerEdits,
} from "../../src/core/structure/functions/services-apply.function.mjs";
import {
  applyDatabaseSplit,
  databaseForm,
  migrationPathEdits,
} from "../../src/core/structure/functions/services-infra.function.mjs";
import {
  buildServicesPlan,
  flatServices,
  groupKeys,
} from "../../src/core/structure/functions/services-plan.function.mjs";
import {
  declarationKinds,
  resourceInventory,
} from "../../src/core/structure/functions/services-resources.function.mjs";
import { mergeApplied } from "../../src/core/commands/structure/services.command.mjs";

const put = (root, rel, text) => {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
};

/** A small repo: one service with every kind of file, one that imports it, and the shared lib. */
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "services-layout-"));
  const s = "services/care/demo";
  put(
    root,
    `${s}/encore.service.ts`,
    'import { Service } from "encore.dev/service";\nexport default new Service("demo");\n',
  );
  put(root, `${s}/AGENTS.md`, "# demo\n");
  put(root, `${s}/README.md`, "# demo\n");
  put(
    root,
    `${s}/db.ts`,
    'import { SQLDatabase } from "encore.dev/storage/sqldb";\nexport const db = new SQLDatabase("demo", { migrations: "./migrations" });\n',
  );
  put(
    root,
    `${s}/cache.ts`,
    'import { StructKeyspace } from "encore.dev/storage/cache";\nimport { cluster } from "../../lib/cache-cluster";\nexport const store = new StructKeyspace<string, string>(cluster, { keyPattern: "demo/:k" });\n',
  );
  put(
    root,
    `${s}/events.ts`,
    'import { Topic } from "encore.dev/pubsub";\nexport interface DemoV1 { version: 1 }\nexport const demoChanged = new Topic<DemoV1>("demo-changed", { deliveryGuarantee: "at-least-once" });\n',
  );
  put(root, `${s}/orm.ts`, 'import { db } from "./db";\nexport const getOrm = () => db;\n');
  put(root, `${s}/entities.ts`, "export const ENTITIES = [];\n");
  put(
    root,
    `${s}/api.ts`,
    'import { api } from "encore.dev/api";\nimport { guard } from "../../lib/errors";\nimport { demoChanged } from "./events";\nexport const list = api({ method: "GET", path: "/demo" }, async () => { guard(); void demoChanged; });\n',
  );
  put(root, `${s}/rules.ts`, "export const rule = 1;\n");
  put(root, `${s}/demo-data.ts`, "export const seed = 1;\n");
  put(root, `${s}/test-world.ts`, "export const world = 1;\n");
  put(root, `${s}/migrations/1_init.up.sql`, "CREATE TABLE a (id int);\n");
  put(
    root,
    `${s}/api.test.ts`,
    'import { readFileSync } from "node:fs";\nimport { join } from "node:path";\nimport { list } from "./api";\nconst sql = readFileSync(join(__dirname, "migrations", "1_init.up.sql"), "utf8");\nconst src = readFileSync(join(__dirname, "api.ts"), "utf8");\nvoid list; void sql; void src;\n',
  );
  put(root, `${s}/isolation.test.ts`, 'import { world } from "./test-world";\nvoid world;\n');
  put(
    root,
    "services/platform/other/encore.service.ts",
    'import { Service } from "encore.dev/service";\nexport default new Service("other");\n',
  );
  put(
    root,
    "services/platform/other/sub.ts",
    'import { Subscription } from "encore.dev/pubsub";\nimport { demoChanged } from "../../care/demo/events";\nimport { guard } from "../../lib/errors";\nexport const sub = new Subscription(demoChanged, "other-sees-demo", { handler: async () => { guard(); } });\n',
  );
  put(root, "services/lib/errors.ts", "export const guard = () => {};\n");
  put(
    root,
    "services/lib/cache-cluster.ts",
    'import { CacheCluster } from "encore.dev/storage/cache";\nexport const cluster = new CacheCluster("shared", { evictionPolicy: "allkeys-lru" });\n',
  );
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["add", "-A"], { cwd: root });
  return { root, s };
}

test("group keys: a prefix word is dropped and the two-word key comes first", () => {
  assert.deepEqual(groupKeys("api-sign-in-code"), ["sign-in", "sign"]);
  assert.deepEqual(groupKeys("billing"), ["billing"]);
});

test("declarationKinds: a file of one kind is pure, a file with code is not", () => {
  const topics = declarationKinds(
    'import { Topic } from "encore.dev/pubsub";\nexport interface A { v: 1 }\nexport const t = new Topic<A>("a", {});\n',
  );
  assert.equal(topics.pure, "topic");
  assert.deepEqual(
    topics.decls.map((d) => d.name),
    ["t"],
  );
  const mixed = declarationKinds(
    'import { Topic } from "encore.dev/pubsub";\nexport const t = new Topic("a", {});\nexport function f() {}\n',
  );
  assert.equal(mixed.pure, null);
  assert.equal(
    declarationKinds('import { secret } from "encore.dev/config";\nconst k = secret("Key");\n')
      .pure,
    "secret",
  );
});

test("plan: every file lands in the services layout", () => {
  const { root, s } = fixture();
  const plan = buildServicesPlan(root);
  const demo = plan.services.find((x) => x.service === "care/demo");
  const to = Object.fromEntries(demo.moves);
  assert.equal(to["db.ts"], "src/infra/database.ts");
  assert.equal(to["cache.ts"], "src/infra/cache.ts");
  assert.equal(to["events.ts"], "src/infra/topics.ts");
  assert.equal(to["orm.ts"], "src/database/orm.ts");
  assert.equal(to["entities.ts"], "src/database/entities/entities.ts");
  assert.equal(to["migrations/1_init.up.sql"], "src/database/migrations/1_init.up.sql");
  assert.equal(to["demo-data.ts"], "src/database/seeders/demo-data.ts");
  assert.equal(to["test-world.ts"], "src/__tests__/test-world.ts");
  assert.equal(to["api.ts"], "src/modules/demo/actions/api.ts");
  assert.equal(to["rules.ts"], "src/modules/demo/functions/rules.ts");
  assert.equal(to["api.test.ts"], "src/modules/demo/__tests__/api.test.ts");
  assert.equal(to["isolation.test.ts"], "src/__tests__/isolation.test.ts");
  for (const keep of ["encore.service.ts", "AGENTS.md", "README.md"])
    assert.equal(to[keep], undefined);
  assert.equal(demo.notes.filter((n) => n.startsWith("undecided")).length, 0);
  assert.ok(existsSync(join(root, s, "db.ts")), "planning moves nothing");
});

test("apply: moves, rewrites importers across services, repoints readers, and a second run does nothing", () => {
  const { root } = fixture();
  const plan = buildServicesPlan(root);
  assert.ok(pendingServiceMoves(root, plan).length > 0);
  const r = applyServicesMove(root, plan);
  assert.deepEqual(r.broken, []);
  const demo = "services/care/demo";
  assert.ok(existsSync(join(root, demo, "src/infra/topics.ts")));
  assert.ok(!existsSync(join(root, demo, "events.ts")));
  // an importer in another service reaches the new file
  assert.match(
    readFileSync(join(root, "services/platform/other/src/modules/other/listeners/sub.ts"), "utf8"),
    /\/care\/demo\/src\/infra\/topics"/,
  );
  // a file that moved keeps reaching what it imports
  assert.match(
    readFileSync(join(root, demo, "src/modules/demo/actions/api.ts"), "utf8"),
    /"\.\.\/\.\.\/\.\.\/infra\/topics"/,
  );
  // a test that reads its neighbours by name reads them where they are now
  const body = readFileSync(join(root, demo, "src/modules/demo/__tests__/api.test.ts"), "utf8");
  assert.match(body, /"\.\.\/\.\.\/\.\.\/database\/migrations"/);
  assert.match(body, /"\.\.\/actions\/api\.ts"/);
  assert.equal(pendingServiceMoves(root, plan).length, 0);
  // the merged plan keeps the applied moves, so --plan after --apply does not lose them
  const again = mergeApplied(root, buildServicesPlan(root), plan);
  assert.equal(
    again.services.find((x) => x.service === "care/demo").moves.length,
    plan.services.find((x) => x.service === "care/demo").moves.length,
  );
});

test("resources: the inventory is the same before and after a move", () => {
  const { root } = fixture();
  const before = resourceInventory(root);
  assert.deepEqual(before["care/demo"], {
    database: ["demo"],
    topic: ["demo-changed"],
    keyspace: ["demo/:k"],
  });
  assert.deepEqual(before["platform/other"], { subscription: ["other-sees-demo"] });
  applyServicesMove(root, buildServicesPlan(root));
  assert.deepEqual(resourceInventory(root), before);
});

test("alias: a relative import into services/lib becomes #lib/*, and a second run changes nothing", () => {
  const { root } = fixture();
  const changed = applyLibAlias(root);
  assert.ok(changed.includes("services/care/demo/api.ts"));
  assert.match(
    readFileSync(join(root, "services/care/demo/api.ts"), "utf8"),
    /from "#lib\/errors"/,
  );
  assert.match(
    readFileSync(join(root, "services/care/demo/cache.ts"), "utf8"),
    /from "#lib\/cache-cluster"/,
  );
  assert.deepEqual(applyLibAlias(root), []);
  const none = libAliasEdits(
    join(root, "services/lib/errors.ts"),
    'import "./cache-cluster";\n',
    join(root, "services/lib"),
  );
  assert.equal(
    none.length,
    1,
    "libAliasEdits itself does not skip lib files; applyLibAlias never visits them",
  );
});

test("readerEdits: a bare name, a folder and a climb out of the folder are repointed", () => {
  const moves = new Map([
    ["/r/s/stream.ts", "/r/s/src/modules/m/actions/stream.ts"],
    ["/r/s/migrations/1.sql", "/r/s/src/database/migrations/1.sql"],
    ["/r/s/a.test.ts", "/r/s/src/modules/m/__tests__/a.test.ts"],
  ]);
  const text =
    'join(__dirname, "stream.ts"); join(__dirname, "migrations", "1.sql"); join(__dirname, "title with spaces");\n';
  const edits = readerEdits("/r/s/a.test.ts", text, moves);
  assert.deepEqual(
    edits.map((e) => [e.spec, e.next]),
    [
      ["stream.ts", "../actions/stream.ts"],
      ["migrations", "../../../database/migrations"],
    ],
  );
});

test("readerEdits: a climb out of the folder is repointed; a comparison, a string method and a title are not paths", () => {
  const root = mkdtempSync(join(tmpdir(), "reader-edits-"));
  const svc = join(root, "s");
  put(root, "s/encore.service.ts", "");
  put(root, "s/a.test.ts", "");
  put(root, "s/migrations/1.sql", "");
  const moves = new Map([
    [join(svc, "a.test.ts"), join(svc, "src/modules/m/__tests__/a.test.ts")],
    [join(svc, "migrations/1.sql"), join(svc, "src/database/migrations/1.sql")],
  ]);
  const text = [
    'const here = join(__dirname, "..");',
    'if (e.name !== "migrations" || name.startsWith("migrations")) {}',
    'describe("migrations", () => { expect(x).toBe("a.test.ts"); });',
    'const dir = join(__dirname, "migrations");',
  ].join("\n");
  const edits = readerEdits(join(svc, "a.test.ts"), text, moves);
  // ".." is the root of the old tree: still there, so only the way to it changes; "migrations" moved whole
  assert.deepEqual(
    edits.map((e) => [e.spec, e.next]),
    [
      ["..", "../../../../.."],
      ["migrations", "../../../database/migrations"],
    ],
  );
});

test("infra: the migrations literal of a database declaration reaches src/database/migrations", () => {
  const text = 'export const db = new SQLDatabase("demo", { migrations: "./migrations" });\n';
  const edits = migrationPathEdits(
    "/r/s/src/infra/database.ts",
    text,
    "/r/s/src/database/migrations",
  );
  assert.deepEqual(
    edits.map((e) => e.next),
    ["../database/migrations"],
  );
  const done = text.replace("./migrations", "../database/migrations");
  assert.deepEqual(
    migrationPathEdits("/r/s/src/infra/database.ts", done, "/r/s/src/database/migrations"),
    [],
  );
  assert.deepEqual(
    migrationPathEdits("/r/s/x.ts", 'SQLDatabase.named("tenancy")', "/r/s/src/database/migrations"),
    [],
  );
});

test("infra: the database is declared beside its migrations and src/infra/database.ts re-exports it", () => {
  const { root } = fixture();
  applyServicesMove(root, buildServicesPlan(root));
  const infra = join(root, "services/care/demo/src/infra/database.ts");
  assert.match(
    readFileSync(infra, "utf8"),
    /new SQLDatabase\("demo", \{ migrations: "\.\/migrations" \}\)|migrations: "\.\/migrations"/,
  );
  assert.deepEqual(applyDatabaseSplit(root), ["care/demo"]);
  assert.match(
    readFileSync(join(root, "services/care/demo/src/database/database.ts"), "utf8"),
    /migrations: "\.\/migrations"/,
  );
  assert.match(readFileSync(infra, "utf8"), /export \{ db \} from "\.\.\/database\/database";/);
  assert.deepEqual(applyDatabaseSplit(root), []);
});

test("plan: a service with a declaration is moved like any other, its declaration to src/", () => {
  const { root, s } = fixture();
  put(root, `${s}/service.declaration.ts`, "export const declaration = {};\n");
  const plan = buildServicesPlan(root);
  const demo = plan.services.find((x) => x.service === "care/demo");
  assert.equal(demo.deferred, undefined);
  assert.equal(plan.summary.deferred, undefined);
  assert.ok(
    demo.moves.some(
      ([from, to]) => from === "service.declaration.ts" && to === "src/service.declaration.ts",
    ),
  );
  assert.ok(demo.moves.length > 5);
});

test("flat: a service is flat while its root holds anything but the entry file, the notes and src/; an emptied folder is not source", () => {
  const { root, s } = fixture();
  assert.deepEqual(
    flatServices(root).map((f) => f.service),
    ["care/demo", "platform/other"],
  );
  applyServicesMove(root, buildServicesPlan(root));
  assert.deepEqual(flatServices(root), []);
  mkdirSync(join(root, s, "actions"), { recursive: true });
  assert.deepEqual(flatServices(root), []);
  put(root, `${s}/actions/a.ts`, "export const a = 1;\n");
  assert.deepEqual(flatServices(root), [{ service: "care/demo", extra: ["actions"] }]);
});

test("database form: after the moves and the split every database is in the one form; a loose one is found", () => {
  const { root, s } = fixture();
  applyServicesMove(root, buildServicesPlan(root));
  assert.ok(
    databaseForm(root).length > 0,
    "before the split the database is not beside its migrations",
  );
  applyDatabaseSplit(root);
  assert.deepEqual(databaseForm(root), []);
  // a second declaration in a module file
  put(
    root,
    `${s}/src/modules/demo/services/extra.ts`,
    'import { SQLDatabase } from "encore.dev/storage/sqldb";\nexport const x = new SQLDatabase("x", { migrations: "./m" });\n',
  );
  assert.deepEqual(
    databaseForm(root).map((f) => f.message),
    ["a database is declared in src/database/database.ts only"],
  );
});

test("infra: a database declared in a file with other code is extracted and re-exported in place", () => {
  const { root } = fixture();
  put(
    root,
    "services/platform/other/db.ts",
    'import { SQLDatabase } from "encore.dev/storage/sqldb";\n\nexport const db = new SQLDatabase("other", { migrations: "./migrations" });\n\nexport const tenancyDb = SQLDatabase.named("tenancy");\n',
  );
  put(root, "services/platform/other/migrations/1_init.up.sql", "CREATE TABLE o (id int);\n");
  execFileSync("git", ["add", "-A"], { cwd: root });
  applyServicesMove(root, buildServicesPlan(root));
  assert.deepEqual(applyDatabaseSplit(root).sort(), ["care/demo", "platform/other"]);
  const decl = readFileSync(join(root, "services/platform/other/src/database/database.ts"), "utf8");
  assert.match(decl, /new SQLDatabase\("other", \{ migrations: "\.\/migrations" \}\)/);
  // src/infra/database.ts is the resource file; the file the statement left re-exports that one
  assert.match(
    readFileSync(join(root, "services/platform/other/src/infra/database.ts"), "utf8"),
    /\nexport \{ db \} from "\.\.\/database\/database";\n$/,
  );
  const infra = readFileSync(
    join(root, "services/platform/other/src/modules/other/services/db.ts"),
    "utf8",
  );
  assert.match(infra, /export \{ db \} from "\.\.\/\.\.\/\.\.\/infra\/database"/);
  assert.match(infra, /SQLDatabase\.named\("tenancy"\)/);
  assert.deepEqual(databaseForm(root), []);
});
