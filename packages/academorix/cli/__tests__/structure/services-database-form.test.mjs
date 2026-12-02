// node --test packages/academorix/cli/__tests__/structure/services-database-form.test.mjs
//
// The one form of a service's database (apps/academorix/docs/src/internal/standards/repo-layout.md, section 3): declared in
// src/database/database.ts beside src/database/migrations, re-exported by src/infra/database.ts. The strict layout check and
// `structure services --check` accept exactly this and nothing looser.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DATABASE_FILE,
  INFRA_DATABASE_FILE,
  MIGRATIONS_DIR,
  databaseFormFindings,
  databaseShapeProblem,
  infraShapeProblem,
} from "../../src/core/structure/functions/services-database-form.function.mjs";
import { RULES, analyse } from "../../src/core/scripts/structure/repo-layout-check.script.mjs";

const S = "services/care/demo";
const DECL = `import { SQLDatabase } from "encore.dev/storage/sqldb";\n\nexport const db = new SQLDatabase("demo", { migrations: "./migrations" });\n`;
const INFRA = `// the resource file\nexport { db } from "../database/database";\n`;

/** A service in the form: the files and their texts. */
const good = () =>
  new Map([
    [`${S}/encore.service.ts`, "export default 1;\n"],
    [`${S}/${DATABASE_FILE}`, DECL],
    [`${S}/${INFRA_DATABASE_FILE}`, INFRA],
    [`${S}/${MIGRATIONS_DIR}/1_init.up.sql`, "CREATE TABLE a (id int);\n"],
  ]);
const findings = (files, { paths = true } = {}) =>
  databaseFormFindings({
    services: [S],
    files: [...files.keys()],
    read: paths ? (p) => files.get(p) : null,
  });
const messages = (files, opts) => findings(files, opts).map((f) => `${f.path}: ${f.message}`);

test("the form: declared beside the migrations, re-exported by src/infra, nothing else", () => {
  assert.deepEqual(findings(good()), []);
  assert.deepEqual(findings(good(), { paths: false }), []);
});

test("comments and white space around the two statements are free; the statements are not", () => {
  const files = good();
  files.set(
    `${S}/${DATABASE_FILE}`,
    `/** the database */\nimport {   SQLDatabase } from   "encore.dev/storage/sqldb";\n\n// own database\nexport const db = new SQLDatabase("demo", {\n  migrations: "./migrations",\n});\n`,
  );
  assert.deepEqual(findings(files), []);
  assert.equal(databaseShapeProblem(DECL), null);
  assert.equal(infraShapeProblem(INFRA), null);
});

test("the old form is refused: the database declared in src/infra beside a migrations path that leaves the folder", () => {
  const files = good();
  files.delete(`${S}/${DATABASE_FILE}`);
  files.set(
    `${S}/${INFRA_DATABASE_FILE}`,
    `import { SQLDatabase } from "encore.dev/storage/sqldb";\nexport const db = new SQLDatabase("demo", { migrations: "../database/migrations" });\n`,
  );
  const m = messages(files);
  assert.ok(
    m.some((x) => x.includes(`${DATABASE_FILE} is missing`)),
    m.join("\n"),
  );
  assert.ok(
    m.some((x) => x.includes(`${INFRA_DATABASE_FILE}: ${INFRA_DATABASE_FILE} is exactly`)),
    m.join("\n"),
  );
  assert.ok(
    m.some((x) => x.includes("a database is declared in src/database/database.ts only")),
    m.join("\n"),
  );
});

test("a re-export that is missing, or that holds more, is refused", () => {
  const missing = good();
  missing.delete(`${S}/${INFRA_DATABASE_FILE}`);
  assert.deepEqual(messages(missing), [
    `${S}/${INFRA_DATABASE_FILE}: ${INFRA_DATABASE_FILE} is missing`,
  ]);
  // path only: the same
  assert.deepEqual(messages(missing, { paths: false }), [
    `${S}/${INFRA_DATABASE_FILE}: ${INFRA_DATABASE_FILE} is missing`,
  ]);
  for (const body of [
    `export { db } from "../database/database";\nexport const other = 1;\n`,
    `export { db, other } from "../database/database";\n`,
    `export { db } from "./database";\n`,
    `export * from "../database/database";\n`,
    "",
  ]) {
    const files = good();
    files.set(`${S}/${INFRA_DATABASE_FILE}`, body);
    assert.equal(findings(files).length, 1, body);
    assert.match(findings(files)[0].message, /exactly `export \{ db \}/);
  }
});

test("a declaration that is not the exact statement is refused: another path, another name, another option", () => {
  for (const body of [
    DECL.replace('"./migrations"', '"../database/migrations"'),
    DECL.replace('"./migrations"', '"./migrations/sql"'),
    DECL.replace("export const db", "export const database"),
    DECL.replace("{ migrations", "{ extra: 1, migrations"),
    DECL.replace("export const db", "const db"),
    `${DECL}export const other = 1;\n`,
    DECL.replace(
      'import { SQLDatabase } from "encore.dev/storage/sqldb";',
      'import { SQLDatabase } from "encore.dev/storage/other";',
    ),
  ]) {
    const files = good();
    files.set(`${S}/${DATABASE_FILE}`, body);
    const m = findings(files);
    assert.equal(m.length, 1, body);
    assert.match(m[0].message, /exactly `import \{ SQLDatabase \}/);
  }
});

test("a second declaration anywhere in the service is refused; naming another service's database is not", () => {
  const files = good();
  files.set(
    `${S}/src/modules/demo/services/db.ts`,
    'export const t = SQLDatabase.named("tenancy");\n',
  );
  assert.deepEqual(findings(files), []);
  files.set(
    `${S}/src/modules/demo/services/other.ts`,
    'export const o = new SQLDatabase("o", { migrations: "./m" });\n',
  );
  assert.deepEqual(messages(files), [
    `${S}/src/modules/demo/services/other.ts: a database is declared in src/database/database.ts only`,
  ]);
  // a test may spell it out
  const tested = good();
  tested.set(`${S}/src/__tests__/x.test.ts`, 'const s = "new SQLDatabase(";\n');
  assert.deepEqual(findings(tested), []);
});

test("a migration outside src/database/migrations, or a db.ts at the service root, is refused", () => {
  for (const stray of [
    `${S}/migrations/2_more.up.sql`,
    `${S}/database/migrations/2_more.up.sql`,
    `${S}/src/migrations/2.up.sql`,
  ]) {
    const files = good();
    files.set(stray, "SELECT 1;\n");
    assert.deepEqual(messages(files, { paths: false }), [
      `${stray}: a migration belongs in ${MIGRATIONS_DIR}/, beside ${DATABASE_FILE}`,
    ]);
  }
  const files = good();
  files.set(`${S}/db.ts`, DECL);
  assert.ok(messages(files).some((m) => m.includes("not in db.ts at the service root")));
});

test("a database with no migration beside it is refused", () => {
  const files = good();
  files.delete(`${S}/${MIGRATIONS_DIR}/1_init.up.sql`);
  assert.deepEqual(messages(files), [
    `${S}/${MIGRATIONS_DIR}: the database has no migration beside it`,
  ]);
});

test("a service without a database is skipped", () => {
  const files = new Map([
    [`${S}/encore.service.ts`, "export default 1;\n"],
    [`${S}/src/modules/demo/a.ts`, "export const a = 1;\n"],
  ]);
  assert.deepEqual(findings(files), []);
});

test("the strict layout check carries the rule: path-only without a reader, the text with one", () => {
  assert.ok(RULES.some((r) => r.id === "service-database"));
  const paths = [...good().keys()];
  const clean = analyse(paths, { read: (p) => good().get(p) });
  assert.deepEqual(
    clean.filter((f) => f.rule === "service-database"),
    [],
  );
  assert.deepEqual(
    analyse(paths).filter((f) => f.rule === "service-database"),
    [],
  );

  const old = paths.filter((p) => p !== `${S}/${INFRA_DATABASE_FILE}`);
  assert.deepEqual(
    analyse(old)
      .filter((f) => f.rule === "service-database")
      .map((f) => f.path),
    [`${S}/${INFRA_DATABASE_FILE}`],
  );
  const loose = good();
  loose.set(
    `${S}/${INFRA_DATABASE_FILE}`,
    `export { db } from "../database/database";\nexport const x = 1;\n`,
  );
  const found = analyse([...loose.keys()], { read: (p) => loose.get(p) }).filter(
    (f) => f.rule === "service-database",
  );
  assert.equal(found.length, 1);
  assert.equal(found[0].path, `${S}/${INFRA_DATABASE_FILE}`);
});
