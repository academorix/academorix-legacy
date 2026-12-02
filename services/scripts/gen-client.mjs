#!/usr/bin/env node
// Generate the typed Encore client into packages/academorix/api/src/core/generated/: the barrel
// encore-client.ts and, under encore/, one module per service (packages/academorix/cli/src/core/api/functions/encore-client-split.function.mjs).
//
//   pnpm --filter @academorix/backend gen:client          write them (and drop split files no longer generated)
//   pnpm --filter @academorix/backend gen:client:check    fail if a committed file is stale, missing or left over (CI)
//
// `encore gen client` embeds the app's local slug (unlinked apps get a per-machine one) in a
// few strings; they are normalised to "academorix" so the files are identical on every machine
// and the check compares code, not whose laptop generated it. Needs the Encore CLI; no secrets.
//
// `encore gen client` names a type's namespace after the folder that declares it, so the types under
// src/modules/<module>/actions|functions|... of every service would share ONE namespace each, and two
// services' same-named types would merge into a wrong interface. The client is therefore read twice:
// once for the whole app, and once per service whose namespace names such a folder
// (`--services=<name>`); encore-client-fold puts each service's types back in its own namespace.
//
// Split per service so an app's first load carries only the services it calls before its first
// screen (cbc6fc6270:docs/plans/console-client-split-2026-11-12.md): the rest load on their first call.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { foldLayoutNamespaces } from "../../packages/academorix/cli/src/core/api/functions/encore-client-fold.function.mjs";
import {
  SPLIT_DIR,
  splitClient,
} from "../../packages/academorix/cli/src/core/api/functions/encore-client-split.function.mjs";

/**
 * Services bundled with the loader table instead of loading on first call: every app reads them
 * before its first screen (`identity`: the session and `me`; `config`: bootstrap and the
 * maintenance gate).
 */
export const EAGER_SERVICES = ["identity", "config"];

/**
 * Compare the generated files with what is in `generatedDir`. Returns the stale paths (relative to
 * it): a file that differs or is missing, and a `.ts` file in the split folder that is not generated.
 */
export function staleFiles(files, generatedDir) {
  const stale = [];
  for (const [rel, text] of files) {
    let current = null;
    try {
      current = readFileSync(join(generatedDir, rel), "utf8");
    } catch {
      /* missing = stale */
    }
    if (current !== text) stale.push(rel);
  }
  for (const rel of leftovers(files, generatedDir)) stale.push(rel);
  return stale;
}

/** `.ts` files in the split folder that the generator no longer writes (a service removed or renamed). */
export function leftovers(files, generatedDir) {
  let names = [];
  try {
    names = readdirSync(join(generatedDir, SPLIT_DIR));
  } catch {
    return [];
  }
  return names
    .filter((n) => n.endsWith(".ts"))
    .map((n) => `${SPLIT_DIR}/${n}`)
    .filter((rel) => !files.has(rel));
}

/** Write the generated files into `generatedDir` and remove the split files it no longer has. */
export function writeFiles(files, generatedDir) {
  mkdirSync(join(generatedDir, SPLIT_DIR), { recursive: true });
  for (const [rel, text] of files) writeFileSync(join(generatedDir, rel), text);
  for (const rel of leftovers(files, generatedDir)) rmSync(join(generatedDir, rel));
}

/**
 * The Encore service named by a client namespace: the client writes a service's name with `_` where
 * the service has `-` (`studio-sync` is `studio_sync`). Read from the `new Service("<name>")` of each
 * services/<group>/<service>/encore.service.ts.
 */
export function serviceNameOf(servicesDir, namespace) {
  for (const group of readdirSync(servicesDir, { withFileTypes: true })) {
    if (!group.isDirectory() || group.name === "node_modules") continue;
    for (const svc of readdirSync(join(servicesDir, group.name), { withFileTypes: true })) {
      if (!svc.isDirectory()) continue;
      let text = null;
      try {
        text = readFileSync(join(servicesDir, group.name, svc.name, "encore.service.ts"), "utf8");
      } catch {
        continue;
      }
      const name = /new\s+Service\s*\(\s*["'`]([^"'`]+)["'`]/.exec(text)?.[1];
      if (name && name.replaceAll("-", "_") === namespace) return name;
    }
  }
  return namespace;
}

export function normalise(src) {
  const slug = src.match(/Client is an API client for the (\S+) Encore application/)?.[1];
  if (!slug || slug === "academorix") return src;
  const esc = slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return src
    .replace(new RegExp(`\\b${esc}(?=\\.encr\\.app|-Generated-TS-Client)`, "g"), "academorix")
    .replace(new RegExp(`-${esc}\\.encr\\.app`, "g"), "-academorix.encr.app")
    .replace(new RegExp(`the ${esc} Encore application`, "g"), "the academorix Encore application");
}

function main() {
  const here = dirname(fileURLToPath(import.meta.url));
  const servicesDir = resolve(here, "..");
  const generatedDir = resolve(servicesDir, "../packages/academorix/api/src/core/generated");
  const check = process.argv.includes("--check");

  const dir = mkdtempSync(join(tmpdir(), "academorix-client-"));
  const out = join(dir, "encore-client.ts");
  try {
    // The CLI's own words are captured and printed when it fails: with inherited stdio a failed call reached the log as
    // `output: [ null, null, null ]` and the reason was hidden (train 8, full-checks gen:client:check, 6 s after the shared
    // daemon was replaced).
    const generate = (only) => {
      const args = ["gen", "client", "--lang=typescript", `--output=${out}`, "--env=local"];
      if (only) args.push(`--services=${only}`);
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
      return normalise(readFileSync(out, "utf8"));
    };
    const { text } = foldLayoutNamespaces(generate(null), (namespace) =>
      generate(serviceNameOf(servicesDir, namespace)),
    );
    const { files } = splitClient(text, { eager: EAGER_SERVICES });
    const rel = relative(process.cwd(), generatedDir);
    if (check) {
      const stale = staleFiles(files, generatedDir);
      if (stale.length) {
        console.error(
          `${rel}: the generated client is stale (${stale.join(", ")}) — run \`pnpm --filter @academorix/backend gen:client\` and commit it.`,
        );
        process.exit(1);
      }
      process.stdout.write(`${rel}: the generated client is current (${files.size} files).\n`);
    } else {
      writeFiles(files, generatedDir);
      process.stdout.write(`wrote ${rel}: the generated client (${files.size} files)\n`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
