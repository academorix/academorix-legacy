#!/usr/bin/env node
/*
 * The "Docs:" line of a pull request (docs plan section 8, ACA-2687; apps/academorix/docs/src/internal/standards/docs.md,
 * "Keeping pages true"). Every feature pull request says what it means for the Help Centre:
 *
 *   Docs: needed <product>/<section>/<page>[, <product>/<section>/<page> …]
 *   Docs: none (reason)
 *
 * A pull request that changes a user-facing path (the console, the app or an interface catalogue)
 * needs one. REPORT ONLY until Phase 1 of the docs plan ends (owner decision 11): a missing or
 * malformed line prints a warning and the run still exits 0. `--strict` (for when the owner turns
 * it on) exits 1 instead.
 *
 * It runs as a build-box gate, not a GitHub workflow job (GitHub is for deploy and distribution only;
 * testing runs on our own servers):
 *
 *   node packages/academorix/cli/src/core/scripts/ci/docs-line.script.mjs --base <rev> --head <rev> --body-file <f>
 *     the changed paths between the two revisions, the pull request's description in the file
 *   node packages/academorix/cli/src/core/scripts/ci/docs-line.script.mjs --base <rev> --head <rev>   the description in PR_BODY
 *   node packages/academorix/cli/src/core/scripts/ci/docs-line.script.mjs --body-file <f> --changed-file <f>   (tests: one path per line)
 *
 * The output keeps the `::notice` / `::warning` / `::error` prefixes, so a box gate can grep them.
 *
 * Reads the body and the changed paths only: no network, no token, no secret.
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { changedFiles } from "./changed-files.script.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");

/** The paths whose change can change what a Help Centre page says. Tests aside. */
export const USER_FACING = [
  /^apps\/academorix\/console\/src\//,
  /^apps\/academorix\/mobile\/(?:src\/(?:app|components|functions|constants|hooks)|modules)\//,
  /^packages\/figentra\/i18n\/assets\/lang\//,
];

const TEST_FILE = /(?:^|\/)(?:__tests__|__mocks__)\/|\.(?:test|spec|stories)\.[cm]?[jt]sx?$/;

/** The changed paths that are user-facing. */
export function userFacing(changed) {
  return changed.filter((p) => !TEST_FILE.test(p) && USER_FACING.some((re) => re.test(p)));
}

/** The product tabs (`start`, `academorix`, `pay` …), read from apps/academorix/docs/src/functions/products.ts. */
export function productSlugs(
  source = readFileSync(join(root, "apps/academorix/docs/src/functions/products.ts"), "utf8"),
) {
  const block = /export const PRODUCT_STAGES = \{([\s\S]*?)\}/.exec(source)?.[1] ?? "";
  return [...block.matchAll(/^\s*([a-z]+):/gm)].map((m) => m[1]);
}

const SLUG = /^[a-z]+(?:-[a-z]+){0,3}$/;

/**
 * The pull request body's Docs line, read: `needed` with its pages, `none` with its reason,
 * `missing`, or `invalid` with why. HTML comments (the template's hints) are not read.
 */
export function parseDocsLine(body, products) {
  const text = String(body ?? "").replace(/<!--[\s\S]*?-->/g, "");
  const lines = [...text.matchAll(/^[ \t>*-]*\**Docs:\**[ \t]*(.*)$/gim)].map((m) => m[1].trim());
  if (lines.length === 0) return { kind: "missing" };
  if (lines.length > 1) return { kind: "invalid", why: "more than one Docs: line" };
  const line = lines[0];
  const none = /^none\s*\((.*)\)\s*\.?$/i.exec(line);
  if (none) {
    const reason = none[1].trim();
    return reason === ""
      ? { kind: "invalid", why: "Docs: none needs a reason in brackets" }
      : { kind: "none", reason };
  }
  const needed = /^needed\s+(.+)$/i.exec(line);
  if (!needed)
    return {
      kind: "invalid",
      why: `"Docs: ${line}" is neither "needed <product>/<section>/<page>" nor "none (reason)"`,
    };
  const pages = needed[1]
    .split(/[,\s]+/)
    .map((p) => p.replace(/`/g, "").replace(/^\/+|\/+$/g, ""))
    .filter((p) => p !== "");
  for (const page of pages) {
    const parts = page.split("/");
    if (parts.length !== 3 || !parts.every((s) => SLUG.test(s)))
      return {
        kind: "invalid",
        why: `"${page}" is not <product>/<section>/<page> (lowercase, hyphenated slugs)`,
      };
    if (!products.includes(parts[0]))
      return {
        kind: "invalid",
        why: `"${parts[0]}" is not a Help Centre product (${products.join(", ")})`,
      };
  }
  return { kind: "needed", pages };
}

/** What the check says about one pull request. `ok` false means a warning (or, strict, a failure). */
export function docsLineVerdict({ body, changed, products }) {
  const facing = userFacing(changed);
  const line = parseDocsLine(body, products);
  if (line.kind === "needed")
    return { ok: true, facing, line, message: `Docs: needed ${line.pages.join(", ")}` };
  if (line.kind === "none")
    return { ok: true, facing, line, message: `Docs: none (${line.reason})` };
  if (facing.length === 0)
    return {
      ok: true,
      facing,
      line,
      message:
        line.kind === "missing"
          ? "no Docs: line, and no console, app or catalogue file changed"
          : `the Docs: line is malformed (${line.why}), but no console, app or catalogue file changed`,
    };
  const sample = facing.slice(0, 3).join(", ");
  const more = facing.length > 3 ? ` and ${facing.length - 3} more` : "";
  return {
    ok: false,
    facing,
    line,
    message: `${line.kind === "missing" ? "no Docs: line" : `the Docs: line is malformed: ${line.why}`}. This pull request changes ${sample}${more}. Add "Docs: needed <product>/<section>/<page>" or "Docs: none (reason)" to its description (apps/academorix/docs/src/internal/standards/docs.md).`,
  };
}

/** A workflow command's message, escaped as GitHub reads it. */
export function escapeData(text) {
  return text.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

function option(args, name) {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
}

/** The command: prints a notice or a warning; the exit code (0 unless --strict and not ok). */
export function main(args = process.argv.slice(2), env = process.env) {
  const bodyFile = option(args, "--body-file");
  const changedFile = option(args, "--changed-file");
  const body = bodyFile ? readFileSync(bodyFile, "utf8") : (env.PR_BODY ?? "");
  const changed = changedFile
    ? readFileSync(changedFile, "utf8")
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
    : changedFiles(root, option(args, "--base") ?? "HEAD^1", option(args, "--head") ?? "HEAD");
  const verdict = docsLineVerdict({ body, changed, products: productSlugs() });
  const strict = args.includes("--strict");
  if (verdict.ok) console.log(`::notice title=Docs line::${escapeData(verdict.message)}`);
  else
    console.log(
      `::${strict ? "error" : "warning"} title=Docs line${strict ? "" : " (report only)"}::${escapeData(verdict.message)}`,
    );
  return strict && !verdict.ok ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = main();
