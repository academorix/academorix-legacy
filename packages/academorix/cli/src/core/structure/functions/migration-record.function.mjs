// Academorix file contract:
// Purpose: recognises a migration file (`…/migrations/<name>.sql`, at any depth) and, with the versioned legal record folders of legal-record.function.mjs, every file whose bytes are a record, so the structure rewriters (transplant / replay, docs, tools, packages, services, recut, move) never rewrite inside one: no path in it is re-pointed, not even in a comment, and a carry takes development's bytes whole. An applied migration is hashed byte for byte by the deploy roll ledger (platform/config `deploy_roll_trees`) and pinned by deploy-retire.test.ts, so a re-pointed comment makes a roll record different hashes for files production already applied (ACA-2958 C4: Window B rewrote the comments of 34 applied migrations).
// Boundary: pure; reads nothing and writes nothing.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)
import { isLegalRecordPath } from "./legal-record.function.mjs";

/**
 * A `.sql` file inside a `migrations` folder, at any depth: `services/platform/config/migrations/4_x.up.sql` (development's
 * layout) and `services/platform/config/src/database/migrations/4_x.up.sql` (Window B's) both match;
 * `services/platform/config/src/database/database.ts`, `docs/migrations.md` and a `.sql` file outside a `migrations`
 * folder do not.
 */
export const MIGRATION_FILE_PATH = /(?:^|\/)migrations\/(?:[^/]+\/)*[^/]+\.sql$/;

/**
 * Whether a repo-relative path is a migration file (its bytes are applied history: never rewritten).
 * @param {string | null | undefined} path
 * @returns {boolean}
 */
export const isMigrationFilePath = (path) =>
  typeof path === "string" && MIGRATION_FILE_PATH.test(path.replace(/^\.\//, ""));

/**
 * Whether a repo-relative path is a file whose bytes are a record no structure rewriter may change: a migration file
 * or a file inside a versioned legal record folder. Every rewriter asks this, not one of the two helpers alone.
 * @param {string | null | undefined} path
 * @returns {boolean}
 */
export const isFrozenRecordPath = (path) => isMigrationFilePath(path) || isLegalRecordPath(path);

/**
 * The kind of a frozen record file, for the spots a carry lists: "applied migration", "legal record", or null.
 * @param {string | null | undefined} path
 * @returns {"applied migration" | "legal record" | null}
 */
export const frozenRecordKind = (path) =>
  isMigrationFilePath(path) ? "applied migration" : isLegalRecordPath(path) ? "legal record" : null;
