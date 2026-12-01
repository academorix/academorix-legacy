// Academorix file contract:
// Purpose: `academorix db seed local`: restores the local demo world from a snapshot in seconds when one matches the current migrations and seeders, else loads it through the running backend and snapshots it for next time.
// Boundary: wipes the local Encore databases (`encore db reset --all`, or a snapshot restore) only after the person typed `local` (or SEED_RESET_CONFIRM=local, or --yes); never reaches a cloud environment; the demo password (ACADEMORIX_DEMO_PASSWORD) is passed on to the seeding script and never stored, so a run with one neither restores nor writes a snapshot. Every process runner and the clock are injected so tests run without Encore.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { spawn } from "node:child_process";
import { join } from "node:path";
import { databaseNames } from "../../api/functions/encore-databases.function.mjs";
import {
  cacheRoot,
  defaultExec,
  dumpWorld,
  pruneSnapshots,
  readManifest,
  restoreWorld,
  snapshotDir,
} from "./seed-snapshot.function.mjs";
import { snapshotKey } from "./seed-snapshot-key.function.mjs";

/** Runs the seeding script with the terminal attached; resolves with its exit code. */
export function runInherited(command, args, { cwd, env } = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: "inherit" });
    child.on("error", () => resolve(127));
    child.on("close", (code) => resolve(code ?? 1));
  });
}

const seconds = (ms) => Math.round(ms / 100) / 10;

/**
 * @param {{
 *   repoRoot: string,
 *   plan: { fresh: boolean, snapshot: boolean },
 *   io: { out(line: string): void, err(line: string): void },
 *   env?: Record<string, string | undefined>,
 *   yes?: boolean,
 *   exec?: import("./seed-snapshot.function.mjs").Exec,
 *   inherited?: typeof runInherited,
 *   ask?: (question: string) => Promise<string>,
 *   isTty?: boolean,
 *   sleep?: (ms: number) => Promise<void>,
 *   clock?: () => number,
 *   names?: string[],
 *   key?: string,
 * }} o
 * @returns {Promise<number>} the exit code
 */
export async function runLocalSeed(o) {
  const { repoRoot, plan, io, env = process.env, yes = false } = o;
  const exec = o.exec ?? defaultExec;
  const inherited = o.inherited ?? runInherited;
  const sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const clock = o.clock ?? Date.now;
  const servicesDir = join(repoRoot, "services");
  const started = clock();

  const passwordSet = Boolean(env.ACADEMORIX_DEMO_PASSWORD);
  const useSnapshot = plan.snapshot && !passwordSet;
  if (plan.snapshot && passwordSet)
    io.out(
      "ACADEMORIX_DEMO_PASSWORD is set: its accounts are never kept in a snapshot, so this run loads the world from scratch and writes none.",
    );

  for (const tool of useSnapshot ? ["encore", "pg_dump", "pg_restore", "psql"] : ["encore"]) {
    const r = await exec(tool, ["--version"], {});
    if (r.code !== 0) {
      io.err(
        `${tool} was not found on the path${tool === "encore" ? "" : " (install the PostgreSQL client tools)"}.`,
      );
      return 1;
    }
  }

  const names = o.names ?? databaseNames(repoRoot);
  const { key } = o.key ? { key: o.key } : snapshotKey(repoRoot);
  const root = cacheRoot(env);
  const dir = snapshotDir(root, key);
  const manifest = useSnapshot && !plan.fresh ? readManifest(dir, key) : null;
  io.out(
    `snapshot ${key}: ${useSnapshot ? (manifest ? "found" : plan.fresh ? "ignored (--fresh)" : "none for this migrations + seeders hash") : "off"}`,
  );

  // Both paths replace what the local databases hold; plain seeding (--no-snapshot, no --fresh) does not.
  const wipes = plan.fresh || useSnapshot;
  if (wipes) {
    const expect = "local";
    let typed = yes ? expect : (env.SEED_RESET_CONFIRM ?? "");
    if (!typed && o.ask && (o.isTty ?? process.stdin.isTTY))
      typed = (
        await o.ask(
          `This replaces every row in every local service database. Type "${expect}" to continue: `,
        )
      ).trim();
    if (typed !== expect) {
      io.err(
        `not confirmed; nothing done (type ${expect}, or pass --yes, or set SEED_RESET_CONFIRM=${expect}).`,
      );
      return 1;
    }
  }

  if (manifest) {
    io.out(
      `restoring ${manifest.databases.length} databases from the snapshot made ${manifest.createdAt} ...`,
    );
    try {
      const { restored, mismatches } = await restoreWorld({
        exec,
        servicesDir,
        manifest,
        dir,
        log: io.out,
      });
      if (mismatches.length === 0) {
        io.out(
          `restored ${restored} databases in ${seconds(clock() - started)} s; every table holds the row count it had when the snapshot was made.`,
        );
        io.out("if `encore run` was running, give it a moment to reconnect (or restart it).");
        return 0;
      }
      for (const m of mismatches)
        io.err(`  ${m.database}: row counts differ in ${m.tables.join(", ")}`);
      io.err("the restored world differs from the snapshot; loading from scratch instead.");
    } catch (error) {
      io.err(`restore failed (${error.message}); loading from scratch instead.`);
    }
  }

  if (wipes) {
    const reset = await inherited("encore", ["db", "reset", "--all"], { cwd: servicesDir });
    if (reset !== 0) {
      io.err(`encore db reset --all failed (exit ${reset}).`);
      return 1;
    }
    io.out("databases reset; waiting for the running backend to reconnect ...");
    await sleep(5_000);
  }

  const seedStarted = clock();
  const code = await inherited("node", [join(servicesDir, "scripts", "seed-dev.mjs")], {
    cwd: servicesDir,
  });
  if (code !== 0) {
    io.err(
      "the seed did not finish (is `encore run` running in services/?); no snapshot was written.",
    );
    return code;
  }
  const seedSeconds = seconds(clock() - seedStarted);
  io.out(`seeded from scratch in ${seedSeconds} s.`);

  if (useSnapshot) {
    io.out(`writing snapshot ${key} ...`);
    try {
      const made = await dumpWorld({
        exec,
        servicesDir,
        names,
        root,
        key,
        seedSeconds,
        log: io.out,
      });
      const removed = pruneSnapshots(root, 2);
      io.out(
        `snapshot ${key} written (${made.databases.length} databases${removed.length ? `, ${removed.length} older removed` : ""}); the next run restores it.`,
      );
    } catch (error) {
      io.err(`the world is seeded, but the snapshot was not written: ${error.message}`);
    }
  }
  io.out(`done in ${seconds(clock() - started)} s.`);
  return 0;
}
