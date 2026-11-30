// Academorix file contract:
// Purpose: where `gen service` writes each generated file of a service, and the hand-written files the generated ones import by a fixed name: the services layout (root = encore.service.ts, AGENTS.md, README.md, src/; src/infra, src/database, src/modules/<module>/<kind>, every file named <name>.<kind>.ts).
// Boundary: pure functions over a service id; reads nothing and writes nothing. The structure planner (`academorix structure services`) places the same files from the same table, so a moved service and a generated one agree.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/repo-layout.md (section 3), apps/academorix/docs/src/internal/adr/0072-one-layout-for-every-repo.md
import { posix } from "node:path";
import { servicesPrefix } from "./registry.function.mjs";

/** The declaration sits in `src/`; the references inside it are written from there (like any import). */
export const DECLARATION_DIR = "src";
export const DECLARATION_NAME = "service.declaration.ts";
export const DECLARATION_PATH = `${DECLARATION_DIR}/${DECLARATION_NAME}`;

/** The one file the generator reads the entity classes from (`database.entities` names exports of it). */
export const ENTITIES_PATH = "src/database/entities/entities.ts";
/** The folder of the migrations: next to `src/database/database.ts` (Encore reads a path at or below the declaring file). */
export const MIGRATIONS_DIR = "src/database/migrations";
/** The generated topics files live here; `generated.topics[].file` names one of them (`./src/infra/<name>`). */
export const TOPICS_DIR = "src/infra";
export const DEFAULT_TOPICS_FILE = `./${TOPICS_DIR}/topics`;

// posix.relative / posix.join over a base deep enough that a few `..` stay inside it
const BASE = "/r/r/r/r/r/r/r/r/svc";

/** `academy/person-registry` -> `person_registry`: the module that holds a service's generated module files. */
export const coreModule = (id) => posix.basename(id).replace(/-/g, "_");

/**
 * The path (inside the service folder) of every generated file, by its logical file name (`FILES` in registry.function.mjs).
 * `database` is the declaration of the SQLDatabase beside its migrations and `infraDatabase` the thin file in src/infra
 * that re-exports it, so src/infra still lists every Encore resource of the service.
 */
export function places(id) {
  const core = coreModule(id);
  const mod = (kind, file) => `src/modules/${core}/${kind}/${file}`;
  return {
    service: "encore.service.ts",
    db: "src/database/database.ts",
    infraDb: "src/infra/database.ts",
    orm: "src/database/orm.ts",
    cache: "src/infra/cache.ts",
    audit: mod("functions", "audit-publish.function.ts"),
    supportRecorder: mod("functions", "support-recorder.function.ts"),
    erasure: mod("listeners", "erasure.listener.ts"),
    api: mod("actions", "api.action.ts"),
    topics: `${TOPICS_DIR}/topics.ts`,
    subscriptions: mod("listeners", "subscriptions.listener.ts"),
    cron: "src/infra/cron.ts",
    workflows: mod("listeners", "workflow-triggers.listener.ts"),
  };
}

/**
 * The hand-written files a generated file imports by a fixed name: the module gate, the no-store middleware, the
 * workflow engine, and the service's secrets file (`edgeProof` reads `edgeWorkerSharedSecret` from it).
 */
export function fixedHandFiles(id) {
  const core = coreModule(id);
  const fn = (name) => `./src/modules/${core}/functions/${name}`;
  return {
    gate: fn("gate.function"),
    noStore: fn("no-store.function"),
    workflows: fn("workflows.function"),
    secrets: "./src/infra/secrets",
  };
}

/** A path inside the service folder as the module reference the templates pass around (`src/database/orm.ts` -> `./src/database/orm`). */
export const ref = (path) => `./${path.replace(/\.ts$/, "")}`;

/**
 * The specifier a file at `from` (path inside the service folder) writes for `target`, a reference relative to the service folder:
 * `./x` for a file of the service, `../../…` for something that leaves it. What lives in `services/platform/service-kit` is written `#lib/<rest>`
 * (the alias every moved service uses); a package or an alias is returned as it is.
 */
export function specifierFor(id, from, target) {
  if (typeof target !== "string" || !target.startsWith(".")) return target;
  const lib = `${servicesPrefix(id)}lib/`;
  if (target.startsWith(lib)) return `#lib/${target.slice(lib.length)}`;
  const dir = posix.dirname(from) === "." ? "" : posix.dirname(from);
  const r = posix.relative(posix.join(BASE, dir || "."), posix.join(BASE, target));
  return r.startsWith(".") ? r : `./${r}`;
}
