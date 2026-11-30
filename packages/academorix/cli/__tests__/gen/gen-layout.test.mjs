// node --test packages/academorix/cli/__tests__/gen/gen-layout.test.mjs
//
// Where `gen service` writes each file of a service (the services layout, apps/academorix/docs/src/internal/standards/repo-layout.md section 3) and how the
// generated files import what they use. The table is core/gen/layout.function.mjs; the structure planner places the files of a
// generator-managed service from the same table, so a moved service and a generated one agree.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadTypeScript } from "../../src/core/api/functions/handler-facts.function.mjs";
import {
  DECLARATION_DIR,
  DECLARATION_PATH,
  ENTITIES_PATH,
  MIGRATIONS_DIR,
  coreModule,
  fixedHandFiles,
  places,
  ref,
  specifierFor,
} from "../../src/core/gen/functions/layout.function.mjs";
import { rerootRefs, unrootRefs } from "../../src/core/gen/functions/read-service.function.mjs";
import {
  checkFolder,
  findDeclarations,
  generate,
  writeFiles,
} from "../../src/core/scripts/gen/gen-service.script.mjs";
import {
  buildServicesPlan,
  flatServices,
} from "../../src/core/structure/functions/services-plan.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../../../..");
const fixtures = join(here, "../fixtures/gen/gen-service");
const ts = loadTypeScript(root);
const temps = [];
after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));
const goodRoot = () => {
  const r = mkdtempSync(join(tmpdir(), "gen-layout-"));
  temps.push(r);
  cpSync(join(fixtures, "good/services"), join(r, "services"), { recursive: true });
  return r;
};

describe("the table of places", () => {
  test("the declaration, the entities and the migrations sit in src/", () => {
    assert.equal(DECLARATION_DIR, "src");
    assert.equal(DECLARATION_PATH, "src/service.declaration.ts");
    assert.equal(ENTITIES_PATH, "src/database/entities/entities.ts");
    assert.equal(MIGRATIONS_DIR, "src/database/migrations");
  });

  test("a service's own module is its folder name in snake_case", () => {
    assert.equal(coreModule("academorix/attendance"), "attendance");
    assert.equal(coreModule("id/person-registry"), "person_registry");
    assert.equal(coreModule("venue/facilities"), "facilities");
  });

  test("every generated file has one place: the entry file at the root, the rest in src/", () => {
    const p = places("id/person-registry");
    assert.deepEqual(p, {
      service: "encore.service.ts",
      db: "src/database/database.ts",
      infraDb: "src/infra/database.ts",
      orm: "src/database/orm.ts",
      cache: "src/infra/cache.ts",
      audit: "src/modules/person_registry/functions/audit-publish.function.ts",
      supportRecorder: "src/modules/person_registry/functions/support-recorder.function.ts",
      erasure: "src/modules/person_registry/listeners/erasure.listener.ts",
      api: "src/modules/person_registry/actions/api.action.ts",
      topics: "src/infra/topics.ts",
      subscriptions: "src/modules/person_registry/listeners/subscriptions.listener.ts",
      cron: "src/infra/cron.ts",
      workflows: "src/modules/person_registry/listeners/workflow-triggers.listener.ts",
    });
    // nothing is written at the root but the entry file; no two files share a place
    assert.deepEqual(
      Object.values(p).filter((v) => !v.startsWith("src/")),
      ["encore.service.ts"],
    );
    assert.equal(new Set(Object.values(p)).size, Object.values(p).length);
  });

  test("the hand-written files a generated file imports by a fixed name", () => {
    assert.deepEqual(fixedHandFiles("academorix/attendance"), {
      gate: "./src/modules/attendance/functions/gate.function",
      noStore: "./src/modules/attendance/functions/no-store.function",
      workflows: "./src/modules/attendance/functions/workflows.function",
      secrets: "./src/infra/secrets",
    });
    assert.equal(ref("src/database/orm.ts"), "./src/database/orm");
  });
});

describe("the specifier a generated file writes", () => {
  test("services/platform/service-kit is the #lib alias, from any depth", () => {
    for (const from of ["encore.service.ts", "src/infra/cache.ts", "src/modules/x/actions/api.ts"])
      assert.equal(specifierFor("academy/x", from, "../../lib/errors"), "#lib/errors", from);
    assert.equal(
      specifierFor("platform/y", "encore.service.ts", "../../../lib/a/b"),
      "../../../lib/a/b",
    );
  });

  test("a file of the service is relative to the file that imports it", () => {
    const id = "academy/x";
    assert.equal(
      specifierFor(id, "encore.service.ts", "./src/modules/x/functions/no-store"),
      "./src/modules/x/functions/no-store",
    );
    assert.equal(
      specifierFor(id, "src/modules/x/actions/api.ts", "./src/database/orm"),
      "../../../database/orm",
    );
    assert.equal(
      specifierFor(id, "src/modules/x/actions/api.ts", "./src/modules/x/functions/audit-publish"),
      "../functions/audit-publish",
    );
    assert.equal(
      specifierFor(id, "src/database/orm.ts", "./src/infra/database"),
      "../infra/database",
    );
    assert.equal(specifierFor(id, "src/infra/topics.ts", "./src/wire"), "../wire");
  });

  test("another service is reached by climbing out of this one; a package is left alone", () => {
    assert.equal(
      specifierFor(
        "academy/x",
        "src/modules/x/actions/api.ts",
        "../../platform/audit/src/infra/topics",
      ),
      "../../../../../../platform/audit/src/infra/topics",
    );
    assert.equal(
      specifierFor("academy/x", "src/infra/cache.ts", "encore.dev/storage/cache"),
      "encore.dev/storage/cache",
    );
    assert.equal(
      specifierFor("academy/x", "src/infra/cache.ts", "@academorix/db"),
      "@academorix/db",
    );
  });
});

describe("references written from src/", () => {
  const model = {
    handler: { file: "./src/things", export: "h" },
    typeImports: [{ from: "./src/wire", names: ["W"] }],
    nested: { permission: { scope: { from: { file: "../../lib/x", export: "e" } } } },
    text: "./src/untouched",
  };
  const written = {
    handler: { file: "./things", export: "h" },
    typeImports: [{ from: "./wire", names: ["W"] }],
    nested: { permission: { scope: { from: { file: "../../../lib/x", export: "e" } } } },
    text: "./src/untouched",
  };

  test("a reference of a declaration is read from src/ to the service folder, and printed back", () => {
    assert.deepEqual(rerootRefs(written, "src"), model);
    assert.deepEqual(unrootRefs(model, "src"), written);
    assert.deepEqual(unrootRefs(rerootRefs(written, "src"), "src"), written);
  });

  test("a value that is not a file or from reference is left as written", () => {
    assert.equal(rerootRefs(written, "src").text, "./src/untouched");
    assert.deepEqual(rerootRefs(written, ""), written);
  });
});

describe("generate writes the layout", () => {
  const GOOD = ["academy/widgets", "platform/gadgets", "platform/metas", "platform/rosters"];

  test("the declarations are found at src/service.declaration.ts", () => {
    assert.deepEqual(findDeclarations(goodRoot()), GOOD);
  });

  test("every file is written at its place; the root holds the entry file only", () => {
    for (const id of GOOD) {
      const g = generate({ root: goodRoot(), id, ts });
      assert.deepEqual(g.findings, []);
      const home = Object.values(places(id));
      for (const f of g.files)
        assert.ok(home.includes(f.path) || f.path.startsWith("src/infra/"), `${id}: ${f.path}`);
      assert.deepEqual(
        g.files.map((f) => f.path).filter((p) => !p.startsWith("src/")),
        ["encore.service.ts"],
        id,
      );
      // the database is declared beside its migrations and re-exported by src/infra
      const db = g.files.find((f) => f.path === "src/database/database.ts");
      assert.match(db.text, /new SQLDatabase\("[a-z]+", \{ migrations: "\.\/migrations" \}\)/);
      const infra = g.files.find((f) => f.path === "src/infra/database.ts");
      assert.match(infra.text, /\nexport \{ db \} from "\.\.\/database\/database";\n$/);
      assert.ok(!/new SQLDatabase/.test(infra.text));
    }
  });

  test("the declaration header names its place; every file carries the declaration's hash", () => {
    const g = generate({ root: goodRoot(), id: "academy/widgets", ts });
    for (const f of g.files) {
      assert.ok(
        f.text.startsWith(
          "// GENERATED by pnpm academorix gen service from src/service.declaration.ts. Do not edit",
        ),
        f.path,
      );
      assert.ok(f.text.includes(`declaration sha256 ${g.hash}.`), f.path);
    }
  });

  test("every relative import of a generated file reaches a file of the service", () => {
    for (const id of GOOD) {
      const r = goodRoot();
      const g = generate({ root: r, id, ts });
      writeFiles({ root: r, id, generated: g, adopt: true });
      const dir = join(r, "services", id);
      const fixed = new Set(Object.values(fixedHandFiles(id)).map((x) => `${x.slice(2)}.ts`));
      for (const f of g.files) {
        for (const m of f.text.matchAll(/from "(\.{1,2}\/[^"]*)"/g)) {
          const target = posix.normalize(posix.join(posix.dirname(f.path), m[1]));
          if (target.startsWith("..")) continue; // another service
          const file = `${target}.ts`;
          if (fixed.has(file)) continue; // the module gate, no-store, the engine, secrets: hand-written when used
          assert.ok(existsSync(join(dir, file)), `${id}: ${f.path} imports ${m[1]} -> ${file}`);
        }
        // services/platform/service-kit is the alias, never a climb to it
        assert.ok(!/from "(?:\.\.\/)+lib\//.test(f.text), `${id}: ${f.path}`);
      }
    }
  });

  test("--check finds a generated file that sits at its place and nothing at the old flat places", () => {
    const r = goodRoot();
    const g = generate({ root: r, id: "academy/widgets", ts });
    writeFiles({ root: r, id: "academy/widgets", generated: g, adopt: true });
    assert.deepEqual(checkFolder({ root: r, id: "academy/widgets", generated: g }), []);
    // a generated file the declaration no longer produces, in a module folder, is an orphan
    const orphan = join(r, "services/academy/widgets", places("academy/widgets").cron);
    const text = readFileSync(orphan, "utf8");
    const decl = join(r, "services/academy/widgets", DECLARATION_PATH);
    writeFileSync(decl, readFileSync(decl, "utf8").replace(/ {4}crons: \[[\s\S]*?\n {4}\],\n/, ""));
    const g2 = generate({ root: r, id: "academy/widgets", ts });
    assert.ok(text.startsWith("// GENERATED"));
    const found = checkFolder({ root: r, id: "academy/widgets", generated: g2 });
    assert.ok(found.some((x) => x.rule === "orphan" && x.path.endsWith("src/infra/cron.ts")));
  });
});

describe("the planner puts a generator-managed service on the generator's places", () => {
  const HEADER =
    "// GENERATED by pnpm academorix gen service from ./service.declaration.ts. Do not edit: change the declaration and run it again.\n// gen-service/1 declaration sha256 0000000000000000.\n";
  /** A flat generator-managed service: the generated files at the root, as the generator wrote them before the layout. */
  function flat() {
    const r = mkdtempSync(join(tmpdir(), "gen-layout-plan-"));
    temps.push(r);
    const put = (rel, text) => {
      const p = join(r, "services/care/demo", rel);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, text);
    };
    put(
      "encore.service.ts",
      HEADER +
        'import { Service } from "encore.dev/service";\nexport default new Service("demo");\n',
    );
    put("AGENTS.md", "# demo\n");
    put("README.md", "# demo\n");
    put("service.declaration.ts", "export const declaration = {};\n");
    put(
      "db.ts",
      HEADER +
        'import { SQLDatabase } from "encore.dev/storage/sqldb";\nexport const db = new SQLDatabase("demo", { migrations: "./migrations" });\n',
    );
    put("orm.ts", HEADER + 'import { db } from "./db";\nexport const getOrm = () => db;\n');
    put(
      "cache.ts",
      HEADER +
        'import { StructKeyspace } from "encore.dev/storage/cache";\nexport const idempotencyStore = new StructKeyspace<string, string>(cluster, { keyPattern: "demo/:k" });\n',
    );
    put("audit-publish.ts", HEADER + "export const recordAudit = 1;\n");
    put("erasure.ts", HEADER + "export const onTenantErasure = 1;\n");
    put(
      "api.ts",
      HEADER +
        'import { api } from "encore.dev/api";\nexport const list = api({ method: "GET", path: "/demo" }, async () => ({}));\n',
    );
    put("gate.ts", "export const gate = 1;\n");
    put("no-store.ts", "export const noStore = 1;\n");
    put("workflows.function.ts", "export const workflows = 1;\n");
    put("entities.ts", "export const E = [];\n");
    put("migrations/1_init.up.sql", "CREATE TABLE a (id int);\n");
    execFileSync("git", ["init", "-q"], { cwd: r });
    execFileSync("git", ["add", "-A"], { cwd: r });
    return r;
  }

  test("a flat service is planned onto the table: generated files, fixed hand-written files, declaration, entities, migrations", () => {
    const r = flat();
    assert.deepEqual(
      flatServices(r).map((s) => s.service),
      ["care/demo"],
    );
    const plan = buildServicesPlan(r);
    const demo = plan.services.find((s) => s.service === "care/demo");
    assert.equal(demo.deferred, undefined, "a generator-managed service is moved, not deferred");
    const to = Object.fromEntries(demo.moves);
    const home = places("care/demo");
    const fixed = fixedHandFiles("care/demo");
    assert.equal(to["service.declaration.ts"], DECLARATION_PATH);
    assert.equal(to["entities.ts"], ENTITIES_PATH);
    assert.equal(to["migrations/1_init.up.sql"], "src/database/migrations/1_init.up.sql");
    assert.equal(to["api.ts"], home.api);
    assert.equal(to["audit-publish.ts"], home.audit);
    assert.equal(to["erasure.ts"], home.erasure);
    assert.equal(to["orm.ts"], home.orm);
    assert.equal(to["cache.ts"], home.cache);
    assert.equal(
      to["db.ts"],
      home.infraDb,
      "the declaration first lands where the database split finds it",
    );
    assert.equal(to["gate.ts"], fixed.gate.slice(2) + ".ts");
    assert.equal(to["no-store.ts"], fixed.noStore.slice(2) + ".ts");
    assert.equal(to["workflows.function.ts"], fixed.workflows.slice(2) + ".ts");
  });

  test("a generated-looking name that is hand-written stays a hand-written file of the module", () => {
    const r = flat();
    writeFileSync(join(r, "services/care/demo/api.ts"), "export const mine = 1;\n");
    execFileSync("git", ["add", "-A"], { cwd: r });
    const demo = buildServicesPlan(r).services.find((s) => s.service === "care/demo");
    assert.notEqual(Object.fromEntries(demo.moves)["api.ts"], places("care/demo").api);
  });

  test("the folders a move emptied are not source: a service whose root holds only empty folders is not flat", () => {
    const r = flat();
    const svcRoot = join(r, "services/care/demo");
    for (const rel of ["actions", "queries/x", "pdf"])
      mkdirSync(join(svcRoot, rel), { recursive: true });
    assert.deepEqual(
      flatServices(r).map((s) => s.extra.includes("actions") || s.extra.includes("pdf")),
      [false],
    );
    // a file below one of them is source
    writeFileSync(join(svcRoot, "queries/x/a.ts"), "export const a = 1;\n");
    assert.ok(flatServices(r)[0].extra.includes("queries"));
  });

  test("the real tree: no service is flat, every generated file is at its place, no declaration at a root", () => {
    assert.deepEqual(flatServices(root), []);
    assert.ok(buildServicesPlan(root).services.every((s) => s.deferred === undefined));
    for (const id of findDeclarations(root)) {
      const dir = join(root, "services", id);
      const g = generate({ root, id, ts });
      assert.deepEqual(g.findings, [], id);
      // every file the declaration generates is at its place and is generated (a hand-written api.ts or erasure.ts is not one of them)
      for (const f of g.files) {
        assert.ok(existsSync(join(dir, f.path)), `${id}: ${f.path}`);
        assert.ok(
          readFileSync(join(dir, f.path), "utf8").startsWith(
            "// GENERATED by pnpm academorix gen service",
          ),
          `${id}: ${f.path}`,
        );
      }
      assert.ok(existsSync(join(dir, DECLARATION_PATH)), id);
      assert.ok(!existsSync(join(dir, "service.declaration.ts")), id);
    }
  });
});
