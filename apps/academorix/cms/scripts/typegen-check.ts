/**
 * Fails when the generated web types are older than the Studio schema.
 *
 * The Studio schema is the source of the landing's content types. This re-runs the same steps as
 * `pnpm typegen` (the offline schema extract, `sanity typegen generate`, then the repository's
 * formatter) but writes the result to a temporary file (`TYPEGEN_OUT`, read by sanity.cli.ts), and
 * compares it with `apps/academorix/landing/src/types/sanity/sanity.types.type.ts`. Nothing in the repository changes.
 * Needs no network and no login.
 *
 *   pnpm --filter @academorix/cms typegen:check
 *
 * To fix a failure: `pnpm --filter @academorix/cms typegen` and commit the generated file.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const studio = resolve(import.meta.dirname, "..");
const committed = resolve(studio, "..", "web", "lib", "sanity", "sanity.types.ts");
const formatterConfig = resolve(studio, "..", "..", ".oxfmtrc.jsonc");

const run = (cmd: string, args: string[], env: Record<string, string> = {}) => {
  const r = spawnSync(cmd, args, {
    cwd: studio,
    stdio: "inherit",
    env: { ...process.env, ...env },
  });
  if (r.status !== 0) {
    console.error(`typegen:check: "${cmd} ${args.join(" ")}" failed (exit ${r.status ?? "none"})`);
    process.exit(1);
  }
};

const work = mkdtempSync(join(tmpdir(), "studio-typegen-"));
try {
  const fresh = join(work, "sanity.types.ts");
  run("sanity", ["exec", "scripts/extract-schema.ts"]);
  run("sanity", ["typegen", "generate"], { TYPEGEN_OUT: fresh });
  // The committed file is formatted by the repository's formatter, not by the generator's.
  run("oxfmt", ["-c", formatterConfig, fresh]);

  if (readFileSync(fresh, "utf8") !== readFileSync(committed, "utf8")) {
    console.error(
      "typegen:check: apps/academorix/landing/src/types/sanity/sanity.types.type.ts is out of date with the Studio schema.\n" +
        "Run `pnpm --filter @academorix/cms typegen` and commit the result.",
    );
    process.exit(1);
  }
  console.log("typegen:check: the generated web types match the Studio schema.");
} finally {
  rmSync(work, { recursive: true, force: true });
}
