#!/usr/bin/env node
// Academorix file contract:
// Purpose: adds the one-line TSDoc that ADR 0007 asks for above each exported action and query of a kit service's per-action files, taking the sentence from the endpoint's own `doc` text (or from its method, path and key), as ONE reversible commit proved against the generator, the generated surface and the typed Encore client.
// Boundary: inserts one `/** ... */` line above an `export const x = defineAction(` or `defineQuery(`; touches nothing else, skips a file that already has a doc comment there, never invents a sentence, resets its own change when a gate fails and never pushes or merges.
// Runtime: node
// Governing contract: Stackra ADR 0007 (every exported symbol has TSDoc that says something the type does not)
//
//   node packages/academorix/cli/bin/academorix.mjs units tsdoc platform/wallet > /tmp/tsdoc.log 2>&1     (output to a file, never a pipe)
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { wrap } from "./move-wave.script.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
const EXPORT = /^export const (\w+) = define(Action|Query)\(\{/m;

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: repo, encoding: "utf8" });
  return { status: r.status ?? 1, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

/** The first sentence of a declared `doc` string, or undefined when the endpoint has none. */
export function docSentence(text) {
  const m = text.match(/^\s*doc:\s*(?:"((?:[^"\\]|\\.)*)"|`([^`]*)`)/m);
  const raw = m ? (m[1] ?? m[2]) : undefined;
  if (!raw) return undefined;
  const clean = raw.replace(/\\n/g, " ").replace(/\\"/g, '"').replace(/\s+/g, " ").trim();
  const first = clean.match(/^(.{12,220}?[.!?])(\s|$)/)?.[1] ?? clean.slice(0, 200);
  return first.replace(/\*\//g, "* /");
}

/** The sentence for an export: its own doc text, else its declared method, path and key. */
export function sentenceFor(text, kind) {
  const doc = docSentence(text);
  if (doc) return doc;
  const http = text.match(/endpoint:\s*\{\s*method:\s*"([A-Z]+)",\s*path:\s*"([^"]+)"/);
  const key = text.match(/^\s*key:\s*"([^"]+)"/m)?.[1];
  if (!http || !key) return undefined;
  return `The \`${http[1]} ${http[2]}\` ${kind.toLowerCase()} (key \`${key}\`).`;
}

/** The text with a doc comment inserted above the export, or the same text when it has one already or no sentence can be made. */
export function withTsdoc(text) {
  const m = text.match(EXPORT);
  if (!m) return text;
  const before = text.slice(0, m.index).trimEnd();
  if (before.endsWith("*/")) return text;
  const sentence = sentenceFor(text, m[2]);
  if (!sentence) return text;
  return `${text.slice(0, m.index)}/** ${sentence} */\n${text.slice(m.index)}`;
}

/** Per-action files of a service folder (recursive under src/modules). */
export function actionFiles(unitDir) {
  const out = [];
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(action|query)\.ts$/.test(n)) out.push(p);
    }
  };
  const modules = join(unitDir, "src/modules");
  if (existsSync(modules)) walk(modules);
  return out;
}

function main(service) {
  if (!/^[a-z-]+\/[a-z-]+$/.test(service))
    throw new Error("usage: tsdoc-wave.mjs <domain>/<service>");
  const unit = `services/${service}`;
  const unitDir = join(repo, unit);
  if (!existsSync(join(unitDir, "service.declaration.ts")))
    throw new Error(`${service} has no service.declaration.ts`);
  if (run("git", ["status", "--porcelain", "--untracked-files=no"]).out.trim())
    throw new Error("the working tree has uncommitted changes");
  const targets = actionFiles(unitDir).filter(
    (f) => withTsdoc(readFileSync(f, "utf8")) !== readFileSync(f, "utf8"),
  );
  if (!targets.length) {
    console.log(`${service}: every action and query file already has its TSDoc`);
    return;
  }
  const work = mkdtempSync(join(tmpdir(), "tsdoc-"));
  const snap = (...args) =>
    run("box-heavy", [
      "--",
      "node",
      "packages/academorix/cli/src/core/scripts/structure/wave-snapshot.script.mjs",
      ...args,
    ]);
  const fail = (message) => {
    run("git", ["reset", "-q", "--hard", "HEAD"]);
    throw new Error(message);
  };
  try {
    const before = {
      client: join(work, "client.before.ts"),
      surface: join(work, "surface.before.txt"),
    };
    if (snap("client", before.client).status)
      throw new Error("could not snapshot the typed client before");
    if (
      run("node", [
        "packages/academorix/cli/src/core/scripts/structure/wave-snapshot.script.mjs",
        "surface",
        service,
        before.surface,
      ]).status
    )
      throw new Error("could not read the surface before");
    for (const f of targets) writeFileSync(f, withTsdoc(readFileSync(f, "utf8")));
    run("pnpm", ["exec", "oxfmt", ...targets]);
    if (
      run("node", [
        "packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs",
        service,
        "--check",
      ]).status
    )
      fail("gen-service --check fails after the TSDoc");
    const after = {
      client: join(work, "client.after.ts"),
      surface: join(work, "surface.after.txt"),
    };
    if (
      run("node", [
        "packages/academorix/cli/src/core/scripts/structure/wave-snapshot.script.mjs",
        "surface",
        service,
        after.surface,
      ]).status
    )
      fail("could not read the surface after");
    if (readFileSync(before.surface, "utf8") !== readFileSync(after.surface, "utf8"))
      fail("the generated surface changed");
    if (snap("client", after.client).status) fail("could not snapshot the typed client after");
    if (readFileSync(before.client, "utf8") !== readFileSync(after.client, "utf8"))
      fail("the typed client changed");
    const files = targets.map((f) => f.slice(repo.length + 1));
    execFileSync("git", ["add", "--", ...files], { cwd: repo });
    const message = [
      `docs(${service.split("/")[1]}): one-line TSDoc on the action and query files`,
      "",
      ...wrap(
        `${targets.length} files get the doc line ADR 0007 asks for, taken from each endpoint's own doc text (or its method, path and key). Proved before commit: gen-service --check exit 0, the generated surface equal, the typed Encore client byte-identical. One commit, git revert undoes it.`,
        110,
      ),
      "",
      "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>",
    ].join("\n");
    execFileSync("git", ["commit", "-q", "-m", message], { cwd: repo, stdio: "inherit" });
    console.log(`${service}: TSDoc committed on ${targets.length} files.`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv[2]);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
