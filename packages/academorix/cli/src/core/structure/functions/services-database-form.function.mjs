// Academorix file contract:
// Purpose: the one form of a service's database, and the findings for every service that holds another: the SQLDatabase is declared in src/database/database.ts, beside its migrations (src/database/migrations), and src/infra/database.ts re-exports it, so src/infra still lists every Encore resource of the service.
// Boundary: pure functions over a list of repository paths and a text reader; reads and writes nothing itself. The strict layout check (`structure check --strict`) and `structure services --check` both call it, so the form is accepted in one place and nothing looser is.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/repo-layout.md (section 3, "The database"), ADR 0072; Encore 1.58.8 reads a `migrations` path as a folder at or below the file that declares the database, so the declaration cannot sit in src/infra while the migrations sit in src/database.

/** Where the database is declared, beside its migrations. */
export const DATABASE_FILE = "src/database/database.ts";
/** The resource file of src/infra: it re-exports the database and holds nothing else. */
export const INFRA_DATABASE_FILE = "src/infra/database.ts";
/** The migrations of the database: the only folder a `.sql` file of a service may sit in. */
export const MIGRATIONS_DIR = "src/database/migrations";

/** The declaration file, once comments are dropped and white space is one space. */
const DATABASE_SHAPE =
  /^import \{ SQLDatabase \} from "encore\.dev\/storage\/sqldb"; export const db = new SQLDatabase\("[A-Za-z][A-Za-z0-9_-]*", \{ migrations: "\.\/migrations" \}\);$/;
/** The re-export, once comments are dropped and white space is one space. */
const INFRA_SHAPE = /^export \{ db \} from "\.\.\/database\/database";$/;

/** A text without comments, with white space as one space and the formatter's line breaks and trailing commas undone. */
const code = (text) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/[^\n]*/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\( /g, "(")
    .replace(/,? \)/g, ")")
    .replace(/, \}/g, " }")
    .trim();

/** Why a text is not the database declaration of the layout, or `null` when it is. */
export function databaseShapeProblem(text) {
  return DATABASE_SHAPE.test(code(text))
    ? null
    : `${DATABASE_FILE} is exactly \`import { SQLDatabase } from "encore.dev/storage/sqldb"\` and \`export const db = new SQLDatabase("<name>", { migrations: "./migrations" })\`, nothing else`;
}

/** Why a text is not the re-export of the layout, or `null` when it is. */
export function infraShapeProblem(text) {
  return INFRA_SHAPE.test(code(text))
    ? null
    : `${INFRA_DATABASE_FILE} is exactly \`export { db } from "../database/database"\`, nothing else`;
}

const CODE = /\.[cm]?tsx?$/;
const TEST = /(?:\.test\.[cm]?tsx?$|(?:^|\/)__tests__\/)/;

/**
 * The findings for the databases of services. `services` are the service folders (`services/<area>/<name>`),
 * `files` every repository path (tracked, or walked), `read(path)` the text of one or `undefined`. Without `read`
 * only paths are judged; with it the two files are held to their exact shape and a second `new SQLDatabase(` anywhere
 * in the service is found. A service with no migration, no `.sql` file and no database file has no database and is skipped.
 * Returns `[{ service, path, message }]`.
 */
export function databaseFormFindings({ services, files, read = null }) {
  const out = [];
  for (const service of services) {
    const prefix = `${service}/`;
    const own = files.filter((f) => f.startsWith(prefix));
    const at = (rel) => `${service}/${rel}`;
    const has = (rel) => own.includes(at(rel));
    const add = (path, message) => out.push({ service, path, message });
    const sql = own.filter((f) => f.endsWith(".sql"));
    const declaring = read
      ? own.filter(
          (f) => CODE.test(f) && !TEST.test(f) && (read(f) ?? "").includes("new SQLDatabase("),
        )
      : [];
    if (
      !sql.length &&
      !declaring.length &&
      !has(DATABASE_FILE) &&
      !has(INFRA_DATABASE_FILE) &&
      !has("db.ts")
    )
      continue;

    for (const f of sql)
      if (!f.startsWith(`${at(MIGRATIONS_DIR)}/`))
        add(f, `a migration belongs in ${MIGRATIONS_DIR}/, beside ${DATABASE_FILE}`);
    if (!sql.some((f) => f.startsWith(`${at(MIGRATIONS_DIR)}/`)))
      add(at(MIGRATIONS_DIR), "the database has no migration beside it");
    if (has("db.ts"))
      add(
        at("db.ts"),
        `the database is declared in ${DATABASE_FILE}, not in db.ts at the service root`,
      );
    for (const f of declaring)
      if (f !== at(DATABASE_FILE)) add(f, `a database is declared in ${DATABASE_FILE} only`);

    for (const [rel, problem] of [
      [DATABASE_FILE, databaseShapeProblem],
      [INFRA_DATABASE_FILE, infraShapeProblem],
    ]) {
      if (!has(rel)) add(at(rel), `${rel} is missing`);
      else if (read) {
        const why = problem(read(at(rel)) ?? "");
        if (why) add(at(rel), why);
      }
    }
  }
  return out;
}
