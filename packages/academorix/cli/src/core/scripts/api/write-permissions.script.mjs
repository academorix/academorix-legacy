#!/usr/bin/env node
// Every exposed write declares a permission, or says in writing why it needs none (ACA-2006).
//
//   node packages/academorix/cli/bin/academorix.mjs api write-permissions             the findings (report only, exit 0)
//   node packages/academorix/cli/bin/academorix.mjs api write-permissions --check     exit 1 on an exposed write that is new
//                                                         since the ledger and declares nothing,
//                                                         or on a ledger entry that is wrong
//   node packages/academorix/cli/bin/academorix.mjs api write-permissions --prune     drop ledger entries that are resolved
//   --root <dir>                                         read (and prune) another checkout
//   --base <git-ref>                                     with --check: also exit 1 when pending
//                                                         holds a key the ledger at <ref> did not
//
// Input: apps/academorix/docs/src/internal/api/actions.json (pnpm academorix api catalogue) and the ledger
// .generated/write-permissions.json:
//   public    { "<service>.<endpoint>": "why it has no permission" }  no account or session is
//             needed (a sign-in step, a link whose token is the credential, a dev-only seed)
//   own       { "<service>.<endpoint>": "how the server keeps it to the caller's own records" }
//             member self-service and payer writes: the subject is always the caller (their
//             profile, device, inbox, consent, own pass), checked by the server's ownership or
//             isPayer answer, never a staff permission. The row must need a session.
//   operator  { "<service>.<endpoint>": "which roster guard admits it" }  Ops writes: operators
//             act on the platform from the roster (ADR-0015) and hold no academy grant, so no
//             academy permission can name them. The catalogue row must show an operator guard.
//   pending   [ "<service>.<endpoint>", ... ]  the writes that had no permission when the check
//             started (20 Nov 2026 review: 312). The list only shrinks: a handler that names its
//             permission, or an entry moved to a reasoned list, leaves it (`--prune`), and nothing
//             new may join it: `--check --base <ref>` fails on a key the ledger at <ref> did not
//             have in pending (CI passes the pull request's base).
//   byDesign  [ { "write": "<service>.<endpoint>", "reason": "…", "ruling": "…" }, ... ]  writes that
//             need no permission by design, each with its reason and the ruling that decided it
//             (who, when: "FIG-88, 28 Nov"). Such a write is declared. An entry needs both, and one
//             naming a write that is no longer an exposed write in the catalogue fails.
//   nodeScoped [ "<service>.<endpoint>", ... ]  the writes moved onto the record-node rule (ACA-2649,
//             CTO 28 Nov, FIG-88: the narrow 90): each decided on a permission asked on no node
//             (`can(a, "x", null)`, `holdsAsStaff`, `mayHave`, `resolvePermissions(…, null)`) and now
//             asks it on the record's own node. Each must stay an exposed write whose permission
//             gates the flow (`literal`, `helper` or `org`); one that falls back to a flag, or out
//             of the catalogue, fails, whatever other list holds it.
//
// "Declares nothing" is the catalogue's `permissionSource: "none"` (no permission was read from
// the handler; a guard alone, such as requireOperator, does not count: name the permission or
// write the reason) or `"flag"` (permissions were read, but none gates the flow: each one only
// fills a flag, is swallowed by a `.catch(() => null)` or by a try whose catch lets the refusal go
// with nothing after the gate, is the alternative of a role name in one condition, or is skipped
// by a role holder; packages/academorix/cli/src/core/api/functions/handler-facts.function.mjs). Raw endpoints are not typed writes in
// the catalogue and are not counted.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CATALOGUE_PATH } from "./action-catalogue.script.mjs";
import { finding, report } from "../../check/functions/findings.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../../../../..");

export const LEDGER_PATH = ".generated/write-permissions.json";
/** The lists whose entries carry a written reason, in the order they are checked. */
export const REASONED = ["public", "own", "operator"];
const CHECK = "write-permissions";
const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** The ledger's list of writes allowed by design: entries { write, reason, ruling }. */
export const BY_DESIGN = "byDesign";

/** Permission sources that gate nothing: no permission read, or only flags / swallowed refusals. */
export const UNDECLARED_SOURCES = new Set(["none", "flag"]);

/** The ledger's list of writes on the record-node rule (ACA-2649): see the header. */
export const NODE_SCOPED = "nodeScoped";

/** Permission sources that gate the flow on a node (the reader reads an any-node ask as a flag). */
export const NODE_GATED_SOURCES = new Set(["literal", "helper", "org"]);

/**
 * Findings for the ledger's nodeScoped writes: each must be an exposed write whose permission
 * gates the flow. With the narrow record-node rule in the reader (packages/academorix/cli/src/core/api/functions/handler-facts.function.mjs)
 * a permission asked on no node is only a flag, so a gate here is a check on a node. Pure.
 */
export function nodeScopedFindings(doc, ledger) {
  const byKey = new Map(doc.actions.map((a) => [a.key, a]));
  const keys = Array.isArray(ledger[NODE_SCOPED]) ? ledger[NODE_SCOPED] : [];
  const out = [];
  for (const key of keys) {
    const a = byKey.get(key);
    if (a && a.endpoint.expose && a.write === true && NODE_GATED_SOURCES.has(a.permissionSource))
      continue;
    out.push(
      finding({
        check: CHECK,
        rule: "node-scoped-write-ungated",
        severity: "error",
        path: a?.source ?? LEDGER_PATH,
        message: a
          ? `${key} is on the record-node rule (ACA-2649) but its permission no longer gates on a node (${a.permissionSource}).`
          : `${key} is on the record-node rule (ACA-2649) but is no longer an exposed write in the catalogue.`,
        fix: a
          ? "Check the permission on the record's own node (can / requirePermission / requireOnNode with its scope path, allowedOn), never on a null node; a record outside the caller's grant answers not_found."
          : `Remove the key from ${LEDGER_PATH} "${NODE_SCOPED}" with the change that removed the write.`,
      }),
    );
  }
  return out;
}

/** The exposed typed writes that declare no permission (none gates the flow). */
export function undeclaredWrites(doc) {
  return doc.actions.filter(
    (a) => a.endpoint.expose && a.write === true && UNDECLARED_SOURCES.has(a.permissionSource),
  );
}

/** The byDesign entries of a ledger (an absent list is empty). */
function byDesignEntries(ledger) {
  return Array.isArray(ledger[BY_DESIGN]) ? ledger[BY_DESIGN] : [];
}

/** The reasoned list a key is in (byDesign included), or null. */
function listOf(ledger, key) {
  for (const list of REASONED) if (Object.hasOwn(ledger[list] ?? {}, key)) return list;
  if (byDesignEntries(ledger).some((e) => e?.write === key)) return BY_DESIGN;
  return null;
}

/** Whether a byDesign field holds written text. */
const written = (v) => typeof v === "string" && v.trim().length > 0;

/** Why a reasoned entry does not fit its row, or null when it fits. */
function misfit(list, a) {
  if (list === "own" && a.endpoint.auth !== true)
    return {
      rule: "own-without-session",
      message: `${a.key} is listed as own but needs no session, so there is no caller to own anything.`,
      fix: 'Move it to "public" with its reason, or make the endpoint need a session.',
    };
  if (list === "operator" && !(a.actors ?? []).includes("operator"))
    return {
      rule: "operator-without-guard",
      message: `${a.key} is listed as operator but the catalogue shows no operator guard (requireOperator…) and no /ops/ path.`,
      fix: "Guard the handler with the operator roster check, or require an academy permission.",
    };
  return null;
}

/** Findings for a catalogue against the ledger. Pure. */
export function writePermissionFindings(doc, ledger) {
  const out = [];
  const pending = new Set(ledger.pending ?? []);
  const byKey = new Map(doc.actions.map((a) => [a.key, a]));
  const undeclared = new Set();

  for (const a of undeclaredWrites(doc)) {
    undeclared.add(a.key);
    const list = listOf(ledger, a.key);
    if (list) {
      const bad = misfit(list, a);
      if (bad) out.push(finding({ check: CHECK, severity: "error", path: LEDGER_PATH, ...bad }));
      continue;
    }
    if (pending.has(a.key)) continue;
    out.push(
      finding({
        check: CHECK,
        rule: "new-write-without-permission",
        severity: "error",
        path: a.source,
        message: `${a.key} (${a.endpoint.method} ${a.endpoint.path}) is a new exposed write and declares no permission.`,
        fix: `Require a permission from packages/academorix/iam in the handler, or add the key with its written reason to ${LEDGER_PATH} "public" (no session), "own" (the caller's own records) or "operator" (Ops roster).`,
      }),
    );
  }

  const seen = new Map();
  for (const list of REASONED)
    for (const [key, reason] of Object.entries(ledger[list] ?? {})) {
      if (typeof reason !== "string" || reason.trim().length < 10)
        out.push(
          finding({
            check: CHECK,
            rule: `${list}-without-reason`,
            severity: "error",
            path: LEDGER_PATH,
            message: `${key} is listed as ${list} without a written reason.`,
            fix: `Write one sentence saying why the endpoint needs no permission (${list}).`,
          }),
        );
      const lists = [...(seen.get(key) ?? []), list];
      seen.set(key, lists);
      if (lists.length === 2 || (lists.length === 1 && pending.has(key)))
        out.push(
          finding({
            check: CHECK,
            rule: "listed-twice",
            severity: "warn",
            path: LEDGER_PATH,
            message: `${key} is in more than one list (${pending.has(key) ? [...lists, "pending"].join(", ") : lists.join(", ")}).`,
            fix: "Keep it in one list.",
            fixable: true,
          }),
        );
    }

  for (const entry of byDesignEntries(ledger)) {
    const key = written(entry?.write) ? entry.write : "(an entry without a write)";
    for (const field of ["reason", "ruling"])
      if (!written(entry?.[field]))
        out.push(
          finding({
            check: CHECK,
            rule: `by-design-without-${field}`,
            severity: "error",
            path: LEDGER_PATH,
            message: `${key} is listed as ${BY_DESIGN} without a written ${field}.`,
            fix:
              field === "reason"
                ? "Write one sentence saying why the write needs no permission by design."
                : 'Name the ruling that decided it, with its date ("FIG-88, 28 Nov").',
          }),
        );
    if (!written(entry?.write)) continue;
    if (!byKey.has(key))
      out.push(
        finding({
          check: CHECK,
          rule: "by-design-write-gone",
          severity: "error",
          path: LEDGER_PATH,
          message: `${key} is listed as ${BY_DESIGN} but is no longer an exposed write in the catalogue.`,
          fix: `Remove the entry from ${LEDGER_PATH} "${BY_DESIGN}" (\`--prune\`).`,
        }),
      );
    const lists = [...(seen.get(key) ?? []), BY_DESIGN];
    seen.set(key, lists);
    if (lists.length === 2 || (lists.length === 1 && pending.has(key)))
      out.push(
        finding({
          check: CHECK,
          rule: "listed-twice",
          severity: "warn",
          path: LEDGER_PATH,
          message: `${key} is in more than one list (${pending.has(key) ? [...lists, "pending"].join(", ") : lists.join(", ")}).`,
          fix: "Keep it in one list.",
          fixable: true,
        }),
      );
  }

  for (const key of new Set([...pending, ...seen.keys()])) {
    if (undeclared.has(key)) continue;
    const a = byKey.get(key);
    if (!a && (seen.get(key) ?? []).includes(BY_DESIGN)) continue;
    out.push(
      finding({
        check: CHECK,
        rule: "ledger-entry-resolved",
        severity: "info",
        path: LEDGER_PATH,
        message: a
          ? `${key} now declares a permission; its ledger entry can go.`
          : `${key} is no longer an exposed write in the catalogue; its ledger entry can go.`,
        fix: "Run `node packages/academorix/cli/bin/academorix.mjs api write-permissions --prune`.",
        fixable: true,
      }),
    );
  }
  return out;
}

/**
 * Findings for keys in the ledger's pending that the base ledger's pending did not hold: pending
 * only shrinks, and a new write may not join it. Pure.
 */
export function pendingGrowth(baseLedger, ledger) {
  const before = new Set(baseLedger.pending ?? []);
  return (ledger.pending ?? [])
    .filter((key) => !before.has(key))
    .map((key) =>
      finding({
        check: CHECK,
        rule: "pending-grew",
        severity: "error",
        path: LEDGER_PATH,
        message: `${key} joined pending; pending only shrinks and a new write may not join it.`,
        fix: `Require a permission in the handler, or move the key with its written reason to "public", "own", "operator" or "${BY_DESIGN}" (with its ruling).`,
      }),
    );
}

/** The counts the issue tracks. */
export function writePermissionSummary(doc, ledger) {
  const pending = new Set(ledger.pending ?? []);
  const list = undeclaredWrites(doc);
  const out = { undeclared: list.length };
  for (const name of [...REASONED, BY_DESIGN])
    out[name] = list.filter((a) => listOf(ledger, a.key) === name).length;
  out.pending = list.filter((a) => pending.has(a.key) && !listOf(ledger, a.key)).length;
  out.new = list.filter((a) => !pending.has(a.key) && !listOf(ledger, a.key)).length;
  return out;
}

/** The ledger without resolved entries. Pure. */
export function prune(doc, ledger) {
  const undeclared = new Set(undeclaredWrites(doc).map((a) => a.key));
  const next = { ...ledger };
  for (const list of REASONED)
    next[list] = Object.fromEntries(
      Object.entries(ledger[list] ?? {})
        .filter(([k]) => undeclared.has(k) && listOf(ledger, k) === list)
        .sort(([a], [b]) => byCodePoint(a, b)),
    );
  if (Array.isArray(ledger[BY_DESIGN]))
    next[BY_DESIGN] = ledger[BY_DESIGN]
      .filter((e) => undeclared.has(e?.write) && listOf(ledger, e.write) === BY_DESIGN)
      .sort((a, b) => byCodePoint(a.write, b.write));
  next.pending = (ledger.pending ?? [])
    .filter((k) => undeclared.has(k) && !listOf(ledger, k))
    .sort(byCodePoint);
  return next;
}

export function readLedger(repoRoot = root) {
  const p = join(repoRoot, LEDGER_PATH);
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : { public: {}, pending: [] };
}

/** The ledger as it was at a git revision of the checkout. */
export function readLedgerAt(ref, repoRoot = root) {
  const shown = spawnSync("git", ["show", `${ref}:${LEDGER_PATH}`], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  if (shown.status !== 0)
    throw new Error(`cannot read ${LEDGER_PATH} at ${ref}: ${shown.stderr.trim()}`);
  return JSON.parse(shown.stdout);
}

export function readCatalogue(repoRoot = root) {
  return JSON.parse(readFileSync(join(repoRoot, CATALOGUE_PATH), "utf8"));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const at = argv.indexOf("--root");
  const repoRoot = at >= 0 && argv[at + 1] ? resolve(argv[at + 1]) : root;
  const doc = readCatalogue(repoRoot);
  const ledger = readLedger(repoRoot);
  if (argv.includes("--prune")) {
    const next = prune(doc, ledger);
    writeFileSync(join(repoRoot, LEDGER_PATH), JSON.stringify(next, null, 2) + "\n");
    console.log(
      `${LEDGER_PATH}: ${REASONED.map((l) => `${Object.keys(next[l]).length} ${l}`).join(", ")}, ${byDesignEntries(next).length} ${BY_DESIGN}, ${next.pending.length} pending`,
    );
    process.exit(0);
  }
  const base = argv.indexOf("--base");
  const findings = [
    ...writePermissionFindings(doc, ledger),
    ...nodeScopedFindings(doc, ledger),
    ...(base >= 0 && argv[base + 1]
      ? pendingGrowth(readLedgerAt(argv[base + 1], repoRoot), ledger)
      : []),
  ];
  console.log(JSON.stringify(writePermissionSummary(doc, ledger), null, 1));
  if (argv.includes("--check")) {
    const bad = findings.filter((f) => f.severity === "error");
    for (const f of bad) console.error(`${f.rule}: ${f.message} Fix: ${f.fix}`);
    if (bad.length) process.exit(1);
    console.log("every exposed write declares a permission or a written reason");
    process.exit(0);
  }
  process.exit(report(findings, { argv }));
}
