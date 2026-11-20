#!/usr/bin/env node
// Generate the typed Encore client into packages/academorix/api/src/generated/encore-client.ts.
//
//   pnpm --filter @academorix/backend gen:client          write it
//   pnpm --filter @academorix/backend gen:client:check    fail if the committed file is stale (CI)
//
// `encore gen client` embeds the app's local slug (unlinked apps get a per-machine one) in a
// few strings; they are normalised to "academorix" so the file is identical on every machine
// and the check compares code, not whose laptop generated it. Needs the Encore CLI; no secrets.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const servicesDir = resolve(here, "..");
const target = resolve(servicesDir, "../packages/academorix/api/src/generated/encore-client.ts");
const check = process.argv.includes("--check");

const dir = mkdtempSync(join(tmpdir(), "academorix-client-"));
const out = join(dir, "encore-client.ts");
try {
  // The CLI's own words are captured and printed when it fails: with inherited stdio a failed call reached the log as
  // `output: [ null, null, null ]` and the reason was hidden (train 8, full-checks gen:client:check, 6 s after the shared
  // daemon was replaced).
  const args = ["gen", "client", "--lang=typescript", `--output=${out}`, "--env=local"];
  const run = spawnSync("encore", args, {
    cwd: servicesDir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (run.stdout) process.stdout.write(run.stdout);
  if (run.status !== 0) {
    if (run.stderr) process.stderr.write(run.stderr);
    console.error(
      `gen-client: \`encore ${args.join(" ")}\` failed: ${
        run.error
          ? `could not run it (${run.error.code ?? run.error.message})`
          : run.signal
            ? `killed by signal ${run.signal}`
            : `exit status ${run.status}`
      }${run.stderr ? "" : "; the CLI printed nothing on stderr"} (cwd ${servicesDir}).`,
    );
    process.exit(1);
  }
  const generated = normalise(readFileSync(out, "utf8"));
  const rel = relative(process.cwd(), target);
  if (check) {
    let current = "";
    try {
      current = readFileSync(target, "utf8");
    } catch {
      /* missing = stale */
    }
    if (current !== generated) {
      console.error(
        `${rel} is stale — run \`pnpm --filter @academorix/backend gen:client\` and commit it.`,
      );
      process.exit(1);
    }
    process.stdout.write(`${rel} is current.\n`);
  } else {
    writeFileSync(target, generated);
    process.stdout.write(`wrote ${rel}\n`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

function normalise(src) {
  const slug = src.match(/Client is an API client for the (\S+) Encore application/)?.[1];
  if (!slug || slug === "academorix") return src;
  const esc = slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return src
    .replace(new RegExp(`\\b${esc}(?=\\.encr\\.app|-Generated-TS-Client)`, "g"), "academorix")
    .replace(new RegExp(`-${esc}\\.encr\\.app`, "g"), "-academorix.encr.app")
    .replace(new RegExp(`the ${esc} Encore application`, "g"), "the academorix Encore application");
}
