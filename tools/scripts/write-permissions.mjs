#!/usr/bin/env node
// Every exposed write declares a permission, or says in writing why it is public (ACA-2006).
//
//   node tools/scripts/write-permissions.mjs             the findings (report only, exit 0)
//   node tools/scripts/write-permissions.mjs --check     exit 1 on an exposed write that is new
//                                                         since the ledger and declares nothing
//   node tools/scripts/write-permissions.mjs --prune     drop ledger entries that are resolved
//
// Input: docs/api/actions.json (pnpm api:catalogue) and the ledger
// tools/scripts/data/write-permissions.json:
//   public   { "<service>.<endpoint>": "why it has no permission" }  the written reason
//   pending  [ "<service>.<endpoint>", ... ]  the writes that had no permission when the check
//            started (20 Nov 2026 review: 312). The list only shrinks: a handler that names its
//            permission leaves it (`--prune`), and nothing new may join it.
//
// "Declares nothing" is the catalogue's `permissionSource: "none"`: no permission was read from
// the handler (a guard alone, such as requireOperator, does not count; name the permission or
// write the reason). Raw endpoints are not typed writes in the catalogue and are not counted.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CATALOGUE_PATH } from "./action-catalogue.mjs";
import { finding, report } from "./lib/findings.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");

export const LEDGER_PATH = "tools/scripts/data/write-permissions.json";
const CHECK = "write-permissions";
const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** The exposed typed writes that declare no permission. */
export function undeclaredWrites(doc) {
  return doc.actions.filter(
    (a) => a.endpoint.expose && a.write === true && a.permissionSource === "none",
  );
}

/** Findings for a catalogue against the ledger. Pure. */
export function writePermissionFindings(doc, ledger) {
  const out = [];
  const pub = ledger.public ?? {};
  const pending = new Set(ledger.pending ?? []);
  const byKey = new Map(doc.actions.map((a) => [a.key, a]));
  const undeclared = new Set();

  for (const a of undeclaredWrites(doc)) {
    undeclared.add(a.key);
    if (Object.hasOwn(pub, a.key)) continue;
    if (pending.has(a.key)) continue;
    out.push(
      finding({
        check: CHECK,
        rule: "new-write-without-permission",
        severity: "error",
        path: a.source,
        message: `${a.key} (${a.endpoint.method} ${a.endpoint.path}) is a new exposed write and declares no permission.`,
        fix: `Require a permission from packages/figentra/iam in the handler, or add the key with the reason it is public to ${LEDGER_PATH} "public".`,
      }),
    );
  }

  for (const [key, reason] of Object.entries(pub)) {
    if (typeof reason !== "string" || reason.trim().length < 10)
      out.push(
        finding({
          check: CHECK,
          rule: "public-without-reason",
          severity: "error",
          path: LEDGER_PATH,
          message: `${key} is listed as public without a written reason.`,
          fix: "Write one sentence saying why the endpoint needs no permission.",
        }),
      );
    if (pending.has(key))
      out.push(
        finding({
          check: CHECK,
          rule: "listed-twice",
          severity: "warn",
          path: LEDGER_PATH,
          message: `${key} is both public and pending.`,
          fix: "Keep it in one list.",
          fixable: true,
        }),
      );
  }

  for (const key of [...pending, ...Object.keys(pub)]) {
    if (undeclared.has(key)) continue;
    const a = byKey.get(key);
    out.push(
      finding({
        check: CHECK,
        rule: "ledger-entry-resolved",
        severity: "info",
        path: LEDGER_PATH,
        message: a
          ? `${key} now declares a permission; its ledger entry can go.`
          : `${key} is no longer an exposed write in the catalogue; its ledger entry can go.`,
        fix: "Run `node tools/scripts/write-permissions.mjs --prune`.",
        fixable: true,
      }),
    );
  }
  return out;
}

/** The counts the issue tracks. */
export function writePermissionSummary(doc, ledger) {
  const pub = ledger.public ?? {};
  const pending = new Set(ledger.pending ?? []);
  const list = undeclaredWrites(doc);
  return {
    undeclared: list.length,
    public: list.filter((a) => Object.hasOwn(pub, a.key)).length,
    pending: list.filter((a) => pending.has(a.key) && !Object.hasOwn(pub, a.key)).length,
    new: list.filter((a) => !pending.has(a.key) && !Object.hasOwn(pub, a.key)).length,
  };
}

/** The ledger without resolved entries. Pure. */
export function prune(doc, ledger) {
  const undeclared = new Set(undeclaredWrites(doc).map((a) => a.key));
  const pub = Object.fromEntries(
    Object.entries(ledger.public ?? {})
      .filter(([k]) => undeclared.has(k))
      .sort(([a], [b]) => byCodePoint(a, b)),
  );
  const pending = (ledger.pending ?? [])
    .filter((k) => undeclared.has(k) && !Object.hasOwn(pub, k))
    .sort(byCodePoint);
  return { ...ledger, public: pub, pending };
}

export function readLedger(repoRoot = root) {
  const p = join(repoRoot, LEDGER_PATH);
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : { public: {}, pending: [] };
}

export function readCatalogue(repoRoot = root) {
  return JSON.parse(readFileSync(join(repoRoot, CATALOGUE_PATH), "utf8"));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const doc = readCatalogue();
  const ledger = readLedger();
  if (argv.includes("--prune")) {
    const next = prune(doc, ledger);
    writeFileSync(join(root, LEDGER_PATH), JSON.stringify(next, null, 2) + "\n");
    console.log(
      `${LEDGER_PATH}: ${Object.keys(next.public).length} public, ${next.pending.length} pending`,
    );
    process.exit(0);
  }
  const findings = writePermissionFindings(doc, ledger);
  console.log(JSON.stringify(writePermissionSummary(doc, ledger), null, 1));
  if (argv.includes("--check")) {
    const bad = findings.filter((f) => f.severity === "error");
    for (const f of bad) console.error(`${f.rule}: ${f.message} Fix: ${f.fix}`);
    if (bad.length) process.exit(1);
    console.log("every new exposed write declares a permission or a reason");
    process.exit(0);
  }
  process.exit(report(findings, { argv }));
}
